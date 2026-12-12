import type { ComponentChildren, RefObject } from 'preact';
import { useRef } from 'preact/hooks';
import { ariaKeys, SHORTCUT_LABELS } from '../../app/shortcuts';
import { t } from '../../i18n';
import {
  fieldLabel,
  type JsonValue,
  type RowParent,
  type SpecField,
  type TableRow,
} from '../../model';
import type { ActionResult } from '../../store/history';
import type { TableWidthScope } from '../../store/tableColumns';
import { Button, HelpTip } from '../controls';
import { useDetailsExtension } from '../DetailsExtension';
import { isNewRowKey } from '../KeyValueGrid';
import { useFocusRequest } from '../focus';
import { rowCountText, type ColumnControls } from './ColumnMenu';
import { TableGrid, type TableGridProps } from './TableGrid';

// DS 2.0 DataGrid for `table` fields: the field's head over `TableGrid` (numbered # column, drag
// handle, in-cell editing, a ⋯ menu per row, resizable columns).

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

export interface TableEditorProps {
  /** The table shown: a `table` field, or a nested `table` column (a level below the first). */
  readonly field: TableFieldDef;
  /** Key of the top-level `table` field whose tree holds the rows; `field.key` on the field's own table. */
  readonly rootKey?: string;
  /** The row and column that hold this table when it is nested. */
  readonly parent?: RowParent;
  readonly rows: readonly TableRow[];
  readonly readOnly: boolean;
  /**
   * Where the columns' widths are saved (the specialization and type of the field's owner);
   * without it the widths hold only while the table is open.
   */
  readonly widthKey?: TableWidthScope | undefined;
  /** Adds an empty row; `false` if it did not fit. */
  readonly onAddRow: () => boolean;
  readonly onSetCell: (rowId: string, column: string, value: JsonValue) => ActionResult;
  readonly onMoveRow: (rowId: string, toIndex: number) => unknown;
  readonly onRemoveRow: (rowId: string) => unknown;
  /** How many references break when the row is removed (> 0 asks for confirmation). */
  readonly brokenByRemoving?: TableGridProps['brokenByRemoving'];
  /** Reason for a cell's pending item (the cell becomes invalid). */
  readonly cellIssue?: TableGridProps['cellIssue'];
  /** The style mark under the table ("From style", or the override note with its reset); only in the Details. */
  readonly styleNote?: ComponentChildren;
  /** Note below the row (received references). */
  readonly rowNote?: TableGridProps['rowNote'];
  /** Annotation of the Details: connects the review extension point (absent outside them). */
  readonly annotationId?: string;
  /** The library's icon set, for the cells of an `icon` column. */
  readonly iconSet?: TableGridProps['iconSet'];
  /** The project's icon packs, for the cells of an `icon` column. */
  readonly iconPacks?: TableGridProps['iconPacks'];
  /** The text a cell shows, for the columns' fit (a `ref` column's label). */
  readonly cellText?: TableGridProps['cellText'];
  /**
   * Draws the cell of a `ref` column (needs the project, which the editor does not have). Without it
   * (the creation form), the cell shows the unavailable selector.
   */
  readonly renderRefCell?: TableGridProps['renderRefCell'];
  /** Draws the cell of an `object` column (the one-line summary); without it the cell is empty. */
  readonly renderObjectCell?: TableGridProps['renderObjectCell'];
  /**
   * `linkedRef` of a `string` column (needs the project): returns the targets and the joint
   * write of the cell. Without it (the creation form), only the fixed suggestions apply.
   */
  readonly linkedCell?: TableGridProps['linkedCell'];
  /**
   * Extra items in the row's ⋯ menu (Copy reference, Cite, Comment), only in the Details. With
   * them the menu also opens in read-only mode (move and remove stay disabled).
   */
  readonly rowMenuItems?: TableGridProps['rowMenuItems'];
  /** Cells that open a sub-table of the row, after the value columns. */
  readonly subTables?: TableGridProps['subTables'];
  /**
   * `field` (default): the field's head (label, help, count, "+ Row"); `pane`: a slim toolbar
   * (count and "+ Row") for the Table window, whose path and tabs already name the table.
   */
  readonly chrome?: 'field' | 'pane';
  /** A `customColumns` table (stage #5100, A4): its resolved columns and the actions that edit them; `field` carries those columns. */
  readonly columnControls?: ColumnControls;
  /** The Table window edits the columns (menus, "+ Column") and adds section rows. */
  readonly editColumns?: boolean;
  /** "+ Section": adds a section row after `afterRowId` (the focused row; at the end without it) and returns its id. */
  readonly onAddSection?: (afterRowId?: string) => string | undefined;
}

interface HeadProps {
  readonly field: TableFieldDef;
  readonly rows: readonly TableRow[];
  readonly readOnly: boolean;
  readonly chrome: 'field' | 'pane';
  /** Review extension mark, drawn in the field's head (Details only). */
  readonly mark: ComponentChildren;
  readonly addButton: RefObject<HTMLButtonElement | null>;
  readonly onAdd: () => void;
  /** The table allows section rows: the count reads "N rows · M sections" and "+ Section" shows (when it can add). */
  readonly sections: boolean;
  readonly onAddSection: (() => void) | undefined;
}

/** The head over the grid: label, help and mark (`field`), the count and the "+ Row" button. */
function TableHead({
  field,
  rows,
  readOnly,
  chrome,
  mark,
  addButton,
  onAdd,
  sections,
  onAddSection,
}: HeadProps) {
  const label = fieldLabel(field);
  return (
    <div class="table-field-head">
      {chrome === 'field' && (
        <>
          <span class="props-label">
            {label}
            {field.required && (
              <span
                class="required"
                title={t('typed.required')}
                aria-label={t('typed.required')}
              >
                {t('typed.requiredMark')}
              </span>
            )}
          </span>
          {field.description && <HelpTip name={label} text={field.description} />}
        </>
      )}
      {mark}
      <span class="table-field-count">
        {sections
          ? rowCountText(rows, true)
          : rows.length === 1
            ? t('typed.rowsOne')
            : t('typed.rowsMany', { count: rows.length })}
      </span>
      <Button
        size="sm"
        class="button-link"
        title={`${t('typed.addRow')}  ${SHORTCUT_LABELS.newRow}`}
        aria-keyshortcuts={ariaKeys(SHORTCUT_LABELS.newRow)}
        disabled={readOnly}
        buttonRef={addButton}
        onClick={onAdd}
      >
        {t('typed.addRow')}
      </Button>
      {onAddSection && (
        <Button size="sm" class="button-link" disabled={readOnly} onClick={onAddSection}>
          {t('typed.addSection')}
        </Button>
      )}
    </div>
  );
}

/**
 * `table` field editor, independent of the project: the field's head (label, count, "+ Row") over
 * a `TableGrid`, which receives the rows and returns the edits through callbacks. Used by the
 * Details and the Table window (`BoundTable`) and by `TypedForm`.
 */
export function TableEditor({
  onAddRow,
  onAddSection,
  chrome = 'field',
  styleNote,
  ...grid
}: TableEditorProps) {
  const { field, rows, readOnly, annotationId, parent } = grid;
  const rootKey = grid.rootKey ?? field.key;
  const review = useReviewParts(rootKey, annotationId, parent);
  const gridRef = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const addRow = useAddRow(onAddRow, readOnly, gridRef);
  const lastRow = useRef<string | undefined>(undefined);
  const sectionAdd = useAddSection(onAddSection, readOnly, gridRef, lastRow);
  const sections = grid.columnControls?.sections === true;

  return (
    <div
      class="props-wide table-field"
      data-focus={parent === undefined ? field.key : undefined}
      data-field={annotationId === undefined ? undefined : rootKey}
      // In the Details the annotation card already carries `data-annotation`; the pane has no card.
      data-annotation={chrome === 'pane' ? annotationId : undefined}
      onFocusIn={(e) => {
        const row = (e.target as HTMLElement).closest<HTMLElement>('[data-row-id]');
        if (row?.dataset.rowId) lastRow.current = row.dataset.rowId;
      }}
      onKeyDown={(e) => {
        if (!isNewRowKey(e)) return;
        e.preventDefault();
        addRow();
      }}
    >
      <TableHead
        field={field}
        rows={rows}
        readOnly={readOnly}
        chrome={chrome}
        mark={review.mark}
        addButton={addButton}
        onAdd={addRow}
        sections={sections}
        onAddSection={sections && grid.editColumns ? sectionAdd : undefined}
      />
      {review.below}
      <TableGrid {...grid} gridRef={gridRef} emptyFocus={addButton} />
      {styleNote}
      {review.note && <p class="muted table-field-note">{review.note}</p>}
    </div>
  );
}

/** The review extension's parts (mark, area below the head, note); empty outside a review. */
function useReviewParts(
  key: string,
  annotationId: string | undefined,
  parent: RowParent | undefined,
) {
  const inherited = useDetailsExtension();
  if (!inherited || annotationId === undefined) {
    return { mark: null, below: null, note: null };
  }
  const slot = `values.${key}`;
  const note = inherited.tableRows(annotationId, key, parent)?.note ?? null;
  // The field's change mark belongs to its own table; a sub-table only has its removed-rows note (decision 27 of #4119).
  if (parent !== undefined) return { mark: null, below: null, note };
  return {
    mark: inherited.mark(annotationId, slot),
    below: inherited.below(annotationId, slot),
    note,
  };
}

/**
 * "+ Section" (decision 19): a section row after the row that last had the focus in the grid (at the end without
 * one), with its title in edit in the commit that draws it.
 */
function useAddSection(
  onAddSection: ((afterRowId?: string) => string | undefined) | undefined,
  readOnly: boolean,
  gridRef: RefObject<HTMLDivElement | null>,
  lastRow: RefObject<string | undefined>,
) {
  const requestFocus = useFocusRequest();
  if (!onAddSection) return undefined;
  return () => {
    if (readOnly) return;
    const known = lastRow.current;
    const afterRowId =
      known !== undefined && gridRef.current?.querySelector(`[data-row-id="${known}"]`)
        ? known
        : undefined;
    const id = onAddSection(afterRowId);
    if (id === undefined) return;
    // The title opens with its default text selected, so typing replaces it (R126.3).
    requestFocus(() => {
      const input = gridRef.current?.querySelector<HTMLInputElement>(
        `[data-row-id="${id}"] input`,
      );
      input?.select();
      return input;
    });
  };
}

/** Adds a row and focuses its first cell, in the commit that draws it. */
function useAddRow(
  onAddRow: () => boolean,
  readOnly: boolean,
  gridRef: RefObject<HTMLDivElement | null>,
) {
  const requestFocus = useFocusRequest();
  return () => {
    if (readOnly || !onAddRow()) return;
    requestFocus(() => {
      const all = gridRef.current?.querySelectorAll<HTMLElement>('[data-drag-row]');
      return all?.[all.length - 1]?.querySelector<HTMLElement>(
        '[data-cell-value] input, [data-cell-value] select, [data-cell-value] button',
      );
    });
  };
}
