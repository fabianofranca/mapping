import { markingComponent } from '../../componentCatalog';
import type { ComponentCatalog } from '../../componentCatalog';
import type { ComponentDrawings } from '../../componentDrawings';
import type { SlotTemplate } from '../../components/componentFormat';
import { componentSlots, slotKey } from '../../components/slots';
import type { Marking, Project, Rect } from '../../types';
import { TOLERANCE, unitBox } from './scope';
import type { FindingOrigin } from './types';

// The sibling sets of the design audit (stage #3587, decision 7): "the same group" of the spacing and alignment
// checks. A set is the audited markings that share a parent and a slot of its drawing; its arrangement is read
// from the rectangles alone (column, row, grid or free) and so are the gaps between its members. Pure, no browser
// API.

export type Arrangement = 'column' | 'row' | 'grid' | 'free';

export interface SetGap {
  readonly axis: 'vertical' | 'horizontal';
  /**
   * The gap in units, not rounded. A gap within `TOLERANCE` of 0 is exactly 0. (A set only has a column, row or
   * grid arrangement when its members overlap by at most the tolerance, so a gap is never below -`TOLERANCE`: an
   * overlap beyond it makes the set `free`.)
   */
  readonly value: number;
  /**
   * The two members the gap lies between, in order. For a gap between two bands of a grid: the member with the
   * largest bottom of the upper band and the member with the smallest top of the lower band.
   */
  readonly between: readonly [string, string];
  /** `grid` only: the index of the band the gap is inside, or of the upper band for a gap between bands. */
  readonly band?: number;
  /** `grid` only: true for a gap between two bands. */
  readonly betweenBands?: true;
}

export interface SiblingSet {
  /** The `parentId` the members share; `null` for the container itself. */
  readonly parentId: string | null;
  /** The slot key of the parent's drawing the members are in, or `null`. */
  readonly slot: string | null;
  /** The members in drawing order. */
  readonly members: readonly Marking[];
  /** The stored rectangle of each member in units, by marking id. */
  readonly boxes: ReadonlyMap<string, Rect>;
  readonly arrangement: Arrangement;
  /** `grid` only: the member ids of each band, top to bottom, each band from left to right. */
  readonly bands?: readonly (readonly string[])[];
  /** The gaps between the members; empty for a `free` set. */
  readonly gaps: readonly SetGap[];
  /** Where the gaps came from: the library's slot layout or the rectangles themselves. */
  readonly origin: FindingOrigin;
}

/** One member with its box, for the sorting. */
interface Box {
  readonly id: string;
  readonly rect: Rect;
  /** The position in the drawing order (the last tie-breaker, so the sort is stable). */
  readonly order: number;
}

const bottomOf = (r: Rect): number => r.y + r.height;
const rightOf = (r: Rect): number => r.x + r.width;

/** A gap within the tolerance of 0 is 0 (and never `-0`). */
function settled(value: number): number {
  return Math.abs(value) <= TOLERANCE ? 0 : value;
}

// ---------------------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------------------

interface Group {
  readonly parentId: string | null;
  readonly slot: string | null;
  readonly members: Marking[];
}

/** The slot of the parent's drawing a marking is in (`null`: none). */
function slotOfMarking(drawings: ComponentDrawings, marking: Marking): string | null {
  if (marking.parentId === null) return null;
  return drawings.get(marking.parentId)?.slotOf.get(marking.id) ?? null;
}

/** The groups by parent and slot, in the order of their first member; each one keeps the drawing order. */
function groupSubjects(
  subjects: readonly Marking[],
  drawings: ComponentDrawings,
): readonly Group[] {
  const groups = new Map<string, Group>();
  for (const marking of subjects) {
    const slot = slotOfMarking(drawings, marking);
    const key = JSON.stringify([marking.parentId, slot]);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { parentId: marking.parentId, slot, members: [marking] });
    } else {
      group.members.push(marking);
    }
  }
  return [...groups.values()];
}

// ---------------------------------------------------------------------------------------
// Arrangement
// ---------------------------------------------------------------------------------------

function boxesOf(members: readonly Marking[], rects: ReadonlyMap<string, Rect>): Box[] {
  return members.map((m, order) => ({ id: m.id, rect: rects.get(m.id)!, order }));
}

/** By top, then left, then drawing order. */
function byTop(a: Box, b: Box): number {
  return a.rect.y - b.rect.y || a.rect.x - b.rect.x || a.order - b.order;
}

/** By left, then top, then drawing order. */
function byLeft(a: Box, b: Box): number {
  return a.rect.x - b.rect.x || a.rect.y - b.rect.y || a.order - b.order;
}

/** Does every box start at or below the bottom of the previous one (within the tolerance)? */
function stacksVertically(sorted: readonly Box[]): boolean {
  return sorted.every(
    (box, i) => i === 0 || box.rect.y >= bottomOf(sorted[i - 1]!.rect) - TOLERANCE,
  );
}

/** Does every box start at or right of the right edge of the previous one (within the tolerance)? */
function stacksHorizontally(sorted: readonly Box[]): boolean {
  return sorted.every(
    (box, i) => i === 0 || box.rect.x >= rightOf(sorted[i - 1]!.rect) - TOLERANCE,
  );
}

/** How much two vertical spans `[top, bottom]` overlap (negative when apart). */
function verticalOverlap(
  top: number,
  bottom: number,
  bandTop: number,
  bandBottom: number,
): number {
  return Math.min(bottom, bandBottom) - Math.max(top, bandTop);
}

/**
 * The boxes split into bands: sorted by top, a box joins the current band when its vertical span overlaps the
 * band's span by more than the tolerance, else it starts a new band. Each band from left to right.
 */
function splitIntoBands(boxes: readonly Box[]): readonly (readonly Box[])[] {
  const bands: Box[][] = [];
  let bandTop = 0;
  let bandBottom = 0;
  for (const box of [...boxes].sort(byTop)) {
    const top = box.rect.y;
    const bottom = bottomOf(box.rect);
    const current = bands[bands.length - 1];
    if (
      current !== undefined &&
      verticalOverlap(top, bottom, bandTop, bandBottom) > TOLERANCE
    ) {
      current.push(box);
      bandTop = Math.min(bandTop, top);
      bandBottom = Math.max(bandBottom, bottom);
    } else {
      bands.push([box]);
      bandTop = top;
      bandBottom = bottom;
    }
  }
  return bands.map((band) => band.sort(byLeft));
}

/** What the rectangles of a set say it is, with its bands when it is a grid. */
interface Shape {
  readonly arrangement: Arrangement;
  /** `column` and `row`: the members in order; `grid`: unused. */
  readonly sorted: readonly Box[];
  readonly bands?: readonly (readonly Box[])[];
}

/** A grid: two or more bands, each one a row. */
function gridBands(boxes: readonly Box[]): readonly (readonly Box[])[] | null {
  const bands = splitIntoBands(boxes);
  if (bands.length < 2) return null;
  return bands.every(stacksHorizontally) ? bands : null;
}

function shapeOf(boxes: readonly Box[]): Shape {
  const sortedByTop = [...boxes].sort(byTop);
  const sortedByLeft = [...boxes].sort(byLeft);
  const column = stacksVertically(sortedByTop);
  const row = stacksHorizontally(sortedByLeft);
  if (column && row) return { arrangement: 'free', sorted: boxes };
  if (column) return { arrangement: 'column', sorted: sortedByTop };
  if (row) return { arrangement: 'row', sorted: sortedByLeft };
  const bands = gridBands(boxes);
  if (bands !== null) return { arrangement: 'grid', sorted: boxes, bands };
  return { arrangement: 'free', sorted: boxes };
}

// ---------------------------------------------------------------------------------------
// Gaps
// ---------------------------------------------------------------------------------------

/** The gaps between consecutive boxes of a column (`vertical`) or a row (`horizontal`). */
function chainGaps(
  sorted: readonly Box[],
  axis: SetGap['axis'],
  extra: Pick<SetGap, 'band'> = {},
): readonly SetGap[] {
  const gaps: SetGap[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1]!;
    const box = sorted[i]!;
    const value =
      axis === 'vertical'
        ? box.rect.y - bottomOf(previous.rect)
        : box.rect.x - rightOf(previous.rect);
    gaps.push({ axis, value: settled(value), between: [previous.id, box.id], ...extra });
  }
  return gaps;
}

/** The box of a band with the largest bottom (the first of them in band order on a tie). */
function lowest(band: readonly Box[]): Box {
  return band.reduce((best, box) =>
    bottomOf(box.rect) > bottomOf(best.rect) ? box : best,
  );
}

/** The box of a band with the smallest top (the first of them in band order on a tie). */
function highest(band: readonly Box[]): Box {
  return band.reduce((best, box) => (box.rect.y < best.rect.y ? box : best));
}

/** The gap between two bands: the smallest top of the lower one minus the largest bottom of the upper one. */
function bandGap(upper: readonly Box[], lower: readonly Box[], index: number): SetGap {
  const above = lowest(upper);
  const below = highest(lower);
  return {
    axis: 'vertical',
    value: settled(below.rect.y - bottomOf(above.rect)),
    between: [above.id, below.id],
    band: index,
    betweenBands: true,
  };
}

/** The gaps of a grid: the row gaps inside each band (top to bottom), then the gaps between the bands. */
function gridGaps(bands: readonly (readonly Box[])[]): readonly SetGap[] {
  const inside = bands.flatMap((band, index) =>
    chainGaps(band, 'horizontal', { band: index }),
  );
  const between = bands.slice(1).map((band, i) => bandGap(bands[i]!, band, i));
  return [...inside, ...between];
}

function gapsOf(shape: Shape): readonly SetGap[] {
  switch (shape.arrangement) {
    case 'column':
      return chainGaps(shape.sorted, 'vertical');
    case 'row':
      return chainGaps(shape.sorted, 'horizontal');
    case 'grid':
      return gridGaps(shape.bands ?? []);
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------------------
// Origin
// ---------------------------------------------------------------------------------------

/**
 * The slot template of the parent's component the set is in, or `undefined` (the container itself, no catalog, a
 * parent with no drawing, a slot the component does not have or no `slot` on a component without exactly one).
 * With no `slot` (a child that stores none) a component with a single slot resolves to it.
 */
export function slotTemplateOf(
  project: Project,
  set: Pick<SiblingSet, 'parentId' | 'slot'>,
  drawings: ComponentDrawings,
  catalog: ComponentCatalog | undefined,
): SlotTemplate | undefined {
  const { parentId, slot } = set;
  if (catalog === undefined || parentId === null) return undefined;
  if (!drawings.has(parentId)) return undefined;
  const drawn = markingComponent(project, catalog, parentId);
  if (drawn === null) return undefined;
  const slots = componentSlots(drawn.component);
  if (slot === null) return slots.length === 1 ? slots[0] : undefined;
  return slots.find((s) => slotKey(s) === slot);
}

/**
 * `slot` when the parent has a drawing and the slot the set is in has a template `layout` that is not `none`;
 * `placed` for everything else (the container itself, a parent with no slot, no catalog, a slot that does not lay
 * its children out).
 */
function originOf(
  project: Project,
  group: Group,
  drawings: ComponentDrawings,
  catalog: ComponentCatalog | undefined,
): FindingOrigin {
  const type = slotTemplateOf(project, group, drawings, catalog)?.layout?.type;
  return type === undefined || type === 'none' ? 'placed' : 'slot';
}

// ---------------------------------------------------------------------------------------
// The sets
// ---------------------------------------------------------------------------------------

function buildSet(
  project: Project,
  group: Group,
  drawings: ComponentDrawings,
  catalog: ComponentCatalog | undefined,
): SiblingSet {
  const rects = new Map(group.members.map((m) => [m.id, unitBox(project, m)] as const));
  const shape = shapeOf(boxesOf(group.members, rects));
  return {
    parentId: group.parentId,
    slot: group.slot,
    members: group.members,
    boxes: rects,
    arrangement: shape.arrangement,
    ...(shape.bands === undefined
      ? {}
      : { bands: shape.bands.map((band) => band.map((box) => box.id)) }),
    gaps: gapsOf(shape),
    origin: originOf(project, group, drawings, catalog),
  };
}

/**
 * The sibling sets of a container (decision 7): the `subjects` (the audited markings, in drawing order) grouped by
 * `parentId` and by the slot of the parent's drawing they are in, each group of two or more with its arrangement,
 * gaps and origin. The sets come in the order of their first member.
 */
export function siblingSets(
  project: Project,
  _containerId: string,
  subjects: readonly Marking[],
  drawings: ComponentDrawings,
  catalog?: ComponentCatalog,
): readonly SiblingSet[] {
  return groupSubjects(subjects, drawings)
    .filter((group) => group.members.length >= 2)
    .map((group) => buildSet(project, group, drawings, catalog));
}
