// `arrowLook(project, arrow)` (stage #4150, RN3; decision 15): the look of an arrow is the one declared by
// `arrows` on the type of the first annotation (in project order) of its `from` marking that declares it; else the
// same for its `to` marking; else today's look. A missing key keeps today's value.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARROW_LOOK,
  addAnnotation,
  arrowLook,
  type Arrow,
  type Project,
} from '../../src/model';
import { arrowProject, withArrow } from './arrowFixtures';
import { withLook, withLooksSpec } from './arrowLookFixtures';

/** `arrowProject()` (arrow `r1`, a1 → a3) with the specialization applied. */
const base = () => withLooksSpec(arrowProject());
const annotate = withLook;

const arrowOf = (p: Project, id = 'r1'): Arrow => {
  const arrow = p.arrows.find((a) => a.id === id);
  if (!arrow) throw new Error('no arrow');
  return arrow;
};

describe('arrowLook', () => {
  it("is today's look (solid, arrow head) when no end has a type that declares arrows", () => {
    const p = base();
    expect(arrowLook(p, arrowOf(p))).toEqual({ line: 'solid', end: 'arrow' });
    expect(arrowLook(p, arrowOf(p))).toBe(DEFAULT_ARROW_LOOK);
  });

  it('a marking with a type that declares no arrows, or a free annotation, changes nothing', () => {
    let p = base();
    p = annotate(p, 'a1', 'plain');
    p = addAnnotation(p, { id: 'free1', markingId: 'a3', layerId: 'L1', name: 'x' });
    expect(arrowLook(p, arrowOf(p))).toBe(DEFAULT_ARROW_LOOK);
  });

  it('the type of the `from` marking decides; a missing key keeps its default', () => {
    let p = base();
    p = annotate(p, 'a1', 'dash');
    expect(arrowLook(p, arrowOf(p))).toEqual({ line: 'dashed', end: 'arrow' });
    let q = base();
    q = annotate(q, 'a1', 'dot');
    expect(arrowLook(q, arrowOf(q))).toEqual({ line: 'solid', end: 'dot' });
    let r = base();
    r = annotate(r, 'a1', 'both');
    expect(arrowLook(r, arrowOf(r))).toEqual({ line: 'dashed', end: 'dot' });
  });

  it('the `from` type wins over the `to` type, whole (the keys are not merged)', () => {
    let p = base();
    p = annotate(p, 'a3', 'both');
    p = annotate(p, 'a1', 'bare');
    expect(arrowLook(p, arrowOf(p))).toEqual({ line: 'solid', end: 'none' });
  });

  it('with none on `from`, the `to` marking decides', () => {
    let p = base();
    p = annotate(p, 'a1', 'plain');
    p = annotate(p, 'a3', 'both');
    expect(arrowLook(p, arrowOf(p))).toEqual({ line: 'dashed', end: 'dot' });
  });

  it('with several annotations the first, in project order, that declares arrows wins', () => {
    let p = base();
    p = annotate(p, 'a1', 'plain');
    p = annotate(p, 'a1', 'dash');
    p = annotate(p, 'a1', 'dot');
    expect(arrowLook(p, arrowOf(p))).toEqual({ line: 'dashed', end: 'arrow' });
  });

  it('only the arrows that touch the marking take its look', () => {
    let p = base();
    p = withArrow(p, 'r2', 'b2', 'a2');
    p = annotate(p, 'a1', 'both');
    expect(arrowLook(p, arrowOf(p, 'r1'))).toEqual({ line: 'dashed', end: 'dot' });
    expect(arrowLook(p, arrowOf(p, 'r2'))).toBe(DEFAULT_ARROW_LOOK);
  });

  it('is the same object for the same look and for the same project (memoized)', () => {
    let p = base();
    p = withArrow(p, 'r2', 'a1', 'b2');
    p = annotate(p, 'a1', 'both');
    const first = arrowLook(p, arrowOf(p, 'r1'));
    expect(arrowLook(p, arrowOf(p, 'r1'))).toBe(first);
    expect(arrowLook(p, arrowOf(p, 'r2'))).toBe(first);
  });

  it('follows the project: removing the annotation brings back the default', () => {
    let p = base();
    p = annotate(p, 'a1', 'both');
    const without = { ...p, annotations: p.annotations.filter((a) => a.type === null) };
    expect(arrowLook(without, arrowOf(without))).toBe(DEFAULT_ARROW_LOOK);
  });

  it('a project without the specialization file is the default look', () => {
    let p = base();
    p = annotate(p, 'a1', 'both');
    const broken = {
      ...p,
      specializations: p.specializations.map((s) => ({ ...s, spec: null })),
    };
    expect(arrowLook(broken, arrowOf(broken))).toBe(DEFAULT_ARROW_LOOK);
  });
});
