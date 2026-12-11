import type { ComponentDrawing } from '../../componentDrawings';
import { walk } from '../../components/scene';
import { effectiveContainerClasses } from '../../containerClasses';
import { effectiveDensity } from '../../density';
import { projectIndex } from '../../projectIndex';
import type { Marking, Rect } from '../../types';
import { screenMarginOf, type ScreenMargin } from '../resolve';
import type { CheckInput } from './checks';
import { resolvedDesignOf } from './inputs';
import { round1, TOLERANCE, unitBox, type ActiveRule } from './scope';
import { drawnTexts, type DrawnText } from './texts';
import { findingTexts, type DesignFinding } from './types';

// The screen-margin check of the design audit (stage #3587, decision 11): `edge-crowded`. The margin is the library's
// (or the default by width) for the container's width and classes; only the left and the right edge are checked, each
// on its own, from the top-level audited markings down. A marking at least the margin from an edge is fine, and so
// is everything inside it; one a little way in is crowded and not looked into; one flush with the edge is a
// full-width surface, whose children and drawn texts are looked at the same way. Pure, no browser API.

const MARGIN_RULE = 'spacing.screen-margin';

/** Floating-point slack on a comparison that is exact on paper. */
const SLACK = 1e-9;

type Side = 'left' | 'right';
const SIDES: readonly Side[] = ['left', 'right'];

/** What one walk down the markings reads. */
interface Walk {
  readonly input: CheckInput;
  readonly active: ActiveRule;
  readonly width: number;
  readonly margin: ScreenMargin;
  /** The audited markings by parent id (`null`: the ones with no audited parent). */
  readonly children: ReadonlyMap<string | null, readonly Marking[]>;
  readonly out: DesignFinding[];
}

/** The distance in units from a box to an edge of the container (negative past the edge). */
function distanceTo(side: Side, box: Rect, width: number): number {
  return side === 'left' ? box.x : width - (box.x + box.width);
}

/** The audited markings by the id of their audited parent, in drawing order; a root is under `null`. */
function groupByParent(
  subjects: readonly Marking[],
): ReadonlyMap<string | null, readonly Marking[]> {
  const ids = new Set(subjects.map((m) => m.id));
  const out = new Map<string | null, Marking[]>();
  for (const marking of subjects) {
    const key =
      marking.parentId !== null && ids.has(marking.parentId) ? marking.parentId : null;
    const list = out.get(key);
    if (list === undefined) out.set(key, [marking]);
    else list.push(marking);
  }
  return out;
}

function crowdedFinding(
  walkState: Walk,
  marking: Marking,
  side: Side,
  distance: number,
  text?: DrawnText,
): DesignFinding {
  const { margin } = walkState;
  const shown = round1(distance);
  return {
    check: 'edge-crowded',
    rule: MARGIN_RULE,
    severity: walkState.active.rule.severity,
    markings: [marking.id],
    measured: {
      side,
      distance: shown,
      ...(text === undefined ? {} : { text: text.sample }),
    },
    expected: { margin: round1(margin.value) },
    basis: margin.source,
    discriminator: side,
    ...findingTexts(
      [
        text === undefined
          ? side === 'left'
            ? 'design.edge-crowded.leftContent'
            : 'design.edge-crowded.rightContent'
          : side === 'left'
            ? 'design.edge-crowded.leftText'
            : 'design.edge-crowded.rightText',
        {
          distance: shown,
          margin: round1(margin.value),
          ...(text === undefined ? {} : { sample: text.sample }),
        },
      ],
      [
        text === undefined
          ? 'design.edge-crowded.hintContent'
          : 'design.edge-crowded.hintText',
        { margin: round1(margin.value) },
      ],
    ),
  };
}

/** The reading direction of each text node of a drawing, by node id (only `rtl` is stored). */
function directionsOf(drawing: ComponentDrawing): ReadonlyMap<string, 'rtl'> {
  const out = new Map<string, 'rtl'>();
  for (const node of walk(drawing.root)) {
    if (node.type === 'text' && node.style.direction === 'rtl') out.set(node.id, 'rtl');
  }
  return out;
}

/** The physical edge a text is aligned to (`null` for centered and justified text). */
function edgeOfText(text: DrawnText, rtl: boolean): Side | null {
  if (text.align === 'center' || text.align === 'justify') return null;
  return (text.align === 'start') !== rtl ? 'left' : 'right';
}

/** The text of the drawing aligned to this edge that is the closest to it, when closer than the margin. */
function crowdedText(
  walkState: Walk,
  marking: Marking,
  side: Side,
): { readonly text: DrawnText; readonly distance: number } | null {
  const drawing = walkState.input.context.drawings.get(marking.id);
  if (drawing === undefined) return null;
  const rtl = directionsOf(drawing);
  const limit = walkState.margin.value - TOLERANCE - SLACK;
  let best: { text: DrawnText; distance: number } | null = null;
  for (const text of drawnTexts(drawing)) {
    if (edgeOfText(text, rtl.has(text.nodeId)) !== side) continue;
    const distance = distanceTo(side, text.box, walkState.width);
    if (distance < limit && (best === null || distance < best.distance)) {
      best = { text, distance };
    }
  }
  return best;
}

/** Judges one marking against one edge: fine, crowded, or flush (then its texts and children are looked into). */
function visit(walkState: Walk, marking: Marking, side: Side): void {
  const { input, margin, width } = walkState;
  const distance = distanceTo(side, unitBox(input.project, marking), width);
  if (distance >= margin.value - TOLERANCE - SLACK) return;
  if (Math.abs(distance) <= TOLERANCE + SLACK) {
    const text = crowdedText(walkState, marking, side);
    if (text !== null) {
      walkState.out.push(
        crowdedFinding(walkState, marking, side, text.distance, text.text),
      );
    }
    for (const child of walkState.children.get(marking.id) ?? [])
      visit(walkState, child, side);
    return;
  }
  if (distance > TOLERANCE) {
    walkState.out.push(crowdedFinding(walkState, marking, side, distance));
  }
}

/** `edge-crowded`: content closer to the left or right edge of the container than its screen margin. */
export function edgeCrowded(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[MARGIN_RULE];
  const container = projectIndex(input.project).containers.get(input.containerId);
  if (active === undefined || container === undefined) return [];
  const width = container.width / effectiveDensity(input.project, input.containerId);
  const margin = screenMarginOf(resolvedDesignOf(input), {
    width,
    classes: effectiveContainerClasses(input.project, input.containerId),
  });
  const children = groupByParent(input.subjects);
  const state: Walk = { input, active, width, margin, children, out: [] };
  for (const side of SIDES) {
    for (const top of children.get(null) ?? []) visit(state, top, side);
  }
  return state.out;
}
