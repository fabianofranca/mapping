import { personValueProblem } from './personValue';
import { isIsoDate, type SpecSimpleColumn } from './spec';
import { isColorValue, isIconValue } from './specStyles';
import type { JsonValue } from './types';

// The value rules of one simple field: what is empty and what a non-empty value must look like. A leaf, so
// `typed.ts` (which re-exports them) and the style files can both use it.

/** Empty field: `null`, absent or empty text. */
export function isEmptyValue(value: JsonValue | undefined): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * Empty for a given field: `isEmptyValue`, and `[]` on a `person` field (a `multiple` list with nobody in it; a
 * single one never holds a list, so `[]` there is the same empty rather than a wrong shape).
 */
export function isEmptyFieldValue(
  field: { readonly type: string },
  value: JsonValue | undefined,
): boolean {
  return (
    isEmptyValue(value) ||
    (field.type === 'person' && Array.isArray(value) && value.length === 0)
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
};

/** Checks a non-empty value against a simple field (or column). */
export function checkSimpleValue(
  field: SpecSimpleColumn,
  value: JsonValue,
): ValueProblem | null {
  return CHECKS[field.type](field, value);
}
