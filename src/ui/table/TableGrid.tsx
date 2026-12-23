import type { ComponentChildren, RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  fieldLabel,
  isSectionRow,
  type JsonValue,
  type RowParent,
  type SpecColumn,
  type SpecField,
  type SpecRefColumn,
  type SpecSimpleColumn,
  type TableRow,
} from '../../model';
import type { ActionResult } from '../../store/history';
import {
  clampColumnWidth,
  columnWidth,
  columnWidthKey,
  COLUMN_MIN,
  setColumnWidth,
  type TableWidthScope,
} from '../../store/tableColumns';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu';
import { Button, Choice, IconButton, TextField } from '../controls';
import {
  useDetailsExtension,
  type DetailsExtension,
  type TableRowsExtra,
} from '../DetailsExtension';
import { Dialog } from '../Dialog';
import { useScratchFlag } from '../EditorContext';
import { SimpleEditor, type SimpleEditorProps } from '../FieldEditors';
import { useFocusRequest } from '../focus';
import { Icon } from '../icons';
import { gripAt, isGrip } from '../KeyValueGrid';
import { moveKeyDelta, useRowDrag } from '../rowDrag';
import { ChangeBadge } from '../review/ChangeBadge';
import { refButtonName } from '../typedText';
import {
  CELL_TEXT,
  canvasMeasure,
  columnTexts,
  fitWidth,
  HEADER_MENU,
  HEADER_TEXT,
  SELECT_ARROW,
  type TextMeasure,
} from './columnFit';
import { ColumnMenu, type ColumnControls } from './ColumnMenu';
import { ColumnResizer } from './ColumnResizer';

// The grid of a `table` field: the numbered # column, the drag handle, in-cell editing, the ⋯ menu
// per row and the columns' widths (resizable, from their content). It is the body of `TableEditor`
// (`src/ui/TableField.tsx`) and the base of the Table window.

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/** What the table hands over to draw a cell of a `ref` column (only in the Details). */
export interface RefCellContext {
  readonly row: TableRow;
  readonly column: SpecRefColumn;
  /** Accessible name: the column and the row. */
  readonly label: string;
  readonly invalid: boolean;
  readonly title: string | undefined;
}

/** What the table hands over to draw the cell of an `object` column (the one-line summary, in the Table window). */
export interface ObjectCellContext {
  readonly row: TableRow;
  readonly column: Extract<SpecColumn, { type: 'object' }>;
  /** Accessible name: the column and the row. */
  readonly label: string;
}

/** A column of cells that open a table of the row, drawn after the value columns ("N rows ›"). */
export interface SubTableCell {
  readonly key: string;
  readonly label: string;
  readonly count: (row: TableRow) => number;
  readonly open: (row: TableRow) => void;
}

export interface TableGridProps {
  /** The table the grid shows: a `table` field, or a nested `table` column (a level below the first). */
  readonly field: TableFieldDef;
  /**
   * Key of the top-level `table` field whose tree holds the rows: `field.key` unless the grid shows a nested table.
   * The cells' focus keys, the review marks and the row references use it.
   */
  readonly rootKey?: string;
  /** The row and column that hold this table when it is nested; absent on the field's own table. */
  readonly parent?: RowParent;
  readonly rows: readonly TableRow[];
  readonly readOnly: boolean;
  /**
   * Where the column widths are saved (type and sub-table path); the field and the column come
   * from the grid. Without it the widths hold only while the grid is open.
   */
  readonly widthKey?: TableWidthScope | undefined;
  /** Width of a text in the grid's font, for the fit (default: an offscreen 2D context). */
  readonly measure?: TextMeasure;
  /** The text a cell shows, for the fit (a `ref` column's label); `undefined` = the default. */
  readonly cellText?: (row: TableRow, column: SpecColumn) => string | undefined;
  /** Cells that open a sub-table, after the value columns. */
  readonly subTables?: readonly SubTableCell[];
  readonly onSetCell: (rowId: string, column: string, value: JsonValue) => ActionResult;
  readonly onMoveRow: (rowId: string, toIndex: number) => unknown;
  readonly onRemoveRow: (rowId: string) => unknown;
  /** How many references break when the row is removed (> 0 asks for confirmation). */
  readonly brokenByRemoving?: (row: TableRow) => number;
  /** Reason for a cell's pending item (the cell becomes invalid). */
  readonly cellIssue?: (row: TableRow, column: string) => string | undefined;
  /** Note below the row (received references). */
  readonly rowNote?: (row: TableRow) => ComponentChildren;
  /** Annotation of the Details: connects the review extension point (absent outside them). */
  readonly annotationId?: string;
  /**
   * Draws the cell of a `ref` column (needs the project, which the editor does not have). Without it
   * (the creation form), the cell shows the unavailable selector.
   */
  readonly renderRefCell?: (cell: RefCellContext) => ComponentChildren;
  /**
   * Draws the cell of an `object` column: its one-line summary, read-only (decision 28 of #4557); the row's side pane
   * edits it. Without it (the creation form) the cell is empty.
   */
  readonly renderObjectCell?: (cell: ObjectCellContext) => ComponentChildren;
  /**
   * `linkedRef` of a `string` column (needs the project): returns the targets and the joint
   * write of the cell. Without it (the creation form), only the fixed suggestions apply.
   */
  readonly linkedCell?: (
    row: TableRow,
    column: SpecSimpleColumn,
  ) => SimpleEditorProps['linked'];
  /**
   * Extra items in the row's ⋯ menu (Copy reference, Cite, Comment), only in the Details. With
   * them the menu also opens in read-only mode (move and remove stay disabled).
   */
  readonly rowMenuItems?: (row: TableRow) => readonly ActionMenuItem[];
  /** The library's icon set, for the cells of an `icon` column. */
  readonly iconSet?: SimpleEditorProps['iconSet'];
  /** The project's icon packs, for the cells of an `icon` column. */
  readonly iconPacks?: SimpleEditorProps['iconPacks'];
  /** The grid element, for the owner's focus requests (the new row's first cell). */
  readonly gridRef?: RefObject<HTMLDivElement | null>;
  /** Where focus goes when the confirmation closes and no row is left (the "+ Row" button). */
  readonly emptyFocus?: RefObject<HTMLElement | null>;
  /**
   * A `customColumns` table (stage #5100, A4): `field` already carries the resolved columns; this adds the column menus,
   * "+ Column", the `boolean` cells and the editable section rows. Absent: the table is drawn as declared.
   */
  readonly columnControls?: ColumnControls;
  /** `true` where the Table window edits the columns and sections (the menus and "+ Column"; the Details only show them). */
  readonly editColumns?: boolean;
}

/** The row's name: its `rowLabel` value, or "Row n". */
function rowNameOf(field: TableFieldDef, row: TableRow, index: number): string {
  const name = field.rowLabel ? row[field.rowLabel] : null;
  if (typeof name === 'number') return String(name);
  return typeof name === 'string' && name !== ''
    ? name
    : t('typed.row', { n: index + 1 });
}

/** The `#` of each row: section rows are not numbered, so the data rows count 1, 2, 3 around them (decision 18). */
function dataNumbers(rows: readonly TableRow[]): readonly number[] {
  let n = 0;
  return rows.map((row) => (isSectionRow(row) ? 0 : ++n));
}

/**
 * The columns drawn as value cells. A sub-table column that has its "N rows ›" cell (`subTables`) is not one; with no
 * such cell (the creation form, the Playground) it stays, as its row count, read-only (decision 26 of #4119).
 */
function valueColumnsOf({ field, subTables }: TableGridProps): readonly SpecColumn[] {
  if (!subTables || subTables.length === 0) return field.columns;
  const own = new Set(subTables.map((s) => s.key));
  return field.columns.filter((c) => !own.has(c.key));
}

/** The columns' widths: a dragged one, the saved ones and, otherwise, the fitted ones. */
function useColumnWidths(props: TableGridProps, grid: RefObject<HTMLDivElement | null>) {
  const { field, rows, widthKey, measure, cellText } = props;
  const [live, setLive] = useState<{ column: string; width: number } | null>(null);
  // Widths set in this grid (a drag, a key or a fit): they hold even without a `widthKey`.
  const [local, setLocal] = useState<Readonly<Record<string, number>>>({});
  const [fitted, setFitted] = useState<Readonly<Record<string, number>>>({});

  const keyOf = (column: string) =>
    widthKey === undefined
      ? null
      : columnWidthKey({ ...widthKey, fieldKey: props.rootKey ?? field.key, column });

  // The injected measure (tests) or the fonts the grid draws the cells and the header in.
  const fitColumn = (column: SpecColumn): number =>
    fitWidth(
      measure ?? canvasMeasure(grid.current, CELL_TEXT),
      {
        label: fieldLabel(column),
        required: column.required === true,
        requiredMark: t('typed.requiredMark'),
        headerExtra: hasColumnMenu(props, column.key) ? HEADER_MENU : 0,
        // A yes/no cell shows only its checkbox: the header alone decides its width.
        cells: isBooleanColumn(props, column) ? [] : columnTexts(rows, column, cellText),
        extra: column.type === 'enum' ? SELECT_ARROW : 0,
      },
      measure ?? canvasMeasure(grid.current, HEADER_TEXT),
    );

  // Measured when the grid shows a table (it mounts, another field or the first row), not on every
  // edit: a column does not jump while typing.
  const fitKey = [
    widthKey?.specId,
    widthKey?.typeId,
    widthKey?.path?.join('.'),
    props.rootKey ?? field.key,
    field.key,
    rows.length > 0,
    props.subTables?.map((s) => s.key).join(','),
  ].join('|');
  // The fit runs only when `fitKey` changes: the rest it reads is the render's own.
  useLayoutEffect(() => {
    setFitted(
      Object.fromEntries(valueColumnsOf(props).map((c) => [c.key, fitColumn(c)])),
    );
    setLocal({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const widthOf = (column: string): number => {
    if (live?.column === column) return live.width;
    const own = local[column];
    if (own !== undefined) return own;
    const key = keyOf(column);
    const saved = key === null ? null : columnWidth(key);
    return saved ?? fitted[column] ?? COLUMN_MIN;
  };

  const commit = (column: string, width: number) => {
    const next = clampColumnWidth(width);
    const key = keyOf(column);
    if (key !== null) setColumnWidth(key, next);
    setLocal((current) => ({ ...current, [column]: next }));
    setLive(null);
  };
  const fit = (column: SpecColumn) => commit(column.key, fitColumn(column));

  return {
    widthOf,
    resize: (column: string, width: number) => setLive({ column, width }),
    commit,
    fit,
  };
}

/** What the rows and the dialog share: the extension, the drag, the menu buttons and the actions. */
interface GridContext {
  readonly props: TableGridProps;
  readonly ext: DetailsExtension | null;
  readonly extra: TableRowsExtra | null;
  readonly drag: ReturnType<typeof useRowDrag>;
  readonly menuButtons: { readonly current: Map<string, HTMLButtonElement> };
  readonly move: (from: number, to: number, focus: boolean) => void;
  readonly remove: (row: TableRow) => void;
}

export function TableGrid(props: TableGridProps) {
  const { field, rows, gridRef, emptyFocus, onRemoveRow, brokenByRemoving } = props;
  const inherited = useDetailsExtension();
  const ext = props.annotationId !== undefined ? inherited : null;
  const ownRef = useRef<HTMLDivElement>(null);
  const grid = gridRef ?? ownRef;
  const extra =
    ext && props.annotationId !== undefined
      ? ext.tableRows(props.annotationId, props.rootKey ?? field.key, props.parent)
      : null;
  // The rows of the last render and the actions buttons: the focus return of "References
  // will break" is read on close, already with the new table.
  const rowsNow = useRef(rows);
  rowsNow.current = rows;
  const menuButtons = useRef(new Map<string, HTMLButtonElement>());
  const requestFocus = useFocusRequest();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const widths = useColumnWidths(props, grid);
  const numbers = dataNumbers(rows);

  /**
   * Focus on closing "References will break" (the row menu closes before the dialog
   * opens): the row's actions button; if the row left, that of the row that took its place (or of the
   * previous one, for the last); with no rows, the table's "+ Row" (stage 7, finding A1).
   */
  const focusAfterConfirm = (row: TableRow, index: number) => () => {
    const current = rowsNow.current;
    const target =
      current.find((r) => r._id === row._id) ??
      current[Math.max(0, Math.min(index, current.length - 1))];
    return (target && menuButtons.current.get(target._id)) ?? emptyFocus?.current ?? null;
  };

  const move = (from: number, to: number, focus: boolean) => {
    const row = rows[from];
    if (!row || from === to) return;
    props.onMoveRow(row._id, to);
    if (focus) requestFocus(() => gripAt(grid.current, to));
  };
  const drag = useRowDrag(grid, (from, to) => move(from, to, false));
  const remove = (row: TableRow) => {
    const count = brokenByRemoving?.(row) ?? 0;
    if (count > 0) setConfirm({ row, index: rows.indexOf(row), count });
    else onRemoveRow(row._id);
  };
  const ctx: GridContext = { props, ext, extra, drag, menuButtons, move, remove };

  return (
    <>
      {rows.length === 0 && !props.columnControls ? (
        <p class="muted">{t('typed.noRows')}</p>
      ) : (
        <div
          class="grid data-grid"
          role="table"
          aria-label={fieldLabel(field)}
          style={{ gridTemplateColumns: templateOf(props, widths.widthOf) }}
          ref={grid}
        >
          <GridHead ctx={ctx} widths={widths} />
          {listedRows(rows, extra).map((item) =>
            item.removed ? (
              <RemovedRow key={`removed:${item.row._id}`} ctx={ctx} row={item.row} />
            ) : (
              <GridRow
                key={item.row._id}
                ctx={ctx}
                row={item.row}
                index={item.index}
                number={numbers[item.index] ?? item.index + 1}
              />
            ),
          )}
        </div>
      )}
      {confirm && (
        <ConfirmRemove
          rows={rows}
          field={field}
          confirm={confirm}
          returnFocus={focusAfterConfirm}
          onClose={() => setConfirm(null)}
          onRemove={onRemoveRow}
        />
      )}
    </>
  );
}

/** The grid-template-columns: fixed handle, # and actions; the value columns in px. */
function templateOf(props: TableGridProps, widthOf: (column: string) => number): string {
  return [
    'var(--size-target-min)',
    'var(--size-target-min)',
    ...valueColumnsOf(props).map((c) => `${widthOf(c.key)}px`),
    ...(props.subTables ?? []).map(() => 'max-content'),
    'var(--control-height)',
    // Room left over: the rows keep their hover and selection backgrounds to the grid's edge.
    'minmax(0, 1fr)',
  ].join(' ');
}

interface Confirm {
  readonly row: TableRow;
  readonly index: number;
  readonly count: number;
}

function GridHead({
  ctx,
  widths,
}: {
  readonly ctx: GridContext;
  readonly widths: ReturnType<typeof useColumnWidths>;
}) {
  const { subTables } = ctx.props;
  return (
    <div class="grid-row grid-head" role="row">
      <span role="columnheader" aria-hidden="true" />
      <span class="grid-cell grid-cell-num" role="columnheader">
        {t('typed.rowNumber')}
      </span>
      {valueColumnsOf(ctx.props).map((c) => (
        <span
          key={c.key}
          class="grid-cell grid-head-cell"
          role="columnheader"
          aria-label={`${fieldLabel(c)}${c.required ? t('typed.requiredMark') : ''}`}
          title={fieldLabel(c)}
        >
          <span class="grid-head-label">
            {fieldLabel(c)}
            {c.required ? t('typed.requiredMark') : ''}
          </span>
          <HeadMenu ctx={ctx} columnId={c.key} />
          <ColumnResizer
            name={fieldLabel(c)}
            width={widths.widthOf(c.key)}
            onResize={(w) => widths.resize(c.key, w)}
            onCommit={(w) => widths.commit(c.key, w)}
            onFit={() => widths.fit(c)}
          />
        </span>
      ))}
      {subTables?.map((s) => (
        <span
          key={s.key}
          class="grid-cell grid-head-cell"
          role="columnheader"
          title={s.label}
        >
          <span class="grid-head-label">{s.label}</span>
        </span>
      ))}
      {ctx.ext ? (
        <span role="columnheader" class="visually-hidden">
          {ctx.ext.markColumn}
        </span>
      ) : (
        <span role="columnheader" aria-hidden="true" />
      )}
      {ctx.props.columnControls?.locked !== true &&
        ctx.props.editColumns &&
        ctx.props.columnControls && (
          <span class="grid-head-add" role="columnheader">
            <Button
              size="sm"
              class="button-link"
              disabled={ctx.props.readOnly}
              onClick={() => ctx.props.columnControls?.onAdd()}
            >
              {t('typed.addColumn')}
            </Button>
          </span>
        )}
    </div>
  );
}

/** The menu on a custom column's header (the Table window only). */
/** Whether the column's header holds a menu (custom columns, in a grid that edits them). */
function hasColumnMenu(props: TableGridProps, columnId: string): boolean {
  const controls = props.columnControls;
  if (!props.editColumns || !controls || controls.locked) return false;
  return controls.columns.some((c) => c.id === columnId);
}

function HeadMenu({
  ctx,
  columnId,
}: {
  readonly ctx: GridContext;
  readonly columnId: string;
}) {
  const { columnControls, readOnly, rows } = ctx.props;
  const column = columnControls?.columns.find((c) => c.id === columnId);
  if (!hasColumnMenu(ctx.props, columnId) || !columnControls || !column) return null;
  return (
    <ColumnMenu
      column={column}
      controls={columnControls}
      readOnly={readOnly}
      valueCount={rows.filter((r) => !isSectionRow(r) && hasValue(r[columnId])).length}
    />
  );
}

function hasValue(cell: JsonValue | undefined): boolean {
  return cell !== undefined && cell !== null && cell !== '';
}

function rowClass(dragging: boolean, added: boolean, section: boolean): string {
  const base = section ? 'grid-row grid-section' : 'grid-row';
  if (dragging) return `${base} is-dragging`;
  return added ? `${base} is-added` : base;
}

type ListedRow =
  | { readonly removed: false; readonly row: TableRow; readonly index: number }
  | { readonly removed: true; readonly row: TableRow };

/** The shown rows with the removed ones (a review) back in the place they had: right after the row they followed. */
export function listedRows(
  rows: readonly TableRow[],
  extra: TableRowsExtra | null,
): ListedRow[] {
  const result: ListedRow[] = rows.map((row, index) => ({ removed: false, row, index }));
  const placed = new Map<string | null, number>();
  for (const r of extra?.removedRows ?? []) {
    const anchor =
      r.after === null
        ? -1
        : result.findIndex((x) => !x.removed && x.row._id === r.after);
    // Several removed rows after the same row keep their order; an anchor that is gone sends it to the front.
    const at = Math.max(anchor, -1) + 1 + (placed.get(r.after) ?? 0);
    placed.set(r.after, (placed.get(r.after) ?? 0) + 1);
    result.splice(at, 0, { removed: true, row: r.row });
  }
  return result;
}

/** A row that left (stage #5229, RV4, D24): struck through with "Removed", where it was; nothing in it edits. */
function RemovedRow({ ctx, row }: { readonly ctx: GridContext; readonly row: TableRow }) {
  const { field } = ctx.props;
  return (
    <div class="grid-row is-removed" role="row" data-removed-row={row._id}>
      <span class="grid-cell grid-cell-grip" role="cell" />
      <span class="grid-cell grid-cell-num" role="cell">
        <ChangeBadge kind="removed" />
        <del class="grid-row-title">{rowNameOf(field, row, 0)}</del>
      </span>
      {valueColumnsOf(ctx.props).map((column) => (
        <span key={column.key} class="grid-cell grid-cell-value" role="cell">
          <del class="grid-cell-text">{removedCellText(row[column.key])}</del>
        </span>
      ))}
      {ctx.props.subTables?.map((s) => (
        <span key={s.key} class="grid-cell grid-cell-sub" role="cell" />
      ))}
      <span class="grid-cell grid-cell-menu" role="cell" />
    </div>
  );
}

function removedCellText(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function GridRow({
  ctx,
  row,
  index,
  number,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly index: number;
  readonly number: number;
}) {
  const { field, rows, readOnly, rowNote, subTables } = ctx.props;
  const { drag, extra, move } = ctx;
  const name = isSectionRow(row)
    ? String(row._section)
    : rowNameOf(field, row, number - 1);
  const note = rowNote?.(row);
  const added = extra?.added.has(row._id) === true;
  return (
    <div
      class={rowClass(drag.state?.from === index, added, isSectionRow(row))}
      role="row"
      data-drag-row=""
      data-row-id={row._id}
      data-drop={drag.drop(index, rows.length)}
      onKeyDown={(e) => {
        if (readOnly) return;
        const delta = moveKeyDelta(e, isGrip(e.target));
        if (delta === 0) return;
        e.preventDefault();
        const to = index + delta;
        if (to >= 0 && to < rows.length) move(index, to, true);
      }}
    >
      <span class="grid-cell grid-cell-grip" role="cell">
        {!readOnly && <RowGrip ctx={ctx} index={index} name={name} />}
      </span>
      {isSectionRow(row) ? (
        <SectionCells ctx={ctx} row={row} />
      ) : (
        <>
          <RowNumber ctx={ctx} number={number} name={name} added={added} />
          {valueColumnsOf(ctx.props).map((column) => (
            <ValueCell key={column.key} ctx={ctx} row={row} column={column} name={name} />
          ))}
          {subTables?.map((s) => (
            <SubTableButton key={s.key} cell={s} row={row} />
          ))}
        </>
      )}
      <span class="grid-cell grid-cell-menu" role="cell">
        {/* With the extension (review), the actions column is left empty: the marker belongs to the field. */}
        {!ctx.ext && <RowMenu ctx={ctx} row={row} index={index} name={name} />}
      </span>
      {note && <div class="grid-row-note">{note}</div>}
    </div>
  );
}

function RowGrip({
  ctx,
  index,
  name,
}: {
  readonly ctx: GridContext;
  readonly index: number;
  readonly name: string;
}) {
  return (
    /* Exception to Button: row drag handle (docs/DESIGN-SYSTEM.md, "Loose buttons") */
    <button
      type="button"
      class="grid-grip"
      data-grip=""
      aria-label={t('typed.dragRow', { row: name })}
      title={t('annotation.dragHint')}
      {...ctx.drag.handle(index)}
    >
      <Icon name="grip" />
    </button>
  );
}

function RowNumber({
  ctx,
  number,
  name,
  added,
}: {
  readonly ctx: GridContext;
  readonly number: number;
  readonly name: string;
  readonly added: boolean;
}) {
  return (
    <span class="grid-cell grid-cell-num" role="cell">
      {added && (
        <span
          class="grid-row-added"
          role="img"
          aria-label={ctx.extra?.addedLabel}
          title={ctx.extra?.addedLabel}
        >
          <ChangeBadge kind="new" />
        </span>
      )}
      <span class="grid-row-index">{number}</span>
      <strong class="grid-row-title">{name}</strong>
    </span>
  );
}

/** A section row (decision 19): "§" in the `#` cell, then "Section" and its title, which edits inline, over the value columns. */
function SectionCells({
  ctx,
  row,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
}) {
  const { columnControls, editColumns, readOnly, subTables } = ctx.props;
  const span = valueColumnsOf(ctx.props).length + (subTables?.length ?? 0);
  const title = String(row._section);
  return (
    <>
      <span
        class="grid-cell grid-cell-num grid-section-mark"
        role="cell"
        aria-hidden="true"
      >
        {t('typed.sectionMark')}
      </span>
      <span
        class="grid-cell grid-section-title"
        role="cell"
        data-focus={`${ctx.props.rootKey ?? ctx.props.field.key}:${row._id}:_section`}
        style={{ gridColumn: `3 / span ${Math.max(1, span)}` }}
      >
        <span class="grid-section-label">{t('typed.section')}</span>
        {columnControls && editColumns && !readOnly ? (
          <TextField
            size="sm"
            aria-label={t('typed.sectionTitle')}
            value={title}
            onCommit={(text) => columnControls.onSectionTitle(row._id, text).ok}
          />
        ) : (
          <strong class="grid-section-text">{title}</strong>
        )}
      </span>
    </>
  );
}

function SubTableButton({
  cell,
  row,
}: {
  readonly cell: SubTableCell;
  readonly row: TableRow;
}) {
  const count = cell.count(row);
  return (
    <span class="grid-cell grid-cell-sub" role="cell">
      <Button size="sm" class="button-link" onClick={() => cell.open(row)}>
        {count === 1 ? t('typed.rowsOne') : t('typed.rowsMany', { count })}
        <Icon name="chevronRight" />
      </Button>
    </span>
  );
}

function ValueCell({
  ctx,
  row,
  column,
  name,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly column: SpecColumn;
  readonly name: string;
}) {
  const { field, cellIssue } = ctx.props;
  const issue = cellIssue?.(row, column.key);
  const label = `${fieldLabel(column)} (${name})`;
  return (
    <ChangedCell
      previous={ctx.extra?.changedCells?.get(row._id)?.get(column.key)}
      label={label}
      focusKey={`${ctx.props.rootKey ?? field.key}:${row._id}:${column.key}`}
    >
      <span class="grid-cell-label" aria-hidden="true">
        {fieldLabel(column)}
        {column.required ? t('typed.requiredMark') : ''}
      </span>
      <ValueEditor ctx={ctx} row={row} column={column} label={label} issue={issue} />
    </ChangedCell>
  );
}

/**
 * The cell's frame. In a review a changed cell (`previous` is its text before) has the warning background and its
 * previous value opens on a click, struck through (stage #5229, RV4, D24).
 */
function ChangedCell({
  previous,
  label,
  focusKey,
  children,
}: {
  readonly previous: string | undefined;
  readonly label: string;
  readonly focusKey: string;
  readonly children: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const changed = previous !== undefined;
  return (
    <span
      class={
        changed ? 'grid-cell grid-cell-value is-changed' : 'grid-cell grid-cell-value'
      }
      data-cell-value=""
      role="cell"
      data-focus={focusKey}
      onClick={
        changed
          ? (e) => {
              // The panel and any control keep their own clicks.
              const own = e.target instanceof Element ? e.target : null;
              if (!own?.closest('[data-field-change-panel], button, a'))
                setOpen((v) => !v);
            }
          : undefined
      }
    >
      {children}
      {changed && (
        <IconButton
          icon={open ? 'chevronDown' : 'chevronRight'}
          size="sm"
          label={t('review.fieldChange.toggle', { field: label })}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        />
      )}
      {changed && open && (
        <p class="field-change-panel field-change-before" data-field-change-panel="">
          <span class="field-change-label">{t('review.fieldChange.before')}</span>{' '}
          <del>{previous}</del>
        </p>
      )}
    </span>
  );
}

function ValueEditor({
  ctx,
  row,
  column,
  label,
  issue,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly column: SpecColumn;
  readonly label: string;
  readonly issue: string | undefined;
}) {
  const { readOnly, linkedCell, iconSet, iconPacks, onSetCell } = ctx.props;
  if (column.type === 'table') {
    // A nested table column with no "N rows ›" cell (the creation form): its row count, read-only.
    return (
      <span>
        {Array.isArray(row[column.key]) ? (row[column.key] as unknown[]).length : 0}
      </span>
    );
  }
  if (column.type === 'ref')
    return <RefValue ctx={ctx} row={row} column={column} label={label} issue={issue} />;
  if (column.type === 'object')
    return ctx.props.renderObjectCell?.({ row, column, label });
  if (isBooleanColumn(ctx.props, column))
    return <BooleanCell ctx={ctx} row={row} column={column} label={label} />;
  return (
    <SimpleEditor
      field={column}
      value={row[column.key]}
      label={label}
      readOnly={readOnly}
      invalid={issue !== undefined}
      title={issue}
      enumControl="select"
      linked={linkedCell?.(row, column)}
      iconSet={iconSet}
      iconPacks={iconPacks}
      onSet={(next) => onSetCell(row._id, column.key, next)}
    />
  );
}

/** A `boolean` cell of a custom column: a check, true or false (an empty cell is false). */
function BooleanCell({
  ctx,
  row,
  column,
  label,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly column: SpecColumn;
  readonly label: string;
}) {
  return (
    <Choice
      label={label}
      hideLabel
      checked={row[column.key] === true}
      disabled={ctx.props.readOnly}
      onChange={(e) => ctx.props.onSetCell(row._id, column.key, e.currentTarget.checked)}
    />
  );
}

/** A custom column of type `boolean` (it is drawn from a text column). */
function isBooleanColumn(props: TableGridProps, column: SpecColumn): boolean {
  return (
    props.columnControls?.columns.find((c) => c.id === column.key)?.type === 'boolean'
  );
}

function RefValue({
  ctx,
  row,
  column,
  label,
  issue,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly column: SpecRefColumn;
  readonly label: string;
  readonly issue: string | undefined;
}) {
  const { renderRefCell } = ctx.props;
  if (renderRefCell) {
    return (
      <>
        {renderRefCell({
          row,
          column,
          label,
          invalid: issue !== undefined,
          title: issue,
        })}
      </>
    );
  }
  return (
    /* Exception to Button: reference field (select look), disabled (docs/DESIGN-SYSTEM.md, "Loose buttons") */
    <button
      type="button"
      class="ref-control is-empty"
      disabled
      title={t('typedForm.refUnavailable')}
      aria-label={refButtonName(label, { kind: 'empty' })}
    >
      <Icon name="search" />
      <span class="ref-control-text">{t('ref.choosePlaceholder')}</span>
    </button>
  );
}

function RowMenu({
  ctx,
  row,
  index,
  name,
}: {
  readonly ctx: GridContext;
  readonly row: TableRow;
  readonly index: number;
  readonly name: string;
}) {
  const { rows, readOnly, rowMenuItems } = ctx.props;
  const { menuButtons, move, remove } = ctx;
  // The Catalog Playground has no row menu (decision 17 of #5789).
  if (useScratchFlag()) return null;
  return (
    <ActionMenu
      label={t('typed.rowActions', { row: name })}
      triggerRef={(el) => {
        if (el) menuButtons.current.set(row._id, el);
        else menuButtons.current.delete(row._id);
      }}
      disabled={readOnly && rowMenuItems === undefined}
      items={[
        {
          label: t('typed.moveRowUp'),
          disabled: readOnly || index === 0,
          onSelect: () => move(index, index - 1, true),
        },
        {
          label: t('typed.moveRowDown'),
          disabled: readOnly || index === rows.length - 1,
          onSelect: () => move(index, index + 1, true),
        },
        {
          label: t('typed.removeRow'),
          danger: true,
          disabled: readOnly,
          onSelect: () => remove(row),
        },
        ...(rowMenuItems?.(row) ?? []),
      ]}
    />
  );
}

function ConfirmRemove({
  rows,
  field,
  confirm,
  returnFocus,
  onClose,
  onRemove,
}: {
  readonly rows: readonly TableRow[];
  readonly field: TableFieldDef;
  readonly confirm: Confirm;
  readonly returnFocus: (row: TableRow, index: number) => () => HTMLElement | null;
  readonly onClose: () => void;
  readonly onRemove: (rowId: string) => unknown;
}) {
  // The confirmation row, found by `_id` among the current rows (an external reload swaps the
  // object); if it left, the one from when the dialog opened applies.
  const found = rows.findIndex((r) => r._id === confirm.row._id);
  const index = found >= 0 ? found : confirm.index;
  const row = (found >= 0 ? rows[found] : confirm.row) ?? confirm.row;
  return (
    <Dialog
      title={t('ref.deleteTitle')}
      alert
      onCancel={onClose}
      returnFocus={returnFocus(confirm.row, index)}
      actions={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button
            variant="danger"
            onClick={() => {
              onRemove(confirm.row._id);
              onClose();
            }}
          >
            {t('common.delete')}
          </Button>
        </>
      }
    >
      <p>
        {t('ref.deleteRow', { name: rowNameOf(field, row, index), count: confirm.count })}
      </p>
    </Dialog>
  );
}
