import { isRecord } from './isRecord';
import { personValueProblem } from './personValue';
import { isIsoDate, type SpecColumn, type SpecSimpleColumn } from './spec';
import { isColorValue, isIconValue } from './specStyles';
import type { JsonValue } from './types';

// The value rules of one simple field: what is empty and what a non-empty value must look like. A leaf, so
// `typed.ts` (which re-exports them) and the style files can both use it.

/**
 * Empty field: `null`, absent or empty text. Given the `object` field (or column) the value belongs to, an object is
 * empty when every inner value is (an inner table with no rows, an inner object with only empty values); without it a
 * record is never empty, so a reference keeps being a value.
 */
export function isEmptyValue(
  value: JsonValue | undefined,
  field?: { readonly type: string; readonly fields?: readonly SpecColumn[] },
): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (isListField(field)) return isEmptyList(value);
  return (
    field?.type === 'object' &&
    isRecord(value) &&
    isEmptyObject(value, field.fields ?? [])
  );
}

/** A field whose value is a list of its own: a `person` (`multiple`) and a `tagSet`. */
function isListField(field: { readonly type: string } | undefined): boolean {
  return field?.type === 'person' || field?.type === 'tagSet';
}

/** An object is empty when every inner value is and it holds no key the fields do not name. */
function isEmptyObject(
  value: Readonly<Record<string, JsonValue | undefined>>,
  inners: readonly SpecColumn[],
): boolean {
  return (
    inners.every((inner) => isEmptyInner(inner, value[inner.key])) &&
    Object.keys(value).every((key) => inners.some((f) => f.key === key))
  );
}

/** `[]`: a `person` field's `multiple` list with nobody in it (a single one never holds a list, so `[]` there is the same empty). */
function isEmptyList(value: JsonValue): boolean {
  return Array.isArray(value) && value.length === 0;
}

/** An inner value is empty as a field's is, and a table with no rows is empty too. */
function isEmptyInner(field: SpecColumn, value: JsonValue | undefined): boolean {
  if (field.type === 'table')
    return value === undefined || value === null || isEmptyList(value);
  return isEmptyValue(value, field);
}

/** Empty for a given field: `isEmptyValue(value, field)` (the field is the first argument here, as the callers hold it). */
export function isEmptyFieldValue(
  field: { readonly type: string; readonly fields?: readonly SpecColumn[] },
  value: JsonValue | undefined,
): boolean {
  return isEmptyValue(value, field);
}

/** The value of a `tagSet` field: a list of non-empty ids with no repeats (whether each is a tag is `unknown-tag`). */
export function isTagIdList(value: JsonValue | undefined): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && id !== '') &&
    new Set(value).size === value.length
  );
}

export type ValueProblem = 'invalid-value' | 'unknown-option';

type Check = (field: SpecSimpleColumn, value: JsonValue) => ValueProblem | null;

const ok = (valid: boolean): ValueProblem | null => (valid ? null : 'invalid-value');

function checkEnum(field: SpecSimpleColumn, value: JsonValue): ValueProblem | null {
  if (field.type !== 'enum' || typeof value !== 'string') return 'invalid-value';
  return field.options.includes(value) ? null : 'unknown-option';
}

/** One check per simple field type: `null` when the value fits. */
const CHECKS: { readonly [T in SpecSimpleColumn['type']]: Check } = {
  string: (_field, value) => ok(typeof value === 'string'),
  number: (_field, value) => ok(typeof value === 'number' && Number.isFinite(value)),
  date: (_field, value) => ok(typeof value === 'string' && isIsoDate(value)),
  enum: checkEnum,
  color: (_field, value) => ok(isColorValue(value)),
  icon: (_field, value) => ok(isIconValue(value)),
  person: (field, value) =>
    personValueProblem(field.type === 'person' && field.multiple === true, value),
  tagSet: (_field, value) => ok(isTagIdList(value)),
};

/** Checks a non-empty value against a simple field (or column). */
export function checkSimpleValue(
  field: SpecSimpleColumn,
  value: JsonValue,
): ValueProblem | null {
  return CHECKS[field.type](field, value);
}
