import { isRecord } from './isRecord';
import { setIn } from './objectPath';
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

/** An `object` field or column: the other shape a tree starts from (its tables, through nested objects, hold rows). */
export interface ObjectShape {
  readonly fields: readonly SpecColumn[];
}

/** What a tree of rows starts from: a table, or an object that holds tables (stage #4557, decision 12). */
export type TreeShape = TableShape | ObjectShape;

function isObjectShape(shape: TreeShape | null): shape is ObjectShape {
  return shape !== null && 'fields' in shape;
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
  /**
   * The column of the parent row that holds this row's table, as a dotted path when an object is in between
   * (`price.tiers`); `null` at level 1. For a row of a table inside a top-level object it is the path of the table
   * inside that object (`chips`), with no parent.
   */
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

/** A table that a row (or an object) holds: where it is, its shape and its stored list. */
export interface NestedTable {
  /** The dotted path from the holder to the table (`options`, or `price.tiers` through an object). */
  readonly column: string;
  /** The same path as a list of keys. */
  readonly path: readonly string[];
  readonly table: TableShape | null;
  readonly value: JsonValue;
}

/** The tables of `holder` that the declared `columns` name, directly or through objects. */
function declaredTables(
  columns: readonly SpecColumn[],
  holder: Readonly<Record<string, JsonValue>>,
  path: readonly string[],
  found: NestedTable[],
): void {
  for (const column of columns) {
    const value = holder[column.key];
    const here = [...path, column.key];
    if (column.type === 'table' && Array.isArray(value)) {
      found.push({ column: here.join('.'), path: here, table: column, value });
    } else if (column.type === 'object' && isRecord(value)) {
      declaredTables(column.fields, value, here, found);
    }
  }
}

/** The lists of `holder` when the type is unknown: any list, and the lists inside the objects (cells with no `_id`). */
function shapelessTables(
  holder: Readonly<Record<string, JsonValue>>,
  path: readonly string[],
  found: NestedTable[],
): void {
  for (const [key, value] of Object.entries(holder)) {
    if (key === '_id') continue;
    const here = [...path, key];
    if (Array.isArray(value))
      found.push({ column: here.join('.'), path: here, table: null, value });
    else if (isRecord(value)) shapelessTables(value, here, found);
  }
}

/**
 * The nested tables of a row, or of an object value: the `table` columns (or inner fields) of its shape, also the ones
 * inside object columns (stage #4557); with the shape unknown, any list cell and the lists inside the object cells.
 */
export function nestedTablesOf(
  holder: Readonly<Record<string, JsonValue>>,
  shape: TreeShape | null,
): NestedTable[] {
  const found: NestedTable[] = [];
  if (shape === null) shapelessTables(holder, [], found);
  else
    declaredTables(
      isObjectShape(shape) ? shape.fields : shape.columns,
      holder,
      [],
      found,
    );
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
 * Walks the tree of a field's rows (the `value` of the field, `shape` its shape or `null` when the type is unknown),
 * a row before its sub-rows, in document order. The field is a table, or an object that holds tables (stage #4557):
 * the tables inside it are level 1. Stops when `visit` returns `true`.
 */
export function visitTableTree(
  value: JsonValue | undefined,
  shape: TreeShape | null,
  visit: (r: TreeRow) => boolean | void,
): void {
  if (Array.isArray(value)) {
    if (!isObjectShape(shape)) visitRows(value, shape, null, null, visit);
    return;
  }
  if (!isRecord(value) || (shape !== null && !isObjectShape(shape))) return;
  for (const nested of nestedTablesOf(value, shape)) {
    if (visitRows(nested.value, nested.table, null, nested.column, visit)) return;
  }
}

/** Every row of the field's tree, in document order (a row before its sub-rows). */
export function walkTableTree(
  value: JsonValue | undefined,
  shape: TreeShape | null,
): TreeRow[] {
  const rows: TreeRow[] = [];
  visitTableTree(value, shape, (r) => {
    rows.push(r);
  });
  return rows;
}

/** The row with the `_id`, at any level of the field's tree; `null` when there is none. */
export function findTableRow(
  value: JsonValue | undefined,
  shape: TreeShape | null,
  rowId: string,
): TreeRow | null {
  let found: TreeRow | null = null;
  visitTableTree(value, shape, (r) => {
    if (r.row._id !== rowId) return false;
    found = r;
    return true;
  });
  return found;
}

/** The holder (a row, or an object) with the list that holds the row replaced, searched in its tables; `null` if absent. */
function replaceInHolder(
  holder: Readonly<Record<string, JsonValue>>,
  shape: TreeShape | null,
  rowId: string,
  edit: (siblings: readonly JsonValue[], at: number) => readonly JsonValue[],
): JsonValue | null {
  for (const nested of nestedTablesOf(holder, shape)) {
    const inner = replaceInList(nested.value, nested.table, rowId, edit);
    if (inner !== null) return setIn(holder, nested.path, inner);
  }
  return null;
}

function replaceInList(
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
    const next = replaceInHolder(item, table, rowId, edit);
    if (next === null) continue;
    const copy: JsonValue[] = [...value];
    copy[i] = next;
    return copy;
  }
  return null;
}

/**
 * The tree with the list that holds the row `rowId` replaced by `edit(siblings, at)` (`at` is the row's position in
 * its list, raw: invalid items count). Nothing else changes and the given lists are not written. `null` when the
 * row is not in the tree. For a table the result is its list; for an object that holds tables, the object.
 */
export function replaceSiblings(
  value: JsonValue | undefined,
  shape: TreeShape | null,
  rowId: string,
  edit: (siblings: readonly JsonValue[], at: number) => readonly JsonValue[],
): JsonValue | null {
  if (Array.isArray(value)) {
    return isObjectShape(shape) ? null : replaceInList(value, shape, rowId, edit);
  }
  if (!isRecord(value) || (shape !== null && !isObjectShape(shape))) return null;
  return replaceInHolder(value, shape, rowId, edit);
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
