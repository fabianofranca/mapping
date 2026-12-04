// One DTCG token value as a value of the format (decision 10 of #3088): the type, the alias forms and the
// composites (`typography` as a `font`, a single `shadow`). An alias stays a marker with the path it
// names: the importer resolves it once every token has its name. Pure, no browser or Node API.

import {
  colorFromDtcg,
  dimensionFromDtcg,
  familyFromDtcg,
  isRem,
  looksLikeColor,
  weightFromDtcg,
  type Conversion,
} from './values';

/** A reference to another token, by the DTCG path the document wrote (`color.brand.primary`). */
export interface AliasMarker {
  readonly $alias: string;
}

/** What a scalar position holds: a literal or an alias. */
export type Scalar = string | number | AliasMarker;

/** A converted value: a scalar, or a composite (named fields, each a scalar). */
export type Converted = Scalar | { readonly [field: string]: Scalar };

export type Outcome =
  | { readonly ok: true; readonly value: Converted }
  | { readonly ok: false; readonly reason: string };

/** Where a conversion reports what it leaves out and what it changed on the way. */
export interface ConvertContext {
  /** A piece of the token that was left out (`sub` is the field's path inside the token). */
  drop(sub: string, reason: string): void;
  /** A change worth a line in the report (a `rem` multiplied). */
  note(text: string): void;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const has = (record: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

export const isAlias = (value: unknown): value is AliasMarker =>
  isObject(value) && typeof value.$alias === 'string';

const ok = (value: Converted): Outcome => ({ ok: true, value });
const fail = (reason: string): Outcome => ({ ok: false, reason });

const lift = (conversion: Conversion<string | number>): Outcome =>
  conversion.ok ? ok(conversion.value) : fail(conversion.reason);

// ---- aliases ---------------------------------------------------------------------------------------

const CURLY = /^\{([^{}]+)\}$/;

/** The segments of a JSON pointer `#/a/b` (`~1` and `~0` undone), without a `$value` step. */
function pointerPath(pointer: string): string | undefined {
  if (!pointer.startsWith('#/')) return undefined;
  const segments = pointer
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))
    .filter((part) => part !== '$value');
  return segments.length === 0 ? undefined : segments.join('.');
}

/** A group reference (`$extends`): `{a.b}` or `{ "$ref": "#/a/b" }` as the segments of its path. */
export function referenceSegments(value: unknown): string[] | undefined {
  const text =
    typeof value === 'string'
      ? CURLY.exec(value.trim())?.[1]
      : isObject(value) && typeof value.$ref === 'string'
        ? pointerPath(value.$ref)
        : undefined;
  return text === undefined || text === '' ? undefined : text.split('.');
}

/** The path of the token an alias names: a `$root` token has the path of its group, so the `$root` step goes. */
const tokenPath = (path: string): string => {
  const kept = path.split('.').filter((segment) => segment !== '$root');
  return kept.length === 0 ? path : kept.join('.');
};

/** `{ path }` for an alias, `{ reason }` for a `$ref` that is not a pointer to a token, none for another value. */
function readAlias(value: unknown): { path: string } | { reason: string } | undefined {
  if (typeof value === 'string') {
    const inner = CURLY.exec(value.trim())?.[1];
    return inner === undefined ? undefined : { path: tokenPath(inner) };
  }
  if (!isObject(value) || typeof value.$ref !== 'string') return undefined;
  const path = pointerPath(value.$ref);
  return path === undefined
    ? { reason: `pointer "${value.$ref}" does not point to a token` }
    : { path: tokenPath(path) };
}

// ---- scalars ---------------------------------------------------------------------------------------

function pixels(value: unknown, ctx: ConvertContext): Conversion<number> {
  const converted = dimensionFromDtcg(value);
  if (converted.ok && isRem(value)) ctx.note('rem converted to px (1rem = 16px)');
  return converted;
}

function plainNumber(value: unknown): Conversion<number> {
  return typeof value === 'number' && Number.isFinite(value)
    ? { ok: true, value }
    : { ok: false, reason: 'the number is not a finite number' };
}

/** A line height: a number (a multiple) or a dimension in px. */
function lineHeight(value: unknown, ctx: ConvertContext): Conversion<number> {
  return typeof value === 'number' ? plainNumber(value) : pixels(value, ctx);
}

// ---- composites ------------------------------------------------------------------------------------

interface FieldRule {
  /** The key of the format. */
  readonly field: string;
  readonly read: (value: unknown, ctx: ConvertContext) => Conversion<string | number>;
}

const FONT_FIELDS: Readonly<Record<string, FieldRule>> = {
  fontFamily: { field: 'family', read: familyFromDtcg },
  fontSize: { field: 'size', read: pixels },
  fontWeight: { field: 'weight', read: weightFromDtcg },
  lineHeight: { field: 'lineHeight', read: lineHeight },
  letterSpacing: { field: 'letterSpacing', read: pixels },
};

const SHADOW_FIELDS: Readonly<Record<string, FieldRule>> = {
  color: { field: 'color', read: colorFromDtcg },
  offsetX: { field: 'x', read: pixels },
  offsetY: { field: 'y', read: pixels },
  blur: { field: 'blur', read: pixels },
  spread: { field: 'spread', read: pixels },
};

/** The DTCG name of each field of a composite the format has (to read `{a.b.fontSize}` as `a-b.size`). */
export const COMPOSITE_FIELD_NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries(FONT_FIELDS).map(([dtcg, rule]) => [dtcg, rule.field]),
  ),
  ...Object.fromEntries(
    Object.entries(SHADOW_FIELDS).map(([dtcg, rule]) => [dtcg, rule.field]),
  ),
};

/** One field of a composite: an alias stays a marker, anything else is read by the rule. */
function readField(
  rule: FieldRule,
  raw: unknown,
  ctx: ConvertContext,
): Conversion<Scalar> {
  const alias = readAlias(raw);
  if (alias === undefined) return rule.read(raw, ctx);
  return 'path' in alias
    ? { ok: true, value: { $alias: alias.path } }
    : { ok: false, reason: alias.reason };
}

/** The fields the rules know, in the rules' order; the first field that fails fails the token. */
function readFields(
  raw: Json,
  rules: Readonly<Record<string, FieldRule>>,
  ctx: ConvertContext,
): { fields: Record<string, Scalar> } | { reason: string } {
  const fields: Record<string, Scalar> = {};
  for (const [name, rule] of Object.entries(rules)) {
    if (raw[name] === undefined) continue;
    const read = readField(rule, raw[name], ctx);
    if (!read.ok) return { reason: `${name}: ${read.reason}` };
    fields[rule.field] = read.value;
  }
  return { fields };
}

/** The keys a composite does not read are reported one by one (`ignoredKeys` are known and meaningless here). */
function reportExtras(
  raw: Json,
  rules: Readonly<Record<string, FieldRule>>,
  ignoredKeys: readonly string[],
  ctx: ConvertContext,
  what: string,
): void {
  for (const key of Object.keys(raw)) {
    if (has(rules, key) || ignoredKeys.includes(key)) continue;
    ctx.drop(key, `the field is not part of ${what}`);
  }
}

function typography(raw: unknown, ctx: ConvertContext): Outcome {
  if (!isObject(raw)) return fail('the typography is not an object');
  const read = readFields(raw, FONT_FIELDS, ctx);
  if ('reason' in read) return fail(read.reason);
  if (Object.keys(read.fields).length === 0)
    return fail('the typography has no known field');
  reportExtras(raw, FONT_FIELDS, [], ctx, 'a font');
  return ok(read.fields);
}

const SHADOW_REQUIRED = ['color', 'offsetX', 'offsetY', 'blur'] as const;

function shadow(raw: unknown, ctx: ConvertContext): Outcome {
  if (Array.isArray(raw)) return fail('a list of shadows is not supported');
  if (!isObject(raw)) return fail('the shadow is not an object');
  if (raw.inset === true) return fail('an inset shadow is not supported');
  const missing = SHADOW_REQUIRED.find((name) => raw[name] === undefined);
  if (missing !== undefined) return fail(`the shadow has no ${missing}`);
  const read = readFields(
    { spread: { value: 0, unit: 'px' }, ...raw },
    SHADOW_FIELDS,
    ctx,
  );
  if ('reason' in read) return fail(read.reason);
  reportExtras(raw, SHADOW_FIELDS, ['inset'], ctx, 'a shadow');
  return ok(read.fields);
}

// ---- the types -------------------------------------------------------------------------------------

type Reader = (value: unknown, ctx: ConvertContext) => Outcome;

const READERS: Readonly<Record<string, Reader>> = {
  color: (value) => lift(colorFromDtcg(value)),
  dimension: (value, ctx) => lift(pixels(value, ctx)),
  number: (value) => lift(plainNumber(value)),
  fontWeight: (value) => lift(weightFromDtcg(value)),
  fontFamily: (value) => lift(familyFromDtcg(value)),
  typography,
  shadow,
};

/** The type a token with no `$type` shows by its value, or `undefined`. */
function inferType(value: unknown): string | undefined {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'string') return looksLikeColor(value) ? 'color' : undefined;
  return isObject(value) && 'value' in value && 'unit' in value ? 'dimension' : undefined;
}

/**
 * The value of a token as a value of the format. `type` is the token's own `$type` or the one it inherits.
 * An unsupported type is dropped even when the value is an alias; an alias of a supported or an unknown type
 * is a marker (what it points to is checked by the importer).
 */
export function convertToken(
  type: string | undefined,
  value: unknown,
  ctx: ConvertContext,
): Outcome {
  if (type !== undefined && !has(READERS, type))
    return fail(`type "${type}" is not supported`);
  const alias = readAlias(value);
  if (alias !== undefined) {
    return 'path' in alias ? ok({ $alias: alias.path }) : fail(alias.reason);
  }
  const kind = type ?? inferType(value);
  if (kind === undefined) return fail('no $type, and the value does not show its type');
  return (READERS[kind] as Reader)(value, ctx);
}
