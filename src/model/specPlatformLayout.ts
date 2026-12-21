import type { z } from 'zod';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';

// `platforms[].layout` (stage #5491, A6, decision 24; `SPEC_CHILD_LAYOUT_FORMAT_VERSION`): how a library writes, on a
// platform, the child's own layout keys (`weight`, `align`, `justify`, `span`) in the slot its parent lays out. An
// object keyed by the slot's layout type (`row`, `column`, `grid`, `none`); each entry maps a marking key to a code
// template that cites `{weight}`, `{align}`, `{justify}`, `{span}` or `{place}` (the pair `<align>-<justify>`); an
// optional `values` translates a value per layout type and placeholder. Pure and without DOM: the MCP code hints
// read it through `renderChildLayoutCode`.

/** The slot's layout types a `layout` is keyed by. */
export const PLATFORM_LAYOUT_TYPES = ['row', 'column', 'grid', 'none'] as const;
export type PlatformLayoutType = (typeof PLATFORM_LAYOUT_TYPES)[number];

/** The marking keys a template is declared for. */
export const PLATFORM_LAYOUT_KEYS = ['weight', 'align', 'justify', 'span'] as const;
export type PlatformLayoutKey = (typeof PLATFORM_LAYOUT_KEYS)[number];

/** The placeholders a template may cite: the keys and `place`. */
export const PLATFORM_LAYOUT_PLACEHOLDERS = [...PLATFORM_LAYOUT_KEYS, 'place'] as const;
export type PlatformLayoutPlaceholder = (typeof PLATFORM_LAYOUT_PLACEHOLDERS)[number];

/** Marking key → code template, for one layout type. */
export type PlatformLayoutCode = Partial<Record<PlatformLayoutKey, string>>;
/** Placeholder → value (or `<align>-<justify>` for `place`) → code text, for one layout type. */
export type PlatformLayoutValues = Partial<
  Record<PlatformLayoutPlaceholder, Record<string, string>>
>;

export interface SpecPlatformLayout {
  readonly row?: PlatformLayoutCode;
  readonly column?: PlatformLayoutCode;
  readonly grid?: PlatformLayoutCode;
  readonly none?: PlatformLayoutCode;
  /** Layout type → translations (`formatVersion` `SPEC_CHILD_LAYOUT_FORMAT_VERSION`). */
  readonly values?: Partial<Record<PlatformLayoutType, PlatformLayoutValues>>;
}

type Path = (string | number)[];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOneOf = (list: readonly string[], key: string): boolean => list.includes(key);

function checkTemplate(template: unknown, path: Path, ctx: z.RefinementCtx): void {
  if (typeof template !== 'string' || template === '') {
    return addSpecIssue(ctx, path, specMsg('spec.mustBeText'));
  }
  for (const match of template.matchAll(/\{([^{}]*)\}/g)) {
    const name = match[1] ?? '';
    if (!isOneOf(PLATFORM_LAYOUT_PLACEHOLDERS, name)) {
      addSpecIssue(ctx, path, specMsg('spec.layoutPlaceholder', { name }));
    }
  }
}

function checkCodeEntry(entry: unknown, path: Path, ctx: z.RefinementCtx): void {
  if (!isObject(entry)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [key, template] of Object.entries(entry)) {
    if (!isOneOf(PLATFORM_LAYOUT_KEYS, key)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.layoutKey', { key }));
    } else {
      checkTemplate(template, [...path, key], ctx);
    }
  }
}

function checkValuesEntry(entry: unknown, path: Path, ctx: z.RefinementCtx): void {
  if (!isObject(entry)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [key, table] of Object.entries(entry)) {
    if (!isOneOf(PLATFORM_LAYOUT_PLACEHOLDERS, key)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.layoutPlaceholder', { name: key }));
    } else if (!isObject(table)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.mustBeObject'));
    } else {
      for (const [from, to] of Object.entries(table)) {
        if (typeof to !== 'string') {
          addSpecIssue(ctx, [...path, key, from], specMsg('spec.mustBeText'));
        }
      }
    }
  }
}

function checkValues(values: unknown, path: Path, ctx: z.RefinementCtx): void {
  if (!isObject(values)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [type, entry] of Object.entries(values)) {
    if (!isOneOf(PLATFORM_LAYOUT_TYPES, type)) {
      addSpecIssue(ctx, [...path, type], specMsg('spec.layoutType', { key: type }));
    } else {
      checkValuesEntry(entry, [...path, type], ctx);
    }
  }
}

/** The shape of one `layout`: unknown layout types and keys and placeholders outside the five are errors at their path. */
function checkLayout(layout: unknown, path: Path, ctx: z.RefinementCtx): void {
  if (!isObject(layout)) return addSpecIssue(ctx, path, specMsg('spec.mustBeObject'));
  for (const [type, entry] of Object.entries(layout)) {
    if (type === 'values') checkValues(entry, [...path, type], ctx);
    else if (isOneOf(PLATFORM_LAYOUT_TYPES, type)) {
      checkCodeEntry(entry, [...path, type], ctx);
    } else addSpecIssue(ctx, [...path, type], specMsg('spec.layoutType', { key: type }));
  }
}

/**
 * Checks the `layout` of each platform. Before `version` it is `only allowed with formatVersion <n>` at its path;
 * from it, the shape (`checkLayout`).
 */
export function checkPlatformLayouts(
  platforms: readonly { layout?: unknown }[] | undefined,
  formatVersion: number,
  version: number,
  ctx: z.RefinementCtx,
): void {
  (platforms ?? []).forEach((platform, index) => {
    if (platform.layout === undefined) return;
    const path: Path = ['platforms', index, 'layout'];
    if (formatVersion < version) {
      const only: SpecMsg = specMsg('spec.onlyFormat', { version: String(version) });
      return addSpecIssue(ctx, path, only);
    }
    checkLayout(platform.layout, path, ctx);
  });
}

/** What a marking sets of the child's own keys (the values the code is written from). */
export interface ChildLayoutValues {
  readonly align?: string;
  readonly justify?: string;
  readonly weight?: number;
  readonly span?: number;
}

function placeholderValue(
  name: PlatformLayoutPlaceholder,
  child: ChildLayoutValues,
  translate: PlatformLayoutValues | undefined,
): string | undefined {
  const raw =
    name === 'place'
      ? child.align !== undefined && child.justify !== undefined
        ? `${child.align}-${child.justify}`
        : undefined
      : child[name];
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
