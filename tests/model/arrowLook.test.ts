// `arrowLook(project, arrow)` (stage #4150, RN3; decision 15): the look of an arrow is the one declared by
// `arrows` on the type of the first annotation (in project order) of its `from` marking that declares it; else the
// same for its `to` marking; else today's look. A missing key keeps today's value.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARROW_LOOK,
  addAnnotation,
  arrowLook,
  findSpecType,
  lookOfType,
  setContainerDrawingAxis,
  setProjectDrawingAxis,
  type Arrow,
  type Project,
} from '../../src/model';
import { arrowProject, withArrow } from './arrowFixtures';
import { withLook, withLooksSpec, withRel, withRelSpec } from './arrowLookFixtures';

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
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'solid',
      start: 'none',
      end: 'arrow',
      color: null,
    });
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
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'arrow',
      color: null,
    });
    let q = base();
    q = annotate(q, 'a1', 'dot');
    expect(arrowLook(q, arrowOf(q))).toEqual({
      line: 'solid',
      start: 'none',
      end: 'dot',
      color: null,
    });
    let r = base();
    r = annotate(r, 'a1', 'both');
    expect(arrowLook(r, arrowOf(r))).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'dot',
      color: null,
    });
  });

  it('the `from` type wins over the `to` type, whole (the keys are not merged)', () => {
    let p = base();
    p = annotate(p, 'a3', 'both');
    p = annotate(p, 'a1', 'bare');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'solid',
      start: 'none',
      end: 'none',
      color: null,
    });
  });

  it('with none on `from`, the `to` marking decides', () => {
    let p = base();
    p = annotate(p, 'a1', 'plain');
    p = annotate(p, 'a3', 'both');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'dot',
      color: null,
    });
  });

  it('with several annotations the first, in project order, that declares arrows wins', () => {
    let p = base();
    p = annotate(p, 'a1', 'plain');
    p = annotate(p, 'a1', 'dash');
    p = annotate(p, 'a1', 'dot');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'arrow',
      color: null,
    });
  });

  it('only the arrows that touch the marking take its look', () => {
    let p = base();
    p = withArrow(p, 'r2', 'b2', 'a2');
    p = annotate(p, 'a1', 'both');
    expect(arrowLook(p, arrowOf(p, 'r1'))).toEqual({
      line: 'dashed',
      start: 'none',
      end: 'dot',
      color: null,
    });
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

describe('arrowLook of relation types (start, markers, color, variants)', () => {
  const rel = () => withRelSpec(arrowProject());
  const dashedBase = { line: 'solid', start: 'none', end: 'arrow', color: null };

  it("the arrow's own annotation decides, with the case picked by its value", () => {
    let p = rel();
    p = withRel(p, 'r1', 'rel', 'composition');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'solid',
      start: 'diamond',
      end: 'open-arrow',
      color: '#7F52FF',
    });
  });

  it('a case replaces only the keys it declares; the base gives the rest', () => {
    let p = rel();
    p = withRel(p, 'r1', 'rel', 'dependency');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'dashed',
      start: 'dot',
      end: 'open-arrow',
      color: '#64748B',
    });
  });

  it("with no case for the value, the base; with no value, the field's default", () => {
    let p = rel();
    p = withRel(p, 'r1', 'rel', 'other');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'solid',
      start: 'none',
      end: 'open-arrow',
      color: '#64748B',
    });
    let q = rel();
    q = withRel(q, 'r1', 'rel');
    expect(arrowLook(q, arrowOf(q))).toEqual({
      line: 'dashed',
      start: 'dot',
      end: 'open-arrow',
      color: '#64748B',
    });
  });

  it('a literal color is kept as written', () => {
    let p = rel();
    p = withRel(p, 'r1', 'plainrel');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'solid',
      start: 'hollow-diamond',
      end: 'arrow',
      color: '#112233',
    });
  });

  it("the arrow's own annotation wins over the ends, whole; the first own one in project order", () => {
    let p = rel();
    p = withRel(p, 'a1', 'mixed', 'x');
    p = withRel(p, 'r1', 'plainrel');
    p = withRel(p, 'r1', 'rel', 'composition');
    expect(arrowLook(p, arrowOf(p)).start).toBe('hollow-diamond');
  });

  it('a marking type with start and variants works for its arrows too', () => {
    let p = rel();
    p = withRel(p, 'a1', 'mixed', 'y');
    expect(arrowLook(p, arrowOf(p))).toEqual({
      line: 'dashed',
      start: 'dot',
      end: 'none',
      color: null,
    });
    let q = rel();
    q = withRel(q, 'a3', 'mixed', 'x');
    expect(arrowLook(q, arrowOf(q))).toEqual({
      line: 'dashed',
      start: 'dot',
      end: 'arrow',
      color: null,
    });
  });

  it('a token color follows the project mode', () => {
    let p = rel();
    p = withRel(p, 'r1', 'rel', 'composition');
    p = setProjectDrawingAxis(p, 'mode', 'dark');
    expect(arrowLook(p, arrowOf(p)).color).toBe('#A98BFF');
  });

  it('a container that pins dark draws its arrows dark when both ends are inside it', () => {
    let p = rel();
    p = withRel(p, 'r1', 'rel', 'composition');
    p = setContainerDrawingAxis(p, 'A', 'mode', 'dark');
    expect(arrowLook(p, arrowOf(p)).color).toBe('#A98BFF');
  });

  it('ends in two containers read the project mode, not the container pin', () => {
    let p = rel();
    p = withArrow(p, 'r2', 'a1', 'b2');
    p = withRel(p, 'r2', 'rel', 'composition');
    p = setContainerDrawingAxis(p, 'A', 'mode', 'dark');
    expect(arrowLook(p, arrowOf(p, 'r2')).color).toBe('#7F52FF');
  });

  it('no deciding annotation is the default look', () => {
    const p = rel();
    expect(arrowLook(p, arrowOf(p))).toEqual(dashedBase);
  });
});

describe('lookOfType (the look of a type, with no project)', () => {
  const rel = () => withRelSpec(arrowProject());
  const specOf = (p: Project) => p.specializations.find((x) => x.id === 'rels')?.spec;
  const typeOf = (p: Project, typeId: string) => {
    const found = findSpecType(p, { specId: 'rels', typeId });
    if (!found) throw new Error('no type');
    return found.type;
  };

  it.each([['composition'], ['dependency'], ['other'], [undefined]])(
    'gives what arrowLook gives for the relation kind %s',
    (kind) => {
      const p = withRel(rel(), 'r1', 'rel', kind);
      const values = kind === undefined ? {} : { kind };
      expect(lookOfType(specOf(p), typeOf(p, 'rel'), values, p.drawingMode)).toBe(
        arrowLook(p, arrowOf(p)),
      );
    },
  );

  it('reads the token color in the drawing mode it is given', () => {
    let p = withRel(rel(), 'r1', 'rel', 'composition');
    p = setProjectDrawingAxis(p, 'mode', 'dark');
    const look = lookOfType(
      specOf(p),
      typeOf(p, 'rel'),
      { kind: 'composition' },
      p.drawingMode,
    );
    expect(look.color).toBe('#A98BFF');
    expect(look).toBe(arrowLook(p, arrowOf(p)));
  });

  it('a literal color and a type with no variants work with no values', () => {
    const p = withRel(rel(), 'r1', 'plainrel');
    const look = lookOfType(specOf(p), typeOf(p, 'plainrel'), {}, undefined);
    expect(look).toBe(arrowLook(p, arrowOf(p)));
    expect(look.color).toBe('#112233');
  });

  it("a type that declares no arrows, and no specialization, give today's look", () => {
    const p = withLooksSpec(arrowProject());
    const plain = findSpecType(p, { specId: 'looks', typeId: 'plain' })?.type;
    if (!plain) throw new Error('no type');
    expect(lookOfType(undefined, plain, {}, undefined)).toBe(DEFAULT_ARROW_LOOK);
  });

  it('a token with no specialization gives no color', () => {
    const p = rel();
    expect(
      lookOfType(undefined, typeOf(p, 'rel'), { kind: 'composition' }, undefined).color,
    ).toBeNull();
  });
});
