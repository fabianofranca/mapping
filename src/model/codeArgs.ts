import { applyFormat, interpretsParamTargets, paramTarget } from './codeParams';
import {
  SPEC_VALUE_MAPPING_FORMAT_VERSION,
  type SpecCode,
  type SpecColumn,
  type SpecField,
  type SpecRowCode,
} from './spec';
import type { JsonValue } from './types';

// The arguments of a code call (`codeBlueprint`): the `params` of the `code` applied to the
// filled-in fields. In `formatVersion` 16 a `param`'s value is also a path
// (`colors.containerColor`: argument of a `calls` factory) or positional (`#0`), and `formats`
// gives the value's mold (`{value}.dp`). Before 16 the value is opaque text (the parameter name).
// Pure function, no browser.

/** Component parameter on the platform (`code.<platform>.params`). */
export interface BlueprintParam {
  /** Field of the type; in the nested argument of a factory (`call`), the parameter name. */
  readonly key: string;
  /** Parameter name in the code; in a positional argument, the `#n` as written. */
  readonly name: string;
  /**
   * Value ready for the code: `enum` or `icon` translated by `code.<platform>.values` (without
   * a translation, as is) and passed through `formats` (`16.dp`); `ref` by the target's label (e.g.
   * `User.name`; broken: `null`); `table` with the rows (only the columns, without `_id`; empty: `[]`);
   * empty: `null`. In the factory (`call`), always `null`: the value is in `args`.
   */
  readonly value: JsonValue;
  /** The argument is positional (`#n` in `params`, only `formatVersion` 16): the position, from 0. */
  readonly position?: number;
  /**
   * The argument is the result of a factory (`code.<platform>.calls`, only `formatVersion` 16):
   * its symbol. It only exists when some field of the factory is filled in; `args` carries only those.
   */
  readonly call?: string;
  readonly args?: readonly BlueprintParam[];
}

/**
 * Does the value fill a field of a `calls` factory? Not `null`, and not the empty list or map an empty `table` with
 * `code.rows` gives: the factory's argument only exists when one of its fields is filled in.
 */
function fillsCall(value: JsonValue): boolean {
  if (value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  return typeof value !== 'object' || Object.keys(value).length > 0;
}

/**
 * What `blueprintParams` reads for a field that its translation says to leave out (`null` in `code.<platform>.values`,
 * `SPEC_VALUE_MAPPING_FORMAT_VERSION`): no argument, not even an empty one.
 */
export const NOT_PASSED = Symbol('not-passed');

/** The value of a parameter, or `NOT_PASSED`. */
export type ParamValue = JsonValue | typeof NOT_PASSED;

/** Builds the arguments: the simple ones, the positional ones and the factories (one argument per `calls` used). */
class ArgBuilder {
  readonly out: BlueprintParam[] = [];
  private readonly groups = new Map<string, BlueprintParam[]>();

  constructor(
    private readonly code: SpecCode,
    private readonly interprets: boolean,
    /** `{hex}` is read (`SPEC_VALUE_MAPPING_FORMAT_VERSION`). */
    private readonly hex: boolean,
  ) {}

  /** The field's value passed through the `formats` mold (an empty value and an object stay as they are). */
  private formatted(field: SpecField, value: JsonValue): JsonValue {
    const format = this.interprets ? this.code.formats?.[field.key] : undefined;
    if (format === undefined || value === null || typeof value === 'object') return value;
    return applyFormat(format, value, this.hex && field.type === 'color');
  }

  add(field: SpecField, raw: string, value: JsonValue): void {
    const key = field.key;
    const shown = this.formatted(field, value);
    const target = this.interprets ? paramTarget(raw) : null;
    if (target?.kind === 'position') {
      this.out.push({ key, name: raw, position: target.position, value: shown });
    } else if (target?.kind === 'path' && this.callSymbol(target.call) !== undefined) {
      if (fillsCall(shown))
        this.addToCall(target.call, { key, name: target.name, value: shown });
    } else {
      this.out.push({ key, name: raw, value: shown });
    }
  }

  /** The symbol of the `call` factory (only an own key of `calls`; `constructor` is not a factory). */
  private callSymbol(call: string): string | undefined {
    const calls = this.code.calls;
    return calls !== undefined && Object.hasOwn(calls, call) ? calls[call] : undefined;
  }

  /** The `call` factory's argument is born with the first filled-in field of it. */
  private addToCall(call: string, arg: BlueprintParam): void {
    let args = this.groups.get(call);
    if (args === undefined) {
      args = [];
      this.groups.set(call, args);
      this.out.push({
        key: call,
        name: call,
        call: this.callSymbol(call) ?? call,
        value: null,
        args,
      });
    }
    args.push(arg);
  }
}

/** One field that names a parameter, with its value. */
interface Candidate {
  readonly field: SpecField;
  readonly raw: string;
  readonly value: ParamValue;
}

/** What names a parameter in `params`: its name, `call.name` or `#n`; the value as written before `formatVersion` 16. */
function parameterOf(raw: string, interprets: boolean): string {
  if (!interprets) return raw;
  const target = paramTarget(raw);
  if (target.kind === 'position') return `#${target.position}`;
  return target.kind === 'path' ? `${target.call}.${target.name}` : target.name;
}

/** Does the value fill the argument: not left out, not `null`, not empty text, not an empty list or map. */
function isPassed(value: ParamValue): boolean {
  return value !== NOT_PASSED && value !== '' && fillsCall(value);
}

/**
 * One argument per parameter (`SPEC_VALUE_MAPPING_FORMAT_VERSION`): of the fields that name the same parameter, the first
 * one in field order whose value is passed (else the first one that has an empty argument to give); the others, and any
 * one left out by a `null` translation, give none.
 */
function oneArgumentPerParameter(
  candidates: readonly Candidate[],
  interprets: boolean,
): Candidate[] {
  const winners = new Map<string, Candidate>();
  for (const candidate of candidates) {
    if (candidate.value === NOT_PASSED) continue;
    const name = parameterOf(candidate.raw, interprets);
    const held = winners.get(name);
    if (held === undefined || (!isPassed(held.value) && isPassed(candidate.value))) {
      winners.set(name, candidate);
    }
  }
  const kept = new Set(winners.values());
  return candidates.filter((candidate) => kept.has(candidate));
}

/** The fields that have a `params` entry, with the value each would pass (a `NOT_PASSED` is an empty one before the current version). */
function collectCandidates(
  fields: readonly SpecField[],
  params: Readonly<Record<string, string>>,
  current: boolean,
  valueOf: (field: SpecField) => ParamValue,
): Candidate[] {
  const out: Candidate[] = [];
  for (const field of fields) {
    const raw = Object.hasOwn(params, field.key) ? params[field.key] : undefined;
    if (raw === undefined) continue;
    const value = valueOf(field);
    out.push({ field, raw, value: value === NOT_PASSED && !current ? null : value });
  }
  return out;
}

/**
 * The arguments, in the type's field order; empty without `code.<platform>.params`. From
 * `SPEC_VALUE_MAPPING_FORMAT_VERSION` a field translated to `null` (`NOT_PASSED`) gives no argument, two fields that name
 * one parameter give one argument and `{hex}` is read in `formats`; before it a value read as `NOT_PASSED` is an empty
 * one and the output is what it was.
 */
export function blueprintParams(
  fields: readonly SpecField[],
  code: SpecCode | null,
  formatVersion: number,
  valueOf: (field: SpecField) => ParamValue,
): BlueprintParam[] {
  const params = code?.params;
  if (code === null || params === undefined) return [];
  const interprets = interpretsParamTargets(formatVersion);
  const current = formatVersion >= SPEC_VALUE_MAPPING_FORMAT_VERSION;
  const all = collectCandidates(fields, params, current, valueOf);
  const candidates = current ? oneArgumentPerParameter(all, interprets) : all;
  const builder = new ArgBuilder(code, interprets, current);
  for (const { field, raw, value } of candidates) {
    if (value !== NOT_PASSED) builder.add(field, raw, value);
  }
  return builder.out;
}

/** An `enum` or `icon` cell translated by the row code's `values` (an untranslated one is passed as is). */
function translatedCell(
  column: SpecColumn,
  cell: JsonValue,
  row: SpecRowCode,
): JsonValue {
  if ((column.type !== 'enum' && column.type !== 'icon') || typeof cell !== 'string') {
    return cell;
  }
  const translations =
    row.values !== undefined && Object.hasOwn(row.values, column.key)
      ? row.values[column.key]
      : undefined;
  return translations !== undefined && Object.hasOwn(translations, cell)
    ? (translations[cell] ?? cell)
    : cell;
}

/** The cell of a mapped row under a column key (an own entry only: a key such as `constructor` never reads the prototype). */
function cellAt(
  mapped: Readonly<Record<string, JsonValue>>,
  key: string,
): JsonValue | undefined {
  return Object.hasOwn(mapped, key) ? mapped[key] : undefined;
}

/** A cell of a row: translated by the row code's `values`, then passed through its `formats` template. */
function rowCell(
  column: SpecColumn,
  cell: JsonValue | undefined,
  row: SpecRowCode,
): JsonValue {
  const value = translatedCell(column, cell ?? null, row);
  const format =
    row.formats !== undefined && Object.hasOwn(row.formats, column.key)
      ? row.formats[column.key]
      : undefined;
  return format === undefined ||
    value === null ||
    typeof value === 'object' ||
    value === ''
    ? value
    : applyFormat(format, value);
}

/** A cell with something to pass: not empty text and not `null` (an empty list or object stays, as `mappingValue` gives it). */
function filled(value: JsonValue): boolean {
  return value !== null && value !== '';
}

/** The row as the call of the constructor: `{ call, args }`, one argument per column of `params` that is filled in, in the table's column order. */
function rowCall(
  columns: readonly SpecColumn[],
  mapped: Readonly<Record<string, JsonValue>>,
  row: SpecRowCode,
): JsonValue {
  const params = row.params ?? {};
  const args: JsonValue[] = [];
  for (const column of columns) {
    const name = Object.hasOwn(params, column.key) ? params[column.key] : undefined;
    if (name === undefined) continue;
    const value = rowCell(column, cellAt(mapped, column.key), row);
    if (filled(value)) args.push({ key: column.key, name, value });
  }
  return { call: row.symbol ?? '', args };
}

/** The rows as a map `{ key cell: value cell }`: a row with an empty key is left out and, for a repeated key, the first one wins. */
function rowsMap(
  columns: readonly SpecColumn[],
  rows: readonly Readonly<Record<string, JsonValue>>[],
  map: { readonly key: string; readonly value: string },
  row: SpecRowCode,
): JsonValue {
  const byKey = columns.find((c) => c.key === map.key);
  const byValue = columns.find((c) => c.key === map.value);
  const out = new Map<string, JsonValue>();
  if (byKey === undefined || byValue === undefined) return {};
  for (const mapped of rows) {
    const key = rowCell(byKey, cellAt(mapped, map.key), row);
    if (!filled(key) || typeof key === 'object') continue;
    const text = String(key);
    if (!out.has(text)) out.set(text, rowCell(byValue, cellAt(mapped, map.value), row));
  }
  return Object.fromEntries(out);
}

/**
 * The argument of a `table` field with `code.<platform>.rows` (`SPEC_ROWS_ICONS_FORMAT_VERSION`): the list of rows as
 * calls of the row constructor (`{ call, args: [{ key, name, value }] }`, in row order), or, with a `map`, the object
 * `{ key cell: value cell }`. `mapped` is the field's rows as `codeBlueprint` reads them (an object by column key).
 */
export function rowsArgument(
  columns: readonly SpecColumn[],
  mapped: readonly JsonValue[],
  row: SpecRowCode,
): JsonValue {
  const rows = mapped.filter(
    (m): m is Record<string, JsonValue> =>
      typeof m === 'object' && m !== null && !Array.isArray(m),
  );
  if (row.map !== undefined) return rowsMap(columns, rows, row.map, row);
  return rows.map((m) => rowCall(columns, m, row));
}
