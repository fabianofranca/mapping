import type { SpecCode, SpecField } from './spec';
import type { JsonValue } from './types';

// `resolveCode` (formatVersion 9): the only place that applies the `variants` case to the `code` of
// a platform. Every per-annotation `code` reader (get_code_hints, find_by_code, the
// "Definition" in Details, get_marking) goes through it. Pure function, no browser.

/** Value of the `variants.field` that chooses the case (the annotation's, else the field's enum `default`), or `undefined`. */
export function chosenValue(
  variants: { readonly field: string },
  values: Readonly<Record<string, JsonValue>> | null | undefined,
  fields: readonly SpecField[],
): string | undefined {
  const own = values?.[variants.field];
  if (typeof own === 'string' && own !== '') return own;
  const field = fields.find((f) => f.key === variants.field);
  return field?.type === 'enum' && field.default !== undefined && field.default !== ''
    ? field.default
    : undefined;
}

/**
 * The case that `variants` chooses for these values (a value with no case, or no value and no `default`, gives
 * `undefined`: the base applies). Shared by `resolveCode` and the accessibility.
 */
export function chosenCase<C>(
  variants: { readonly field: string; readonly cases: Readonly<Record<string, C>> },
  values: Readonly<Record<string, JsonValue>> | null | undefined,
  fields: readonly SpecField[],
): C | undefined {
  const value = chosenValue(variants, values, fields);
  return value !== undefined && Object.hasOwn(variants.cases, value)
    ? variants.cases[value]
    : undefined;
}

/**
 * The `code` of a platform for an annotation: the base with the `variants` case for the value of the
 * annotation in the chosen field (or the field's `default`) applied. The case's `symbol`, `path` and `notes`
 * replace the base's; `params`, `values`, `rows`, `calls`, `formats` and `slots` are added to them, key by key (the
 * case's `calls` replaces the base's for the same parameter: `ButtonDefaults.outlinedButtonColors`), and a `null` in
 * the case's `params` or `slots` (`SPEC_NO_SIGNATURES_FORMAT_VERSION`) removes the base's entry for that key. Without
 * `variants` returns the `code` itself; never returns `variants`.
 */
export function resolveCode(
  code: SpecCode,
  values: Readonly<Record<string, JsonValue>> | null | undefined,
  fields: readonly SpecField[],
): SpecCode {
  const { variants, ...base } = code;
  if (variants === undefined) return code;
  const kase = chosenCase(variants, values, fields);
  if (kase === undefined) return base;
  return applyCase(base, kase);
}

/** The case's `symbol`, `path` and `notes` replace; the rest is added, key by key. */
function applyCase(
  base: SpecCode,
  kase: NonNullable<SpecCode['variants']>['cases'][string],
): SpecCode {
  const { symbol, path, notes } = kase;
  const code: SpecCode = {
    ...base,
    ...(symbol === undefined ? {} : { symbol }),
    ...(path === undefined ? {} : { path }),
    ...(notes === undefined ? {} : { notes }),
    ...merged(base, kase, 'params'),
    ...merged(base, kase, 'calls'),
    ...merged(base, kase, 'formats'),
    ...merged(base, kase, 'slots'),
    ...(kase.values === undefined ? {} : { values: { ...base.values, ...kase.values } }),
    // A case's `rows` entry replaces the base's for the same table key (`SPEC_ROWS_ICONS_FORMAT_VERSION`).
    ...(kase.rows === undefined ? {} : { rows: { ...base.rows, ...kase.rows } }),
  };
  // A `null` that removed the last entry leaves no empty map behind.
  for (const key of ['params', 'slots'] as const) {
    if (code[key] !== undefined && Object.keys(code[key]).length === 0) delete code[key];
  }
  return code;
}

/**
 * `{ key: { ...base[key], ...kase[key] } }` when the case brings the key, without the entries the case sets to `null`;
 * otherwise nothing.
 */
function merged<K extends 'params' | 'calls' | 'formats' | 'slots'>(
  base: SpecCode,
  kase: { readonly [P in K]?: Readonly<Record<string, string | null>> | undefined },
  key: K,
): { [P in K]?: Record<string, string> } {
  const own = kase[key];
  if (own === undefined) return {};
  const map: Record<string, string> = { ...base[key] };
  for (const [name, value] of Object.entries(own)) {
    if (value === null) delete map[name];
    else map[name] = value;
  }
  return { [key]: map } as { [P in K]?: Record<string, string> };
}
