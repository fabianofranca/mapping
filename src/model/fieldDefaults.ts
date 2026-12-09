import type { FieldValue } from './components/componentFormat';

/** The part of a field (a specialization's or a loaded library's) that its starting value depends on. */
export interface DefaultableField {
  readonly key: string;
  readonly type: string;
  readonly default?: FieldValue;
  /** The inner fields of an `object`. */
  readonly fields?: readonly DefaultableField[];
}

/**
 * The starting value of each field: an `object` builds its value from the inner defaults, a `table` and a `ref` are
 * empty (`null`), the rest take their `default` (`null` with none). One rule for the drawing proof and for a new
 * instance.
 */
export function fieldDefaults(
  fields: readonly DefaultableField[],
): Record<string, FieldValue> {
  const values: Record<string, FieldValue> = {};
  for (const field of fields) {
    if (field.type === 'object') values[field.key] = fieldDefaults(field.fields ?? []);
    else
      values[field.key] =
        field.type === 'table' || field.type === 'ref' ? null : (field.default ?? null);
  }
  return values;
}
