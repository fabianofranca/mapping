import { describe, expect, it } from 'vitest';
import {
  arrowShape,
  arrowStrokes,
  headDirection,
  markerPoints,
  startDirection,
  visibleArrowShapes,
} from '../../src/canvas/arrowGeometry';
import {
  DEFAULT_ARROW_LOOK,
  setArrowStyle,
  type Arrow,
  type Project,
} from '../../src/model';
import { arrowProject, withArrow } from '../model/arrowFixtures';
import {
  withLook,
  withLooksSpec,
  withRel,
  withRelSpec,
} from '../model/arrowLookFixtures';

// The look of the arrow in its drawing (stage #4150, RN3; decision 15): `ArrowShape.look`, and what `arrowStrokes`
// does with it: the dashed bodies, the dot instead of the head, no head at all.

const NONE = new Map();

const base = () => withLooksSpec(arrowProject());
const arrowOf = (p: Project, id = 'r1'): Arrow => {
  const arrow = p.arrows.find((a) => a.id === id);
  if (!arrow) throw new Error('arrow');
  return arrow;
};
const shapesOf = (p: Project) => visibleArrowShapes(p, NONE);

describe('ArrowShape.look', () => {
  it("is today's look without a declaration", () => {
    const p = base();
    expect(arrowShape(p, arrowOf(p))?.look).toBe(DEFAULT_ARROW_LOOK);
  });

  it('takes the look declared by the type of an end', () => {
    const p = withLook(base(), 'a1', 'both');
    expect(arrowShape(p, arrowOf(p))?.look).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'dot',
      color: null,
    });
  });

  it('a change of look redoes the shape; the same look keeps it', () => {
    const p = base();
    const first = arrowShape(p, arrowOf(p));
    expect(arrowShape({ ...p }, arrowOf(p))).toBe(first);
    const dashed = withLook(p, 'a1', 'dash');
    const next = arrowShape(dashed, arrowOf(dashed));
    expect(next).not.toBe(first);
    expect(next?.look.line).toBe('dashed');
    // Another annotation that does not change the look (the first one decides) keeps the shape.
    const more = withLook(dashed, 'a1', 'dot');
    expect(arrowShape(more, arrowOf(more))).toBe(next);
  });
});

describe('arrowStrokes with a look', () => {
  it('the default arrows have no dashed bodies and no dots', () => {
    const strokes = arrowStrokes(shapesOf(base()), 1, 10);
    expect(strokes.bodies).toHaveLength(1);
    expect(strokes.heads).toHaveLength(1);
    expect(strokes.dashedBodies).toEqual([]);
    expect(strokes.dashedCorners).toEqual([]);
    expect(strokes.dots).toEqual([]);
  });

  it('a dashed arrow leaves the solid bodies and keeps its head', () => {
    const strokes = arrowStrokes(shapesOf(withLook(base(), 'a1', 'dash')), 1, 10);
    expect(strokes.bodies).toEqual([]);
    expect(strokes.dashedBodies).toHaveLength(1);
    expect(strokes.heads).toHaveLength(1);
  });

  it('a dashed elbow arrow goes to the dashed corners', () => {
    const p = setArrowStyle(withLook(base(), 'a1', 'dash'), 'r1', 'elbow');
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    expect(strokes.corners).toEqual([]);
    expect(strokes.dashedBodies).toEqual([]);
    expect(strokes.dashedCorners).toHaveLength(1);
  });

  it('solid and dashed arrows are split between the passes', () => {
    const p = withArrow(withLook(base(), 'a1', 'dash'), 'r2', 'a3', 'b2');
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    expect(strokes.bodies).toHaveLength(1);
    expect(strokes.dashedBodies).toHaveLength(1);
  });

  it('the dot replaces the head: its diameter is the head length, its edge on the tip', () => {
    const p = withLook(base(), 'a1', 'dot');
    const [shape] = shapesOf(p);
    const strokes = arrowStrokes(shapesOf(p), 2, 10);
    expect(strokes.heads).toEqual([]);
    expect(strokes.dots).toHaveLength(1);
    const [x, y, r] = strokes.dots[0] as number[];
    expect(r).toBeCloseTo(2.5, 6); // a 10 screen px dot: 5 canvas units at zoom 2.
    const tip = shape?.path[shape.path.length - 1] as { x: number; y: number };
    const dir = headDirection(shape?.path ?? []);
    expect(x).toBeCloseTo(tip.x - dir.x * 2.5, 6);
    expect(y).toBeCloseTo(tip.y - dir.y * 2.5, 6);
    // The stroke ends at the dot's center: it does not poke out of the dot.
    const body = strokes.bodies[0] as number[];
    expect(body[body.length - 2]).toBeCloseTo(x as number, 0);
  });

  it('without a head (end none) the stroke goes to the tip and nothing else is drawn', () => {
    const p = withLook(base(), 'a1', 'bare');
    const [shape] = shapesOf(p);
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    expect(strokes.heads).toEqual([]);
    expect(strokes.dots).toEqual([]);
    const tip = shape?.path[shape.path.length - 1] as { x: number; y: number };
    const body = strokes.bodies[0] as number[];
    expect(body[body.length - 2]).toBeCloseTo(tip.x, 6);
    expect(body[body.length - 1]).toBeCloseTo(tip.y, 6);
  });

  it('a short arrow (no head: headPx 0) draws no dot, and a dashed one keeps its dashed body', () => {
    const p = withLook(base(), 'a1', 'both');
    const strokes = arrowStrokes(shapesOf(p), 1, 0);
    expect(strokes.dots).toEqual([]);
    expect(strokes.heads).toEqual([]);
    expect(strokes.dashedBodies).toHaveLength(1);
  });
});

describe('arrowStrokes with markers at both ends and a color (delivery #4300, A2)', () => {
  const rel = (typeId: string, kind?: string) =>
    withRel(withRelSpec(arrowProject()), 'r1', typeId, kind);

  it('an arrow with no deciding annotation has no color group and no extra marker', () => {
    const strokes = arrowStrokes(shapesOf(base()), 1, 10);
    expect(strokes.colorBodies).toEqual([]);
    expect(strokes.markers).toEqual([]);
  });

  it('a colored arrow goes to the group of its color and line, with a marker at each end', () => {
    const p = rel('rel', 'composition');
    const [shape] = shapesOf(p);
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    expect(strokes.bodies).toEqual([]);
    expect(strokes.heads).toEqual([]);
    expect(strokes.colorBodies).toHaveLength(1);
    expect(strokes.colorBodies[0]).toMatchObject({
      color: shape?.look.color,
      line: 'solid',
    });
    expect(strokes.markers.map((m) => m.marker).sort()).toEqual([
      'diamond',
      'open-arrow',
    ]);
  });

  it('the start marker sits on the first point, pointing out of the arrow; the end one on the tip', () => {
    const p = rel('rel', 'composition');
    const [shape] = shapesOf(p);
    const path = shape?.path ?? [];
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    const diamond = strokes.markers.find((m) => m.marker === 'diamond')
      ?.shapes[0] as number[];
    expect(diamond[0]).toBeCloseTo((path[0] as { x: number }).x, 6);
    expect(diamond[1]).toBeCloseTo((path[0] as { y: number }).y, 6);
    const dir = startDirection(path);
    const back = headDirection(path);
    expect(Math.hypot(dir.x, dir.y)).toBeCloseTo(1, 6);
    // The diamond extends into the arrow (against the start direction), `length` long.
    expect(diamond[4]).toBeCloseTo((path[0] as { x: number }).x - dir.x * 10, 6);
    expect(Math.hypot(back.x, back.y)).toBeCloseTo(1, 6);
    const open = strokes.markers.find((m) => m.marker === 'open-arrow')
      ?.shapes[0] as number[];
    const tip = path[path.length - 1] as { x: number; y: number };
    expect(open[2]).toBeCloseTo(tip.x, 6);
    expect(open[3]).toBeCloseTo(tip.y, 6);
  });

  it('every marker has the head length; the dot is a circle of that diameter', () => {
    const tip = { x: 100, y: 50 };
    const dir = { x: 1, y: 0 };
    expect(markerPoints('dot', tip, dir, 10)).toEqual([95, 50, 5]);
    const diamond = markerPoints('hollow-diamond', tip, dir, 10);
    expect(diamond.slice(0, 2)).toEqual([100, 50]);
    expect(diamond[4]).toBeCloseTo(90, 6);
    const triangle = markerPoints('hollow-triangle', tip, dir, 10);
    expect(triangle[2]).toBeCloseTo(90, 6);
  });

  it('the path is trimmed behind a hollow marker, at the start too; an open arrow does not trim', () => {
    const hollow = arrowStrokes(shapesOf(rel('plainrel')), 1, 10);
    const [shape] = shapesOf(rel('plainrel'));
    const first = shape?.path[0] as { x: number; y: number };
    const body = hollow.colorBodies[0]?.bodies[0] as number[];
    expect(
      Math.hypot((body[0] as number) - first.x, (body[1] as number) - first.y),
    ).toBeCloseTo(10, 4);
    const open = arrowStrokes(shapesOf(rel('rel', 'composition')), 1, 10);
    const [s2] = shapesOf(rel('rel', 'composition'));
    const tip = s2?.path[s2.path.length - 1] as { x: number; y: number };
    const body2 = open.colorBodies[0]?.bodies[0] as number[];
    expect(body2[body2.length - 2]).toBeCloseTo(tip.x, 4);
    expect(body2[body2.length - 1]).toBeCloseTo(tip.y, 4);
  });

  it('arrows of the same color and line share a pass; another line is another pass', () => {
    const p = withRel(
      withRel(
        withArrow(rel('rel', 'composition'), 'r2', 'a3', 'b2'),
        'r2',
        'rel',
        'composition',
      ),
      'r1',
      'rel',
      'composition',
    );
    const strokes = arrowStrokes(shapesOf(p), 1, 10);
    expect(strokes.colorBodies).toHaveLength(1);
    expect(strokes.colorBodies[0]?.bodies).toHaveLength(2);
    expect(strokes.markers.find((m) => m.marker === 'diamond')?.shapes).toHaveLength(2);
    const dashed = withRel(
      withArrow(rel('rel', 'composition'), 'r2', 'a3', 'b2'),
      'r2',
      'rel',
      'dependency',
    );
    const lines = arrowStrokes(shapesOf(dashed), 1, 10)
      .colorBodies.map((g) => g.line)
      .sort();
    expect(lines).toEqual(['dashed', 'solid']);
  });

  it('a thin arrow (no head length) keeps its color and line and has no marker', () => {
    const strokes = arrowStrokes(shapesOf(rel('rel', 'dependency')), 1, 0);
    expect(strokes.colorBodies).toHaveLength(1);
    expect(strokes.colorBodies[0]?.line).toBe('dashed');
    expect(strokes.markers).toEqual([]);
  });
});
