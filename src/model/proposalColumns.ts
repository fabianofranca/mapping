import { z } from 'zod';
import { isRecord } from './isRecord';
import type { Change } from './proposal';
import { TABLE_COLUMN_TYPES } from './types';
import type { Annotation, JsonValue, Style, TableColumn, TableColumns } from './types';

// The custom columns in a proposal (stage #5100, A3, decision 24; formatVersion 20, `PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION`):
// the annotation's and the style's `columns.<field key>` field (the whole list of that table field, `null` = the
// holder's own list is dropped) and the `columns` of a created or removed annotation or style (`{ <field key>: list }`).
// An earlier reader would drop a created annotation's `columns` without a trace, so only 20 represents them (the
// refusal names the version, as with styles). This module only imports types from the other proposal modules (no
// runtime cycle). C2 adds the `tag` entity under the same version.

/** Prefix of the field that holds one table field's list of columns: `columns.<field key>`. */
export const COLUMNS_FIELD_PREFIX = 'columns.';

/** The field key of a `columns.<key>` field; `null` for any other field or an empty key. */
export function columnsFieldKey(field: string | null): string | null {
  if (field === null || !field.startsWith(COLUMNS_FIELD_PREFIX)) return null;
  const rest = field.slice(COLUMNS_FIELD_PREFIX.length);
  return rest === '' ? null : rest;
}

const hasColumns = (value: JsonValue): boolean =>
  isRecord(value) && isRecord(value.columns) && Object.keys(value.columns).length > 0;

/**
 * Does any change carry custom columns (formatVersion 20)? The `columns.<key>` field of an annotation or a style,
 * and a `columns` in the whole value of a created or removed annotation or style, count.
 */
export function usesColumns(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      (c.entity === 'annotation' || c.entity === 'style') &&
      (columnsFieldKey(c.field) !== null ||
        (c.kind === 'create' && hasColumns(c.to)) ||
        (c.kind === 'remove' && hasColumns(c.from))),
  );
}

/** One column of a list: `{ id, name, type }`, as the project stores it. */
const columnSchema = z
  .object({
    id: z.string().min(1, 'cannot be empty'),
    name: z.string().min(1, 'cannot be empty'),
    type: z.enum(TABLE_COLUMN_TYPES),
  })
  .strict();

/** The list of one table field's columns, at least one column. */
const listSchema = z.array(columnSchema).min(1, 'at least one column');

/** The value of a `columns.<key>` field: the list, or `null` for the holder's own list dropped. */
export const columnsFieldSchema: z.ZodType = listSchema.nullable();

/** The `columns` of a created or removed annotation or style: a list per field key. */
export const columnsWholeSchema: z.ZodType = z.record(z.string().min(1), listSchema);

const json = (value: unknown): JsonValue =>
  JSON.parse(JSON.stringify(value ?? null)) as JsonValue;

/** The current value of a `columns.<key>` field of an annotation or a style: the list, or `null` when it has none. */
export function columnsFieldValue(
  holder: Pick<Annotation | Style, 'columns'>,
  field: string,
): JsonValue | undefined {
  const key = columnsFieldKey(field);
  if (key === null) return undefined;
  return json(holder.columns?.[key] ?? null);
}

/** The field keys of the lists that differ between two holders, in the order of `after` and then those only `before` has. */
export function columnsFieldsChanged(
  before: Pick<Annotation | Style, 'columns'>,
  after: Pick<Annotation | Style, 'columns'>,
): string[] {
  const keys = new Set([
    ...Object.keys(after.columns ?? {}),
    ...Object.keys(before.columns ?? {}),
  ]);
  return [...keys].map((key) => `${COLUMNS_FIELD_PREFIX}${key}`);
}

/** The holder's `columns` with the field applied: a list sets it, `null` drops it (and the empty object is never kept). */
export function columnsWithField(
  columns: TableColumns | undefined,
  field: string,
  to: JsonValue,
): TableColumns | undefined | null {
  const key = columnsFieldKey(field);
  if (key === null) return null;
  const { [key]: _old, ...rest } = columns ?? {};
  void _old;
  const next: Record<string, readonly TableColumn[]> = rest;
  if (to !== null) {
    const parsed = listSchema.safeParse(to);
    if (!parsed.success) return null;
    next[key] = parsed.data as TableColumn[];
  }
  return Object.keys(next).length === 0 ? undefined : next;
}
