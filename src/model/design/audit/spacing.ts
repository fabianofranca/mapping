import { markingComponent } from '../../componentCatalog';
import type { ScaleStep } from '../resolveTypes';
import type { CheckInput } from './checks';
import { resolvedDesignOf, siblingSetsOf } from './inputs';
import { round1, TOLERANCE, type ActiveRule } from './scope';
import type { SetGap, SiblingSet } from './siblings';
import { findingTexts, type DesignFinding } from './types';
import type { ModelMessageTemplateCode } from '../../messages';

// The three spacing checks of the design audit (stage #3587, decisions 8, 9 and 10): `spacing-off-scale`,
// `spacing-inconsistent` and `spacing-proximity`. They read the sibling sets (decision 7) and the library's spacing
// scale, and give findings in component units, rounded to one decimal. Pure, no browser API; lookups go through the
// sets built once per audit, never a pair-by-pair comparison of the markings.

const SCALE_RULE = 'spacing.scale';
const CONSISTENT_RULE = 'spacing.consistent';
const PROXIMITY_RULE = 'spacing.proximity';

/** Floating-point slack on a comparison that is exact on paper (a gap of 12.5 against a step of 12). */
const SLACK = 1e-9;

/** Are two values the same within the tolerance of decision 4? */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= TOLERANCE + SLACK;

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The member ids of a set, in drawing order, of those named (each once). */
function inDrawingOrder(set: SiblingSet, ids: ReadonlySet<string>): readonly string[] {
  return set.members.map((m) => m.id).filter((id) => ids.has(id));
}

// ---------------------------------------------------------------------------------------
// spacing-off-scale (decision 8)
// ---------------------------------------------------------------------------------------

/** A step of the scale as the finding shows it. */
function stepView(step: ScaleStep): { value: number; token?: string } {
  return {
    value: step.value,
    ...(step.token === undefined ? {} : { token: step.token }),
  };
}

/** Is `gap` judged (above 0 and up to the largest step plus the tolerance) and off every step? */
function isOffScale(gap: number, steps: readonly ScaleStep[]): boolean {
  const largest = steps[steps.length - 1]?.value;
  if (largest === undefined || !(gap > 0) || gap > largest + TOLERANCE + SLACK) {
    return false;
  }
  return !steps.some((step) => near(gap, step.value));
}

/** The step below and the step above a gap (a side with none is left out). */
function nearestSteps(
  gap: number,
  steps: readonly ScaleStep[],
): { below?: ReturnType<typeof stepView>; above?: ReturnType<typeof stepView> } {
  const below = steps.filter((s) => s.value < gap).pop();
  const above = steps.find((s) => s.value > gap);
  return {
    ...(below === undefined ? {} : { below: stepView(below) }),
    ...(above === undefined ? {} : { above: stepView(above) }),
  };
}

const stepText = (step: ReturnType<typeof stepView>): string =>
  step.token === undefined ? `${step.value}` : `${step.value} (${step.token})`;

/** The off-scale message of an axis: both steps, one step, or none (a variant code each, decision 4 of #3637). */
function offScaleMessage(
  axis: SetGap['axis'],
  gap: number,
  nearest: ReturnType<typeof nearestSteps>,
): readonly [ModelMessageTemplateCode, Record<string, string | number>] {
  const { below, above } = nearest;
  if (below !== undefined && above !== undefined) {
    const code =
      axis === 'horizontal'
        ? 'design.spacing-off-scale.horizontalBoth'
        : 'design.spacing-off-scale.verticalBoth';
    return [code, { gap, below: stepText(below), above: stepText(above) }];
  }
  const only = below ?? above;
  if (only === undefined) {
    const code =
      axis === 'horizontal'
        ? 'design.spacing-off-scale.horizontalNone'
        : 'design.spacing-off-scale.verticalNone';
    return [code, { gap }];
  }
  const code =
    axis === 'horizontal'
      ? 'design.spacing-off-scale.horizontalOne'
      : 'design.spacing-off-scale.verticalOne';
  return [code, { gap, step: stepText(only) }];
}

/** One off-scale value of a set: the first gap that has it and how many gaps share it. */
interface OffValue {
  readonly value: number;
  readonly axis: SetGap['axis'];
  readonly first: SetGap;
  count: number;
}

/** The distinct off-scale values of a set's gaps, per axis, in the order they first appear. */
function offValues(set: SiblingSet, steps: readonly ScaleStep[]): OffValue[] {
  const found: OffValue[] = [];
  for (const gap of set.gaps) {
    if (!isOffScale(gap.value, steps)) continue;
    const same = found.find((v) => v.axis === gap.axis && near(v.value, gap.value));
    if (same === undefined) {
      found.push({ value: gap.value, axis: gap.axis, first: gap, count: 1 });
    } else {
      same.count++;
    }
  }
  return found;
}

interface ScaleReading {
  readonly steps: readonly ScaleStep[];
  readonly source: string;
  readonly active: ActiveRule;
}

function offScaleFinding(
  set: SiblingSet,
  off: OffValue,
  scale: ScaleReading,
  extra: Pick<DesignFinding, 'discriminator'> & {
    readonly hint:
      'design.spacing-off-scale.hintPlaced' | 'design.spacing-off-scale.hintSlot';
    readonly measured?: Readonly<Record<string, unknown>>;
  },
): DesignFinding {
  const gap = round1(off.value);
  const nearest = nearestSteps(off.value, scale.steps);
  const pair = new Set(off.first.between);
  return {
    check: 'spacing-off-scale',
    rule: SCALE_RULE,
    severity: scale.active.rule.severity,
    markings: inDrawingOrder(set, pair),
    measured: { gap, axis: off.axis, count: off.count, ...extra.measured },
    expected: { nearest },
    basis: scale.source,
    origin: set.origin,
    discriminator: extra.discriminator,
    ...findingTexts(offScaleMessage(off.axis, gap, nearest), [extra.hint, {}]),
  };
}

const PLACED_HINT = 'design.spacing-off-scale.hintPlaced';
const SLOT_HINT = 'design.spacing-off-scale.hintSlot';

/** The findings of the sets placed by hand: one per set, axis and distinct off-scale value. */
function placedFindings(
  sets: readonly SiblingSet[],
  scale: ScaleReading,
): DesignFinding[] {
  return sets
    .filter((set) => set.origin === 'placed')
    .flatMap((set) =>
      offValues(set, scale.steps).map((off) =>
        offScaleFinding(set, off, scale, {
          discriminator: `${off.axis}:${round1(off.value)}`,
          hint: PLACED_HINT,
        }),
      ),
    );
}

/** The type of the component that lays a slot set out, `<spec>/<type>`. */
function holderTypeOf(input: CheckInput, set: SiblingSet): string {
  const { catalog } = input.context;
  if (catalog === undefined || set.parentId === null) return '';
  const drawn = markingComponent(input.project, catalog, set.parentId);
  return drawn === null ? '' : `${drawn.specId}/${drawn.typeId}`;
}

/** An off-scale value of the library's slots, counted over the instances of the container. */
interface SlotValue {
  readonly set: SiblingSet;
  readonly off: OffValue;
  readonly type: string;
  instances: number;
}

/** The findings of the sets the library slot laid out: one per type, slot and value (not one per instance). */
function slotFindings(
  input: CheckInput,
  sets: readonly SiblingSet[],
  scale: ScaleReading,
): DesignFinding[] {
  const found: SlotValue[] = [];
  for (const set of sets.filter((s) => s.origin === 'slot')) {
    const type = holderTypeOf(input, set);
    for (const off of offValues(set, scale.steps)) {
      const same = found.find(
        (f) =>
          f.type === type &&
          f.set.slot === set.slot &&
          f.off.axis === off.axis &&
          near(f.off.value, off.value),
      );
      if (same === undefined) found.push({ set, off, type, instances: 1 });
      else same.instances++;
    }
  }
  return found.map(({ set, off, type, instances }) =>
    offScaleFinding(set, off, scale, {
      measured: { type, slot: set.slot, count: instances },
      discriminator: `slot:${type}:${set.slot}:${off.axis}:${round1(off.value)}`,
      hint: SLOT_HINT,
    }),
  );
}

/** `spacing-off-scale`: a gap that is not a step of the spacing scale. */
export function spacingOffScale(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[SCALE_RULE];
  if (active === undefined) return [];
  const { scale } = resolvedDesignOf(input).spacing;
  const reading: ScaleReading = { steps: scale.steps, source: scale.source, active };
  const sets = siblingSetsOf(input);
  return [...placedFindings(sets, reading), ...slotFindings(input, sets, reading)];
}

// ---------------------------------------------------------------------------------------
// spacing-inconsistent (decision 9)
// ---------------------------------------------------------------------------------------

/** The gaps a set compares among themselves: a column or a row as one group, a grid band by band. */
function gapGroups(set: SiblingSet): readonly (readonly SetGap[])[] {
  if (set.arrangement === 'column' || set.arrangement === 'row') return [set.gaps];
  if (set.arrangement !== 'grid') return [];
  const bands = new Map<number, SetGap[]>();
  for (const gap of set.gaps) {
    if (gap.betweenBands === true || gap.band === undefined) continue;
    const list = bands.get(gap.band);
    if (list === undefined) bands.set(gap.band, [gap]);
    else list.push(gap);
  }
  return [...bands.values()];
}

/**
 * The reference gap: the one most gaps equal (within the tolerance), the smallest on a tie. Sorted values and a
 * window over them, so a long list stays linear.
 */
function referenceGap(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  let best = sorted[0]!;
  let bestCount = 0;
  let low = 0;
  let high = 0;
  for (const value of sorted) {
    while (value - sorted[low]! > TOLERANCE + SLACK) low++;
    while (high < sorted.length && sorted[high]! - value <= TOLERANCE + SLACK) high++;
    if (high - low > bestCount) {
      best = value;
      bestCount = high - low;
    }
  }
  return best;
}

/** The gaps that differ from the reference by more than the tolerance and by at most `maxDifference`. */
function nearMisses(
  gaps: readonly SetGap[],
  reference: number,
  maxDifference: number,
): readonly SetGap[] {
  return gaps.filter((gap) => {
    const difference = Math.abs(gap.value - reference);
    return difference > TOLERANCE + SLACK && difference <= maxDifference + SLACK;
  });
}

function inconsistentFinding(
  set: SiblingSet,
  gaps: readonly SetGap[],
  missed: readonly SetGap[],
  reference: number,
  active: ActiveRule,
): DesignFinding {
  const axis = gaps[0]!.axis;
  const ids = new Set(missed.flatMap((g) => g.between));
  const shown = gaps.map((g) => round1(g.value));
  return {
    check: 'spacing-inconsistent',
    rule: CONSISTENT_RULE,
    severity: active.rule.severity,
    markings: inDrawingOrder(set, ids),
    measured: { gaps: shown, axis },
    expected: { gap: round1(reference) },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    origin: set.origin,
    discriminator: axis,
    ...findingTexts(
      [
        missed.length === 1
          ? axis === 'horizontal'
            ? 'design.spacing-inconsistent.horizontalOne'
            : 'design.spacing-inconsistent.verticalOne'
          : axis === 'horizontal'
            ? 'design.spacing-inconsistent.horizontalMany'
            : 'design.spacing-inconsistent.verticalMany',
        { gaps: shown.join(', '), count: missed.length, reference: round1(reference) },
      ],
      ['design.spacing-inconsistent.hint', { reference: round1(reference) }],
    ),
  };
}

/** `spacing-inconsistent`: siblings of one group almost, but not quite, the same distance apart. */
export function spacingInconsistent(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[CONSISTENT_RULE];
  if (active === undefined) return [];
  const maxDifference = active.params.maxDifference ?? 0;
  const out: DesignFinding[] = [];
  for (const set of siblingSetsOf(input)) {
    if (set.origin !== 'placed') continue;
    for (const gaps of gapGroups(set)) {
      if (gaps.length < 2) continue;
      const reference = referenceGap(gaps.map((g) => g.value));
      const missed = nearMisses(gaps, reference, maxDifference);
      if (missed.length > 0) {
        out.push(inconsistentFinding(set, gaps, missed, reference, active));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// spacing-proximity (decision 10)
// ---------------------------------------------------------------------------------------

/** The sets whose members all have this parent, by parent id. */
function setsByParent(sets: readonly SiblingSet[]): ReadonlyMap<string, SiblingSet[]> {
  const out = new Map<string, SiblingSet[]>();
  for (const set of sets) {
    if (set.parentId === null) continue;
    const list = out.get(set.parentId);
    if (list === undefined) out.set(set.parentId, [set]);
    else list.push(set);
  }
  return out;
}

/** The largest gap among the inner sets of a member that are arranged like the outer one (`0` with none). */
function insideGap(inner: readonly SiblingSet[] | undefined, outer: SiblingSet): number {
  let largest = 0;
  for (const set of inner ?? []) {
    if (set.arrangement !== outer.arrangement) continue;
    for (const gap of set.gaps) largest = Math.max(largest, gap.value);
  }
  return largest;
}

/** The smallest gap between each member of the outer set and its neighbors, by member id (one pass over the gaps). */
function outsideGaps(outer: SiblingSet): ReadonlyMap<string, number> {
  const out = new Map<string, number>();
  for (const gap of outer.gaps) {
    for (const id of gap.between) {
      const known = out.get(id);
      if (known === undefined || gap.value < known) out.set(id, gap.value);
    }
  }
  return out;
}

function proximityFinding(
  outer: SiblingSet,
  id: string,
  gaps: { readonly inside: number; readonly outside: number },
  active: ActiveRule,
): DesignFinding {
  const minRatio = active.params.minRatio ?? 0;
  const ratio = round2(gaps.outside / gaps.inside);
  const axis = outer.arrangement === 'column' ? 'vertical' : 'horizontal';
  return {
    check: 'spacing-proximity',
    rule: PROXIMITY_RULE,
    severity: active.rule.severity,
    markings: [id],
    measured: {
      inside: round1(gaps.inside),
      outside: round1(gaps.outside),
      ratio,
    },
    expected: { minRatio },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    origin: outer.origin,
    discriminator: axis,
    ...findingTexts(
      [
        axis === 'vertical'
          ? 'design.spacing-proximity.vertical'
          : 'design.spacing-proximity.horizontal',
        {
          outside: round1(gaps.outside),
          ratio,
          inside: round1(gaps.inside),
          minRatio,
        },
      ],
      ['design.spacing-proximity.hint', {}],
    ),
  };
}

/** The proximity findings of the members of one outer column or row. */
function outerFindings(
  outer: SiblingSet,
  inner: ReadonlyMap<string, SiblingSet[]>,
  active: ActiveRule,
): DesignFinding[] {
  const minRatio = active.params.minRatio ?? 0;
  const out: DesignFinding[] = [];
  let around: ReadonlyMap<string, number> | undefined;
  for (const member of outer.members) {
    const inside = insideGap(inner.get(member.id), outer);
    if (inside <= 0) continue;
    around ??= outsideGaps(outer);
    const outside = around.get(member.id);
    if (outside !== undefined && outside < minRatio * inside - SLACK) {
      out.push(proximityFinding(outer, member.id, { inside, outside }, active));
    }
  }
  return out;
}

/** `spacing-proximity`: the space inside a group is not clearly smaller than the space around it. */
export function spacingProximity(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[PROXIMITY_RULE];
  if (active === undefined) return [];
  const sets = siblingSetsOf(input);
  const inner = setsByParent(sets);
  return sets
    .filter((s) => s.arrangement === 'column' || s.arrangement === 'row')
    .flatMap((outer) => outerFindings(outer, inner, active));
}
