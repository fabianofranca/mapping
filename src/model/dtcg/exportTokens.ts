// FD3 (#3819, decisions 20 to 23 of #3088): the tokens of a library as DTCG documents, the inverse of
// `importTokens.ts`. One document per entry of an axis (or one at a selection), the 2025.10 types, one group per
// `$group`, the whole name as the key and the whole-token aliases kept; what the standard cannot hold as the
// library has it (a derived color, a field alias, a non-standard composite, `$notices`) is converted or left out
// and reported by name. Pure, no browser or Node API: the MCP tool `export_tokens` reads the package and calls this.

import {
  MODE_AXIS,
  WHOLE_FIELD_KINDS,
  isPerModeValue,
  leafReader,
  resolveTokens,
  tokenAxes,
  tokenKind,
  type ResolvedTokens,
  type SpecTokens,
  type TokenKind,
  type TokenSelection,
  type TokenValue,
} from '../components/tokens';
import { colorToDtcg, dimensionToDtcg, familyToDtcg, weightToDtcg } from './values';

type Json = Record<string, unknown>;

export interface ExportOptions {
  /** The axis to export: one file per entry. Without it, one file at `selection`. */
  readonly axis?: string | undefined;
  /** The entry of each other axis (axis → entry); an axis left out uses its first entry. */
  readonly selection?: TokenSelection | undefined;
}

/** One DTCG document: with `axis` and `entry` it is one entry of the axis. */
export interface ExportedFile {
  readonly name: string;
  readonly axis?: string;
  readonly entry?: string;
  readonly document: Json;
}

/** A token (or a field, or an axis) and why it is not in the document as the library has it. */
export interface ReportItem {
  readonly name: string;
  readonly reason: string;
}

export interface ExportReport {
  /** The tokens that are in at least one document. */
  readonly exported: number;
  /** What was written in another form: a value in place of an alias, a converted composite, a lineHeight. */
  readonly resolved: readonly ReportItem[];
  /** What the documents do not have. */
  readonly leftOut: readonly ReportItem[];
  readonly notes: readonly string[];
}

export type ExportResult =
  | {
      readonly ok: true;
      readonly files: readonly ExportedFile[];
      readonly report: ExportReport;
    }
  | {
      readonly ok: false;
      readonly code: 'invalid-arguments';
      readonly message: string;
    };

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// ---- the report ----------------------------------------------------------------------------------------

/** Collects the report of every file of the call; the same name and reason is one item, whatever the file. */
interface Sink {
  resolve(name: string, reason: string): void;
  leave(name: string, reason: string): void;
  placed(name: string): void;
}

function createSink(): {
  sink: Sink;
  report: (notes: readonly string[]) => ExportReport;
} {
  const resolved = new Map<string, ReportItem>();
  const leftOut = new Map<string, ReportItem>();
  const placed = new Set<string>();
  const add = (into: Map<string, ReportItem>, name: string, reason: string): void => {
    into.set(`${name}\n${reason}`, { name, reason });
  };
  return {
    sink: {
      resolve: (name, reason) => add(resolved, name, reason),
      leave: (name, reason) => add(leftOut, name, reason),
      placed: (name) => placed.add(name),
    },
    report: (notes) => ({
      exported: placed.size,
      resolved: [...resolved.values()],
      leftOut: [...leftOut.values()],
      notes,
    }),
  };
}

// ---- the arguments ---------------------------------------------------------------------------------------

const declaredText = (axes: ReadonlyMap<string, readonly string[]>): string =>
  axes.size === 0
    ? 'the library declares no axes'
    : `declared: ${[...axes].map(([axis, entries]) => `${axis} (${entries.join(', ')})`).join('; ')}`;

/** The message of the first problem of the options, or `undefined`. */
function optionsProblem(
  axes: ReadonlyMap<string, readonly string[]>,
  options: ExportOptions,
): string | undefined {
  const { axis, selection } = options;
  if (axis !== undefined && !axes.has(axis)) {
    return `unknown axis "${axis}"; ${declaredText(axes)}`;
  }
  for (const [name, entry] of Object.entries(selection ?? {})) {
    const entries = axes.get(name);
    if (entries === undefined)
      return `unknown axis "${name}" in selection; ${declaredText(axes)}`;
    if (!entries.includes(entry)) {
      return `unknown entry "${entry}" of the axis "${name}" in selection; declared: ${entries.join(', ')}`;
    }
    if (name === axis) {
      return `selection names the exported axis "${name}": each file takes its own entry`;
    }
  }
  return undefined;
}

interface Target {
  readonly name: string;
  readonly axis?: string;
  readonly entry?: string;
}

function targetsOf(
  specId: string,
  axes: ReadonlyMap<string, readonly string[]>,
  axis: string | undefined,
): Target[] {
  if (axis === undefined) return [{ name: `${specId}.tokens.json` }];
  return (axes.get(axis) ?? []).map((entry) => ({
    name: `${specId}.${entry}.tokens.json`,
    axis,
    entry,
  }));
}

// ---- the values ------------------------------------------------------------------------------------------

interface Ctx {
  readonly tokens: SpecTokens;
  /** The table of the file's selection: names and `name.field`, aliases resolved. */
  readonly table: ResolvedTokens;
  readonly leaf: (raw: unknown) => unknown;
  readonly sink: Sink;
  /** The tokens an alias was kept to, in the pass in course. */
  readonly used: Set<string>;
  /** The tokens placed in the document of the pass in course. */
  readonly here: Set<string>;
  /** The tokens a previous pass left out: an alias to them is exported as its value. */
  readonly unplaced: Set<string>;
}

/** A value: its literal, and the alias text (`{group.name}`) when it stays an alias in the document. */
interface Value {
  readonly literal: TokenValue;
  readonly alias?: string;
}

const groupOf = (entry: unknown): string | undefined =>
  isObject(entry) && '$value' in entry && typeof entry.$group === 'string'
    ? entry.$group
    : undefined;

function aliasText(ctx: Ctx, ref: string): string {
  const group = groupOf(ctx.tokens.values[ref]);
  return group === undefined ? `{${ref}}` : `{${group}.${ref}}`;
}

/** The alias a leaf is (`{ "$token": … }`), with whether it is derived (`alpha` or `over`). */
function aliasOf(leaf: unknown): { ref: string; derived: boolean } | undefined {
  if (!isObject(leaf) || typeof leaf.$token !== 'string') return undefined;
  return { ref: leaf.$token, derived: 'alpha' in leaf || 'over' in leaf };
}

/** The alias text when the alias can stay one, or why it cannot. */
function aliasState(ctx: Ctx, alias: { ref: string; derived: boolean }): string {
  if (alias.derived)
    return 'an alias with alpha or over is a derived color: exported as its color';
  if (alias.ref.includes('.')) {
    return 'an alias to a field of a composite: exported as its value';
  }
  if (!Object.hasOwn(ctx.tokens.values, alias.ref)) {
    return `an alias to the built-in ${alias.ref}, which the library does not redefine: exported as its value`;
  }
  if (ctx.unplaced.has(alias.ref)) {
    return `an alias to ${alias.ref}, which is left out of the document: exported as its value`;
  }
  return '';
}

/**
 * The value of a position: a literal as it is, an alias kept (`keep`) or exported as its value with the reason in
 * the report. `undefined` when it has no value (reported as left out).
 */
function readValue(
  ctx: Ctx,
  slot: string,
  leaf: unknown,
  keep: (literal: TokenValue) => boolean,
): Value | undefined {
  if (typeof leaf === 'string' || typeof leaf === 'number') return { literal: leaf };
  const alias = aliasOf(leaf);
  const literal = ctx.table[slot];
  if (alias === undefined || literal === undefined) {
    ctx.sink.leave(
      slot,
      alias === undefined
        ? 'the value is not a literal or an alias'
        : 'the alias has no single value',
    );
    return undefined;
  }
  const reason = aliasState(ctx, alias);
  if (reason === '' && keep(literal)) {
    ctx.used.add(alias.ref);
    return { literal, alias: aliasText(ctx, alias.ref) };
  }
  ctx.sink.resolve(
    slot,
    reason === ''
      ? 'a number token cannot back a dimension or a weight field: exported as its value'
      : reason,
  );
  return { literal };
}

const TRANSPARENT = {
  colorSpace: 'srgb',
  components: [0, 0, 0],
  alpha: 0,
  hex: '#000000',
};

/** A color of the format as a 2025.10 color object; `none` and `transparent` are fully transparent. */
function colorValue(ctx: Ctx, slot: string, text: string): Json | undefined {
  const lower = text.trim().toLowerCase();
  if (lower === 'none' || lower === 'transparent') {
    if (lower === 'none') ctx.sink.resolve(slot, 'none is exported as transparent');
    return { ...TRANSPARENT };
  }
  const color = colorToDtcg(text);
  if (color === undefined)
    ctx.sink.leave(slot, `"${text}" is not a color the standard can hold`);
  return color;
}

/** A font stack as a DTCG family: the name, or the list of names for a stack. */
function familyValue(text: string): string | string[] | undefined {
  const names = familyToDtcg(text);
  if (names.length === 0) return undefined;
  return names.length === 1 ? (names[0] as string) : names;
}

const typeOf = (literal: TokenValue): string =>
  typeof literal === 'number'
    ? 'number'
    : tokenKind(literal) === 'color'
      ? 'color'
      : 'fontFamily';

/** A token node (`$type` and `$value`) for a scalar: an alias stays one, a literal is written by its type. */
function typedNode(ctx: Ctx, slot: string, value: Value): Json | undefined {
  if (value.alias !== undefined)
    return { $type: typeOf(value.literal), $value: value.alias };
  const { literal } = value;
  if (typeof literal === 'number') return { $type: 'number', $value: literal };
  if (tokenKind(literal) === 'color') {
    const color = colorValue(ctx, slot, literal);
    return color === undefined ? undefined : { $type: 'color', $value: color };
  }
  const family = familyValue(literal);
  if (family === undefined) {
    ctx.sink.leave(slot, 'the font family has no name');
    return undefined;
  }
  return { $type: 'fontFamily', $value: family };
}

// ---- composites ------------------------------------------------------------------------------------------

const FONT_FIELDS = Object.keys(WHOLE_FIELD_KINDS.font);
const SHADOW_FIELDS = Object.keys(WHOLE_FIELD_KINDS.shadow);

const sameKeys = (keys: readonly string[], wanted: readonly string[]): boolean =>
  keys.length === wanted.length && wanted.every((key) => keys.includes(key));

type Values = Record<string, Value>;

const isText = (literal: TokenValue): boolean => typeof literal === 'string';

/** The fields of a composite as values; `undefined` when one has none or is not of the kind its object needs. */
function readFields(
  ctx: Ctx,
  name: string,
  fields: Json,
  kinds: Readonly<Record<string, TokenKind>> | undefined,
): Values | undefined {
  const out: Values = {};
  for (const [field, raw] of Object.entries(fields)) {
    const slot = `${name}.${field}`;
    const value = readValue(ctx, slot, ctx.leaf(raw), isText);
    if (value === undefined) return undefined;
    const wanted = kinds?.[field];
    if (wanted !== undefined && !hasKind(value.literal, wanted)) {
      ctx.sink.leave(slot, `the field is not a ${wanted}`);
      return undefined;
    }
    out[field] = value;
  }
  return out;
}

function hasKind(literal: TokenValue, kind: TokenKind): boolean {
  return kind === 'number' ? typeof literal === 'number' : tokenKind(literal) === kind;
}

const px = (value: Value | undefined): { value: number; unit: 'px' } =>
  dimensionToDtcg(value?.literal as number);

/** A line height: a multiple up to 3 as is; above 3 it is px in this format, so it is divided by the size. */
function lineHeightValue(
  ctx: Ctx,
  slot: string,
  lineHeight: number,
  size: number,
): unknown {
  if (lineHeight <= 3) return lineHeight;
  if (size > 0) {
    ctx.sink.resolve(
      slot,
      `the lineHeight ${lineHeight} (px) is exported as a multiple of the size ${size}`,
    );
    return Math.round((lineHeight / size) * 1e4) / 1e4;
  }
  ctx.sink.resolve(
    slot,
    `the lineHeight ${lineHeight} is exported in px (the size is 0)`,
  );
  return dimensionToDtcg(lineHeight);
}

function typography(ctx: Ctx, name: string, v: Values): Json | undefined {
  const family = v.family as Value;
  const familyField = family.alias ?? familyValue(family.literal as string);
  if (familyField === undefined) {
    ctx.sink.leave(`${name}.family`, 'the font family has no name');
    return undefined;
  }
  return {
    $type: 'typography',
    $value: {
      fontFamily: familyField,
      fontSize: px(v.size),
      fontWeight: weightToDtcg((v.weight as Value).literal as number),
      lineHeight: lineHeightValue(
        ctx,
        `${name}.lineHeight`,
        (v.lineHeight as Value).literal as number,
        (v.size as Value).literal as number,
      ),
      letterSpacing: px(v.letterSpacing),
    },
  };
}

function shadow(ctx: Ctx, name: string, v: Values): Json | undefined {
  const colorValueOf = v.color as Value;
  const color =
    colorValueOf.alias ??
    colorValue(ctx, `${name}.color`, colorValueOf.literal as string);
  if (color === undefined) return undefined;
  return {
    $type: 'shadow',
    $value: {
      color,
      offsetX: px(v.x),
      offsetY: px(v.y),
      blur: px(v.blur),
      spread: px(v.spread),
    },
  };
}

/** Any other composite as a group: one token per field. */
function fieldGroup(ctx: Ctx, name: string, v: Values): Json | undefined {
  const group: Json = {};
  for (const [field, value] of Object.entries(v)) {
    const node = typedNode(ctx, `${name}.${field}`, value);
    if (node === undefined) return undefined;
    group[field] = node;
  }
  return group;
}

function compositeNode(ctx: Ctx, name: string, fields: Json): Json | undefined {
  const keys = Object.keys(fields);
  const isFont = sameKeys(keys, FONT_FIELDS);
  const isShadow = !isFont && sameKeys(keys, SHADOW_FIELDS);
  const kinds = isFont
    ? WHOLE_FIELD_KINDS.font
    : isShadow
      ? WHOLE_FIELD_KINDS.shadow
      : undefined;
  const values = readFields(ctx, name, fields, kinds);
  if (values === undefined) return undefined;
  if (isFont) return typography(ctx, name, values);
  if (isShadow) return shadow(ctx, name, values);
  ctx.sink.resolve(
    name,
    'a composite that is not a font or a shadow is exported as a group, one token per field',
  );
  return fieldGroup(ctx, name, values);
}

// ---- the document ----------------------------------------------------------------------------------------

/** The node of a token: the standard's value, its `$description`, and what has no form reported. */
function tokenNode(ctx: Ctx, name: string, entry: unknown): Json | undefined {
  const leaf = ctx.leaf(entry);
  const composite = isObject(leaf) && typeof leaf.$token !== 'string';
  const node = composite ? compositeNode(ctx, name, leaf) : scalarNode(ctx, name, leaf);
  if (node === undefined) return undefined;
  if (isObject(entry) && '$value' in entry) {
    if (typeof entry.$description === 'string') node.$description = entry.$description;
    if (Array.isArray(entry.$notices) && entry.$notices.length > 0) {
      ctx.sink.leave(name, 'the notices ($notices) have no DTCG form');
    }
  }
  return node;
}

function scalarNode(ctx: Ctx, name: string, leaf: unknown): Json | undefined {
  const value = readValue(ctx, name, leaf, () => true);
  return value === undefined ? undefined : typedNode(ctx, name, value);
}

/** Puts a token in the document: at the root, or in the group of its `$group`; a name taken by a group is left out. */
function place(
  ctx: Ctx,
  doc: Json,
  groups: Set<string>,
  name: string,
  entry: unknown,
  node: Json,
): void {
  const group = groupOf(entry);
  if (group === undefined) {
    if (Object.hasOwn(doc, name)) {
      ctx.sink.leave(name, 'its name is also the name of a group');
      return;
    }
    doc[name] = node;
  } else {
    if (Object.hasOwn(doc, group) && !groups.has(group)) {
      ctx.sink.leave(name, `its group "${group}" is also the name of a token`);
      return;
    }
    groups.add(group);
    const into = (doc[group] ??= {}) as Json;
    into[name] = node;
  }
  ctx.here.add(name);
  ctx.sink.placed(name);
}

function buildPass(
  tokens: SpecTokens,
  selection: TokenSelection,
  sink: Sink,
  unplaced: Set<string>,
): { doc: Json; dangling: string[] } {
  const ctx: Ctx = {
    tokens,
    table: resolveTokens(tokens, {}, selection),
    leaf: leafReader(tokens, selection),
    sink,
    used: new Set(),
    here: new Set(),
    unplaced,
  };
  const doc: Json = {};
  const groups = new Set<string>();
  for (const [name, entry] of Object.entries(tokens.values)) {
    const node = tokenNode(ctx, name, entry);
    if (node !== undefined) place(ctx, doc, groups, name, entry, node);
  }
  return { doc, dangling: [...ctx.used].filter((ref) => !ctx.here.has(ref)) };
}

/**
 * The document of a selection. An alias is kept only when its target is in the document: when it is not (it was
 * left out), the pass is repeated with that alias exported as its value, until none is left pointing nowhere.
 */
function documentOf(tokens: SpecTokens, selection: TokenSelection, sink: Sink): Json {
  const unplaced = new Set<string>();
  for (;;) {
    const { doc, dangling } = buildPass(tokens, selection, sink, unplaced);
    if (dangling.length === 0) return doc;
    for (const ref of dangling) unplaced.add(ref);
  }
}

// ---- the other axes ----------------------------------------------------------------------------------------

function usesAxis(
  node: unknown,
  axis: string,
  modes: readonly string[] | undefined,
): boolean {
  if (!isObject(node)) return false;
  if (node.$axis === axis) return true;
  if (axis === MODE_AXIS && isPerModeValue(node, modes)) return true;
  return Object.values(node).some((value) => usesAxis(value, axis, modes));
}

/** Each other axis a token varies on is resolved at the selection in every file: reported once. */
function reportOtherAxes(
  tokens: SpecTokens,
  axes: ReadonlyMap<string, readonly string[]>,
  options: ExportOptions,
  sink: Sink,
): void {
  const modes = tokens.axes === undefined ? tokens.modes : undefined;
  for (const [axis, entries] of axes) {
    if (axis === options.axis) continue;
    if (!Object.values(tokens.values).some((entry) => usesAxis(entry, axis, modes)))
      continue;
    const entry = options.selection?.[axis] ?? entries[0];
    sink.resolve(
      `axis:${axis}`,
      `the axis "${axis}" is resolved at the entry "${entry}" in every file`,
    );
  }
}

/**
 * The library's tokens as DTCG documents: one per entry of `options.axis`, or one at `options.selection`.
 * `specId` names the files (`<specId>.<entry>.tokens.json`, `<specId>.tokens.json`).
 */
export function exportTokens(
  specId: string,
  tokens: SpecTokens | undefined,
  options: ExportOptions = {},
): ExportResult {
  const axes = tokenAxes(tokens);
  const problem = optionsProblem(axes, options);
  if (problem !== undefined)
    return { ok: false, code: 'invalid-arguments', message: problem };
  const { sink, report } = createSink();
  if (tokens === undefined || Object.keys(tokens.values).length === 0) {
    return {
      ok: true,
      files: targetsOf(specId, axes, options.axis).map((target) => ({
        ...target,
        document: {},
      })),
      report: report(['the library declares no tokens: the document is empty']),
    };
  }
  reportOtherAxes(tokens, axes, options, sink);
  const files = targetsOf(specId, axes, options.axis).map((target): ExportedFile => {
    const selection: TokenSelection =
      target.axis === undefined || target.entry === undefined
        ? { ...options.selection }
        : { ...options.selection, [target.axis]: target.entry };
    return { ...target, document: documentOf(tokens, selection, sink) };
  });
  return { ok: true, files, report: report([]) };
}
