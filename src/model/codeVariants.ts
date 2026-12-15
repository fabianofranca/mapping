import type { SpecCode, SpecField } from './spec';
import {
  inheritedOutsideCase,
  slotsOutsideSignature,
  type ExpandModels,
} from './signatures/codeLink';
import type { Signature } from './signatures/types';
import type { JsonValue } from './types';

// `resolveCode` (formatVersion 9): the only place that applies the `variants` case to the `code` of
// a platform. Every per-annotation `code` reader (get_code_hints, find_by_code, the
// "Definition" in Details, get_marking) goes through it. Pure function, no browser.

/**
 * What `resolveCode` needs to read the case's own signature sheet: `read` gives the sheet cited by a `signature`
 * (or `null` if it is not available) and `models` is the platform's `fieldModels`. Without it, nothing is left out.
 */
export interface CaseSheets {
  readonly read: (ref: string) => Signature | null;
  readonly models?: ExpandModels | undefined;
}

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
 * replace the base's, and in `formatVersion` 16 so do `signature` and `ignore`; `params`,
 * `values`, `rows`, `calls`, `formats` and `slots` are added to them, key by key (the case's `calls` replaces the base's
 * for the same parameter: `ButtonDefaults.outlinedButtonColors`). Without `variants` returns the
 * `code` itself; never returns `variants`. With `sheets`, a case with its own readable `signature` does not inherit the
 * base `params` and `slots` its sheet lacks (`inheritedOutsideCase`, `slotsOutsideSignature`); without it, or with a case without its own sheet, the result is
 * the one above.
 */
export function resolveCode(
  code: SpecCode,
  values: Readonly<Record<string, JsonValue>> | null | undefined,
  fields: readonly SpecField[],
  sheets?: CaseSheets,
): SpecCode {
  const { variants, ...base } = code;
  if (variants === undefined) return code;
  const kase = chosenCase(variants, values, fields);
  if (kase === undefined) return base;
  return applyCase(base, kase, sheets);
}

/** The case's `symbol`, `path`, `notes`, `signature` and `ignore` replace; the rest is added, key by key. */
function applyCase(
  from: SpecCode,
  kase: NonNullable<SpecCode['variants']>['cases'][string],
  sheets: CaseSheets | undefined,
): SpecCode {
  const { symbol, path, notes, signature, ignore } = kase;
  const base = withoutInherited(from, kase, sheets);
  return {
    ...base,
    ...(symbol === undefined ? {} : { symbol }),
    ...(path === undefined ? {} : { path }),
    ...(notes === undefined ? {} : { notes }),
    ...(signature === undefined ? {} : { signature }),
    ...(ignore === undefined ? {} : { ignore }),
    ...merged(base, kase, 'params'),
    ...merged(base, kase, 'calls'),
    ...merged(base, kase, 'formats'),
    ...merged(base, kase, 'slots'),
    ...(kase.values === undefined ? {} : { values: { ...base.values, ...kase.values } }),
    // A case's `rows` entry replaces the base's for the same table key (`SPEC_ROWS_ICONS_FORMAT_VERSION`).
    ...(kase.rows === undefined ? {} : { rows: { ...base.rows, ...kase.rows } }),
  };
}

/** `{ key: { ...base[key], ...kase[key] } }` when the case brings the key; otherwise nothing. */
function merged<K extends 'params' | 'calls' | 'formats' | 'slots'>(
  base: SpecCode,
  kase: { readonly [P in K]?: Record<string, string> | undefined },
  key: K,
): { [P in K]?: Record<string, string> } {
  const own = kase[key];
  return own === undefined
    ? {}
    : ({ [key]: { ...base[key], ...own } } as { [P in K]?: Record<string, string> });
}

/**
 * The base without the `params` and `slots` the case's own sheet lacks (`inheritedOutsideCase`,
 * `slotsOutsideSignature`); the base itself without a sheet. The case's own entries always stay.
 */
function withoutInherited(
  base: SpecCode,
  kase: NonNullable<SpecCode['variants']>['cases'][string],
  sheets: CaseSheets | undefined,
): SpecCode {
  const sheet =
    kase.signature === undefined ? null : (sheets?.read(kase.signature) ?? null);
  if (sheet === null) return base;
  const params = withoutKeys(
    base.params,
    new Set(inheritedOutsideCase(base, kase, sheet, sheets?.models).map((o) => o.field)),
  );
  const own = kase.slots ?? {};
  const inherited = Object.fromEntries(
    Object.entries(base.slots ?? {}).filter(([id]) => !Object.hasOwn(own, id)),
  );
  const slots = withoutKeys(
    base.slots,
    new Set(slotsOutsideSignature(sheet, inherited).map((o) => o.id)),
  );
  return {
    ...base,
    ...(params === undefined ? {} : { params }),
    ...(slots === undefined ? {} : { slots }),
  };
}

/** The map without the `left` keys (`undefined` stays `undefined`). */
function withoutKeys(
  map: Readonly<Record<string, string>> | undefined,
  left: ReadonlySet<string>,
): Record<string, string> | undefined {
  if (map === undefined || left.size === 0)
    return map === undefined ? undefined : { ...map };
  return Object.fromEntries(Object.entries(map).filter(([key]) => !left.has(key)));
}
