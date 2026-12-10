import type { ComponentCatalog } from '../../componentCatalog';
import type { ComponentDrawings } from '../../componentDrawings';
import type { Project, Rect } from '../../types';
import type { CheckInput } from './checks';
import { siblingSetsOf } from './inputs';
import { round1, type ActiveRule } from './scope';
import { slotTemplateOf, type SiblingSet } from './siblings';
import { findingTexts, type DesignFinding } from './types';

// The overlap check of the design audit (stage #3637, decision 14): `overlap`, rule `layout.no-overlap`. In each
// sibling set, a pair of members whose boxes (in component units) intersect by more than `tolerance` on both axes
// is a finding: the pair in drawing order, the intersection as `measured` and `{ max: tolerance }` as `expected`.
// A marking the audit leaves out (anchored, decorative, hidden) is not a member, a floating one is never in a
// container, and a set the library lays out with overlap allowed is not looked at (`overlapAllowed`). The pairs
// are found by sweeping the boxes sorted by their left edge, never by comparing every two of a set. Pure, no
// browser API.

const RULE = 'layout.no-overlap';

/** Floating-point slack on a comparison that is exact on paper. */
const SLACK = 1e-9;

/** One member with its box and its place in the drawing order. */
interface Box {
  readonly id: string;
  readonly rect: Rect;
  readonly order: number;
}

/**
 * Does the library lay the members of the set out with overlap allowed? A slot with no layout of its own (absent or
 * `none`: each child keeps its own rectangle) is the library saying the children may meet. A slot taken out of the
 * flow of its parent (`position: "absolute"`, decision 6 of #2913) still places its children by its own layout, so it
 * is not exempt by that alone. The container itself and a set with no slot are not exempt either.
 */
function overlapAllowed(
  project: Project,
  set: SiblingSet,
  drawings: ComponentDrawings,
  catalog: ComponentCatalog | undefined,
): boolean {
  const slot = slotTemplateOf(project, set, drawings, catalog);
  if (slot === undefined) return false;
  return (slot.layout?.type ?? 'none') === 'none';
}

/** The length two spans `[a0, a1]` and `[b0, b1]` share (negative when apart). */
const shared = (a0: number, a1: number, b0: number, b1: number): number =>
  Math.min(a1, b1) - Math.max(a0, b0);

function overlapFinding(
  active: ActiveRule,
  first: Box,
  second: Box,
  width: number,
  height: number,
  max: number,
): DesignFinding {
  const w = round1(width);
  const h = round1(height);
  return {
    check: 'overlap',
    rule: RULE,
    severity: active.rule.severity,
    markings: [first.id, second.id],
    measured: { width: w, height: h },
    expected: { max },
    ...(active.changed === undefined ? {} : { changed: active.changed }),
    ...findingTexts(
      ['design.overlap.message', { width: w, height: h, max }],
      ['design.overlap.hint', {}],
    ),
  };
}

/** The overlapping pairs of one set, the pair in drawing order, sorted by the first member then the second. */
function pairsOf(active: ActiveRule, set: SiblingSet, max: number): DesignFinding[] {
  const boxes: Box[] = set.members
    .filter((m) => !m.floating)
    .map((m, order) => ({ id: m.id, rect: set.boxes.get(m.id)!, order }));
  const byLeft = [...boxes].sort((a, b) => a.rect.x - b.rect.x || a.order - b.order);
  const out: { first: Box; second: Box; finding: DesignFinding }[] = [];
  for (let i = 0; i < byLeft.length; i++) {
    const a = byLeft[i]!;
    const aRight = a.rect.x + a.rect.width;
    for (let j = i + 1; j < byLeft.length; j++) {
      const b = byLeft[j]!;
      // Sorted by left: once b starts too far right, so do all the next ones.
      if (b.rect.x + max >= aRight - SLACK) break;
      const width = shared(a.rect.x, aRight, b.rect.x, b.rect.x + b.rect.width);
      const height = shared(
        a.rect.y,
        a.rect.y + a.rect.height,
        b.rect.y,
        b.rect.y + b.rect.height,
      );
      if (width <= max + SLACK || height <= max + SLACK) continue;
      const [first, second] = a.order < b.order ? [a, b] : [b, a];
      out.push({
        first,
        second,
        finding: overlapFinding(active, first, second, width, height, max),
      });
    }
  }
  return out
    .sort((x, y) => x.first.order - y.first.order || x.second.order - y.second.order)
    .map((x) => x.finding);
}

/** `overlap`: two sibling components whose rectangles intersect by more than `tolerance` units on both axes. */
export function overlap(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[RULE];
  if (active === undefined) return [];
  const max = active.params.tolerance ?? 1;
  const { project, context } = input;
  return siblingSetsOf(input).flatMap((set) =>
    overlapAllowed(project, set, context.drawings, context.catalog)
      ? []
      : pairsOf(active, set, max),
  );
}
