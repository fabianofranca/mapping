import { fail } from './errors';
import { fold } from './fold';
import { isRecord } from './isRecord';
import { annotationOf, projectIndex } from './projectIndex';
import type { SpecColumn, SpecField, SpecTableColumn } from './spec';
import { fieldOf, findSpecType } from './specLookup';
import {
  TABLE_COLUMN_TYPES,
  type Annotation,
  type JsonValue,
  type Project,
  type Style,
  type TableColumn,
  type TableColumnType,
  type TableColumns,
  type TableRow,
} from './types';

// Custom columns and section rows of a `table` field (schema 32, stage #5100, decisions 12 to 18). A `customColumns`
// table's columns are the user's: an annotation or a style stores them (`columns`), and the declared ones are only
// the initial list. Every function is pure and immutable and returns a new project, so one call is one undo entry.

/** The key of a section row's title; a section row is `{ _id, _section }` and has no cells. */
export const SECTION_KEY = '_section';

/** Where a table's columns come from: the annotation's own list, its style's, or the specialization's. */
export type ColumnsFrom = 'annotation' | 'style' | 'spec';

/** One resolved column of a table. `fixed` columns can be moved but never renamed, retyped or removed. */
export interface ResolvedColumn extends TableColumn {
  readonly fixed: boolean;
  readonly required: boolean;
}

/** The columns of a table field of an annotation, in order, and where they come from. */
export interface ResolvedColumns {
  readonly columns: readonly ResolvedColumn[];
  readonly from: ColumnsFrom;
}

/** Who owns the list being changed: an annotation (its own `columns`) or a style (`Style.columns`). */
export type ColumnHolder =
  | { readonly annotationId: string; readonly styleId?: undefined }
  | { readonly styleId: string; readonly annotationId?: undefined };

/** What the operations need from outside the model: the id of a new column. */
export interface ColumnOptions {
  readonly newId?: () => string;
  /** The word before the number in a new column's name ("Column" in "Column 3"); the caller passes the translated one. */
  readonly nameBase?: string;
}

/** A section row of the list (a `{ _id, _section }` object). */
export function isSectionRow(row: JsonValue | undefined): row is TableRow {
  return isRecord(row) && typeof row[SECTION_KEY] === 'string';
}

/** The rows of a value that are data rows (not sections) and the section rows, counted apart. */
export function countRows(value: JsonValue | undefined): {
  readonly rows: number;
  readonly sections: number;
} {
  let rows = 0;
  let sections = 0;
  if (Array.isArray(value)) {
    for (const row of value) {
      if (isSectionRow(row)) sections++;
      else if (isRecord(row)) rows++;
    }
  }
  return { rows, sections };
}

/** The table field `key` of the annotation's type when it is a `customColumns` table; `null` otherwise. */
function customTableOf(p: Project, type: Annotation['type'], key: string) {
  const resolved = type === null ? null : findSpecType(p, type);
  const field = resolved === null ? null : fieldOf(resolved.type, key);
  return field !== null && field.type === 'table' && field.customColumns === true
    ? field
    : null;
}

function declaredOf(table: SpecTableColumn): ResolvedColumn[] {
  return table.columns.map((c: SpecColumn) => ({
    id: c.key,
    name: c.label ?? c.key,
    type: c.type === 'number' ? 'number' : 'string',
    fixed: c.fixed === true,
    required: c.required === true,
  }));
}

function fieldTable(
  p: Project,
  type: Annotation['type'],
  key: string,
): SpecTableColumn | null {
  const resolved = type === null ? null : findSpecType(p, type);
  const field: SpecField | null = resolved === null ? null : fieldOf(resolved.type, key);
  return field !== null && field.type === 'table' ? field : null;
}

/** A stored list read with the `fixed` and `required` flags of the declared column that has the same id. */
function resolvedFrom(
  list: readonly TableColumn[],
  declared: readonly ResolvedColumn[],
): ResolvedColumn[] {
  return list.map((c) => {
    const base = declared.find((d) => d.id === c.id);
    return { ...c, fixed: base?.fixed ?? false, required: base?.required ?? false };
  });
}

const memo = new WeakMap<Project, Map<string, ResolvedColumns>>();

/**
 * The columns of the table field `fieldKey` of `annotation` (decision 16): its own `columns`, if it has them; else its
 * style's, when it has a style; else the declared columns. Memoized per project version and annotation. A field that is
 * not a table resolves to no columns from the spec.
 */
export function tableColumnsOf(
  p: Project,
  annotation: Annotation,
  fieldKey: string,
): ResolvedColumns {
  let byKey = memo.get(p);
  if (byKey === undefined) memo.set(p, (byKey = new Map()));
  const cacheKey = `${annotation.id}\u0000${fieldKey}`;
  const hit = byKey.get(cacheKey);
  if (hit !== undefined && sameInputs(hit, annotation)) return hit;
  const result = resolveColumns(p, annotation, fieldKey);
  byKey.set(cacheKey, result);
  return result;
}

/** The memo is keyed by the project object, so a different annotation object with the same id is not a hit. */
const inputs = new WeakMap<ResolvedColumns, Annotation>();
function sameInputs(hit: ResolvedColumns, annotation: Annotation): boolean {
  return inputs.get(hit) === annotation;
}

function resolveColumns(
  p: Project,
  annotation: Annotation,
  fieldKey: string,
): ResolvedColumns {
  const table = fieldTable(p, annotation.type, fieldKey);
  const declared = table === null ? [] : declaredOf(table);
  const own = annotation.columns?.[fieldKey];
  const style =
    annotation.style === undefined
      ? undefined
      : projectIndex(p).styles.get(annotation.style)?.columns?.[fieldKey];
  let result: ResolvedColumns;
  if (own !== undefined && own.length > 0) {
    result = { columns: resolvedFrom(own, declared), from: 'annotation' };
  } else if (style !== undefined && style.length > 0) {
    result = { columns: resolvedFrom(style, declared), from: 'style' };
  } else {
    result = { columns: declared, from: 'spec' };
  }
  inputs.set(result, annotation);
  return result;
}

// ---------------------------------------------------------------------------------------
// Cell conversion (decision 17)

const TRUE_WORDS = new Set(['true', 'yes', 'sim', '1']);
const FALSE_WORDS = new Set(['false', 'no', 'nao', '0']);

/** The text read as a number, with `.` or `,` as the decimal separator; `undefined` when it is not one. */
function numberOf(text: string): number | undefined {
  const t = text.trim().replace(',', '.');
  if (t === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** The cell as text: a string stays, a number or a boolean gets its text form; anything else does not convert. */
function textOf(value: JsonValue): string | undefined {
  if (typeof value === 'string') return value;
  return typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : undefined;
}

/** The cell as a boolean: `true`/`yes`/`1` and `false`/`no`/`0` (plus the Portuguese yes/no words stored projects use), without case or accent. */
function booleanOf(value: JsonValue): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number')
    return value === 1 || value === 0 ? value === 1 : undefined;
  if (typeof value !== 'string') return undefined;
  const word = fold(value.trim());
  if (TRUE_WORDS.has(word)) return true;
  return FALSE_WORDS.has(word) ? false : undefined;
}

/** The value of a cell read as `type`, or `undefined` when it does not convert (the cell keeps its value). */
export function convertCell(
  value: JsonValue,
  type: TableColumnType,
): JsonValue | undefined {
  if (type === 'string') return textOf(value);
  if (type === 'boolean') return booleanOf(value);
  if (typeof value === 'number') return value;
  return typeof value === 'string' ? numberOf(value) : undefined;
}

/** `true` when `value` is a valid cell of a column of `type` (an empty cell is absent, so it is always valid). */
export function cellFits(value: JsonValue | undefined, type: TableColumnType): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (type === 'string') return typeof value === 'string';
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === 'boolean';
}

// ---------------------------------------------------------------------------------------
// Rewriting the rows of a field of the holder

function mapRows(
  value: JsonValue | undefined,
  change: (row: TableRow) => TableRow,
): JsonValue | undefined {
  if (!Array.isArray(value)) return value;
  return value.map((row) =>
    isRecord(row) && typeof row._id === 'string' && !isSectionRow(row)
      ? change(row as TableRow)
      : row,
  );
}

function withoutCell(row: TableRow, id: string): TableRow {
  if (!(id in row)) return row;
  const { [id]: _cell, ...rest } = row;
  void _cell;
  return rest as TableRow;
}

function retypedRow(row: TableRow, id: string, type: TableColumnType): TableRow {
  const cell = row[id];
  if (cell === undefined || cell === null || cell === '') return row;
  const converted = convertCell(cell, type);
  return converted === undefined || converted === cell
    ? row
    : { ...row, [id]: converted };
}

// ---------------------------------------------------------------------------------------
// The operations

interface Target {
  readonly annotation?: Annotation;
  readonly style?: Style;
  readonly values: { readonly [key: string]: JsonValue };
  readonly columns: readonly ResolvedColumn[];
}

/** The holder's owner (annotation or style), its stored values and the columns the table resolves to now. */
function targetOf(p: Project, holder: ColumnHolder, fieldKey: string): Target {
  if (holder.styleId !== undefined) {
    const style =
      projectIndex(p).styles.get(holder.styleId) ?? fail('unknown-style', holder.styleId);
    if (customTableOf(p, style.type, fieldKey) === null) {
      fail('not-custom-columns', fieldKey);
    }
    const table = fieldTable(p, style.type, fieldKey);
    const declared = table === null ? [] : declaredOf(table);
    const own = style.columns?.[fieldKey];
    return {
      style,
      values: style.values,
      columns: own === undefined ? declared : resolvedFrom(own, declared),
    };
  }
  const annotation =
    annotationOf(p, holder.annotationId) ?? fail('not-found', holder.annotationId);
  if (customTableOf(p, annotation.type, fieldKey) === null) {
    fail('not-custom-columns', fieldKey);
  }
  return {
    annotation,
    values: annotation.values ?? {},
    columns: tableColumnsOf(p, annotation, fieldKey).columns,
  };
}

function withColumnsOf(
  columns: TableColumns | undefined,
  fieldKey: string,
  list: readonly TableColumn[] | null,
): TableColumns | undefined {
  const { [fieldKey]: _old, ...rest } = columns ?? {};
  void _old;
  const next = list === null || list.length === 0 ? rest : { ...rest, [fieldKey]: list };
  return Object.keys(next).length === 0 ? undefined : next;
}

function pure(c: ResolvedColumn): TableColumn {
  return { id: c.id, name: c.name, type: c.type };
}

/** A project with the holder's list and rows of `fieldKey` replaced; neither an empty object nor an empty list is kept. */
function writeColumns(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  list: readonly TableColumn[] | null,
  rows: (value: JsonValue | undefined) => JsonValue | undefined,
): Project {
  const target = targetOf(p, holder, fieldKey);
  const stored = rows(target.values[fieldKey]);
  const values =
    stored === target.values[fieldKey] || stored === undefined
      ? target.values
      : { ...target.values, [fieldKey]: stored };
  if (target.style !== undefined) {
    const { columns: _c, ...base } = target.style;
    void _c;
    const columns = withColumnsOf(target.style.columns, fieldKey, list);
    const next: Style =
      columns === undefined ? { ...base, values } : { ...base, values, columns };
    return {
      ...p,
      styles: (p.styles ?? []).map((s) => (s.id === next.id ? next : s)),
    };
  }
  const a = target.annotation as Annotation;
  const { columns: _c, ...base } = a;
  void _c;
  const columns = withColumnsOf(a.columns, fieldKey, list);
  const next: Annotation = {
    ...base,
    values: a.values === null ? null : values,
    ...(columns === undefined ? {} : { columns }),
  };
  return { ...p, annotations: p.annotations.map((x) => (x.id === a.id ? next : x)) };
}

const columnOf = (target: Target, id: string): ResolvedColumn =>
  target.columns.find((c) => c.id === id) ?? fail('unknown-column', id);

/** The name trimmed; fails when empty (`column-name-empty`) or used by another column (`column-name-taken`). */
function checkedName(columns: readonly TableColumn[], name: string, selfId?: string) {
  const text = name.trim();
  if (text === '') fail('column-name-empty', name);
  const key = fold(text);
  if (columns.some((c) => c.id !== selfId && fold(c.name) === key)) {
    fail('column-name-taken', text);
  }
  return text;
}

/** An id for a new column: `c` plus a short id, unique in the list and never `_id` or `_section`. */
function newColumnId(columns: readonly TableColumn[], newId: () => string): string {
  for (let i = 0; i < 100; i++) {
    const id = `c${newId()
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 8)}`;
    if (id.length > 1 && !columns.some((c) => c.id === id)) return id;
  }
  return fail('invalid-arguments', 'no free column id');
}

/** The name "<base> N" (the next number not used in the list, without case); the model has no `t()`, the caller gives `base`. */
function nextColumnName(columns: readonly TableColumn[], base: string): string {
  const used = new Set(columns.map((c) => fold(c.name)));
  for (let n = columns.length + 1; ; n++) {
    if (!used.has(fold(`${base} ${n}`))) return `${base} ${n}`;
  }
}

/** Add (decision 17): a column "<nameBase> N" ("Column N" by default), type `string`, at the end. The list is written whole on the first change. */
export function addColumn(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  options: ColumnOptions = {},
): Project {
  const target = targetOf(p, holder, fieldKey);
  const list = target.columns.map(pure);
  const added: TableColumn = {
    id: newColumnId(list, options.newId ?? (() => crypto.randomUUID())),
    name: nextColumnName(list, options.nameBase ?? 'Column'),
    type: 'string',
  };
  return writeColumns(p, holder, fieldKey, [...list, added], (v) => v);
}

/** Rename (decision 17): keeps the id and the values; a `fixed` column refuses (`fixed-column`). */
export function renameColumn(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  columnId: string,
  name: string,
): Project {
  const target = targetOf(p, holder, fieldKey);
  if (columnOf(target, columnId).fixed) fail('fixed-column', columnId);
  const text = checkedName(target.columns, name, columnId);
  const list = target.columns.map((c) =>
    c.id === columnId ? { ...pure(c), name: text } : pure(c),
  );
  return writeColumns(p, holder, fieldKey, list, (v) => v);
}

/**
 * Retype (decision 17): converts each cell (`number`: `.` or `,` as the decimal separator; `boolean`: `true`, `yes`,
 * `1` and `false`, `no`, `0` (and the Portuguese yes/no words) without case or accent; `string`: the text form). A cell that does not
 * convert keeps its value and becomes the `column-type` pending item. A `fixed` column refuses (`fixed-column`).
 */
export function retypeColumn(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  columnId: string,
  type: TableColumnType,
): Project {
  if (!TABLE_COLUMN_TYPES.includes(type)) fail('invalid-arguments', type);
  const target = targetOf(p, holder, fieldKey);
  if (columnOf(target, columnId).fixed) fail('fixed-column', columnId);
  const list = target.columns.map((c) =>
    c.id === columnId ? { ...pure(c), type } : pure(c),
  );
  return writeColumns(p, holder, fieldKey, list, (v) =>
    mapRows(v, (row) => retypedRow(row, columnId, type)),
  );
}

/** Move (decision 17): to any position (`index` counts in the list without the column); a `fixed` column can move. */
export function moveColumn(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  columnId: string,
  index: number,
): Project {
  const target = targetOf(p, holder, fieldKey);
  columnOf(target, columnId);
  const rest = target.columns.filter((c) => c.id !== columnId);
  if (!Number.isInteger(index) || index < 0 || index > rest.length) {
    fail('invalid-index', String(index));
  }
  const moved = target.columns.find((c) => c.id === columnId) as ResolvedColumn;
  const list = [...rest.slice(0, index), moved, ...rest.slice(index)].map(pure);
  return writeColumns(p, holder, fieldKey, list, (v) => v);
}

/** Remove (decision 17): drops the column and its cells in every row; a `fixed` column refuses; the last one stays. */
export function removeColumn(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  columnId: string,
): Project {
  const target = targetOf(p, holder, fieldKey);
  if (columnOf(target, columnId).fixed) fail('fixed-column', columnId);
  if (target.columns.length <= 1) fail('last-column', columnId);
  const list = target.columns.filter((c) => c.id !== columnId).map(pure);
  return writeColumns(p, holder, fieldKey, list, (v) =>
    mapRows(v, (row) => withoutCell(row, columnId)),
  );
}

/** One column of a list an agent writes: the `id` is optional (a new column without one gets its own). */
export interface ColumnInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly type: TableColumnType;
}

/**
 * Sets the whole list of the table `fieldKey` of a holder (the MCP, decision 24 of #5100): each column keeps the `id`
 * it carries (a new one without it gets `c` plus a short id), the names are trimmed and unique without case, the list
 * has at least one column and every `fixed` one with its name and type. The rows are not touched: a cell under an id the
 * list no longer has stays stored (the unknown-column pending item). `null` drops the holder's own list (it follows
 * its style, else the declared columns again).
 */
export function setColumnsList(
  p: Project,
  holder: ColumnHolder,
  fieldKey: string,
  input: readonly ColumnInput[] | null,
  options: ColumnOptions = {},
): Project {
  const target = targetOf(p, holder, fieldKey);
  if (input === null) {
    return holder.styleId === undefined
      ? resetColumns(p, holder.annotationId, fieldKey)
      : writeColumns(p, holder, fieldKey, null, (v) => v);
  }
  const list = listOf(fieldKey, input, options.newId ?? (() => crypto.randomUUID()));
  for (const fixed of target.columns.filter((c) => c.fixed)) {
    const same = list.find((c) => c.id === fixed.id);
    if (same === undefined || same.name !== fixed.name || same.type !== fixed.type) {
      fail('fixed-column', fixed.id);
    }
  }
  return writeColumns(p, holder, fieldKey, list, (v) => v);
}

/** Is `id` free to name a new column of `list`: not empty, not `_id` or `_section`, and not taken? */
function freeId(list: readonly TableColumn[], id: string): boolean {
  const reserved = id === '' || id === '_id' || id === SECTION_KEY;
  return !reserved && !list.some((c) => c.id === id);
}

/** The columns an agent wrote as the stored list: ids given or new, names checked, types known. */
function listOf(
  fieldKey: string,
  input: readonly ColumnInput[],
  newId: () => string,
): TableColumn[] {
  if (input.length === 0) fail('invalid-arguments', `columns.${fieldKey}: no columns`);
  const list: TableColumn[] = [];
  for (const column of input) {
    if (!TABLE_COLUMN_TYPES.includes(column.type)) fail('invalid-arguments', column.type);
    const id = column.id ?? newColumnId(list, newId);
    if (!freeId(list, id)) {
      fail(
        'invalid-arguments',
        `columns.${fieldKey}: the id "${id}" is not valid or repeats`,
      );
    }
    list.push({ id, name: checkedName(list, column.name), type: column.type });
  }
  return list;
}

/** Resetting the field to its style (decision 16): drops the annotation's own list of `fieldKey`. */
export function resetColumns(
  p: Project,
  annotationId: string,
  fieldKey: string,
): Project {
  const a = annotationOf(p, annotationId) ?? fail('not-found', annotationId);
  if (a.columns?.[fieldKey] === undefined) return p;
  const columns = withColumnsOf(a.columns, fieldKey, null);
  const { columns: _c, ...base } = a;
  void _c;
  const next: Annotation = columns === undefined ? base : { ...base, columns };
  return { ...p, annotations: p.annotations.map((x) => (x.id === a.id ? next : x)) };
}

/**
 * The columns an annotation takes when it leaves its style (decision 16): every `customColumns` table field whose
 * columns come from the style gets its resolved list as its own. `undefined` when nothing changes.
 */
export function columnsDetached(p: Project, a: Annotation): TableColumns | undefined {
  const style = a.style === undefined ? undefined : projectIndex(p).styles.get(a.style);
  if (style?.columns === undefined) return a.columns;
  let next: Record<string, readonly TableColumn[]> = { ...(a.columns ?? {}) };
  for (const key of Object.keys(style.columns)) {
    if (next[key] !== undefined) continue;
    const resolved = tableColumnsOf(p, a, key);
    next = { ...next, [key]: resolved.columns.map(pure) };
  }
  return Object.keys(next).length === 0 ? undefined : next;
}

/** `true` when the field is a `customColumns` table of the annotation's type. */
export function isCustomColumnsField(
  p: Project,
  annotation: Annotation,
  fieldKey: string,
): boolean {
  return customTableOf(p, annotation.type, fieldKey) !== null;
}

// ---------------------------------------------------------------------------------------
// Cells and section rows of a `customColumns` table (stage #5100, A4: the Table window writes them)

/** The cell of a row after `value` is set under `columnId`: empty clears it (an empty cell is absent). */
function withCell(row: TableRow, columnId: string, value: JsonValue): TableRow {
  if (value === null || value === '') return withoutCell(row, columnId);
  return { ...row, [columnId]: value };
}

/** Rewrites the rows of `fieldKey` of an annotation (not its columns), keeping the list as it is. */
function writeRows(
  p: Project,
  annotationId: string,
  fieldKey: string,
  rows: (list: readonly JsonValue[]) => readonly JsonValue[],
): Project {
  const target = targetOf(p, { annotationId }, fieldKey);
  const stored = target.values[fieldKey];
  const next = rows(Array.isArray(stored) ? stored : []);
  const a = target.annotation as Annotation;
  const values = { ...target.values, [fieldKey]: next as JsonValue };
  return {
    ...p,
    annotations: p.annotations.map((x) => (x.id === a.id ? { ...a, values } : x)),
  };
}

/**
 * Sets the cell of the data row `rowId` under the column `columnId` of a `customColumns` table (`null` or an empty
 * text clears it). The value must fit the column's type (`invalid-value`); a section row has no cells.
 */
export function setColumnCell(
  p: Project,
  annotationId: string,
  fieldKey: string,
  rowId: string,
  columnId: string,
  value: JsonValue,
): Project {
  const target = targetOf(p, { annotationId }, fieldKey);
  const column = columnOf(target, columnId);
  if (!cellFits(value, column.type)) fail('invalid-value', columnId);
  let found = false;
  const next = writeRows(p, annotationId, fieldKey, (list) =>
    list.map((row) => {
      if (!isRecord(row) || row._id !== rowId) return row;
      if (isSectionRow(row)) fail('invalid-value', rowId);
      found = true;
      return withCell(row as TableRow, columnId, value);
    }),
  );
  return found ? next : fail('not-found', rowId);
}

/** The text of a section title: trimmed, never empty (`section-title-empty`). */
function checkedTitle(title: string): string {
  const text = title.trim();
  if (text === '') fail('section-title-empty', title);
  return text;
}

/** `true` when the field is a `customColumns` table that allows section rows. */
function sectionsAllowed(p: Project, annotation: Annotation, fieldKey: string): boolean {
  const table = customTableOf(p, annotation.type, fieldKey);
  return table !== null && table.sections === true;
}

/**
 * Adds a section row `{ _id, _section }` after the row `afterRowId` (at the end without it) of a table with
 * `sections: true` (decision 15 of #5100); the title is trimmed and not empty.
 */
export function addSectionRow(
  p: Project,
  annotationId: string,
  fieldKey: string,
  rowId: string,
  title: string,
  afterRowId?: string,
): Project {
  const a = annotationOf(p, annotationId) ?? fail('not-found', annotationId);
  if (!sectionsAllowed(p, a, fieldKey)) fail('not-sections-table', fieldKey);
  const section = { _id: rowId, [SECTION_KEY]: checkedTitle(title) } as JsonValue;
  return writeRows(p, annotationId, fieldKey, (list) => {
    if (list.some((r) => isRecord(r) && r._id === rowId)) fail('duplicate-id', rowId);
    const at =
      afterRowId === undefined
        ? list.length
        : list.findIndex((r) => isRecord(r) && r._id === afterRowId) + 1;
    if (afterRowId !== undefined && at === 0) fail('not-found', afterRowId);
    return [...list.slice(0, at), section, ...list.slice(at)];
  });
}

/** Sets the title of the section row `rowId` (trimmed, not empty). */
export function setSectionTitle(
  p: Project,
  annotationId: string,
  fieldKey: string,
  rowId: string,
  title: string,
): Project {
  const text = checkedTitle(title);
  let found = false;
  const next = writeRows(p, annotationId, fieldKey, (list) =>
    list.map((row) => {
      if (!isRecord(row) || row._id !== rowId || !isSectionRow(row)) return row;
      found = true;
      return { ...row, [SECTION_KEY]: text } as JsonValue;
    }),
  );
  return found ? next : fail('not-found', rowId);
}

/** How many data rows of `rows` have a value under `columnId` (what removing the column drops). */
export function columnValueCount(rows: readonly JsonValue[], columnId: string): number {
  return rows.filter((row) => {
    if (!isRecord(row) || isSectionRow(row)) return false;
    const cell = row[columnId];
    return cell !== undefined && cell !== null && cell !== '';
  }).length;
}

/** The columns a style's `customColumns` table resolves to: the style's own list, else the declared ones (the style editor draws these). */
export function styleColumnsOf(
  p: Project,
  style: Style,
  fieldKey: string,
): readonly ResolvedColumn[] {
  const table = fieldTable(p, style.type, fieldKey);
  const declared = table === null ? [] : declaredOf(table);
  const own = style.columns?.[fieldKey];
  return own === undefined || own.length === 0 ? declared : resolvedFrom(own, declared);
}
