// The axes of an import (decision 13 of #3088): what the library already declares, the new axes in the order of
// the documents, and `modes` rewritten as `axes` when a second axis arrives. Pure, no browser or Node API.

import { MODE_AXIS, isPerModeValue } from '../components/tokens';

/** The tokens a library already has (the parts the import reads). */
export interface CurrentTokens {
  readonly modes?: readonly string[] | undefined;
  readonly axes?: Readonly<Record<string, readonly string[]>> | undefined;
  readonly values?: Readonly<Record<string, unknown>> | undefined;
}

export interface AxisPlan {
  /** Axis → its entries: the library's first, then the new ones in the order of the documents. */
  readonly entries: ReadonlyMap<string, readonly string[]>;
  /** What the result declares: `modes` as the library wrote it, or `axes`. */
  readonly declared:
    | { readonly modes: readonly string[] }
    | { readonly axes: Readonly<Record<string, readonly string[]>> }
    | Record<string, never>;
  readonly added: readonly string[];
  /** The library's `modes` is now `axes.mode`: its per-mode values must be rewritten. */
  readonly rewritten: boolean;
}

export type AxisPlanResult =
  | { readonly ok: true; readonly plan: AxisPlan }
  | { readonly ok: false; readonly message: string };

function existingAxes(
  current: CurrentTokens | undefined,
): Map<string, readonly string[]> {
  if (current?.modes !== undefined) return new Map([[MODE_AXIS, current.modes]]);
  return new Map(Object.entries(current?.axes ?? {}));
}

const sameEntries = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((entry) => b.includes(entry));

function declaredOf(
  usesModes: boolean,
  entries: ReadonlyMap<string, readonly string[]>,
  added: readonly string[],
): AxisPlan['declared'] {
  if (usesModes && added.length === 0) return { modes: entries.get(MODE_AXIS) ?? [] };
  return entries.size === 0 ? {} : { axes: Object.fromEntries(entries) };
}

/** The axes of the result, or the message of the axis the library declares with other entries. */
export function planAxes(
  current: CurrentTokens | undefined,
  documentAxes: ReadonlyMap<string, readonly string[]>,
): AxisPlanResult {
  const entries = existingAxes(current);
  const added: string[] = [];
  for (const [axis, wanted] of documentAxes) {
    const declared = entries.get(axis);
    if (declared === undefined) {
      entries.set(axis, wanted);
      added.push(axis);
    } else if (!sameEntries(declared, wanted)) {
      return {
        ok: false,
        message: `the axis "${axis}" has the entries ${declared.join(', ')} in the library and ${wanted.join(', ')} in the documents: pass one document for each entry the library declares`,
      };
    }
  }
  const usesModes = current?.modes !== undefined;
  const rewritten = usesModes && added.length > 0;
  return {
    ok: true,
    plan: { entries, declared: declaredOf(usesModes, entries, added), added, rewritten },
  };
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A value of a `modes` library as the library reads it under `axes`: a per-mode object becomes `$axis: mode`. */
function asAxisValue(value: unknown, modes: readonly string[]): unknown {
  if (!isObject(value) || '$token' in value) return value;
  if ('$axis' in value)
    return mapFields(value, modes, (branch) => asAxisValue(branch, modes), ['$axis']);
  if (isPerModeValue(value, modes)) {
    return {
      $axis: MODE_AXIS,
      ...mapFields(value, modes, (branch) => asAxisValue(branch, modes), []),
    };
  }
  return mapFields(value, modes, (field) => asAxisValue(field, modes), []);
}

function mapFields(
  object: Json,
  _modes: readonly string[],
  map: (value: unknown) => unknown,
  keep: readonly string[],
): Json {
  return Object.fromEntries(
    Object.entries(object).map(([key, value]) => [
      key,
      keep.includes(key) ? value : map(value),
    ]),
  );
}

/** A token entry (with its `$value` wrapper, if any) read under `axes` instead of `modes`. */
export function entryAsAxes(entry: unknown, modes: readonly string[]): unknown {
  if (isObject(entry) && '$value' in entry) {
    return { ...entry, $value: asAxisValue(entry.$value, modes) };
  }
  return asAxisValue(entry, modes);
}
