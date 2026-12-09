import {
  fieldLabel,
  findTableRow,
  tableRows,
  type JsonValue,
  type SpecColumn,
  type SpecField,
  type TableRow,
} from '../model';
import { columnAtPath, getIn, toPath } from '../model/objectPath';

// Navigation of the Table window over any depth of tables (decision 10 of #4118). Pure: no
// signal, no DOM. A `table` column of a `table` field (`formatVersion` 34, #4119) fills
// `ColumnSchema.table`, and the functions here follow it down to the depth cap.

export interface ColumnSchema {
  readonly key: string;
  readonly label: string;
  /** The sub-table this column holds; absent on a value column. */
  readonly table?: TableSchema;
  /** The inner fields of an `object` column (stage #4557, decision 28), a table inside it included; absent otherwise. */
  readonly fields?: readonly ColumnSchema[];
}

export interface TableSchema {
  readonly key: string;
  readonly label: string;
  /** Key of the column whose value names a row. */
  readonly rowLabel?: string;
  readonly columns: readonly ColumnSchema[];
}

/** One step down: the row of a level and the sub-table column that gives the next level. */
export interface TableStep {
  readonly rowId: string;
  readonly column: string;
}

export interface TableLocation {
  readonly annotationId: string;
  readonly fieldKey: string;
  readonly steps: readonly TableStep[];
  /** Selected row of the last level, or `null` (the earlier levels' rows are in `steps`). */
  readonly rowId: string | null;
}

export type TableView = 'two' | 'columns';

export interface TableLevel {
  readonly schema: TableSchema;
  readonly rows: readonly TableRow[];
  /** The row of this level that opened the next one (or the selected row, on the last level). */
  readonly selectedRowId: string | null;
  /** The sub-table column of `selectedRowId` that gives the next level; `null` on the last level. */
  readonly column: string | null;
}

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

function schemaOfColumn(c: SpecColumn): ColumnSchema {
  return {
    key: c.key,
    label: fieldLabel(c),
    ...(c.type === 'table' ? { table: schemaOfField(c) } : {}),
    ...(c.type === 'object' ? { fields: c.fields.map(schemaOfColumn) } : {}),
  };
}

/**
 * The schema of a `table` field (or of a nested `table` column): its columns, a `table` one with its own schema and an
 * `object` one with its inner fields.
 */
export function schemaOfField(field: TableFieldDef): TableSchema {
  return {
    key: field.key,
    label: fieldLabel(field),
    ...(field.rowLabel !== undefined ? { rowLabel: field.rowLabel } : {}),
    columns: field.columns.map(schemaOfColumn),
  };
}

/**
 * The spec table the location's level `depth` shows (0 is the field itself): the nested `table` column that
 * the first `depth` steps reach. `null` when a step no longer names a `table` column.
 */
export function tableAtDepth(
  field: TableFieldDef,
  steps: readonly TableStep[],
  depth: number,
): TableFieldDef | null {
  let current = field;
  for (const step of steps.slice(0, depth)) {
    // The step's column is a dotted path when an object is in between (`price.tiers`).
    const next = columnAtPath(current.columns, toPath(step.column));
    if (next?.type !== 'table') return null;
    current = next;
  }
  return current;
}

/**
 * The location of the row `rowId` of a field's tree, at any level: the rows above it as steps, the row itself
 * selected. A row that is not in the tree gives the field's level 1 with the row selected (`clampLocation` cuts it).
 */
export function locationOfRow(
  annotationId: string,
  fieldKey: string,
  field: TableFieldDef | null,
  value: JsonValue | undefined,
  rowId: string,
): TableLocation {
  const steps: TableStep[] = [];
  for (let at = findTableRow(value, field, rowId); at?.parent; at = at.parent) {
    if (at.column === null) break;
    steps.unshift({ rowId: at.parent.row._id, column: at.column });
  }
  return { annotationId, fieldKey, steps, rowId };
}

/** The tables of a list of columns, through objects: a table inside an object is keyed by its dotted path. */
function tablesIn(
  columns: readonly ColumnSchema[],
  path: readonly string[],
  labels: readonly string[],
): ColumnSchema[] {
  return columns.flatMap((c) => {
    const here = [...path, c.key];
    const named = [...labels, c.label];
    if (c.table !== undefined)
      return [
        path.length === 0
          ? c
          : { key: here.join('.'), label: named.join(' › '), table: c.table },
      ];
    return c.fields !== undefined ? tablesIn(c.fields, here, named) : [];
  });
}

/**
 * The sub-table columns of a schema, in column order: the `table` columns and the tables inside its `object` columns
 * (keyed by the dotted path from the row, `price.tiers`, labelled `Price › Tiers`).
 */
export function subTableColumns(schema: TableSchema): readonly ColumnSchema[] {
  return tablesIn(schema.columns, [], []);
}

/**
 * The levels the location reaches, from the first table down. It cuts at the first step whose
 * row or sub-table column is missing, so a stale location never reaches past what exists.
 */
export function levelsOf(
  schema: TableSchema,
  rows: readonly TableRow[],
  location: Pick<TableLocation, 'steps' | 'rowId'>,
): TableLevel[] {
  const levels: TableLevel[] = [];
  let current = schema;
  let currentRows = rows;
  for (const step of location.steps) {
    const row = currentRows.find((r) => r._id === step.rowId);
    const next = subTableColumns(current).find((c) => c.key === step.column)?.table;
    if (!row || !next) break;
    levels.push({
      schema: current,
      rows: currentRows,
      selectedRowId: step.rowId,
      column: step.column,
    });
    current = next;
    currentRows = tableRows(getIn(row, toPath(step.column)));
  }
  const reached = levels.length === location.steps.length;
  levels.push({
    schema: current,
    rows: currentRows,
    selectedRowId: reached ? location.rowId : null,
    column: null,
  });
  return levels;
}

/** The levels the view draws: the last two (one if there is one), or all. */
export function visibleLevels(
  levels: readonly TableLevel[],
  view: TableView,
): TableLevel[] {
  return view === 'columns' ? [...levels] : levels.slice(-2);
}

export interface Crumb {
  readonly label: string;
  /** Number of steps to keep when the crumb is chosen (see `goToLevel`). */
  readonly level: number;
  /** The row to leave selected at that level, or `null`. */
  readonly rowId: string | null;
  readonly current: boolean;
}

export interface CrumbTexts {
  /** "Row n" for a row with no `rowLabel` value (`n` from 1). */
  readonly row: (n: number) => string;
}

function rowName(level: TableLevel, rowId: string, texts: CrumbTexts): string {
  const index = level.rows.findIndex((r) => r._id === rowId);
  const key = level.schema.rowLabel;
  const value = key !== undefined ? level.rows[index]?.[key] : undefined;
  return typeof value === 'string' && value !== '' ? value : texts.row(index + 1);
}

/**
 * The path: the field label, then each step's row name and sub-table column label. The last
 * crumb is the current one.
 */
export function crumbsOf(levels: readonly TableLevel[], texts: CrumbTexts): Crumb[] {
  const first = levels[0];
  if (!first) return [];
  const crumbs: Omit<Crumb, 'current'>[] = [
    { label: first.schema.label, level: 0, rowId: null },
  ];
  levels.forEach((level, i) => {
    const next = levels[i + 1];
    if (level.selectedRowId === null || level.column === null || !next) return;
    const label =
      subTableColumns(level.schema).find((c) => c.key === level.column)?.label ??
      level.column;
    crumbs.push({
      label: rowName(level, level.selectedRowId, texts),
      level: i,
      rowId: level.selectedRowId,
    });
    crumbs.push({ label, level: i + 1, rowId: null });
  });
  return crumbs.map((c, i) => ({ ...c, current: i === crumbs.length - 1 }));
}

export interface Tab {
  readonly key: string;
  readonly label: string;
}

/**
 * Tabs of a pane: the sub-table columns of a row's schema, or the `table` fields of an
 * annotation (an array of schemas). Only more than one gives tabs.
 */
export function tabsOf(source: TableSchema | readonly TableSchema[]): Tab[] {
  const items: readonly Tab[] = Array.isArray(source)
    ? (source as readonly TableSchema[]).map((s) => ({ key: s.key, label: s.label }))
    : subTableColumns(source as TableSchema).map((c) => ({ key: c.key, label: c.label }));
  return items.length > 1 ? [...items] : [];
}

/**
 * Selects a row of `levels[level]`. A level with sub-tables opens the child with `lastColumn`
 * (the column last used at that level) when it still exists, else the first; the deeper steps
 * are cut. A level without sub-tables only marks the row.
 */
export function selectRow(
  location: TableLocation,
  levels: readonly TableLevel[],
  level: number,
  rowId: string,
  lastColumn: string | null,
): TableLocation {
  const subs = subTableColumns(
    levels[level]?.schema ?? { key: '', label: '', columns: [] },
  );
  const column = subs.find((c) => c.key === lastColumn) ?? subs[0];
  if (!column) return { ...location, steps: location.steps.slice(0, level), rowId };
  return openSubTable(location, level, rowId, column.key);
}

/** Opens the child of `rowId` at `level` through `column`, cutting the deeper steps. */
export function openSubTable(
  location: TableLocation,
  level: number,
  rowId: string,
  column: string,
): TableLocation {
  return {
    ...location,
    steps: [...location.steps.slice(0, level), { rowId, column }],
    rowId: null,
  };
}

/** Keeps the first `level` steps (the path's crumb); `rowId` is the row left selected there. */
export function goToLevel(
  location: TableLocation,
  level: number,
  rowId: string | null = null,
): TableLocation {
  return { ...location, steps: location.steps.slice(0, level), rowId };
}

/**
 * After a project change (undo, external reload): the steps whose row left are cut, and
 * `rowId` is cleared when its row left or the path was cut.
 */
export function clampLocation(
  location: TableLocation,
  schema: TableSchema,
  rows: readonly TableRow[],
): TableLocation {
  const levels = levelsOf(schema, rows, location);
  const steps = location.steps.slice(0, levels.length - 1);
  const last = levels[levels.length - 1];
  const rowId =
    steps.length === location.steps.length &&
    location.rowId !== null &&
    last?.rows.some((r) => r._id === location.rowId)
      ? location.rowId
      : null;
  if (steps.length === location.steps.length && rowId === location.rowId) return location;
  return { ...location, steps, rowId };
}
