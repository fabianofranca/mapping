import { isRecord } from './isRecord';
import type { SpecColumn } from './spec';
import type { JsonValue, TableRow } from './types';

// The tree of a `table` field's rows (stage #4119, decision 14): a row's cell in a nested `table` column is a list of
// rows too, so a field holds a tree. One walk serves the row operations, the invariants, the pending items, the
// displays and the references; `_id` is unique in the whole tree of the field.

/** A table of the specialization: a `table` field or a nested `table` column (what a row's cells are checked against). */
export interface TableShape {
  readonly columns: readonly SpecColumn[];
  readonly rowLabel?: string;
  readonly tags?: readonly string[];
}

/** A row of the tree, with its place in it. */
export interface TreeRow {
  readonly row: TableRow;
  /** Position among the valid rows of its own table (from 0). */
  readonly index: number;
  /** 1 for a row of the field's own table, 2 for a row of a nested table of that row, and so on. */
  readonly depth: number;
  /** The row that holds this row's table; `null` at level 1. */
  readonly parent: TreeRow | null;
  /** The column of the parent row that holds this row's table; `null` at level 1. */
  readonly column: string | null;
  /** The table the row belongs to; `null` when the type (or the column) is unknown. */
  readonly table: TableShape | null;
}

/** The valid rows (objects with a text `_id`) of a list, with the invalid items left out. */
function validRows(value: JsonValue | undefined): TableRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is TableRow => isRecord(row) && typeof row._id === 'string',
  );
}

/** The nested tables of a row: its `table` columns when the table is known, any list cell when it is not. */
export function nestedTablesOf(
  row: Readonly<Record<string, JsonValue>>,
  table: TableShape | null,
): {
  readonly column: string;
  readonly table: TableShape | null;
  readonly value: JsonValue;
}[] {
  if (table === null) {
    return Object.entries(row)
      .filter(([key, value]) => key !== '_id' && Array.isArray(value))
      .map(([column, value]) => ({ column, table: null, value }));
  }
  const found: { column: string; table: TableShape; value: JsonValue }[] = [];
  for (const column of table.columns) {
    const value = row[column.key];
    if (column.type === 'table' && Array.isArray(value)) {
      found.push({ column: column.key, table: column, value });
    }
  }
  return found;
}

function visitRows(
  value: JsonValue | undefined,
  table: TableShape | null,
  parent: TreeRow | null,
  column: string | null,
  visit: (r: TreeRow) => boolean | void,
): boolean {
  const depth = parent === null ? 1 : parent.depth + 1;
  const rows = validRows(value);
  for (const [index, row] of rows.entries()) {
    const entry: TreeRow = { row, index, depth, parent, column, table };
    if (visit(entry) === true) return true;
    for (const nested of nestedTablesOf(row, table)) {
      if (visitRows(nested.value, nested.table, entry, nested.column, visit)) return true;
    }
  }
  return false;
}

/**
 * Walks the tree of a field's rows (the `value` of the field, `table` its shape or `null` when the type is unknown),
 * a row before its sub-rows, in document order. Stops when `visit` returns `true`.
 */
export function visitTableTree(
  value: JsonValue | undefined,
  table: TableShape | null,
  visit: (r: TreeRow) => boolean | void,
): void {
  visitRows(value, table, null, null, visit);
}

/** Every row of the field's tree, in document order (a row before its sub-rows). */
export function walkTableTree(
  value: JsonValue | undefined,
  table: TableShape | null,
): TreeRow[] {
  const rows: TreeRow[] = [];
  visitTableTree(value, table, (r) => {
    rows.push(r);
  });
  return rows;
}

/** The row with the `_id`, at any level of the field's tree; `null` when there is none. */
export function findTableRow(
  value: JsonValue | undefined,
  table: TableShape | null,
  rowId: string,
): TreeRow | null {
  let found: TreeRow | null = null;
  visitTableTree(value, table, (r) => {
    if (r.row._id !== rowId) return false;
    found = r;
    return true;
  });
  return found;
}

/**
 * The tree with the list that holds the row `rowId` replaced by `edit(siblings, at)` (`at` is the row's position in
 * its list, raw: invalid items count). Nothing else changes and the given lists are not written. `null` when the
 * row is not in the tree.
 */
export function replaceSiblings(
  value: JsonValue | undefined,
  table: TableShape | null,
  rowId: string,
  edit: (siblings: readonly JsonValue[], at: number) => readonly JsonValue[],
): JsonValue[] | null {
  if (!Array.isArray(value)) return null;
  const at = value.findIndex((r) => isRecord(r) && r._id === rowId);
  if (at >= 0) return [...edit(value, at)];
  for (const [i, item] of value.entries()) {
    if (!isRecord(item)) continue;
    for (const nested of nestedTablesOf(item, table)) {
      const inner = replaceSiblings(nested.value, nested.table, rowId, edit);
      if (inner === null) continue;
      const next: JsonValue[] = [...value];
      next[i] = { ...item, [nested.column]: inner };
      return next;
    }
  }
  return null;
}

/** Text of the `rowLabel` column; without it, the row's position (1, 2…), as in `refLabel`. */
function rowText(value: JsonValue | undefined, index: number): string {
  if (typeof value === 'string' && value !== '') return value;
  if (typeof value === 'number') return String(value);
  return `#${index + 1}`;
}

/** A row's text with the rows above it: `<outer row> › <row>`, each by the `rowLabel` of its own table. */
export function rowPathText(row: TreeRow): string {
  const parts: string[] = [];
  for (let at: TreeRow | null = row; at !== null; at = at.parent) {
    const column = at.table?.rowLabel;
    parts.unshift(rowText(column ? at.row[column] : undefined, at.index));
  }
  return parts.join(' › ');
}

/** A row above a nested row: its position in its own table and the column that holds the next table. */
export interface RowStep {
  readonly rowIndex: number;
  readonly column: string;
}

/** The rows above a row, outermost first (empty for a row of the field's own table). */
export function parentSteps(row: TreeRow): RowStep[] {
  const steps: RowStep[] = [];
  for (let at = row; at.parent !== null && at.column !== null; at = at.parent) {
    steps.unshift({ rowIndex: at.parent.index, column: at.column });
  }
  return steps;
}
