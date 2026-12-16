import {
  addAnnotation,
  renameAnnotation,
  setEntries,
  type EntryInput,
} from './annotations';
import { createArrow } from './arrows';
import { BatchRuleError, quotedLabel as quoted } from './batchMarkings';
import { ModelError, fail } from './errors';
import { isRecord } from './isRecord';
import { setAnnotationParent, setAnnotationRole } from './links';
import { projectIndex, typeKey } from './projectIndex';
import { getIn, pathText, toPath } from './objectPath';
import { tableRows } from './refs';
import { createTag, tagsOfSet } from './tags';
import { fieldOf, projectLayerFor, roleNameOf, typeOfAnnotation } from './specLookup';
import type { SpecColumn, SpecField } from './spec';
import {
  SECTION_KEY,
  cellFits,
  isSectionRow,
  setColumnsList,
  tableColumnsOf,
  type ColumnInput,
} from './tableColumns';
import { findTableRow, type TableShape } from './tableTree';
import {
  addTableRow,
  addTypedAnnotation,
  type RowParent,
  moveTableRow,
  removeTableRow,
  setFieldValue,
  setTableCell,
} from './typed';
import { annotationShortLabel } from './typedDisplay';
import type {
  Annotation,
  AnnotationTypeRef,
  JsonValue,
  Layer,
  Project,
  RefValue,
  TableRow,
  Tag,
} from './types';

// The annotation and arrow rules of the MCP batch: `create_annotation`, `update_annotation` (values, `table`
// rows with their aliases, `ref` values, owner and role) and `create_arrow`. Like `batchMarkings.ts`, they are
// pure functions over the project and a resolver the caller provides (references, aliases, layers and types
// are the caller's: the batch has its own aliases and the plugin-result applier has its local ones). A rule
// that breaks throws a `BatchRuleError` with the batch's code and English message, which the batch rethrows
// as its `ToolError` unchanged.

/** A table row cited by alias (`_as`): the annotation, the table's key and the row. */
export interface RowAliasTarget {
  readonly kind: 'row';
  readonly annotationId: string;
  readonly key: string;
  readonly rowId: string;
}

/** The row aliases a call defines, in order (the caller registers them after the step). */
export type RowAliases = [string, RowAliasTarget][];

/** What these rules need from the caller to turn references into items (it throws its own errors). */
export interface AnnotationResolver {
  /** Id of a marking (or arrow): alias, reference or id. */
  marking(ref: string): string;
  /** Id of an annotation of `p`: alias, reference or id. */
  annotation(ref: string, p: Project): string;
  layer(ref: string, p: Project): Layer;
  type(ref: string, p: Project): AnnotationTypeRef;
  /** The row an alias (`$name`) names; throws the caller's error for an unknown alias or another kind. */
  rowAlias(name: string): RowAliasTarget;
  /** The alias is already taken (by the caller's aliases). */
  aliasTaken(name: string): boolean;
  /** `Container › Name` of a marking, as the caller's summaries write it. */
  markingLabel(p: Project, id: string): string;
}

function refuse(
  code: BatchRuleError['code'],
  message: string,
  details?: Readonly<Record<string, unknown>>,
): never {
  throw new BatchRuleError(code, message, details);
}

/** `Annotation › on "Container › Marking"`, the label the summaries and the cleared role use. */
export function annotationLabelOf(
  res: Pick<AnnotationResolver, 'markingLabel'>,
  p: Project,
  id: string,
): string {
  const a = projectIndex(p).annotations.get(id);
  return a
    ? `${annotationShortLabel(p, a)} on "${res.markingLabel(p, a.markingId)}"`
    : id;
}

// ---------------------------------------------------------------------------
// ref values

/** Reference of a `ref` field in the agent's format → the model's `RefValue`. */
export function batchRefValue(
  res: AnnotationResolver,
  input: JsonValue,
  key: string,
  p: Project,
): JsonValue {
  if (input === null || (typeof input === 'string' && input === '')) return null;
  if (!isRecord(input)) {
    return refuse(
      'invalid-ref-value',
      `field ${key}: the reference is an object with "annotation" (see the description of values)`,
    );
  }
  const target = input.annotation ?? input.annotationId;
  if (typeof target !== 'string') {
    return refuse('invalid-ref-value', `field ${key}: "annotation" is missing`);
  }
  const annotationId = res.annotation(target, p);
  const annotation = projectIndex(p).annotations.get(annotationId)!;
  return { ...refInside(res, annotation, input, key) };
}

/** The part of the annotation a reference object points at: a pair, a field, a row or the whole annotation. */
function refInside(
  res: AnnotationResolver,
  annotation: Annotation,
  input: Readonly<Record<string, JsonValue>>,
  key: string,
): RefValue {
  const annotationId = annotation.id;
  const entry = input.entry ?? input.entryId;
  const field = input.key;
  const row = input.row ?? input.rowId;
  if (entry !== undefined) return entryRef(annotation, entry, key);
  if (typeof field === 'string') {
    return row === undefined
      ? { annotationId, key: field }
      : { annotationId, key: field, rowId: batchRowId(res, annotation, field, row, key) };
  }
  // Without `entry`, `key` or `row`: the whole annotation (fourth format).
  if (field === undefined && row === undefined) return { annotationId };
  return refuse(
    'invalid-ref-value',
    `field ${key}: "row" requires "key" (the table); without "entry", "key" or "row", the reference is the whole annotation`,
  );
}

function entryRef(annotation: Annotation, entry: JsonValue, key: string): RefValue {
  if (typeof entry !== 'string') {
    return refuse(
      'invalid-ref-value',
      `field ${key}: "entry" is the key or the id of the pair`,
    );
  }
  const found =
    annotation.entries.find((e) => e.id === entry) ??
    annotation.entries.find((e) => e.key === entry.trim());
  if (!found) {
    return refuse('not-found', `field ${key}: the annotation has no pair "${entry}"`, {
      entries: annotation.entries.map((e) => e.key),
    });
  }
  return { annotationId: annotation.id, entryId: found.id };
}

function batchRowId(
  res: AnnotationResolver,
  annotation: Annotation,
  field: string,
  row: JsonValue,
  key: string,
): string {
  const rows = tableRows(annotation.values?.[field]);
  if (typeof row === 'number') {
    const found = rows[row];
    if (!found) {
      return refuse('not-found', `field ${key}: the table ${field} has no row ${row}`);
    }
    return found._id;
  }
  if (typeof row !== 'string') {
    return refuse(
      'invalid-ref-value',
      `field ${key}: "row" is the id, the alias or the index of the row`,
    );
  }
  if (row.startsWith('$')) {
    const target = res.rowAlias(row);
    if (target.annotationId !== annotation.id || target.key !== field) {
      return refuse(
        'invalid-ref-value',
        `field ${key}: row ${row} belongs to another table`,
      );
    }
    return target.rowId;
  }
  return row;
}

// ---------------------------------------------------------------------------
// values

/** Sets the values of a typed annotation, field by field, through the model's operations. */
export function setBatchValues(
  res: AnnotationResolver,
  p: Project,
  annotationId: string,
  values: Readonly<Record<string, JsonValue>>,
  rowAliases: RowAliases,
): Project {
  const entries = Object.entries(values);
  if (entries.length === 0) return p;
  // The annotation's type does not change when setting the values: resolved once, not per field.
  const annotation = projectIndex(p).annotations.get(annotationId)!;
  const resolved = typeOfAnnotation(p, annotation);
  let next = p;
  for (const [key, value] of entries) {
    const field: SpecField | null = resolved ? fieldOf(resolved.type, key) : null;
    next = setBatchValue(res, next, { annotationId, key, field }, value, rowAliases);
  }
  return next;
}

/** One field of `values`: a table or an object by its rows and keys, a `ref` resolved, any other simple. */
function setBatchValue(
  res: AnnotationResolver,
  p: Project,
  at: {
    readonly annotationId: string;
    readonly key: string;
    readonly field: SpecField | null;
  },
  value: JsonValue,
  rowAliases: RowAliases,
): Project {
  const { annotationId, field } = at;
  if (field?.type === 'table' && usesColumnsOrSections(field, value))
    return setColumnsRows(res, p, annotationId, field, value, rowAliases);
  if (field?.type === 'table' || field?.type === 'object')
    return setBatchRoot(res, p, annotationId, field, value, rowAliases);
  return setBatchSimple(res, p, at, value);
}

/** A `ref` resolved, a `tagSet` by tag names or ids, any other field as it comes (a nonexistent type or an unknown field: the model says why). */
function setBatchSimple(
  res: AnnotationResolver,
  p: Project,
  at: {
    readonly annotationId: string;
    readonly key: string;
    readonly field: SpecField | null;
  },
  value: JsonValue,
): Project {
  const { annotationId, key, field } = at;
  if (field?.type === 'ref')
    return setFieldValue(p, annotationId, key, batchRefValue(res, value, key, p));
  if (field?.type === 'tagSet') return setBatchTags(p, annotationId, field, value);
  return setFieldValue(p, annotationId, key, value);
}

// ---------------------------------------------------------------------------
// tags (stage #5100, decision 33)

/**
 * The tag a text names in the field's set: an id of one of its tags, else a name (trimmed, without case). `undefined`
 * when the set has no such tag.
 */
export function tagNamed(p: Project, set: string, text: string): Tag | undefined {
  const tags = tagsOfSet(p, set);
  const key = text.trim().toLowerCase();
  return (
    tags.find((t) => t.id === text) ?? tags.find((t) => t.name.toLowerCase() === key)
  );
}

/**
 * A `tagSet` value written by an agent: a list of tag names or ids (`null` or an empty list clears it). An unknown name
 * creates the tag in the field's set, with the next color of the set, because the tool never locks (decision 33); the
 * list keeps the order given, with no tag twice.
 */
function setBatchTags(
  p: Project,
  annotationId: string,
  field: Extract<SpecField, { type: 'tagSet' }>,
  value: JsonValue,
): Project {
  if (value === null) return setFieldValue(p, annotationId, field.key, null);
  if (
    !Array.isArray(value) ||
    value.some((v) => typeof v !== 'string' || v.trim() === '')
  )
    return fail('invalid-value', field.key);
  let next = p;
  const ids: string[] = [];
  for (const text of value as readonly string[]) {
    let tag = tagNamed(next, field.set, text);
    if (!tag) {
      next = createTag(next, { set: field.set, name: text });
      tag = tagsOfSet(next, field.set).at(-1)!;
    }
    if (!ids.includes(tag.id)) ids.push(tag.id);
  }
  return setFieldValue(next, annotationId, field.key, ids.length === 0 ? null : ids);
}

// ---------------------------------------------------------------------------
// custom columns and section rows (stage #5100, decision 24)

/** The columns an agent writes, by `customColumns` table field: a list, or `null` to drop the annotation's own. */
export type BatchColumns = Readonly<
  Record<string, readonly ColumnInput[] | null | undefined>
>;

/** Sets the `columns` of a typed annotation, field by field (before its values, which may use the new ids). */
export function setBatchColumns(
  p: Project,
  annotationId: string,
  columns: BatchColumns,
): Project {
  let next = p;
  for (const [key, list] of Object.entries(columns)) {
    if (list === undefined) continue;
    if (list !== null && !Array.isArray(list))
      refuse('invalid-arguments', `columns.${key}: a list of columns or null`);
    if (list?.some((c) => !isRecord(c)))
      refuse('invalid-arguments', `columns.${key}: each column is { id?, name, type }`);
    next = setColumnsList(next, { annotationId }, key, list);
  }
  return next;
}

/** A table that the rows go through the columns of the annotation: custom columns, or section rows in the value. */
function usesColumnsOrSections(
  field: Extract<SpecField, { type: 'table' }>,
  value: JsonValue,
): boolean {
  if (field.customColumns === true) return true;
  // A sections-only table with cells the flat writer cannot take (a ref, an object, a nested table) keeps its old path.
  const flat = field.columns.every((c) => !['ref', 'object', 'table'].includes(c.type));
  return (
    field.sections === true &&
    flat &&
    Array.isArray(value) &&
    value.some((row) => isRecord(row) && typeof row[SECTION_KEY] === 'string')
  );
}

/** What a data row's cell may hold under its column: the type of the resolved column (`null` clears). */
function checkedCell(
  at: string,
  column: string,
  type: string,
  value: JsonValue,
): JsonValue {
  if (value === null || value === '') return null;
  if (!cellFits(value, type as 'string' | 'number' | 'boolean')) {
    return refuse('invalid-value', `field ${at}.${column}: expected a ${type}`);
  }
  return value;
}

/** A section row `{ _id, _section }`: only in a table with `sections`, a title (text) and nothing else. */
function sectionRow(
  field: Extract<SpecField, { type: 'table' }>,
  at: string,
  input: Record<string, JsonValue>,
  id: string,
): TableRow {
  const title = input[SECTION_KEY];
  if (field.sections !== true)
    refuse('invalid-value', `field ${at}: this table has no section rows`);
  if (typeof title !== 'string' || title.trim() === '')
    refuse('invalid-value', `field ${at}: a section row has a title (text)`);
  if (Object.keys(input).some((k) => k !== SECTION_KEY && k !== '_id' && k !== '_as'))
    refuse('invalid-value', `field ${at}: a section row has a title and no cells`);
  return { _id: id, [SECTION_KEY]: (title as string).trim() };
}

/** One row of a table with custom columns or sections, built over the stored row it keeps (`_id`) or a new one. */
function customRow(
  call: FieldCall,
  columns: ReadonlyMap<string, string>,
  at: string,
  input: Record<string, JsonValue>,
  stored: TableRow | undefined,
): TableRow {
  const id = (stored?._id ?? crypto.randomUUID()) as string;
  if (SECTION_KEY in input)
    return sectionRow(call.root as Extract<SpecField, { type: 'table' }>, at, input, id);
  if (stored !== undefined && isSectionRow(stored))
    refuse('invalid-value', `field ${at}: row ${id} is a section row`);
  return withCells(columns, at, input, { ...(stored ?? { _id: id }) });
}

/** The row with the cells of `input` written under their columns (`null` clears one); a cell of no column is `unknown-field`. */
function withCells(
  columns: ReadonlyMap<string, string>,
  at: string,
  input: Record<string, JsonValue>,
  row: Record<string, JsonValue>,
): TableRow {
  for (const [column, cell] of Object.entries(input)) {
    if (column === '_id' || column === '_as') continue;
    const type = columns.get(column);
    if (type === undefined)
      throw new ModelError('unknown-field', `${at}.${column}`, {
        fields: [...columns.keys()],
      });
    const value = checkedCell(at, column, type, cell);
    if (value === null) delete row[column];
    else row[column] = value;
  }
  return row as TableRow;
}

/**
 * Writes the rows of a top-level `table` with custom columns or section rows: the list replaces the table, an
 * `_id` keeps the row (its other cells stay), `_as` names it, a cell is read against the column the annotation
 * resolves to (its own list, its style's, or the declared ones), a section row is `{ "_section": "<title>" }`.
 */
function setColumnsRows(
  res: AnnotationResolver,
  p: Project,
  annotationId: string,
  field: Extract<SpecField, { type: 'table' }>,
  value: JsonValue,
  rowAliases: RowAliases,
): Project {
  const call: FieldCall = { res, annotationId, root: field, rowAliases, kept: new Set() };
  const annotation = projectIndex(p).annotations.get(annotationId)!;
  const input = tableInput(field.key, value);
  const current = tableRows(annotation.values?.[field.key]);
  const existing = new Set(current.map((row) => row._id));
  const place: TablePlace = {
    shape: field,
    parent: undefined,
    key: field.key,
    path: field.key,
  };
  const columns = new Map(
    tableColumnsOf(p, annotation, field.key).columns.map((c) => [c.id, c.type]),
  );
  const rows = input.map((row, position) => {
    const given = givenRowId(call, row, existing, { place, position });
    const stored = current.find((r) => r._id === given);
    const made = customRow(call, columns, `${field.key}[${position}]`, row, stored);
    defineRowAlias(res, rowAliases, row._as, {
      annotationId,
      key: field.key,
      rowId: made._id,
    });
    return made;
  });
  const values = { ...(annotation.values ?? {}) };
  if (value === null) delete values[field.key];
  else values[field.key] = rows as unknown as JsonValue;
  return {
    ...p,
    annotations: p.annotations.map((a) => (a.id === annotationId ? { ...a, values } : a)),
  };
}

/** The rows of a table value, each an object (`invalid-value` otherwise). `path` names the table in messages. */
function tableInput(path: string, value: JsonValue): Record<string, JsonValue>[] {
  if (value !== null && !Array.isArray(value)) {
    return refuse('invalid-value', `field ${path}: a table is a list of rows`);
  }
  return (value ?? []).map((row, i) => {
    if (!isRecord(row)) {
      return refuse('invalid-value', `field ${path}: row ${i} is not an object`);
    }
    return row as Record<string, JsonValue>;
  });
}

/** Defines the row's alias (`_as`): a name like `$row`, free in the caller's aliases and in this call's. */
function defineRowAlias(
  res: AnnotationResolver,
  rowAliases: RowAliases,
  alias: JsonValue | undefined,
  target: Omit<RowAliasTarget, 'kind'>,
): void {
  if (alias === undefined) return;
  if (typeof alias !== 'string' || !/^\$[A-Za-z0-9_-]+$/.test(alias)) {
    refuse('invalid-alias', `field ${target.key}: "_as" is an alias like "$row"`);
  }
  if (res.aliasTaken(alias) || rowAliases.some(([name]) => name === alias)) {
    refuse('duplicate-alias', `alias repeated in the batch: ${alias}`);
  }
  rowAliases.push([alias, { kind: 'row', ...target }]);
}

/**
 * What one top-level `table` or `object` field shares while a call writes it (any level, decision 18 of #4119 and
 * decisions 12 and 19 of #4557).
 */
interface FieldCall {
  readonly res: AnnotationResolver;
  readonly annotationId: string;
  /** The top-level field: every nested row belongs to its tree, and its `_id`s are unique in it. */
  readonly root: Extract<SpecField, { type: 'table' | 'object' }>;
  readonly rowAliases: RowAliases;
  /** The `_id`s kept so far by this call (an `_id` repeated is refused). */
  readonly kept: Set<string>;
}

/** Where a table sits: its columns, the row that holds it (none at level 1), its key and its path in messages. */
interface TablePlace {
  readonly shape: TableShape;
  readonly parent: RowParent | undefined;
  /** What the row operations take as the table's key: the field's, or the dotted path inside objects (`filters.chips`). */
  readonly key: string;
  readonly path: string;
}

/** The rows now in the table at `place` (the field's own, one inside objects, or a cell of a row of its tree). */
function currentRows(call: FieldCall, p: Project, place: TablePlace): TableRow[] {
  const stored = projectIndex(p).annotations.get(call.annotationId)!.values?.[
    call.root.key
  ];
  if (place.parent === undefined) {
    return tableRows(getIn(stored, toPath(place.key).slice(1)));
  }
  const holder = findTableRow(stored, call.root, place.parent.rowId);
  return tableRows(getIn(holder?.row, toPath(place.parent.column)));
}

/** The `_id` a row asks to keep (`undefined` for a new row), refusing one that is not a row of this table or repeats. */
function givenRowId(
  call: FieldCall,
  row: Record<string, JsonValue>,
  existing: ReadonlySet<string>,
  where: { readonly place: TablePlace; readonly position: number },
): string | undefined {
  const given = row._id;
  if (given === undefined) return undefined;
  const nested = where.place.parent !== undefined;
  const at = nested ? `${where.place.path}[${where.position}]` : where.place.path;
  if (typeof given !== 'string' || !existing.has(given)) {
    // a row of another table of the tree is not a row of this one: a row never changes table
    return refuse(
      nested ? 'invalid-value' : 'not-found',
      `field ${at}: row ${String(given)} does not exist`,
    );
  }
  if (call.kept.has(given)) {
    return refuse('invalid-value', `field ${at}: row ${given} is repeated`);
  }
  call.kept.add(given);
  return given;
}

interface RowSpot {
  readonly place: TablePlace;
  readonly position: number;
  readonly rowId: string;
}

/** How the cells of an object are written and named, where the object sits: in a field, or in a cell of a row. */
interface ObjectSite {
  /** Writes one leaf at `path` (inside the object's field or cell), through the model: a dotted path merges by key. */
  write(p: Project, path: readonly string[], value: JsonValue): Project;
  /** The place of the table at `path` inside the object. */
  table(path: readonly string[], shape: TableShape): TablePlace;
  /** The path in messages. */
  label(path: readonly string[]): string;
}

function fieldSite(call: FieldCall): ObjectSite {
  return {
    write: (p, path, value) => setFieldValue(p, call.annotationId, pathText(path), value),
    table: (path, shape) => ({
      shape,
      parent: undefined,
      key: pathText(path),
      path: pathText(path),
    }),
    label: pathText,
  };
}

function rowSite(call: FieldCall, spot: RowSpot): ObjectSite {
  const { place, rowId } = spot;
  const rowPath = `${place.path}[${spot.position}]`;
  return {
    write: (p, path, value) =>
      setTableCell(p, call.annotationId, call.root.key, rowId, pathText(path), value),
    table: (path, shape) => ({
      shape,
      parent: { rowId, column: pathText(path) },
      key: call.root.key,
      path: `${rowPath}.${pathText(path)}`,
    }),
    // a `ref` cell of the field's own table is named by its column, deeper by its path in the row
    label: (path) =>
      place.parent === undefined ? pathText(path) : `${rowPath}.${pathText(path)}`,
  };
}

/** One subfield (or cell) of an object, written at `path`: a `ref` like a `ref` field, a table by its rows, the rest alone. */
function setInner(
  call: FieldCall,
  site: ObjectSite,
  p: Project,
  path: readonly string[],
  spec: SpecColumn,
  value: JsonValue,
): Project {
  if (spec.type === 'object') return setObjectValue(call, site, p, path, spec, value);
  if (spec.type === 'table') {
    return setTableLevel(call, p, site.table(path, spec), value);
  }
  const written =
    spec.type === 'ref' ? batchRefValue(call.res, value, site.label(path), p) : value;
  return site.write(p, path, written);
}

/**
 * Writes an object: each key given is a subfield and only the keys given change (merge by key, at every level);
 * `null` clears a subfield (or the object). What is not an object, or names no subfield, fails in the model at the
 * dotted path (`invalid-value`, `unknown-field`).
 */
function setObjectValue(
  call: FieldCall,
  site: ObjectSite,
  p: Project,
  path: readonly string[],
  spec: { readonly fields: readonly SpecColumn[] },
  value: JsonValue,
): Project {
  if (!isRecord(value)) return site.write(p, path, value);
  let next = p;
  for (const [key, inner] of Object.entries(value)) {
    const at = [...path, key];
    const sub = spec.fields.find((f) => f.key === key);
    next = sub ? setInner(call, site, next, at, sub, inner) : site.write(next, at, inner);
  }
  return next;
}

/** The cells of a row (`_id` and `_as` are not cells): a `ref` cell takes the same value as a `ref` field. */
function setRowCells(
  call: FieldCall,
  p: Project,
  spot: RowSpot,
  row: Record<string, JsonValue>,
): Project {
  const site = rowSite(call, spot);
  let next = p;
  for (const [column, cell] of Object.entries(row)) {
    if (column === '_id' || column === '_as') continue;
    const spec = spot.place.shape.columns.find((c) => c.key === column);
    next = spec
      ? setInner(call, site, next, [column], spec, cell)
      : site.write(next, [column], cell);
  }
  return next;
}

/** Replaces the rows of one table (any level): `_id` keeps an existing row, `_as` gives it an alias. */
function setTableLevel(
  call: FieldCall,
  p: Project,
  place: TablePlace,
  value: JsonValue,
): Project {
  const key = call.root.key;
  const input = tableInput(place.path, value);
  const current = currentRows(call, p, place);
  const existing = new Set(current.map((row) => row._id));
  // The `_id`s are checked before anything is removed or written (a wrong one fails the whole table).
  const given = input.map((row, position) =>
    givenRowId(call, row, existing, { place, position }),
  );
  const keep = new Set(given.filter((id): id is string => id !== undefined));
  let next = p;
  for (const row of current) {
    if (!keep.has(row._id)) next = removeTableRow(next, call.annotationId, key, row._id);
  }
  input.forEach((row, position) => {
    const rowId = given[position] ?? crypto.randomUUID();
    if (given[position] === undefined) {
      next = addTableRow(next, call.annotationId, place.key, rowId, place.parent);
    }
    next = setRowCells(call, next, { place, position, rowId }, row);
    next = moveTableRow(next, call.annotationId, key, rowId, position);
    defineRowAlias(call.res, call.rowAliases, row._as, {
      annotationId: call.annotationId,
      key,
      rowId,
    });
  });
  return next;
}

/**
 * Writes a top-level `table` (its rows are replaced: `_id` keeps one, `_as` gives it an alias, at every level) or
 * `object` field (merged by key at every level, its tables as rows) of the annotation.
 */
function setBatchRoot(
  res: AnnotationResolver,
  p: Project,
  annotationId: string,
  root: Extract<SpecField, { type: 'table' | 'object' }>,
  value: JsonValue,
  rowAliases: RowAliases,
): Project {
  const call: FieldCall = { res, annotationId, root, rowAliases, kept: new Set() };
  if (root.type === 'object') {
    return setObjectValue(call, fieldSite(call), p, [root.key], root, value);
  }
  return setTableLevel(
    call,
    p,
    { shape: root, parent: undefined, key: root.key, path: root.key },
    value,
  );
}

/** New pairs with the same key as an existing one keep the id (and the references to it). */
export function batchEntries(
  p: Project,
  annotationId: string | null,
  entries: readonly { key: string; value: string; id?: string }[],
): EntryInput[] {
  const current = annotationId
    ? (projectIndex(p).annotations.get(annotationId)?.entries ?? [])
    : [];
  return entries.map((e) => {
    const id = e.id ?? current.find((c) => c.key === e.key.trim())?.id;
    return { key: e.key, value: e.value, ...(id ? { id } : {}) };
  });
}

// ---------------------------------------------------------------------------
// create_annotation

/** The arguments of a typed annotation: the type's layer (or the one given), owner and values. */
export interface TypedAnnotationArgs {
  readonly type: AnnotationTypeRef;
  readonly layer?: string | undefined;
  readonly name?: string | null | undefined;
  readonly values?: Readonly<Record<string, JsonValue>> | undefined;
  readonly columns?: BatchColumns | undefined;
  readonly ownerId: string | null;
}

/** New typed annotation: the type's layer (or the one given), owner and values field by field. */
export function addBatchTypedAnnotation(
  res: AnnotationResolver,
  p: Project,
  id: string,
  markingId: string,
  args: TypedAnnotationArgs,
  rowAliases: RowAliases,
): Project {
  const { type } = args;
  const typeLayer = projectIndex(p).types.get(typeKey(type.specId, type.typeId))!.layer;
  const layer =
    args.layer !== undefined
      ? res.layer(args.layer, p)
      : (projectLayerFor(p, type.specId, typeLayer.id) ??
        refuse(
          'not-found',
          `the specialization's layer "${typeLayer.name}" is not in the project`,
        ));
  let project = addTypedAnnotation(p, {
    id,
    markingId,
    layerId: layer.id,
    type,
    name: args.name ?? null,
    parentAnnotationId: args.ownerId,
  });
  if (args.columns !== undefined) project = setBatchColumns(project, id, args.columns);
  if (args.values !== undefined) {
    project = setBatchValues(res, project, id, args.values, rowAliases);
  }
  return project;
}

export interface CreateAnnotationArgs {
  readonly marking: string;
  readonly type?: string | undefined;
  readonly layer?: string | undefined;
  readonly name?: string | null | undefined;
  readonly entries?: readonly { key: string; value: string; id?: string }[] | undefined;
  readonly values?: Readonly<Record<string, JsonValue>> | undefined;
  readonly columns?: BatchColumns | undefined;
  readonly owner?: string | null | undefined;
  readonly role?: string | null | undefined;
}

export interface CreatedBatchAnnotation {
  readonly project: Project;
  readonly annotationId: string;
  readonly ownerId: string | null;
  readonly rowAliases: RowAliases;
}

/** The free-form annotation: `layer` and pairs (`values` belong to a typed one). */
function addFreeAnnotation(
  res: AnnotationResolver,
  p: Project,
  id: string,
  markingId: string,
  args: CreateAnnotationArgs,
): Project {
  if (args.layer === undefined) {
    refuse(
      'layer-required',
      'free-form annotation: provide `layer` (or `type` for a typed annotation)',
    );
  }
  if (args.values !== undefined || args.columns !== undefined)
    throw new ModelError('not-typed');
  return addAnnotation(p, {
    id,
    markingId,
    layerId: res.layer(args.layer, p).id,
    name: args.name ?? null,
    entries: batchEntries(p, null, args.entries ?? []),
  });
}

/** `create_annotation`: typed (`type`, with `values`) or free-form (`layer`, with `entries`), owner and role. */
export function createBatchAnnotation(
  res: AnnotationResolver,
  p: Project,
  args: CreateAnnotationArgs,
): CreatedBatchAnnotation {
  const markingId = res.marking(args.marking);
  const annotationId = crypto.randomUUID();
  const ownerId =
    args.owner === undefined || args.owner === null
      ? null
      : res.annotation(args.owner, p);
  const rowAliases: RowAliases = [];
  let project: Project;
  if (args.type !== undefined) {
    if (args.entries !== undefined) throw new ModelError('typed-annotation');
    const typed = { ...args, type: res.type(args.type, p), ownerId };
    project = addBatchTypedAnnotation(res, p, annotationId, markingId, typed, rowAliases);
  } else {
    project = addFreeAnnotation(res, p, annotationId, markingId, args);
    if (ownerId !== null) project = setAnnotationParent(project, annotationId, ownerId);
  }
  if (args.role !== undefined && args.role !== null) {
    project = setAnnotationRole(project, annotationId, args.role);
  }
  return { project, annotationId, ownerId, rowAliases };
}

// ---------------------------------------------------------------------------
// update_annotation

export interface UpdateAnnotationArgs {
  readonly annotation: string;
  readonly name?: string | null | undefined;
  readonly entries?: readonly { key: string; value: string; id?: string }[] | undefined;
  readonly values?: Readonly<Record<string, JsonValue>> | undefined;
  readonly columns?: BatchColumns | undefined;
  /** `null` removes the owner. */
  readonly owner?: string | null | undefined;
  /** `null` removes the role. */
  readonly role?: string | null | undefined;
}

/** The role an owner change cleared: the batch reports it as a `role-cleared` warning. */
export interface RoleCleared {
  readonly annotationId: string;
  readonly role: string;
  readonly roleName: string;
  readonly message: string;
}

export interface UpdatedBatchAnnotation {
  readonly project: Project;
  readonly annotationId: string;
  /** What changed, for the step's description. */
  readonly changes: string[];
  readonly rowAliases: RowAliases;
  readonly roleCleared?: RoleCleared;
}

/** Name of the role the annotation holds in its owner, for the descriptions. */
export function annotationRoleName(p: Project, id: string): string {
  const a = projectIndex(p).annotations.get(id)!;
  const owner = a.parentAnnotationId
    ? projectIndex(p).annotations.get(a.parentAnnotationId)
    : undefined;
  return roleNameOf(p, owner, a.parentRole ?? '');
}

/**
 * Changes the owner (or removes it, with `null`). If the annotation's role goes with it and the step does not
 * carry `role` (`roleUnset`), the note goes into the step's text and the `role-cleared` warning is returned.
 */
function changeBatchOwner(
  res: AnnotationResolver,
  p: Project,
  id: string,
  owner: string | null,
  roleUnset: boolean,
): { project: Project; change: string; roleCleared?: RoleCleared } {
  const ownerId = owner === null ? null : res.annotation(owner, p);
  const roleId = projectIndex(p).annotations.get(id)!.parentRole;
  const roleName = roleId === null ? '' : annotationRoleName(p, id);
  const project = setAnnotationParent(p, id, ownerId);
  const where =
    ownerId === null
      ? 'no owner'
      : `owner ${annotationShortLabel(project, projectIndex(project).annotations.get(ownerId)!)}`;
  const cleared =
    roleId !== null &&
    roleUnset &&
    projectIndex(project).annotations.get(id)!.parentRole === null;
  if (!cleared) return { project, change: where };
  const reason =
    ownerId === null
      ? 'the annotation is left without an owner'
      : 'the new owner does not offer it';
  return {
    project,
    change: `${where}; role ${quoted(roleName)} cleared`,
    roleCleared: {
      annotationId: id,
      role: roleId,
      roleName,
      message: `the role ${quoted(roleName)} of ${annotationLabelOf(res, p, id)} is cleared: ${reason}`,
    },
  };
}

/** `update_annotation`: name, free-form pairs, typed values, owner and role. */
export function updateBatchAnnotation(
  res: AnnotationResolver,
  p: Project,
  args: UpdateAnnotationArgs,
): UpdatedBatchAnnotation {
  const id = res.annotation(args.annotation, p);
  const rowAliases: RowAliases = [];
  const changes: string[] = [];
  let project = p;
  if (args.name !== undefined) {
    project = renameAnnotation(project, id, args.name);
    changes.push(`name ${quoted(projectIndex(project).annotations.get(id)!.name)}`);
  }
  if (args.entries !== undefined) {
    project = setEntries(project, id, batchEntries(project, id, args.entries));
    changes.push(`${args.entries.length} pair(s)`);
  }
  if (args.columns !== undefined) {
    project = setBatchColumns(project, id, args.columns);
    changes.push(`columns ${Object.keys(args.columns).join(', ')}`);
  }
  if (args.values !== undefined) {
    project = setBatchValues(res, project, id, args.values, rowAliases);
    changes.push(`fields ${Object.keys(args.values).join(', ')}`);
  }
  let roleCleared: RoleCleared | undefined;
  if (args.owner !== undefined) {
    const moved = changeBatchOwner(res, project, id, args.owner, args.role === undefined);
    project = moved.project;
    changes.push(moved.change);
    roleCleared = moved.roleCleared;
  }
  if (args.role !== undefined) {
    project = setAnnotationRole(project, id, args.role);
    changes.push(
      args.role === null ? 'no role' : `role "${annotationRoleName(project, id)}"`,
    );
  }
  return {
    project,
    annotationId: id,
    changes,
    rowAliases,
    ...(roleCleared ? { roleCleared } : {}),
  };
}

// ---------------------------------------------------------------------------
// create_arrow

export interface CreateArrowArgs {
  readonly from: string;
  readonly to: string;
  readonly style?: Parameters<typeof createArrow>[1]['style'];
  readonly name?: string | null | undefined;
  /** Present only to be refused: the route of an arrow belongs to the person. */
  readonly points?: unknown;
}

/** The `points` of an arrow are never accepted from the batch or a plugin result. */
export function refuseArrowPoints(op: { readonly points?: unknown }): void {
  if (op.points !== undefined) {
    refuse(
      'invalid-arguments',
      "`points` is not accepted: the arrow's route belongs to the person (the server only provides the endpoints and the style)",
    );
  }
}

/** `create_arrow` between two markings. */
export function createBatchArrow(
  res: Pick<AnnotationResolver, 'marking'>,
  p: Project,
  args: CreateArrowArgs,
): {
  readonly project: Project;
  readonly id: string;
  readonly from: string;
  readonly to: string;
} {
  refuseArrowPoints(args);
  const from = res.marking(args.from);
  const to = res.marking(args.to);
  const id = crypto.randomUUID();
  const project = createArrow(p, {
    id,
    from,
    to,
    ...(args.style !== undefined ? { style: args.style } : {}),
    ...(args.name !== undefined ? { name: args.name } : {}),
  });
  return { project, id, from, to };
}
