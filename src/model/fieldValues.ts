import { isRecord } from './isRecord';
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
  field?: Pick<SpecColumn, 'type'> & { readonly fields?: readonly SpecColumn[] },
): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (field?.type !== 'object' || !isRecord(value)) return false;
  return (
    (field.fields ?? []).every((inner) => isEmptyInner(inner, value[inner.key])) &&
    Object.keys(value).every((key) => (field.fields ?? []).some((f) => f.key === key))
  );
}

/** An inner value is empty as a field's is, and a table with no rows is empty too. */
function isEmptyInner(field: SpecColumn, value: JsonValue | undefined): boolean {
  if (field.type === 'table')
    return (
      value === undefined ||
      value === null ||
      (Array.isArray(value) && value.length === 0)
    );
  return isEmptyValue(value, field);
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
};

/** Checks a non-empty value against a simple field (or column). */
export function checkSimpleValue(
  field: SpecSimpleColumn,
  value: JsonValue,
): ValueProblem | null {
  return CHECKS[field.type](field, value);
}
