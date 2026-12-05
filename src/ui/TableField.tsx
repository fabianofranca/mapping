import { useRef } from 'preact/hooks';
import { ariaKeys, SHORTCUT_LABELS } from '../app/shortcuts';
import { t } from '../i18n';
import {
  fieldLabel,
  getBacklinks,
  refsBrokenBy,
  removeTableRow,
  tableRows,
  typeOfAnnotation,
  type JsonValue,
  type SpecField,
  type TableRow,
} from '../model';
import type { ActionResult } from '../store/history';
import type { TableWidthScope } from '../store/tableColumns';
import { useCiteMenuItems } from './CiteMenuItems';
import { Button, HelpTip } from './controls';
import { useDetailsExtension } from './DetailsExtension';
import { useEditor } from './EditorContext';
import { isNewRowKey } from './KeyValueGrid';
import { useFocusRequest } from './focus';
import { BacklinkList, type FieldContext } from './FieldEditors';
import { linkedCellTargets, type LinkedTargets } from './linkedRef';
import { RefCell, refCellText } from './RefCell';
import { TableGrid, type TableGridProps } from './table/TableGrid';
import { issueMessage } from './typedText';
import { useIssuesOf } from './useIssues';

// DS 2.0 DataGrid for `table` fields: the field's head over `TableGrid` (numbered # column, drag
// handle, in-cell editing, a ⋯ menu per row, resizable columns).

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/** `table` field of the Details: connects the editor to the project actions. */
export function TableField({
  field,
  ...ctx
}: FieldContext & { readonly field: TableFieldDef }) {
  const { actions } = useEditor();
  const citeItems = useCiteMenuItems();
  const { project, annotation, readOnly } = ctx;
  const rows = tableRows(annotation.values?.[field.key]);
  const backlinks = getBacklinks(project, annotation.id);
  const issues = useIssuesOf(annotation.id).filter(
    (i) => i.key === field.key && i.rowId !== undefined,
  );
  const resolved = typeOfAnnotation(project, annotation);
  // The targets of each column with `linkedRef`, computed once per render.
  const targetsByColumn = new Map<string, LinkedTargets>();

  return (
    <TableEditor
      field={field}
      rows={rows}
      readOnly={readOnly}
      widthKey={
        resolved ? { specId: resolved.spec.id, typeId: resolved.type.id } : undefined
      }
      cellText={(row, column) =>
        column.type === 'ref' ? refCellText(project, row[column.key]) : undefined
      }
      onAddRow={() => actions.addTableRow(annotation.id, field.key).ok}
      onSetCell={(rowId, column, value) =>
        actions.setTableCell(annotation.id, field.key, rowId, column, value)
      }
      onMoveRow={(rowId, to) => actions.moveTableRow(annotation.id, field.key, rowId, to)}
      onRemoveRow={(rowId) => actions.removeTableRow(annotation.id, field.key, rowId)}
      brokenByRemoving={(row) =>
        refsBrokenBy(project, (p) => removeTableRow(p, annotation.id, field.key, row._id))
      }
      cellIssue={(row, column) => {
        const issue = issues.find((i) => i.rowId === row._id && i.column === column);
        return issue ? issueMessage(project, annotation, issue) : undefined;
      }}
      rowNote={(row) => {
        const received = backlinks.filter(
          (b) => 'rowId' in b.ref && b.ref.key === field.key && b.ref.rowId === row._id,
        );
        return (
          received.length > 0 && (
            <BacklinkList
              project={project}
              backlinks={received}
              onGoToAnnotation={ctx.onGoToAnnotation}
            />
          )
        );
      }}
      annotationId={annotation.id}
      rowMenuItems={(row) => {
        const target = {
          kind: 'row',
          annotationId: annotation.id,
          key: field.key,
          rowId: row._id,
        } as const;
        return citeItems(target, target);
      }}
      linkedCell={(row, column) => {
        const linkedKey = column.type === 'string' ? column.linkedRef : undefined;
        if (linkedKey === undefined) return undefined;
        let targets = targetsByColumn.get(column.key);
        if (!targets) {
          targets = linkedCellTargets(project, annotation, field.key, linkedKey);
          targetsByColumn.set(column.key, targets);
        }
        const found = targets;
        return {
          items: found.items,
          onSetLinked: (text, itemId) => {
            const ref = found.find(itemId);
            return ref
              ? actions.setTableCells(annotation.id, field.key, row._id, {
                  [column.key]: text,
                  [linkedKey]: { ...ref },
                })
              : actions.setTableCell(annotation.id, field.key, row._id, column.key, text);
          },
        };
      }}
      renderRefCell={({ row, column, label, invalid, title }) => (
        <RefCell
          project={project}
          annotation={annotation}
          tableKey={field.key}
          rowId={row._id}
          column={column}
          value={row[column.key]}
          label={label}
          readOnly={readOnly}
          invalid={invalid}
          title={title}
          onSet={(next) =>
            actions.setTableCell(annotation.id, field.key, row._id, column.key, next)
          }
          onGoToAnnotation={ctx.onGoToAnnotation}
        />
      )}
    />
  );
}

export type { RefCellContext } from './table/TableGrid';

export interface TableEditorProps {
  readonly field: TableFieldDef;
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
  /** Note below the row (received references). */
  readonly rowNote?: TableGridProps['rowNote'];
  /** Annotation of the Details: connects the review extension point (absent outside them). */
  readonly annotationId?: string;
  /** The text a cell shows, for the columns' fit (a `ref` column's label). */
  readonly cellText?: TableGridProps['cellText'];
  /**
   * Draws the cell of a `ref` column (needs the project, which the editor does not have). Without it
   * (the creation form), the cell shows the unavailable selector.
   */
  readonly renderRefCell?: TableGridProps['renderRefCell'];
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
}

/**
 * `table` field editor, independent of the project: the field's head (label, count, "+ Row") over
 * a `TableGrid`, which receives the rows and returns the edits through callbacks. Used by the
 * Details (`TableField`) and by `TypedForm`.
 */
export function TableEditor({ onAddRow, ...grid }: TableEditorProps) {
  const { field, rows, readOnly, annotationId } = grid;
  const inherited = useDetailsExtension();
  const ext = annotationId !== undefined ? inherited : null;
  const gridRef = useRef<HTMLDivElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useFocusRequest();
  const label = fieldLabel(field);
  const note =
    ext && annotationId !== undefined
      ? (ext.tableRows(annotationId, field.key)?.note ?? null)
      : null;

  const addRow = () => {
    if (readOnly) return;
    if (!onAddRow()) return;
    // The new row gets focus in the first cell, in the commit that draws it.
    requestFocus(() => {
      const all = gridRef.current?.querySelectorAll<HTMLElement>('[data-drag-row]');
      return all?.[all.length - 1]?.querySelector<HTMLElement>(
        '[data-cell-value] input, [data-cell-value] select, [data-cell-value] button',
      );
    });
  };

  return (
    <div
      class="props-wide table-field"
      data-focus={field.key}
      data-field={annotationId === undefined ? undefined : field.key}
      onKeyDown={(e) => {
        if (!isNewRowKey(e)) return;
        e.preventDefault();
        addRow();
      }}
    >
      <div class="table-field-head">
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
        {ext &&
          annotationId !== undefined &&
          ext.mark(annotationId, `values.${field.key}`)}
        <span class="table-field-count">
          {rows.length === 1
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
          onClick={addRow}
        >
          {t('typed.addRow')}
        </Button>
      </div>
      {ext &&
        annotationId !== undefined &&
        ext.below(annotationId, `values.${field.key}`)}
      <TableGrid {...grid} gridRef={gridRef} emptyFocus={addButton} />
      {note && <p class="muted table-field-note">{note}</p>}
    </div>
  );
}
