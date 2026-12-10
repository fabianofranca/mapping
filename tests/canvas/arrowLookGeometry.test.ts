import { describe, expect, it } from 'vitest';
import {
  arrowShape,
  arrowStrokes,
  headDirection,
  visibleArrowShapes,
} from '../../src/canvas/arrowGeometry';
import {
  DEFAULT_ARROW_LOOK,
  setArrowStyle,
  type Arrow,
  type Project,
} from '../../src/model';
import { arrowProject, withArrow } from '../model/arrowFixtures';
import { withLook, withLooksSpec } from '../model/arrowLookFixtures';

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
