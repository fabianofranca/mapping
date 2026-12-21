import type { z } from 'zod';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';

// `platforms[].layout` (stage #5491, A6, decision 24; `SPEC_CHILD_LAYOUT_FORMAT_VERSION`): how a library writes, on a
// platform, the child's own layout keys (`weight`, `align`, `justify`, `span`) in the slot its parent lays out. An
// object keyed by the slot's layout type (`row`, `column`, `grid`, `none`); each entry maps a marking key to a code
// template that cites `{weight}`, `{align}`, `{justify}`, `{span}` or `{place}` (the pair `<align>-<justify>`) and, from
// `SPEC_WEIGHT_FILL_FORMAT_VERSION` (stage #5622, WF4), `{weightFill}` (`true` or `false`: a parameter of the weight, not
// a key of its own); an optional `values` translates a value per layout type and placeholder. Pure and without DOM: the
// MCP code hints read it through `renderChildLayoutCode`.

/** The slot's layout types a `layout` is keyed by. */
export const PLATFORM_LAYOUT_TYPES = ['row', 'column', 'grid', 'none'] as const;
export type PlatformLayoutType = (typeof PLATFORM_LAYOUT_TYPES)[number];

/** The marking keys a template is declared for. */
export const PLATFORM_LAYOUT_KEYS = ['weight', 'align', 'justify', 'span'] as const;
export type PlatformLayoutKey = (typeof PLATFORM_LAYOUT_KEYS)[number];

/** The placeholders a template may cite: the keys, `place` and `weightFill` (the weight's parameter, no key of its own). */
export const PLATFORM_LAYOUT_PLACEHOLDERS = [
  ...PLATFORM_LAYOUT_KEYS,
  'place',
  'weightFill',
] as const;
export type PlatformLayoutPlaceholder = (typeof PLATFORM_LAYOUT_PLACEHOLDERS)[number];

/** Marking key → code template, for one layout type. */
export type PlatformLayoutCode = Partial<Record<PlatformLayoutKey, string>>;
/** The keys of `values.<layout type>.weightFill`: the two values the placeholder takes. */
export const WEIGHT_FILL_VALUES = ['true', 'false'] as const;

/** The marking properties a `field-to-marking` step moves a field into: the keys and `weightFill`. */
export const FIELD_TO_MARKING_PROPERTIES = [
  ...PLATFORM_LAYOUT_KEYS,
  'weightFill',
] as const;
export type FieldToMarkingProperty = (typeof FIELD_TO_MARKING_PROPERTIES)[number];

/** Placeholder → value (or `<align>-<justify>` for `place`) → code text, for one layout type. */
export type PlatformLayoutValues = Partial<
  Record<PlatformLayoutPlaceholder, Record<string, string>>
>;

export interface SpecPlatformLayout {
  readonly row?: PlatformLayoutCode;
  readonly column?: PlatformLayoutCode;
  readonly grid?: PlatformLayoutCode;
  readonly none?: PlatformLayoutCode;
  /** Layout type → translations (`formatVersion` `SPEC_CHILD_LAYOUT_FORMAT_VERSION`; `weightFill` from `SPEC_WEIGHT_FILL_FORMAT_VERSION`). */
  readonly values?: Partial<Record<PlatformLayoutType, PlatformLayoutValues>>;
}

type Path = (string | number)[];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = (list: readonly string[], key: string): boolean => list.includes(key);

/** Where `{weightFill}` and `values.*.weightFill` are allowed: from `version` (`SPEC_WEIGHT_FILL_FORMAT_VERSION`). */
interface FillGate {
  readonly allowed: boolean;
  readonly version: number;
}

const onlyFrom = (gate: FillGate): SpecMsg =>
  specMsg('spec.onlyFormat', { version: String(gate.version) });

function checkTemplate(
  template: unknown,
  path: Path,
  gate: FillGate,
  ctx: z.RefinementCtx,
): void {
  if (typeof template !== 'string' || template === '') {
    return addSpecIssue(ctx, path, specMsg('spec.mustBeText'));
  }
  for (const match of template.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1] ?? '';
    if (!isOneOf(PLATFORM_LAYOUT_PLACEHOLDERS, name)) {
      addSpecIssue(ctx, path, specMsg('spec.layoutPlaceholder', { name }));
    } else if (name === 'weightFill' && !gate.allowed) {
      addSpecIssue(ctx, path, onlyFrom(gate));
    }
  }
}

function checkCodeEntry(
  entry: unknown,
  path: Path,
  gate: FillGate,
  ctx: z.RefinementCtx,
): void {
  if (!isObject(entry)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [key, template] of Object.entries(entry)) {
    if (!isOneOf(PLATFORM_LAYOUT_KEYS, key)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.layoutKey', { key }));
    } else {
      checkTemplate(template, [...path, key], gate, ctx);
    }
  }
}

function checkValuesTable(
  key: string,
  table: Record<string, unknown>,
  path: Path,
  ctx: z.RefinementCtx,
): void {
  for (const [from, to] of Object.entries(table)) {
    if (key === 'weightFill' && !isOneOf(WEIGHT_FILL_VALUES, from)) {
      addSpecIssue(ctx, [...path, key, from], specMsg('spec.layoutWeightFillValue'));
    } else if (typeof to !== 'string') {
      addSpecIssue(ctx, [...path, key, from], specMsg('spec.mustBeText'));
    }
  }
}

function checkValuesEntry(
  entry: unknown,
  path: Path,
  gate: FillGate,
  ctx: z.RefinementCtx,
): void {
  if (!isObject(entry)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [key, table] of Object.entries(entry)) {
    if (!isOneOf(PLATFORM_LAYOUT_PLACEHOLDERS, key)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.layoutPlaceholder', { name: key }));
    } else if (key === 'weightFill' && !gate.allowed) {
      addSpecIssue(ctx, [...path, key], onlyFrom(gate));
    } else if (!isObject(table)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.mustBeObject'));
    } else {
      checkValuesTable(key, table, path, ctx);
    }
  }
}

function checkValues(
  values: unknown,
  path: Path,
  gate: FillGate,
  ctx: z.RefinementCtx,
): void {
  if (!isObject(values)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [type, entry] of Object.entries(values)) {
    if (!isOneOf(PLATFORM_LAYOUT_TYPES, type)) {
      addSpecIssue(ctx, [...path, type], specMsg('spec.layoutType', { key: type }));
    } else {
      checkValuesEntry(entry, [...path, type], gate, ctx);
    }
  }
}

/** The shape of one `layout`: unknown layout types and keys and placeholders outside the six are errors at their path. */
function checkLayout(
  layout: unknown,
  path: Path,
  gate: FillGate,
  ctx: z.RefinementCtx,
): void {
  if (!isObject(layout)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [type, entry] of Object.entries(layout)) {
    if (type === 'values') checkValues(entry, [...path, type], gate, ctx);
    else if (isOneOf(PLATFORM_LAYOUT_TYPES, type)) {
      checkCodeEntry(entry, [...path, type], gate, ctx);
    } else addSpecIssue(ctx, [...path, type], specMsg('spec.layoutType', { key: type }));
  }
}

/**
 * Checks the `layout` of each platform. Before `version` it is `only allowed with formatVersion <n>` at its path;
 * from it, the shape (`checkLayout`); `{weightFill}` and `values.*.weightFill` need `weightFillVersion`.
 */
export function checkPlatformLayouts(
  platforms: readonly { layout?: unknown }[] | undefined,
  formatVersion: number,
  version: number,
  weightFillVersion: number,
  ctx: z.RefinementCtx,
): void {
  const gate: FillGate = {
    allowed: formatVersion >= weightFillVersion,
    version: weightFillVersion,
  };
  (platforms ?? []).forEach((platform, index) => {
    if (platform.layout === undefined) return;
    const path: Path = ['platforms', index, 'layout'];
    if (formatVersion < version) {
      const only: SpecMsg = specMsg('spec.onlyFormat', { version: String(version) });
      return addSpecIssue(ctx, path, only);
    }
    checkLayout(platform.layout, path, gate, ctx);
  });
}

/** What a marking sets of the child's own keys (the values the code is written from). */
export interface ChildLayoutValues {
  readonly align?: string;
  readonly justify?: string;
  readonly weight?: number;
  readonly span?: number;
  /** `false` takes only what the child needs within its share; absent writes `true` (`{weightFill}`). */
  readonly weightFill?: boolean;
}

function rawPlaceholder(
  name: PlatformLayoutPlaceholder,
  child: ChildLayoutValues,
): string | number | boolean | undefined {
  if (name === 'weightFill') return child.weightFill ?? true;
  if (name !== 'place') return child[name];
  return child.align !== undefined && child.justify !== undefined
    ? `${child.align}-${child.justify}`
    : undefined;
}

function placeholderValue(
  name: PlatformLayoutPlaceholder,
  child: ChildLayoutValues,
  translate: PlatformLayoutValues | undefined,
): string | undefined {
  const raw = rawPlaceholder(name, child);
  if (raw === undefined) return undefined;
  const text = String(raw);
  return translate?.[name]?.[text] ?? text;
}

/** One template written for a child; `undefined` when it cites a key the child does not set. */
function renderTemplate(
  template: string,
  child: ChildLayoutValues,
  translate: PlatformLayoutValues | undefined,
): string | undefined {
  let missing = false;
  const text = template.replace(/\{([^{}]*)\}/g, (whole, name: string) => {
    if (!isOneOf(PLATFORM_LAYOUT_PLACEHOLDERS, name)) return whole;
    const value = placeholderValue(name as PlatformLayoutPlaceholder, child, translate);
    if (value === undefined) missing = true;
    return value ?? '';
  });
  return missing ? undefined : text;
}

/**
 * The lines of a platform's `layout` for the keys the child sets, in the order of `PLATFORM_LAYOUT_KEYS`: a template
 * naming a key the child does not set writes nothing, and a missing translation passes the value as it is.
 */
export function renderChildLayoutCode(
  layout: SpecPlatformLayout | undefined,
  parent: PlatformLayoutType,
  child: ChildLayoutValues,
): string[] {
  const templates = layout?.[parent];
  if (templates === undefined) return [];
  const translate = layout?.values?.[parent];
  return PLATFORM_LAYOUT_KEYS.flatMap((key) => {
    const template = templates[key];
    if (template === undefined || child[key] === undefined) return [];
    const line = renderTemplate(template, child, translate);
    return line === undefined ? [] : [line];
  });
}
