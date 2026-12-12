import { checkSimpleValue, isEmptyValue } from './fieldValues';
import { isRecord } from './isRecord';
import { memoByProject, projectIndex } from './projectIndex';
import type { SpecAnnotationType, SpecColumn, SpecField } from './spec';
import { findSpecType } from './specLookup';
import { isLinkedField } from './specStyles';
import type { Annotation, JsonValue, Project, Style, TypedValues } from './types';

// Type styles (v30, stage #4147): what an annotation's field means once its style is read. A style sets values
// for the fields of one type; a linked field follows it until the annotation stores a value of its own (an
// override). Pure and free of browser APIs (the MCP server reuses it). The operations that change styles and
// annotations are in `styles.ts`; the helpers both need are here.

/** Where a resolved value comes from: what the annotation stores, or the style it uses. */
export type ValueSource = 'marking' | 'style';

/** One field's meaning: the value and where it comes from. */
export interface ResolvedValue {
  readonly value: JsonValue;
  readonly from: ValueSource;
}

/** The meaning of every field of a typed annotation, by field key, in the type's order. */
export type ResolvedValues = Readonly<Record<string, ResolvedValue>>;

/**
 * Empty for a style: `null`, absent, `''`, a table without rows, or (given its `object` field) an object whose inner
 * values are all empty.
 */
export function isEmptyStored(
  value: JsonValue | undefined,
  field?: Parameters<typeof isEmptyValue>[1],
): boolean {
  return isEmptyValue(value, field) || (Array.isArray(value) && value.length === 0);
}

/** The empty value a field stores when it follows a style (or has nothing): `[]` for a table, `null` otherwise. */
export function emptyOf(field: SpecField): JsonValue {
  return field.type === 'table' ? [] : null;
}

/** A cell of a style's row that its column accepts (a `ref` cell never; a nested table's rows, an object, at every level). */
function validCell(column: SpecColumn, cell: JsonValue): boolean {
  if (column.type === 'ref') return false;
  if (column.type === 'object') return validObject(column, cell);
  if (column.type === 'table') return validRows(column, cell);
  return checkSimpleValue(column, cell) === null;
}

/** An empty cell of a style's row: no value, or no rows in a `table` column (`[]` in a simple column is not empty). */
function emptyCell(column: SpecColumn, cell: JsonValue | undefined): boolean {
  return column.type === 'table' ? isEmptyStored(cell) : isEmptyValue(cell, column);
}

/** An object value of a style: a record whose keys are declared and whose values each inner field accepts (no `ref`). */
function validObject(
  object: { readonly fields: readonly SpecColumn[] },
  value: JsonValue,
): boolean {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([key, inner]) => {
    const field = object.fields.find((f) => f.key === key);
    return field !== undefined && (emptyCell(field, inner) || validCell(field, inner));
  });
}

/** A `table` value whose every row is an object with a text `_id` and whose cells are valid (a `ref` cell stays empty). */
function validRows(
  table: { readonly columns: readonly SpecColumn[] },
  value: JsonValue,
): boolean {
  if (!Array.isArray(value)) return false;
  return value.every((row) => {
    if (!isRecord(row) || typeof row._id !== 'string') return false;
    return table.columns.every((column) => {
      const cell = row[column.key];
      return cell === undefined || emptyCell(column, cell) || validCell(column, cell);
    });
  });
}

/**
 * Whether `value` is a value the field accepts in a style: a simple value that passes the field's check, or the rows
 * of a table. A `ref` field never has one. Empty values are not asked about (a style holds only what it sets).
 */
export function styleValueValid(field: SpecField, value: JsonValue): boolean {
  if (field.type === 'ref') return false;
  if (field.type === 'object') return validObject(field, value);
  if (field.type === 'table') return validRows(field, value);
  return checkSimpleValue(field, value) === null;
}

/** The style's value for the field when it sets one that the field still accepts; otherwise `undefined`. */
export function styleSetValue(style: Style, field: SpecField): JsonValue | undefined {
  const value = style.values[field.key];
  if (value === undefined || isEmptyStored(value, field)) return undefined;
  return styleValueValid(field, value) ? value : undefined;
}

/** The value the style gives a LINKED field of its type (`styleSetValue` limited to `isLinkedField`). */
export function styleLinkedValue(style: Style, field: SpecField): JsonValue | undefined {
  return isLinkedField(field) ? styleSetValue(style, field) : undefined;
}

/** The style the annotation uses, when it is a style of the annotation's own type. */
export function styleOf(p: Project, a: Annotation): Style | undefined {
  if (a.style === undefined || a.type === null) return undefined;
  const style = projectIndex(p).styles.get(a.style);
  const same =
    style !== undefined &&
    style.type.specId === a.type.specId &&
    style.type.typeId === a.type.typeId;
  return same ? style : undefined;
}

function resolveField(
  field: SpecField,
  stored: JsonValue | undefined,
  style: Style | undefined,
): ResolvedValue {
  if (!isEmptyStored(stored, field)) return { value: stored ?? null, from: 'marking' };
  const fromStyle = style === undefined ? undefined : styleLinkedValue(style, field);
  if (fromStyle !== undefined) return { value: fromStyle, from: 'style' };
  return { value: stored ?? null, from: 'marking' };
}

const byAnnotation = memoByProject(
  () => new WeakMap<Annotation, { type: SpecAnnotationType; values: ResolvedValues }>(),
);

/**
 * The meaning of each field of a typed annotation (decision 15), in order: the stored value when it is not empty (read
 * as `marking`); else, when the annotation has a style of its type, the field is linked and the style holds a valid
 * non-empty value, the style's value (read as `style`); else the stored (empty) value. Memoized by project version.
 */
export function resolvedValues(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType,
): ResolvedValues {
  const cache = byAnnotation(p);
  const hit = cache.get(annotation);
  if (hit !== undefined && hit.type === type) return hit.values;
  const style = styleOf(p, annotation);
  const stored = annotation.values ?? {};
  const values: Record<string, ResolvedValue> = {};
  for (const field of type.fields) {
    values[field.key] = resolveField(field, stored[field.key], style);
  }
  cache.set(annotation, { type, values });
  return values;
}

/** The resolved values as plain field values: what a reader of meaning (drawing, display, hints) wants. */
export function resolvedPlain(
  p: Project,
  annotation: Annotation,
  type: SpecAnnotationType,
): Record<string, JsonValue> {
  const result: Record<string, JsonValue> = {};
  for (const [key, resolved] of Object.entries(resolvedValues(p, annotation, type))) {
    result[key] = resolved.value;
  }
  return result;
}

/** The annotation keeps its own `columns` of a table the style also sets columns for (it overrides the style's list). */
function overridesColumns(style: Style, annotation: Annotation, key: string): boolean {
  return (
    style.columns?.[key] !== undefined && (annotation.columns?.[key]?.length ?? 0) > 0
  );
}

/**
 * The keys of the linked fields the annotation overrides: the style sets them (with a valid value) and the annotation
 * stores a non-empty value of its own (decision 18). `[]` without a style. The "n changes" of the Style row is its length.
 */
export function styleOverrides(
  p: Project,
  annotation: Annotation,
  type?: SpecAnnotationType,
): string[] {
  const style = styleOf(p, annotation);
  const resolvedType =
    type ?? (annotation.type ? findSpecType(p, annotation.type)?.type : undefined);
  if (style === undefined || resolvedType === undefined) return [];
  const stored = annotation.values ?? {};
  return resolvedType.fields
    .filter(
      (field) =>
        (styleLinkedValue(style, field) !== undefined &&
          !isEmptyStored(stored[field.key], field)) ||
        overridesColumns(style, annotation, field.key),
    )
    .map((field) => field.key);
}

/** What `get_project` and the configuration window flag about a style (decision 13). */
export interface StyleState {
  /** No applied specialization declares the style's type (the style is kept and inert). */
  readonly orphan: boolean;
  /** The keys of values the style's fields refuse now (the resolution ignores them). */
  readonly invalidValues: readonly string[];
}

/** Whether the style still fits its type, and which of its values the type's fields no longer accept. */
export function styleState(p: Project, style: Style): StyleState {
  const resolved = findSpecType(p, style.type);
  if (resolved === null) return { orphan: true, invalidValues: [] };
  const invalid: string[] = [];
  for (const [key, value] of Object.entries(style.values)) {
    const field = resolved.type.fields.find((f) => f.key === key);
    if (isEmptyStored(value, field)) continue;
    if (field === undefined || !styleValueValid(field, value)) invalid.push(key);
  }
  return { orphan: false, invalidValues: invalid };
}

/**
 * A copy of a style's value that is safe to store in an annotation: a table's rows get new `_id`s, at every level,
 * including the tables inside an object.
 */
export function cloneStyleValue(value: JsonValue, newId: () => string): JsonValue {
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, cloneStyleValue(inner, newId)]),
    );
  }
  if (!Array.isArray(value)) return value;
  return value.map((row) => {
    if (!isRecord(row)) return row;
    const copy: Record<string, JsonValue> = { ...row, _id: newId() };
    for (const [key, cell] of Object.entries(row))
      if (key !== '_id') copy[key] = cloneStyleValue(cell, newId);
    return copy;
  });
}

/**
 * The values of an annotation that gets `style` (decisions 16 and 17): every linked field the style sets is stored
 * empty, so it follows the style; every copied field the style sets takes the style's value (new `_id`s for a table's
 * rows), only where the stored value is empty when `onlyEmpty` (applying to an existing annotation), always when
 * not (creating one). The fields the style does not set stay as they are.
 */
export function valuesWithStyle(
  values: TypedValues,
  type: SpecAnnotationType,
  style: Style,
  newId: () => string,
  onlyEmpty: boolean,
): TypedValues {
  const next: Record<string, JsonValue> = { ...values };
  for (const field of type.fields) {
    const set = styleSetValue(style, field);
    if (set === undefined) continue;
    if (isLinkedField(field)) next[field.key] = emptyOf(field);
    else if (!onlyEmpty || isEmptyStored(values[field.key], field)) {
      next[field.key] = cloneStyleValue(set, newId);
    }
  }
  return next;
}

/**
 * The values of an annotation that leaves `style` (decision 18, Detach): every linked field the style sets and the
 * annotation stores empty takes the style's value, so the look does not change.
 */
export function valuesDetached(
  values: TypedValues,
  type: SpecAnnotationType,
  style: Style,
  newId: () => string,
): TypedValues {
  const next: Record<string, JsonValue> = { ...values };
  for (const field of type.fields) {
    const set = styleLinkedValue(style, field);
    if (set !== undefined && isEmptyStored(values[field.key], field)) {
      next[field.key] = cloneStyleValue(set, newId);
    }
  }
  return next;
}
