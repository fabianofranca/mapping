import { checkSimpleValue } from './fieldValues';
import { fail } from './errors';
import { fold } from './fold';
import { annotationOf, projectIndex } from './projectIndex';
import { isRecord } from './refs';
import type { SpecAnnotationType, SpecColumn, SpecField } from './spec';
import {
  fieldOf,
  findSpecType,
  unknownFieldAmong,
  type ResolvedType,
} from './specLookup';
import { sameFieldValue } from './specStyles';
import { SECTION_KEY, columnsDetached, isSectionRow, resetColumns } from './tableColumns';
import {
  emptyOf,
  isEmptyStored,
  styleLinkedValue,
  styleOf,
  styleOverrides,
  valuesDetached,
  valuesWithStyle,
} from './styleResolve';
import { defaultFieldValue } from './typed';
import type {
  Annotation,
  AnnotationTypeRef,
  JsonValue,
  Project,
  Style,
  TableColumns,
  TypedValues,
} from './types';

// Type styles (v30, stage #4147): the operations. A style is a named set of values of one annotation type's own
// fields, kept in the project; an annotation uses at most one (`annotation.style`). A linked field follows the style
// until the annotation stores a value of its own (an override); a copied field is written once, when the annotation is
// created with the style or gets it. Every function is pure and immutable and returns a new project, so one call is
// one undo entry. See docs/ARCHITECTURE.md, "Specializations in the project and typed annotations".

/** What the operations need from outside the model: the id of a new table row. */
export interface StyleOptions {
  readonly newId?: () => string;
}

const idFactory = (options: StyleOptions): (() => string) =>
  options.newId ?? (() => crypto.randomUUID());

/** A project with `styles` replaced; an empty list is not kept (the key is absent when there are none). */
export function withStyles(p: Project, styles: readonly Style[]): Project {
  if (styles.length > 0) return { ...p, styles };
  const { styles: _styles, ...rest } = p;
  void _styles;
  return rest;
}

/** The style `id`; fails with `unknown-style`. */
export function requireStyle(p: Project, id: string): Style {
  return projectIndex(p).styles.get(id) ?? fail('unknown-style', id);
}

function requireSpecType(p: Project, ref: AnnotationTypeRef): ResolvedType {
  return findSpecType(p, ref) ?? fail('unknown-type', `${ref.specId}/${ref.typeId}`);
}

/** The name trimmed; fails when empty (`style-name-empty`) or used by another style of the type (`style-name-taken`). */
function checkedName(p: Project, type: AnnotationTypeRef, name: string, selfId?: string) {
  const text = name.trim();
  if (text === '') fail('style-name-empty', name);
  const key = fold(text);
  const siblings = projectIndex(p).stylesByType.get(`${type.specId}\u0000${type.typeId}`);
  if (siblings?.some((s) => s.id !== selfId && fold(s.name.trim()) === key)) {
    fail('style-name-taken', text);
  }
  return text;
}

/** A table of a style's value: the field, or a nested `table` column (`formatVersion` 34). */
interface StyleTable {
  readonly key: string;
  readonly columns: readonly SpecColumn[];
}

/**
 * The rows of a table value for a style: objects, each with a text `_id` (a new one when missing), cells valid; a
 * nested table's rows are checked the same way, at every level. `path` is the dotted name used in the errors.
 */
function checkedRows(
  table: StyleTable,
  value: JsonValue,
  newId: () => string,
  path: string = table.key,
): JsonValue {
  if (!Array.isArray(value)) fail('invalid-value', path);
  return value.map((row): JsonValue => {
    if (!isRecord(row)) return fail('invalid-value', path);
    const cells: Record<string, JsonValue> = {
      _id: typeof row._id === 'string' && row._id !== '' ? row._id : newId(),
    };
    for (const column of table.columns) {
      const cell = row[column.key];
      if (cell === undefined || isEmptyStored(cell, column)) continue;
      cells[column.key] = checkedField(column, cell, newId, `${path}.${column.key}`);
    }
    return cells;
  });
}

/**
 * An object value for a style (one value, decision 15): a record whose keys the object declares and whose inner values
 * its fields accept; an empty inner value is dropped, a table inside keeps rows with an `_id`.
 */
function checkedObject(
  object: { readonly fields: readonly SpecColumn[] },
  value: JsonValue,
  newId: () => string,
  path: string,
): JsonValue {
  if (!isRecord(value)) return fail('invalid-value', path);
  const result: Record<string, JsonValue> = {};
  for (const [key, inner] of Object.entries(value)) {
    const at = `${path}.${key}`;
    const field =
      object.fields.find((f) => f.key === key) ?? unknownFieldAmong(at, object.fields);
    if (isEmptyStored(inner, field)) continue;
    result[key] = checkedField(field, inner, newId, at);
  }
  return result;
}

/** One non-empty value of a style, checked against its field or column; `at` is the dotted name used in the errors. */
function checkedField(
  field: SpecColumn,
  value: JsonValue,
  newId: () => string,
  at: string,
): JsonValue {
  if (field.type === 'ref') return fail('style-ref-field', at);
  if (field.type === 'tagSet') return fail('style-tag-field', at);
  if (field.type === 'object') return checkedObject(field, value, newId, at);
  if (field.type === 'table') return checkedRows(field, value, newId, at);
  const problem = checkSimpleValue(field, value);
  if (problem) fail(problem, at);
  return value;
}

/**
 * The rows of a `customColumns` table value for a style: the cells keep the ids of the style's list (or the declared
 * columns) and are never converted or dropped when they do not fit (they become a pending item on the annotation);
 * a section row stays only when the table declares `sections`.
 */
function checkedCustomRows(
  field: SpecField,
  value: JsonValue,
  newId: () => string,
  columns: TableColumns | undefined,
): JsonValue {
  if (!Array.isArray(value)) fail('invalid-value', field.key);
  const ids = new Set(
    (columns?.[field.key] ?? []).map((c) => c.id).concat(declaredIds(field)),
  );
  const sections = field.type === 'table' && field.sections === true;
  return value.map((row) => customRow(field.key, row, newId, ids, sections));
}

/** One row of `checkedCustomRows`: a section row (only when the table has `sections`) or a data row of known ids. */
function customRow(
  key: string,
  row: JsonValue,
  newId: () => string,
  ids: ReadonlySet<string>,
  sections: boolean,
): JsonValue {
  if (!isRecord(row)) return fail('invalid-value', key);
  const cells: Record<string, JsonValue> = {
    _id: typeof row._id === 'string' && row._id !== '' ? row._id : newId(),
  };
  if (isSectionRow(row)) {
    if (!sections) fail('invalid-value', key);
    cells[SECTION_KEY] = String(row[SECTION_KEY]);
    return cells;
  }
  for (const [id, cell] of Object.entries(row)) {
    if (id !== '_id' && ids.has(id) && !isEmptyCell(cell)) cells[id] = cell;
  }
  return cells;
}

function isEmptyCell(cell: JsonValue | undefined): boolean {
  return cell === undefined || cell === null || cell === '';
}

function declaredIds(field: SpecField): string[] {
  return field.type === 'table' ? field.columns.map((c) => c.key) : [];
}

/** One value of a style, checked against its field. */
function checkedValue(
  field: SpecField,
  value: JsonValue,
  newId: () => string,
  columns?: TableColumns,
): JsonValue {
  if (field.type === 'table' && field.customColumns === true) {
    return checkedCustomRows(field, value, newId, columns);
  }
  return checkedField(field, value, newId, field.key);
}

/**
 * The values a style stores: only what it sets. A key that is not a field of the type fails (`unknown-field`), so does a
 * `ref` field (`style-ref-field`) and a value the field refuses; an empty value is dropped; a table's rows get an `_id`.
 */
function checkedValues(
  type: SpecAnnotationType,
  values: TypedValues,
  newId: () => string,
  columns?: TableColumns,
): TypedValues {
  const result: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = fieldOf(type, key) ?? unknownFieldAmong(key, type.fields);
    if (field.type === 'ref') fail('style-ref-field', key);
    if (field.type === 'tagSet') fail('style-tag-field', key);
    if (isEmptyStored(value, field)) continue;
    result[key] = checkedValue(field, value, newId, columns);
  }
  return result;
}

export interface NewStyleArgs {
  readonly id: string;
  readonly type: AnnotationTypeRef;
  readonly name: string;
  /** What the style sets, by field key (the rows of a table need no `_id`). */
  readonly values: TypedValues;
}

/**
 * Creates a style of a type an applied specialization declares. Fails with `duplicate-id`, `unknown-type`,
 * `style-name-empty`, `style-name-taken`, and the value errors of `checkedValues`.
 */
export function createStyle(
  p: Project,
  args: NewStyleArgs,
  options: StyleOptions = {},
): Project {
  if (projectIndex(p).styles.has(args.id)) fail('duplicate-id', args.id);
  const { type } = requireSpecType(p, args.type);
  const name = checkedName(p, args.type, args.name);
  const style: Style = {
    id: args.id,
    name,
    type: { specId: args.type.specId, typeId: args.type.typeId },
    values: checkedValues(type, args.values, idFactory(options)),
  };
  return withStyles(p, [...(p.styles ?? []), style]);
}

/** What `updateStyle` changes: the name, and/or the whole set of values (a key left out is no longer set). */
export interface StylePatch {
  readonly name?: string;
  readonly values?: TypedValues;
}

/** The linked fields `next` sets that `before` did not (a new key, or one that was invalid or empty). */
function gainedLinkedFields(
  type: SpecAnnotationType,
  before: Style,
  next: Style,
): SpecField[] {
  return type.fields.filter(
    (field) =>
      styleLinkedValue(next, field) !== undefined &&
      styleLinkedValue(before, field) === undefined,
  );
}

/**
 * The annotation without the stored values of `fields` that the person never chose: empty, or equal to the field's
 * spec `default` (decision 19). Any other value stays as an override.
 */
function clearUnchosen(a: Annotation, fields: readonly SpecField[]): Annotation {
  if (a.values === null) return a;
  const values: Record<string, JsonValue> = { ...a.values };
  for (const field of fields) {
    const stored = values[field.key];
    if (
      isEmptyStored(stored, field) ||
      sameFieldValue(field, stored, defaultFieldValue(field))
    ) {
      values[field.key] = emptyOf(field);
    }
  }
  return { ...a, values };
}

/**
 * Renames a style and/or replaces its values, for every user, in one project. A linked key the style gains is cleared
 * on the users that never chose a value for it (empty, or equal to the field's `default`); any other stored value stays
 * as an override (decision 19). Changing the values needs the style's type to be declared (`unknown-type`).
 */
export function updateStyle(
  p: Project,
  styleId: string,
  patch: StylePatch,
  options: StyleOptions = {},
): Project {
  const style = requireStyle(p, styleId);
  const name =
    patch.name === undefined
      ? style.name
      : checkedName(p, style.type, patch.name, style.id);
  const resolved = patch.values === undefined ? null : requireSpecType(p, style.type);
  const values =
    resolved === null || patch.values === undefined
      ? style.values
      : checkedValues(resolved.type, patch.values, idFactory(options), style.columns);
  const next: Style = { ...style, name, values };
  const styles = (p.styles ?? []).map((s) => (s.id === styleId ? next : s));
  const gained = resolved === null ? [] : gainedLinkedFields(resolved.type, style, next);
  if (gained.length === 0) return withStyles(p, styles);
  const users = new Set(
    (projectIndex(p).usersByStyle.get(styleId) ?? []).map((a) => a.id),
  );
  return {
    ...withStyles(p, styles),
    annotations: p.annotations.map((a) =>
      users.has(a.id) ? clearUnchosen(a, gained) : a,
    ),
  };
}

/** The annotation that leaves its style (decision 18): the style's linked values are written into the cleared fields. */
function detached(p: Project, a: Annotation, newId: () => string): Annotation {
  const { style: _style, columns: _columns, ...rest } = a;
  void _style;
  void _columns;
  // The resolved columns of the style stay with the annotation (decision 16).
  const columns = columnsDetached(p, a);
  const kept = columns === undefined ? rest : { ...rest, columns };
  const style = styleOf(p, a);
  const type = a.type === null ? null : findSpecType(p, a.type);
  if (style === undefined || type === null || a.values === null) return kept;
  return { ...kept, values: valuesDetached(a.values, type.type, style, newId) };
}

/** Detach (decision 18): the annotation writes its style's linked values into the fields it stored empty and leaves the style. */
export function detachStyle(
  p: Project,
  annotationId: string,
  options: StyleOptions = {},
): Project {
  const a = annotationOf(p, annotationId);
  if (a.style === undefined) return p;
  const next = detached(p, a, idFactory(options));
  return {
    ...p,
    annotations: p.annotations.map((x) => (x.id === annotationId ? next : x)),
  };
}

/**
 * Deletes a style after detaching every annotation that uses it, in one project, so no look changes (decision 20).
 * Works on a style whose type is no longer declared (it only drops the link).
 */
export function deleteStyle(
  p: Project,
  styleId: string,
  options: StyleOptions = {},
): Project {
  requireStyle(p, styleId);
  const newId = idFactory(options);
  const annotations = p.annotations.map((a) =>
    a.style === styleId ? detached(p, a, newId) : a,
  );
  return {
    ...withStyles(
      p,
      (p.styles ?? []).filter((s) => s.id !== styleId),
    ),
    annotations,
  };
}

/** The typed annotation, its type and the style, checked to belong together. */
function styledTarget(p: Project, annotationId: string, styleId: string) {
  const a = annotationOf(p, annotationId);
  if (a.type === null || a.values === null) fail('not-typed', annotationId);
  const style = requireStyle(p, styleId);
  if (style.type.specId !== a.type.specId || style.type.typeId !== a.type.typeId) {
    fail('style-type-mismatch', styleId);
  }
  return { a, values: a.values, style, type: requireSpecType(p, a.type).type };
}

/**
 * Applies a style to an annotation of its type (decision 17): sets `style`, clears the linked fields the style sets and
 * writes the copied ones only where the annotation's value is empty. An annotation that already used a style leaves it
 * first (detach), so what the new style does not set keeps its look. Applying the style it already has resets it.
 */
export function applyStyle(
  p: Project,
  annotationId: string,
  styleId: string,
  options: StyleOptions = {},
): Project {
  const { a, style, type } = styledTarget(p, annotationId, styleId);
  const newId = idFactory(options);
  const detachedBase = detached(p, a, newId);
  // The columns the new style sets replace the annotation's own copy of them (applying a style resets what it sets).
  const { columns: ownColumns, ...base } = detachedBase;
  const kept = Object.entries(ownColumns ?? {}).filter(
    ([k]) => style.columns?.[k] === undefined,
  );
  const next: Annotation = {
    ...base,
    values: valuesWithStyle(base.values ?? {}, type, style, newId, true),
    style: styleId,
    ...(kept.length === 0 ? {} : { columns: Object.fromEntries(kept) }),
  };
  return {
    ...p,
    annotations: p.annotations.map((x) => (x.id === annotationId ? next : x)),
  };
}

/** An annotation with its stored `keys` cleared (the field follows the style again). */
function withCleared(p: Project, annotationId: string, keys: readonly string[]): Project {
  if (keys.length === 0) return p;
  const a = annotationOf(p, annotationId);
  const type = a.type === null ? null : findSpecType(p, a.type);
  if (type === null || a.values === null) return p;
  const style = styleOf(p, a);
  const values: Record<string, JsonValue> = { ...a.values };
  for (const key of keys) {
    const field = fieldOf(type.type, key);
    // A table the style only sets columns for has no linked value: its rows are the note's data, the reset keeps them (CL2, R126.9).
    if (field && style !== undefined && styleLinkedValue(style, field) !== undefined)
      values[key] = emptyOf(field);
  }
  const next: Annotation = { ...a, values };
  return {
    ...p,
    annotations: p.annotations.map((x) => (x.id === annotationId ? next : x)),
  };
}

/** The annotation without its own `columns` of `keys` (or of every field when `keys` is `null`): it follows its style. */
function withoutOwnColumns(
  p: Project,
  annotationId: string,
  keys: readonly string[] | null,
): Project {
  const a = annotationOf(p, annotationId);
  if (a.columns === undefined) return p;
  let next = p;
  for (const key of keys ?? Object.keys(a.columns))
    next = resetColumns(next, annotationId, key);
  return next;
}

/** The annotation, which must use a style that exists (`unknown-style` when it uses none or a missing one). */
function styledAnnotation(p: Project, annotationId: string): Annotation {
  const a = annotationOf(p, annotationId);
  if (a.style === undefined || !projectIndex(p).styles.has(a.style)) {
    fail('unknown-style', annotationId);
  }
  return a;
}

/**
 * The fields whose own `columns` a reset drops: the ones whose own value is cleared (`cleared`) and the ones the style
 * sets columns for. A table the style sets nothing for keeps its own list, so its rows keep their cells.
 */
function columnKeysToReset(
  p: Project,
  a: Annotation,
  cleared: readonly string[],
): string[] {
  const style = a.style === undefined ? undefined : projectIndex(p).styles.get(a.style);
  return [...new Set([...cleared, ...Object.keys(style?.columns ?? {})])];
}

/** Reset of one field (decision 18): clears the annotation's own value of an overridden linked field. */
export function resetStyleField(p: Project, annotationId: string, key: string): Project {
  const a = styledAnnotation(p, annotationId);
  const type = a.type === null ? null : findSpecType(p, a.type);
  if (type === null) return p;
  if (!fieldOf(type.type, key)) unknownFieldAmong(key, type.type.fields);
  const cleared = styleOverrides(p, a, type.type).filter((k) => k === key);
  return withoutOwnColumns(
    withCleared(p, annotationId, cleared),
    annotationId,
    columnKeysToReset(p, a, cleared).filter((k) => k === key),
  );
}

/** Reset of the style (decision 18): clears every override, so the annotation follows its style in everything it sets. */
export function resetStyle(p: Project, annotationId: string): Project {
  const a = styledAnnotation(p, annotationId);
  const keys = styleOverrides(p, a);
  return withoutOwnColumns(
    withCleared(p, annotationId, keys),
    annotationId,
    columnKeysToReset(p, a, keys),
  );
}
