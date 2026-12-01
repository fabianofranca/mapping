import { fail } from './errors';
import { canEditArrow, requireUnlocked } from './locks';
import { arrowAsShownIn, perspectiveArrowMap } from './perspective';
import { findById, updateById } from './project';
import type { ProjectIndex } from './projectIndex';
import {
  ARROW_SIDES,
  ARROW_STYLES,
  type Arrow,
  type ArrowPoint,
  type ArrowSide,
  type ArrowStyle,
  type Perspective,
  type PerspectiveArrow,
  type Project,
} from './types';

// Arrow layout per perspective (v28, stage #2798): a perspective can keep, per arrow, its own anchor sides, route and
// style (`Perspective.arrows`). The first edit of an arrow in a perspective copies what that perspective shows (the
// arrow as `arrowAsShownIn` gives it) and applies the edit; from then on, the arrow's layout in Full no longer reaches
// that perspective, until `clearPerspectiveArrowLayout`. The view reads the entries (`perspectiveView`); the Main one
// never does. Pure, immutable functions.

/** The perspective's own layout of the arrow, or `undefined` (memoized lookup per perspective). */
export function perspectiveArrowOf(
  perspective: Perspective,
  arrowId: string,
): PerspectiveArrow | undefined {
  return perspectiveArrowMap(perspective).get(arrowId);
}

/** What an edit changes in an entry: the fields it names (a side `null` is the automatic one). */
export interface PerspectiveArrowEdit {
  readonly fromSide?: ArrowSide | null;
  readonly toSide?: ArrowSide | null;
  readonly points?: readonly ArrowPoint[];
  readonly style?: ArrowStyle;
}

function checkEdit(arrowId: string, edit: PerspectiveArrowEdit): void {
  for (const side of [edit.fromSide, edit.toSide]) {
    if (side !== undefined && side !== null && !ARROW_SIDES.includes(side)) {
      fail('invalid-value', String(side));
    }
  }
  if (edit.style !== undefined && !ARROW_STYLES.includes(edit.style)) {
    fail('invalid-value', String(edit.style));
  }
  if (edit.points?.some((pt) => !Number.isFinite(pt.x) || !Number.isFinite(pt.y))) {
    fail('invalid-arrow-route', arrowId);
  }
}

/** Whether two routes have the same points, in order. */
export function samePoints(a: readonly ArrowPoint[], b: readonly ArrowPoint[]): boolean {
  return (
    a.length === b.length && a.every((pt, i) => pt.x === b[i]?.x && pt.y === b[i]?.y)
  );
}

function sameLayout(a: PerspectiveArrow, b: PerspectiveArrow): boolean {
  return (
    a.fromSide === b.fromSide &&
    a.toSide === b.toSide &&
    a.style === b.style &&
    samePoints(a.points, b.points)
  );
}

/** The perspective with `list` as its entries; an empty list takes the key away. */
export function withPerspectiveArrows(
  perspective: Perspective,
  list: readonly PerspectiveArrow[],
): Perspective {
  if (list.length > 0) return { ...perspective, arrows: list };
  const { arrows: _dropped, ...rest } = perspective;
  void _dropped;
  return rest;
}

/** The entry an arrow would start with in the perspective: what the view shows now. */
function startingEntry(
  p: Project,
  perspective: Perspective,
  arrow: Arrow,
): PerspectiveArrow {
  const shown = arrowAsShownIn(p, perspective, arrow.id) ?? { ...arrow, points: [] };
  return {
    arrow: arrow.id,
    fromSide: shown.fromSide,
    toSide: shown.toSide,
    points: shown.points.map((pt) => ({ x: pt.x, y: pt.y })),
    style: shown.style,
  };
}

function applied(entry: PerspectiveArrow, edit: PerspectiveArrowEdit): PerspectiveArrow {
  return {
    arrow: entry.arrow,
    fromSide: edit.fromSide === undefined ? entry.fromSide : edit.fromSide,
    toSide: edit.toSide === undefined ? entry.toSide : edit.toSide,
    points: edit.points === undefined ? entry.points : copied(edit.points),
    style: edit.style === undefined ? entry.style : edit.style,
  };
}

function copied(points: readonly ArrowPoint[]): ArrowPoint[] {
  return points.map((pt) => ({ x: pt.x, y: pt.y }));
}

/**
 * The perspective with an edit of the arrow's layout. The first edit creates the entry from the arrow as the perspective
 * shows it and then applies `edit`; the next ones change only the fields they name. With no change it returns
 * `perspective` itself (without checking the lock); otherwise the arrow's lock refuses (`locked`). An unknown arrow
 * fails with `not-found`, a side or style that does not exist with `invalid-value`. For "Only me" perspectives, which
 * live outside the project.
 */
export function editedPerspectiveArrow(
  p: Project,
  perspective: Perspective,
  arrowId: string,
  edit: PerspectiveArrowEdit,
): Perspective {
  const arrow = findById(p.arrows, arrowId);
  checkEdit(arrowId, edit);
  const own = perspectiveArrowOf(perspective, arrowId);
  const base = own ?? startingEntry(p, perspective, arrow);
  const next = applied(base, edit);
  if (sameLayout(base, next)) return perspective;
  requireUnlocked(canEditArrow(p, arrowId));
  const list = perspective.arrows ?? [];
  return withPerspectiveArrows(
    perspective,
    own ? list.map((e) => (e === own ? next : e)) : [...list, next],
  );
}

/**
 * The perspective without the arrow's own layout ("Use Full's layout"). With no entry it returns `perspective`
 * itself; with the arrow locked it fails with `locked`.
 */
export function clearedPerspectiveArrow(
  p: Project,
  perspective: Perspective,
  arrowId: string,
): Perspective {
  findById(p.arrows, arrowId);
  const own = perspectiveArrowOf(perspective, arrowId);
  if (!own) return perspective;
  requireUnlocked(canEditArrow(p, arrowId));
  return withPerspectiveArrows(
    perspective,
    (perspective.arrows ?? []).filter((e) => e.arrow !== arrowId),
  );
}

function replacedPerspective(
  p: Project,
  current: Perspective,
  next: Perspective,
): Project {
  if (next === current) return p;
  return { ...p, perspectives: updateById(p.perspectives, current.id, () => next) };
}

/** `editedPerspectiveArrow` on a "For everyone" perspective of the project. */
export function setPerspectiveArrowLayout(
  p: Project,
  perspectiveId: string,
  arrowId: string,
  edit: PerspectiveArrowEdit,
): Project {
  const target = findById(p.perspectives, perspectiveId);
  return replacedPerspective(p, target, editedPerspectiveArrow(p, target, arrowId, edit));
}

/** `clearedPerspectiveArrow` on a "For everyone" perspective of the project. */
export function clearPerspectiveArrowLayout(
  p: Project,
  perspectiveId: string,
  arrowId: string,
): Project {
  const target = findById(p.perspectives, perspectiveId);
  return replacedPerspective(p, target, clearedPerspectiveArrow(p, target, arrowId));
}

// ---------------------------------------------------------------------------
// The life of the entries (decisions 9 to 11)

/**
 * Applies `change` to every entry of every perspective (`null` drops it). With nothing to change it returns the same list
 * (and the perspectives that did not change keep their objects); a perspective left with no entry loses the key.
 */
export function mapPerspectiveArrows(
  perspectives: readonly Perspective[],
  change: (entry: PerspectiveArrow, perspective: Perspective) => PerspectiveArrow | null,
): readonly Perspective[] {
  let touched = false;
  const out = perspectives.map((x) => {
    if (!x.arrows) return x;
    const next: PerspectiveArrow[] = [];
    let same = true;
    for (const e of x.arrows) {
      const result = change(e, x);
      if (result !== e) same = false;
      if (result !== null) next.push(result);
    }
    if (same) return x;
    touched = true;
    return withPerspectiveArrows(x, next);
  });
  return touched ? out : perspectives;
}

/** The perspectives without the entries of the arrows in `arrowIds` (deleting an arrow). */
export function withoutPerspectiveArrows(
  perspectives: readonly Perspective[],
  arrowIds: ReadonlySet<string>,
): readonly Perspective[] {
  if (arrowIds.size === 0) return perspectives;
  return mapPerspectiveArrows(perspectives, (e) => (arrowIds.has(e.arrow) ? null : e));
}

/** The entries of the arrows in `arrowIds` with no points (an end changed space); sides and style stay. */
export function withClearedPerspectivePoints(
  perspectives: readonly Perspective[],
  arrowIds: ReadonlySet<string>,
): readonly Perspective[] {
  if (arrowIds.size === 0) return perspectives;
  return mapPerspectiveArrows(perspectives, (e) =>
    arrowIds.has(e.arrow) && e.points.length > 0 ? { ...e, points: [] } : e,
  );
}

/** The entries of the arrows in `arrowIds` with the points moved by `move`. */
export function withMovedPerspectivePoints(
  perspectives: readonly Perspective[],
  arrowIds: ReadonlySet<string>,
  move: (pt: ArrowPoint, perspective: Perspective) => ArrowPoint,
): readonly Perspective[] {
  if (arrowIds.size === 0) return perspectives;
  return mapPerspectiveArrows(perspectives, (e, x) =>
    arrowIds.has(e.arrow) && e.points.length > 0
      ? { ...e, points: e.points.map((pt) => move(pt, x)) }
      : e,
  );
}

/**
 * Container whose pixels hold the arrow's points: the one both ends are in, `null` for the canvas (the same rule as
 * `arrowPointsSpace`, read from an index so that the reconciliation does not depend on the arrow module).
 */
export function pointsContainerOf(
  index: ProjectIndex,
  arrow: Pick<Arrow, 'from' | 'to'>,
): string | null {
  const from = index.markings.get(arrow.from);
  const to = index.markings.get(arrow.to);
  if (!from || !to || from.containerId === null || from.containerId !== to.containerId) {
    return null;
  }
  return index.containers.has(from.containerId) ? from.containerId : null;
}
