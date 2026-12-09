import type { z } from 'zod';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';

// `arrows` on an annotation type: the look of an arrow. `formatVersion` 36 (stage #4150, RN3) lets a type say how
// the arrows that leave or reach a marking of the type are drawn: `{ "line"?, "end"? }`. The delivery of #4300 (A1,
// `ARROW_LOOKS_VERSION`) extends it: it is also valid on a type that applies to arrows (the look of each arrow that
// carries an annotation of the type), with `start`, the new markers, `color` (`#RRGGBB` or a color token of the
// specialization) and `variants` (an `enum` field of the type picks the look). Drawing only, so it is outside the
// version contract. The shape and the checks live here; `spec.ts` gives the key and the call, `arrowLook.ts` reads
// it. No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `arrows` on a marking type (`line` and `end`: `arrow`, `dot`, `none`). */
export const ARROWS_VERSION = 36;
/**
 * `formatVersion` of the delivery of #4300: `arrows` on a type that applies to arrows, and `start`, `color`,
 * `variants` and the new markers. The one numbered gate of the delivery: every gate of it reads this constant.
 */
export const ARROW_LOOKS_VERSION = 40;

export const ARROW_LINES = ['solid', 'dashed'] as const;
/** The markers of #4150's `end`, valid from `ARROWS_VERSION`. */
export const ARROW_ENDS = ['arrow', 'dot', 'none'] as const;
/** Every marker of an end, for `start` and `end` (the ones past `ARROW_ENDS` need `ARROW_LOOKS_VERSION`). */
export const ARROW_MARKERS = [
  'none',
  'arrow',
  'open-arrow',
  'hollow-triangle',
  'diamond',
  'hollow-diamond',
  'dot',
] as const;
/** The stroke of the arrow's body. */
export type ArrowLine = (typeof ARROW_LINES)[number];
/** What an end draws: a head, a diamond, a dot or nothing. */
export type ArrowMarker = (typeof ARROW_MARKERS)[number];
/** Kept for the `to` end of #4150. */
export type ArrowEndLook = (typeof ARROW_ENDS)[number];

/** A look color: `#RRGGBB` or a color token of the specialization (a name only). */
export type SpecArrowColor = string | { readonly $token: string };

/** The keys a `variants` case can replace. */
export interface SpecArrowCase {
  line?: ArrowLine;
  start?: ArrowMarker;
  end?: ArrowMarker;
  color?: SpecArrowColor;
}

/** `variants`: an `enum` field of the type picks the case. */
export interface SpecArrowVariants {
  field: string;
  cases: Record<string, SpecArrowCase>;
}

/** `arrows` as declared on a type (each key optional, at least one). */
export interface SpecArrows extends SpecArrowCase {
  variants?: SpecArrowVariants;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

type Path = (string | number)[];

const HEX = /^#[0-9A-Fa-f]{6}$/;
const CASE_KEYS = ['line', 'start', 'end', 'color'] as const;
const KEYS = [...CASE_KEYS, 'variants'] as const;

const onlyFormat = () =>
  specMsg('spec.onlyFormat', { version: String(ARROW_LOOKS_VERSION) });

/** What the checks read from the host specialization. */
interface Env {
  readonly formatVersion: number;
  readonly tokens?: unknown;
  readonly colorIssue: (tokens: unknown, name: string) => SpecMsg | undefined;
}

/** A marker value at `path`: a value outside the list, or one past #4150's list below the delivery's version. */
function checkMarker(value: unknown, path: Path, env: Env, ctx: z.RefinementCtx): void {
  if (typeof value !== 'string' || !ARROW_MARKERS.includes(value as ArrowMarker)) {
    return addSpecIssue(ctx, path, specMsg('spec.arrowsMarkerInvalid'));
  }
  if (
    env.formatVersion < ARROW_LOOKS_VERSION &&
    !ARROW_ENDS.includes(value as (typeof ARROW_ENDS)[number])
  ) {
    addSpecIssue(ctx, path, onlyFormat());
  }
}

function checkColor(value: unknown, path: Path, env: Env, ctx: z.RefinementCtx): void {
  if (typeof value === 'string') {
    if (!HEX.test(value)) addSpecIssue(ctx, path, specMsg('spec.arrowsColorInvalid'));
    return;
  }
  const keys = isRecord(value) ? Object.keys(value) : [];
  if (!isRecord(value) || keys.length !== 1 || typeof value.$token !== 'string') {
    return addSpecIssue(ctx, path, specMsg('spec.arrowsColorInvalid'));
  }
  const issue = env.colorIssue(env.tokens, value.$token);
  if (issue !== undefined) addSpecIssue(ctx, path, issue);
}

/** The values of a look (the base or a case), each at its own path; `line`, `start`, `end` and `color`. */
function checkLookValues(
  look: Record<string, unknown>,
  base: Path,
  env: Env,
  ctx: z.RefinementCtx,
): void {
  if (look.line !== undefined && !ARROW_LINES.includes(look.line as ArrowLine)) {
    addSpecIssue(ctx, [...base, 'line'], specMsg('spec.arrowsLineInvalid'));
  }
  if (look.start !== undefined) checkMarker(look.start, [...base, 'start'], env, ctx);
  if (look.end !== undefined) checkMarker(look.end, [...base, 'end'], env, ctx);
  if (look.color !== undefined) checkColor(look.color, [...base, 'color'], env, ctx);
}

/** One `variants` case: at least one key, only the look keys. */
function checkCase(kase: unknown, path: Path, env: Env, ctx: z.RefinementCtx): void {
  if (!isRecord(kase)) return addSpecIssue(ctx, path, specMsg('spec.arrowsCaseEmpty'));
  const keys = Object.keys(kase);
  if (keys.length === 0) return addSpecIssue(ctx, path, specMsg('spec.arrowsCaseEmpty'));
  for (const key of keys) {
    if (!(CASE_KEYS as readonly string[]).includes(key)) {
      addSpecIssue(ctx, [...path, key], specMsg('spec.arrowsKeyUnknown', { key }));
    }
  }
  checkLookValues(kase, path, env, ctx);
}

/** A field of the type, as `variants` reads it. */
interface HostField {
  readonly key: string;
  readonly type?: unknown;
  readonly options?: readonly string[] | undefined;
}

/** The options of `variants.field`, or `undefined` when it is not a top-level `enum` of the type (reported here). */
function variantOptions(
  name: unknown,
  fields: readonly HostField[],
  base: Path,
  ctx: z.RefinementCtx,
): readonly string[] | undefined {
  if (typeof name !== 'string') {
    addSpecIssue(ctx, [...base, 'field'], specMsg('spec.arrowsVariantsShape'));
    return undefined;
  }
  const field = fields.find((f) => f.key === name);
  if (field === undefined) {
    addSpecIssue(ctx, [...base, 'field'], specMsg('spec.notTypeField', { key: name }));
  } else if (field.type !== 'enum') {
    addSpecIssue(
      ctx,
      [...base, 'field'],
      specMsg('spec.codeFieldNotEnum', { key: name }),
    );
  } else {
    return field.options ?? [];
  }
  return undefined;
}

/** `variants`: `field` is a top-level `enum` of the type; the cases use its options; each case changes something. */
function checkVariants(
  variants: unknown,
  fields: readonly HostField[],
  base: Path,
  env: Env,
  ctx: z.RefinementCtx,
): void {
  if (!isRecord(variants))
    return addSpecIssue(ctx, base, specMsg('spec.arrowsVariantsShape'));
  for (const key of Object.keys(variants)) {
    if (key !== 'field' && key !== 'cases') {
      addSpecIssue(ctx, [...base, key], specMsg('spec.arrowsKeyUnknown', { key }));
    }
  }
  const options = variantOptions(variants.field, fields, base, ctx);
  const cases = variants.cases;
  if (!isRecord(cases) || Object.keys(cases).length === 0) {
    return addSpecIssue(ctx, [...base, 'cases'], specMsg('spec.variantsNoCases'));
  }
  for (const [value, kase] of Object.entries(cases)) {
    const at = [...base, 'cases', value];
    if (options !== undefined && !options.includes(value)) {
      const field = String(variants.field);
      addSpecIssue(ctx, at, specMsg('spec.notInOptionsOf', { value, field }));
    }
    checkCase(kase, at, env, ctx);
  }
}

/** The keys of the delivery's version below it: an error at their own path (their values are not read then). */
function checkGatedKeys(
  look: Record<string, unknown>,
  base: Path,
  ctx: z.RefinementCtx,
): void {
  for (const key of ['start', 'color', 'variants'] as const) {
    if (look[key] !== undefined) addSpecIssue(ctx, [...base, key], onlyFormat());
  }
}

/** The shape of the look: an object with at least one of the keys and nothing else. */
function checkShape(
  look: unknown,
  fields: readonly HostField[],
  base: Path,
  env: Env,
  ctx: z.RefinementCtx,
): void {
  if (!isRecord(look)) return addSpecIssue(ctx, base, specMsg('spec.arrowsShape'));
  const keys = Object.keys(look);
  if (keys.length === 0) return addSpecIssue(ctx, base, specMsg('spec.arrowsEmpty'));
  for (const key of keys) {
    if (!(KEYS as readonly string[]).includes(key)) {
      addSpecIssue(ctx, [...base, key], specMsg('spec.arrowsKeyUnknown', { key }));
    }
  }
  if (env.formatVersion < ARROW_LOOKS_VERSION) {
    checkGatedKeys(look, base, ctx);
    return checkLookValues({ line: look.line, end: look.end }, base, env, ctx);
  }
  checkLookValues(look, base, env, ctx);
  if (look.variants !== undefined) {
    checkVariants(look.variants, fields, [...base, 'variants'], env, ctx);
  }
}

/** What `checkArrows` reads from a specialization. */
export interface ArrowsHost {
  readonly formatVersion: number;
  readonly tokens?: unknown;
  readonly layers: readonly {
    readonly annotationTypes: readonly {
      readonly arrows?: unknown;
      readonly appliesTo?: readonly string[] | undefined;
      readonly fields?: readonly HostField[] | undefined;
    }[];
  }[];
}

/**
 * Validates `arrows` on the types. A marking type reads it from `ARROWS_VERSION`; a type that applies to arrows only,
 * from `ARROW_LOOKS_VERSION` (below it, `only allowed with formatVersion N` at the key, even for an empty object).
 * `start`, `color`, `variants` and the new markers are `ARROW_LOOKS_VERSION` keys, each errored at its own path.
 * `colorIssue` says what is wrong with a token name read as a color (`spec.ts` gives it).
 */
export function checkArrows(
  spec: ArrowsHost,
  ctx: z.RefinementCtx,
  colorIssue: Env['colorIssue'],
): void {
  const env: Env = { formatVersion: spec.formatVersion, tokens: spec.tokens, colorIssue };
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.arrows === undefined) return;
      const base: Path = ['layers', li, 'annotationTypes', ti, 'arrows'];
      const arrowOnly =
        type.appliesTo !== undefined && !type.appliesTo.includes('marking');
      const since = arrowOnly ? ARROW_LOOKS_VERSION : ARROWS_VERSION;
      if (spec.formatVersion < since) {
        return addSpecIssue(
          ctx,
          base,
          specMsg('spec.onlyFormat', { version: String(since) }),
        );
      }
      checkShape(type.arrows, type.fields ?? [], base, env, ctx);
    });
  });
}
