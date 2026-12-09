import { isRecord } from './isRecord';
import type { SpecColumn } from './spec';
import type { JsonValue } from './types';

// Paths through object values (stage #4557, decisions 12 and 26): a path is the keys from a value down through objects,
// written `variant.category`. A top-level key never has a dot, so a key and a one-key path are the same text. Pure:
// no browser API.

/** A path as the list of its keys: a text is split at its dots, a list is kept. */
export function toPath(path: string | readonly string[]): readonly string[] {
  return typeof path === 'string' ? path.split('.') : path;
}

/** The dotted text of a path. */
export function pathText(path: readonly string[]): string {
  return path.join('.');
}

/** The value at `path` below `value` (through objects only); `undefined` when a step does not exist. */
export function getIn(
  value: JsonValue | undefined,
  path: readonly string[],
): JsonValue | undefined {
  let at: JsonValue | undefined = value;
  for (const key of path) {
    if (!isRecord(at)) return undefined;
    at = at[key];
  }
  return at;
}

/**
 * `value` with `path` set to `next`: every object along the path is copied (an absent or non-object step becomes
 * an object holding only the written key), nothing else changes and the given value is not written.
 */
export function setIn(
  value: JsonValue | undefined,
  path: readonly string[],
  next: JsonValue,
): JsonValue {
  const [key, ...rest] = path;
  if (key === undefined) return next;
  const holder: Record<string, JsonValue> = isRecord(value) ? { ...value } : {};
  holder[key] = setIn(holder[key], rest, next);
  return holder;
}

/** The inner fields an object column or field declares. */
export function innerFields(field: SpecColumn): readonly SpecColumn[] {
  return field.type === 'object' ? field.fields : [];
}

/**
 * The field or column at `path` in `fields`, going through objects only; `null` when a step names no field or goes
 * through a field that is not an object.
 */
export function columnAtPath(
  fields: readonly SpecColumn[],
  path: readonly string[],
): SpecColumn | null {
  const [key, ...rest] = path;
  const found = fields.find((f) => f.key === key);
  if (found === undefined) return null;
  return rest.length === 0 ? found : columnAtPath(innerFields(found), rest);
}
