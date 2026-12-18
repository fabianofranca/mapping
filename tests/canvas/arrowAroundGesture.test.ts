import { describe, expect, it } from 'vitest';
import {
  arrowHandles,
  arrowShape,
  elbowLanePoints,
  routePointsBase,
} from '../../src/canvas/arrowGeometry';
import { startGesture } from '../../src/canvas/input/gestures';
import {
  arrowPointsSpace,
  setArrowEndpoint,
  setArrowRoute,
  toCanvasPoint,
  type Project,
} from '../../src/model';
import { threeInARow } from '../model/arrowAvoidFixture';

// A route around the screens (stage #5409, decision 14): the first drag starts from the drawn bends.

function gestureSides(p: Project) {
  const arrow = p.arrows[0]!;
  const shape = arrowShape(p, arrow)!;
  const handle = arrowHandles(shape, 1).find((h) => h.kind !== 'end')!;
  const started = startGesture(
    p,
    1,
    handle.at,
    { kind: 'arrow-handle', arrowId: arrow.id, handle },
    () => true,
  );
  return started?.gesture.kind === 'arrow-route' ? started.gesture.sides : undefined;
}

function gestureBase(p: Project, handleIndex: number) {
  const arrow = p.arrows[0]!;
  const shape = arrowShape(p, arrow)!;
  const handle = arrowHandles(shape, 1).filter((h) => h.kind === 'point')[handleIndex]!;
  const started = startGesture(
    p,
    1,
    handle.at,
    { kind: 'arrow-handle', arrowId: arrow.id, handle },
    () => true,
  );
  if (started?.gesture.kind !== 'arrow-route') throw new Error('gesture');
  return { gesture: started.gesture, shape };
}

describe('dragging a bend of a route around screens', () => {
  it.each(['straight', 'curve'] as const)(
    '%s: the base is the drawn bends, in the points space',
    (style) => {
      const p = threeInARow(style);
      const { gesture, shape } = gestureBase(p, 0);
      const bends = shape.route.points.slice(1, -1);
      expect(gesture.base).toHaveLength(bends.length);
      const { placement } = arrowPointsSpace(p, p.arrows[0]!);
      expect(gesture.base.map((b) => toCanvasPoint(placement, b))).toEqual(
        bends.map((b) => ({ x: Math.round(b.x), y: Math.round(b.y) })),
      );
    },
  );

  it('storing the moved bend draws the person route; removing every point brings the route around back', () => {
    const p = threeInARow('straight');
    const { gesture, shape } = gestureBase(p, 0);
    const moved = gesture.base.map((b, i) =>
      i === gesture.index ? { x: b.x, y: b.y - 30 } : b,
    );
    const stored = setArrowRoute(p, 'r', moved);
    const manual = arrowShape(stored, stored.arrows[0]!)!;
    expect(manual.route.detour).toBeUndefined();
    expect(manual.route.points).not.toEqual(shape.route.points);
    const cleared = setArrowRoute(stored, 'r', []);
    const again = arrowShape(cleared, cleared.arrows[0]!)!;
    expect(again.route.detour).toBeDefined();
    expect(again.route.points).toEqual(shape.route.points);
  });

  it('a curve the person dragged is drawn through its points, without the rounded corners', () => {
    const p = threeInARow('curve');
    const { gesture } = gestureBase(p, 0);
    const stored = setArrowRoute(p, 'r', gesture.base);
    const shape = arrowShape(stored, stored.arrows[0]!)!;
    expect(shape.route.detour).toBeUndefined();
  });

  it('elbow: the segment gesture starts from the drawn lanes', () => {
    const p = threeInARow('elbow');
    const arrow = p.arrows[0]!;
    const shape = arrowShape(p, arrow)!;
    const handle = arrowHandles(shape, 1).find((h) => h.kind === 'segment')!;
    const started = startGesture(
      p,
      1,
      handle.at,
      { kind: 'arrow-handle', arrowId: 'r', handle },
      () => true,
    );
    if (started?.gesture.kind !== 'arrow-route') throw new Error('gesture');
    expect(started.gesture.base).toHaveLength(shape.route.lanes.length);
  });

  it.each(['straight', 'curve', 'elbow'] as const)(
    '%s: storing the untouched drawn route redraws the same points, also on a far-apart pair',
    (style) => {
      for (const p of [threeInARow(style), threeInARow(style, { fromSide: 'bottom' })]) {
        const arrow = p.arrows[0]!;
        const shape = arrowShape(p, arrow)!;
        const { placement } = arrowPointsSpace(p, arrow);
        const stored =
          style === 'elbow'
            ? elbowLanePoints(shape, placement)
            : routePointsBase(shape, placement);
        // The gesture stores the sides it was drawn with, with the points (one undo entry).
        const sides = gestureSides(p);
        let next = setArrowRoute(p, 'r', stored);
        if (sides) {
          const a = next.arrows[0]!;
          next = setArrowEndpoint(next, 'r', 'from', a.from, sides.from);
          next = setArrowEndpoint(next, 'r', 'to', a.to, sides.to);
        }
        const after = arrowShape(next, next.arrows[0]!)!;
        expect(after.route.points).toEqual(shape.route.points);
        expect(after.route.fromSide).toBe(shape.route.fromSide);
        expect(after.route.toSide).toBe(shape.route.toSide);
      }
    },
  );
});
