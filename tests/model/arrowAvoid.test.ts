import { describe, expect, it } from 'vitest';
import {
  arrowRoute,
  createMarking,
  curvePath,
  ELBOW_STUB,
  markingCanvasRectOf,
  perspectiveView,
  routeBetween,
  setArrowRoute,
  type Arrow,
  type ArrowPoint,
  type ArrowStyle,
  type Project,
  type Rect,
} from '../../src/model';
import {
  screensProject,
  threeInARow,
  withArrowBetween,
  withMarking,
} from './arrowAvoidFixture';

// The automatic route of an arrow goes around the screens (stage #5409, A1; decisions 10 to 13): pure scenes in canvas
// units. Three screens in a row, 200 apart; an arrow from a marking of the first to a marking of the third.

const STYLES: readonly ArrowStyle[] = ['elbow', 'curve', 'straight'];
const MIDDLE: Rect = { x: 500, y: 0, width: 300, height: 400 };

const arrowOf = (p: Project, id = 'r'): Arrow =>
  p.arrows.find((a) => a.id === id) as Arrow;

function routeOf(p: Project, id = 'r') {
  const route = arrowRoute(p, arrowOf(p, id));
  if (!route) throw new Error('route');
  return route;
}

/** The stroke as drawn: the sampled curve for `curve`, the polyline otherwise. */
function strokeOf(p: Project, id = 'r'): ArrowPoint[] {
  const route = routeOf(p, id);
  return arrowOf(p, id).style === 'curve'
    ? curvePath(route.points, route.fromSide, route.toSide).path
    : [...route.points];
}

/** The distance from a point to a rectangle (0 inside). */
function distanceTo(pt: ArrowPoint, r: Rect): number {
  const dx = Math.max(r.x - pt.x, 0, pt.x - (r.x + r.width));
  const dy = Math.max(r.y - pt.y, 0, pt.y - (r.y + r.height));
  return Math.hypot(dx, dy);
}

/** The smallest distance from the stroke to the rectangle, sampling every 2 units. */
function clearanceOf(stroke: readonly ArrowPoint[], r: Rect): number {
  let least = Infinity;
  for (let i = 1; i < stroke.length; i++) {
    const a = stroke[i - 1] as ArrowPoint;
    const b = stroke[i] as ArrowPoint;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      least = Math.min(
        least,
        distanceTo({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, r),
      );
    }
  }
  return least;
}

describe('an arrow with no route of the person goes around the screens', () => {
  for (const style of STYLES) {
    it(`${style}: the stroke enters no rectangle of the middle screen and keeps the clearance`, () => {
      const p = threeInARow(style);
      const stroke = strokeOf(p);
      expect(clearanceOf(stroke, MIDDLE)).toBeGreaterThan(0);
      // the corner of the elbow and of the taut line sit on the grown rectangle; the sampled curve may graze it
      expect(clearanceOf(stroke, MIDDLE)).toBeGreaterThanOrEqual(ELBOW_STUB - 0.5);
    });

    it(`${style}: leaves the first marking and reaches the third`, () => {
      const p = threeInARow(style);
      const stroke = strokeOf(p);
      const from = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'A') as never);
      const to = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'B') as never);
      expect(distanceTo(stroke[0] as ArrowPoint, from)).toBeLessThan(1e-6);
      expect(distanceTo(stroke[stroke.length - 1] as ArrowPoint, to)).toBeLessThan(1e-6);
    });
  }

  it('the route is derived: nothing is written to the arrow', () => {
    const p = threeInARow('elbow');
    routeOf(p);
    expect(arrowOf(p).points).toEqual([]);
  });

  it('an arrow with points keeps today’s route exactly', () => {
    for (const style of STYLES) {
      const p = setArrowRoute(threeInARow(style), 'r', [{ x: 650, y: 900 }]);
      const arrow = arrowOf(p);
      const a = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'A') as never);
      const b = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'B') as never);
      expect(routeOf(p)).toEqual(routeBetween(a, b, style, null, null, arrow.points));
      expect(routeOf(p).detour).toBeUndefined();
    }
  });

  it('an arrow whose default stroke crosses no screen is the default route, deep-equal', () => {
    for (const style of STYLES) {
      let p = screensProject([
        { id: 'S1', rect: { x: 0, y: 0, width: 300, height: 400 } },
        { id: 'S2', rect: { x: 500, y: 0, width: 300, height: 400 } },
        { id: 'S3', rect: { x: 0, y: 1000, width: 300, height: 400 } },
      ]);
      p = withMarking(p, 'A', 'S1', { x: 100, y: 150, width: 100, height: 100 });
      p = withMarking(p, 'B', 'S2', { x: 100, y: 150, width: 100, height: 100 });
      p = withArrowBetween(p, 'r', 'A', 'B', style);
      const a = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'A') as never);
      const b = markingCanvasRectOf(p, p.markings.find((m) => m.id === 'B') as never);
      expect(routeOf(p)).toEqual(routeBetween(a, b, style, null, null, []));
    }
  });

  it('an arrow with both ends in one container is unchanged', () => {
    let p = screensProject([
      { id: 'S1', rect: { x: 0, y: 0, width: 1500, height: 400 } },
      { id: 'S2', rect: { x: 500, y: 600, width: 300, height: 400 } },
    ]);
    p = withMarking(p, 'A', 'S1', { x: 100, y: 150, width: 100, height: 100 });
    p = withMarking(p, 'B', 'S1', { x: 1200, y: 150, width: 100, height: 100 });
    p = withArrowBetween(p, 'r', 'A', 'B', 'elbow');
    expect(routeOf(p).detour).toBeUndefined();
    expect(routeOf(p).points).toEqual(
      routeBetween(
        markingCanvasRectOf(p, p.markings[0] as never),
        markingCanvasRectOf(p, p.markings[1] as never),
        'elbow',
        null,
        null,
        [],
      ).points,
    );
  });

  it('a given side is kept and the route still goes around', () => {
    for (const style of STYLES) {
      const p = threeInARow(style, { fromSide: 'bottom' });
      const route = routeOf(p);
      expect(route.fromSide).toBe('bottom');
      expect(clearanceOf(strokeOf(p), MIDDLE)).toBeGreaterThan(0);
    }
  });

  it('an end enclosed by screens on every side falls back to the default route', () => {
    let p = screensProject([
      { id: 'S1', rect: { x: 100, y: 100, width: 300, height: 300 } },
      { id: 'W', rect: { x: 0, y: 0, width: 40, height: 520 } },
      { id: 'E', rect: { x: 460, y: 0, width: 40, height: 520 } },
      { id: 'N', rect: { x: 0, y: 0, width: 500, height: 40 } },
      { id: 'S', rect: { x: 0, y: 480, width: 500, height: 40 } },
      { id: 'S3', rect: { x: 1500, y: 100, width: 300, height: 300 } },
    ]);
    p = withMarking(p, 'A', 'S1', { x: 100, y: 100, width: 100, height: 100 });
    p = withMarking(p, 'B', 'S3', { x: 100, y: 100, width: 100, height: 100 });
    p = withArrowBetween(p, 'r', 'A', 'B', 'elbow');
    const a = markingCanvasRectOf(p, p.markings[0] as never);
    const b = markingCanvasRectOf(p, p.markings[1] as never);
    expect(routeOf(p)).toEqual(routeBetween(a, b, 'elbow', null, null, []));
  });

  it('a canvas marking is not an obstacle', () => {
    let p = screensProject([
      { id: 'S1', rect: { x: 0, y: 0, width: 300, height: 400 } },
      { id: 'S3', rect: { x: 1000, y: 0, width: 300, height: 400 } },
    ]);
    p = withMarking(p, 'A', 'S1', { x: 100, y: 150, width: 100, height: 100 });
    p = withMarking(p, 'B', 'S3', { x: 100, y: 150, width: 100, height: 100 });
    // a floating note between the screens, and a group wrapping the three
    p = { ...p };
    const note = { x: 500, y: 100, width: 300, height: 200 };
    p = withCanvasMarking(p, 'N', note);
    p = withCanvasMarking(p, 'G', { x: -50, y: -50, width: 1500, height: 500 });
    p = withArrowBetween(p, 'r', 'A', 'B', 'straight');
    expect(routeOf(p).detour).toBeUndefined();
    expect(routeOf(p).points).toHaveLength(2);
  });

  it('the containers that hold the ends are not obstacles', () => {
    // the end sits on the edge of its own screen: leaving it is not blocked by that screen
    const p = threeInARow('elbow');
    const route = routeOf(p);
    expect(route.detour?.obstacles).toEqual([MIDDLE]);
  });

  it('in a perspective’s view the obstacles are where the view puts the screens', () => {
    let p = threeInARow('elbow');
    p = {
      ...p,
      perspectives: [
        {
          id: 'P',
          name: 'View',
          // the middle screen is moved out of the way
          items: [
            { root: 'S1', x: 0, y: 0 },
            { root: 'S2', x: 500, y: 2000 },
            { root: 'S3', x: 1000, y: 0 },
          ],
        },
      ],
    };
    const view = perspectiveView(p, p.perspectives[0] ?? null);
    expect(routeOf(p).detour).toBeDefined();
    expect(routeOf(view).detour).toBeUndefined();
  });
});

describe('the detour exposes what the drawing needs', () => {
  it('bends are the interior corners and obstacles the rectangles it read', () => {
    const p = threeInARow('elbow');
    const route = routeOf(p);
    expect(route.detour?.bends).toEqual(route.points.slice(1, -1));
  });
});

// A canvas marking (no container): the marking created with no container.
function withCanvasMarking(p: Project, id: string, rect: Rect): Project {
  return addCanvasMarking(p, id, rect);
}
function addCanvasMarking(p: Project, id: string, rect: Rect): Project {
  return createMarking(p, { id, containerId: null, rect });
}
