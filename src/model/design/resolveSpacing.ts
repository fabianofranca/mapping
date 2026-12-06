import type { SpecDesign, SpecDesignNumber, SpecDesignScreenMargin } from '../specDesign';
import { nameWords, tokenPurposeOf } from '../vocabulary';
import {
  distinctSteps,
  hasSlot,
  isObject,
  quantityOf,
  stepOfFact,
  stepOfTally,
  tally,
  walkObjects,
  type Obj,
  type Tally,
  type TokenFact,
  type TokenFacts,
} from './designInputs';
import type {
  DesignComponent,
  DesignComponents,
  ResolvedScale,
  ResolvedScreenMargin,
  ScaleStep,
} from './resolveTypes';

// `spacing.scale` and `spacing.screenMargin` (stage #3585, decision 16). The first step that gives a
// result wins; every step is pure and none of them throws.

/** The default scale: base 4 and its eight steps (decision 16). */
export const DEFAULT_SCALE_BASE = 4;
export const DEFAULT_SCALE_VALUES: readonly number[] = [4, 8, 12, 16, 24, 32, 48, 64];

/** The default screen margin: 16 units below 600 units of width, 24 from 600 up. */
export const DEFAULT_SCREEN_MARGIN_NARROW = 16;
export const DEFAULT_SCREEN_MARGIN_WIDE = 24;
export const DEFAULT_SCREEN_MARGIN_BREAKPOINT = 600;

/** Fewest distinct values the tokens must give to be a scale. */
const MIN_TOKEN_STEPS = 2;
/** A component value counts when it occurs this many times, and the step needs this many values. */
const MIN_OCCURRENCES = 2;
const MIN_COUNTED_VALUES = 3;

type Spacing = NonNullable<SpecDesign['spacing']>;

// ---- spacing.scale -----------------------------------------------------------------------------------

function declaredItems(
  raw: NonNullable<Spacing['scale']>,
  facts: TokenFacts,
): ScaleStep[] {
  if (!Array.isArray(raw)) {
    const group = (raw as { $tokens: string }).$tokens;
    return (facts.groups.get(group) ?? []).flatMap((fact) => stepOfFact(fact) ?? []);
  }
  return (raw as SpecDesignNumber[]).flatMap((item) => quantityOf(item, facts) ?? []);
}

function declaredScale(
  spacing: Spacing | undefined,
  facts: TokenFacts,
): ResolvedScale | undefined {
  if (spacing?.scale === undefined) return undefined;
  const steps = distinctSteps(declaredItems(spacing.scale, facts));
  return steps.length > 0 ? { steps, source: 'declared' } : undefined;
}

/** Words that make a `spacing` token a typographic one (`letter-spacing`, `line-spacing`), not a step. */
const TYPOGRAPHIC_WORDS = new Set([
  'letter',
  'tracking',
  'leading',
  'line',
  'font',
  'word',
  'text',
]);

const readsAsSpacing = (fact: TokenFact): boolean =>
  !nameWords(fact.name).some((word) => TYPOGRAPHIC_WORDS.has(word)) &&
  ((fact.group !== undefined && tokenPurposeOf(fact.group) === 'spacing') ||
    tokenPurposeOf(fact.name) === 'spacing');

function tokenScale(facts: TokenFacts): ResolvedScale | undefined {
  const candidates = facts.list.flatMap((fact) =>
    !fact.left && readsAsSpacing(fact) ? (stepOfFact(fact) ?? []) : [],
  );
  const steps = distinctSteps(candidates);
  return steps.length >= MIN_TOKEN_STEPS ? { steps, source: 'tokens' } : undefined;
}

/** The spacing numbers of one `layout` object: `gap`, `lineGap` and the value or the items of `padding`. */
function layoutQuantities(layout: Obj, facts: TokenFacts): ScaleStep[] {
  const padding = layout.padding;
  const items = Array.isArray(padding) ? padding : [padding];
  return [layout.gap, layout.lineGap, ...items].flatMap(
    (item) => quantityOf(item, facts) ?? [],
  );
}

function spacingOfNode(node: Obj, facts: TokenFacts, out: ScaleStep[]): void {
  if (isObject(node.layout)) out.push(...layoutQuantities(node.layout, facts));
  if (node.type === 'repeat') {
    const gap = quantityOf(node.gap, facts);
    if (gap !== undefined) out.push(gap);
  }
}

function componentScale(
  components: DesignComponents,
  facts: TokenFacts,
): ResolvedScale | undefined {
  const found: ScaleStep[] = [];
  for (const component of components.values()) {
    walkObjects(component.template, (node) => spacingOfNode(node, facts, found));
  }
  const counted = [...tally(found)]
    .filter(([, entry]) => entry.count >= MIN_OCCURRENCES)
    .map(([value, entry]) => stepOfTally(value, entry));
  if (counted.length < MIN_COUNTED_VALUES) return undefined;
  return { steps: distinctSteps(counted), source: 'components' };
}

const defaultScale = (): ResolvedScale => ({
  steps: DEFAULT_SCALE_VALUES.map((value) => ({ value })),
  base: DEFAULT_SCALE_BASE,
  source: 'default',
});

export function resolveScale(
  design: SpecDesign | undefined,
  facts: TokenFacts,
  components: DesignComponents,
): ResolvedScale {
  return (
    declaredScale(design?.spacing, facts) ??
    tokenScale(facts) ??
    componentScale(components, facts) ??
    defaultScale()
  );
}

// ---- spacing.screenMargin ----------------------------------------------------------------------------

const isByClass = (
  raw: SpecDesignNumber | SpecDesignScreenMargin,
): raw is SpecDesignScreenMargin => isObject(raw) && 'by' in raw;

function declaredMargin(
  spacing: Spacing | undefined,
  facts: TokenFacts,
): ResolvedScreenMargin | undefined {
  const raw = spacing?.screenMargin;
  if (raw === undefined) return undefined;
  if (!isByClass(raw)) {
    const value = quantityOf(raw, facts, true);
    return value === undefined ? undefined : { source: 'declared', value };
  }
  const values: Record<string, ScaleStep> = {};
  for (const [id, item] of Object.entries(raw.values)) {
    const value = quantityOf(item, facts, true);
    if (value !== undefined) values[id] = value;
  }
  return Object.keys(values).length > 0
    ? { source: 'declared', by: raw.by, values }
    : undefined;
}

const fillsBothAxes = (sizing: unknown): boolean =>
  isObject(sizing) && sizing.width === 'fill' && sizing.height === 'fill';

/**
 * The structural reading of a screen's root (decision 16 of #3585, decision 22 of #3591): a component whose
 * root `sizing` is the literal `fill` on both axes and whose template has a slot.
 */
export const fillsScreenRoot = (component: DesignComponent): boolean =>
  fillsBothAxes(component.sizing) && hasSlot(component.template);

/** The horizontal side of a template root's `layout.padding` (decision 16), or `undefined`. */
function horizontalPadding(padding: unknown, facts: TokenFacts): ScaleStep | undefined {
  if (!Array.isArray(padding)) return quantityOf(padding, facts);
  if (padding.length === 2) return quantityOf(padding[1], facts);
  // A list of one or three items leaves the left side at 0 (`normalizePadding`): no symmetric margin.
  if (padding.length !== 4) return undefined;
  const second = quantityOf(padding[1], facts);
  const fourth = quantityOf(padding[3], facts);
  return second !== undefined && second.value === fourth?.value ? second : undefined;
}

function rootPadding(template: unknown, facts: TokenFacts): ScaleStep | undefined {
  if (!isObject(template) || !isObject(template.layout)) return undefined;
  return horizontalPadding(template.layout.padding, facts);
}

/** The most frequent tally; the smallest value on a tie. */
function mostFrequent(found: ScaleStep[]): [number, Tally] | undefined {
  let best: [number, Tally] | undefined;
  for (const entry of tally(found)) {
    const [value, counted] = entry;
    if (best === undefined || counted.count > best[1].count) best = entry;
    else if (counted.count === best[1].count && value < best[0]) best = entry;
  }
  return best;
}

/** The most frequent value of the screens' horizontal padding; the smallest on a tie. */
function componentMargin(
  components: DesignComponents,
  facts: TokenFacts,
): ResolvedScreenMargin | undefined {
  const found: ScaleStep[] = [];
  for (const component of components.values()) {
    if (!fillsScreenRoot(component)) continue;
    const padding = rootPadding(component.template, facts);
    if (padding !== undefined) found.push(padding);
  }
  const best = mostFrequent(found);
  return best === undefined
    ? undefined
    : { source: 'components', value: stepOfTally(best[0], best[1]) };
}

export function resolveScreenMargin(
  design: SpecDesign | undefined,
  facts: TokenFacts,
  components: DesignComponents,
): ResolvedScreenMargin {
  return (
    declaredMargin(design?.spacing, facts) ??
    componentMargin(components, facts) ?? { source: 'default' }
  );
}
