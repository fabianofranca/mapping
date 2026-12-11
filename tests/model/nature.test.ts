// The nature of a marking (stage #3087 MS1, decision 1): `materialized` when an own annotation's type declares
// `component` in the applied specialization, `observation` otherwise. Read from the specialization alone.
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTypedAnnotation,
  materializedIds,
  natureOf,
  removeAnnotation,
  type Annotation,
  type Project,
} from '../../src/model';
import { grownBy, natureChanges } from '../../src/model/nature';
import { SPEC_ID } from './componentFixtures';
import {
  COMPONENT_LAYER,
  materialize,
  plainTyped,
  r,
  raw,
  structureProject,
} from '../support/structureFixtures';

const base = (): Project =>
  structureProject([
    raw('A', r(0, 0, 500, 400)),
    raw('B', r(10, 10, 100, 50)),
    raw('N', r(300, 300, 50, 50), { floating: true, container: null }),
  ]);

describe('natureOf', () => {
  it('a marking with no annotation is an observation marking', () => {
    expect(natureOf(base(), 'A')).toBe('observation');
  });

  it('a marking with an annotation of a type that declares `component` is materialized', () => {
    expect(natureOf(materialize(base(), 'A'), 'A')).toBe('materialized');
  });

  it('only free or structural annotations keep it an observation marking', () => {
    let p = addAnnotation(base(), {
      id: 'F1',
      markingId: 'A',
      layerId: 'L1',
      entries: [{ id: 'E1', key: 'k', value: 'v' }],
    });
    p = plainTyped(p, 'A');
    expect(natureOf(p, 'A')).toBe('observation');
  });

  it('removing the annotation turns it back to an observation marking', () => {
    const p = materialize(base(), 'A');
    expect(natureOf(removeAnnotation(p, 'A_A_text'), 'A')).toBe('observation');
  });

  it('floating and decorative are flags on top of the nature', () => {
    const p = materialize(base(), 'N');
    expect(natureOf(p, 'N')).toBe('materialized');
    expect(p.markings.find((m) => m.id === 'N')?.floating).toBe(true);
  });

  it('an unknown id is an observation marking', () => {
    expect(natureOf(base(), 'nope')).toBe('observation');
  });

  it('`materializedIds` lists the materialized markings and is memoized per project', () => {
    const p = materialize(materialize(base(), 'A'), 'B');
    expect([...materializedIds(p)].sort()).toEqual(['A', 'B']);
    expect(materializedIds(p)).toBe(materializedIds(p));
    expect(materializedIds(base()).size).toBe(0);
  });

  it('a project that shares the annotations and specializations shares the answer', () => {
    const p = materialize(base(), 'A');
    const moved = { ...p, markings: [...p.markings].reverse() };
    expect(materializedIds(moved)).toBe(materializedIds(p));
  });
});

/** The ids whose nature differs, read by walking both sets: the reference `natureChanges` must give. */
function walked(before: Project, next: Project): Set<string> {
  const was = materializedIds(before);
  const now = materializedIds(next);
  const out = new Set<string>();
  for (const id of was) if (!now.has(id)) out.add(id);
  for (const id of now) if (!was.has(id)) out.add(id);
  return out;
}

const sorted = (ids: ReadonlySet<string> | null): string[] | null =>
  ids === null ? null : [...ids].sort();

/** Another annotation of a component type on the same marking (the `box` type of the structure fixtures also declares one). */
let extra = 0;
const secondComponent = (p: Project, markingId: string): Project => ({
  ...addTypedAnnotation(p, {
    id: `A_${markingId}_text${extra++}`,
    markingId,
    layerId: COMPONENT_LAYER,
    type: { specId: SPEC_ID, typeId: 'text' },
  }),
  markings: p.markings,
});

// Stage #4157 (CM2), decisions 4 and 5: the materialized set records its own growth, and `natureChanges` reads it.
describe('grownBy', () => {
  it('a pure addition: the ids the new set has and the old one has not', () => {
    const from = materialize(base(), 'A');
    const to = materialize(from, 'B');
    const was = materializedIds(from);
    const now = materializedIds(to);
    expect(now).not.toBe(was);
    expect(sorted(grownBy(was, now))).toEqual(['B']);
  });

  it('several annotations appended at once: only the markings that were not materialized', () => {
    const from = materialize(base(), 'A');
    const own = from.annotations[0] as Annotation;
    // One version that appends three annotations (a component one for the materialized `A`, and two new markings).
    const to: Project = {
      ...from,
      annotations: [
        ...from.annotations,
        { ...own, id: 'X_A' },
        { ...own, id: 'X_B', markingId: 'B' },
        { ...own, id: 'X_N', markingId: 'N' },
      ],
    };
    expect(sorted(grownBy(materializedIds(from), materializedIds(to)))).toEqual([
      'B',
      'N',
    ]);
  });

  it('a component annotation on an already materialized marking adds nothing: the same set, no growth', () => {
    const from = materialize(base(), 'A');
    const to = secondComponent(from, 'A');
    const was = materializedIds(from);
    expect(materializedIds(to)).toBe(was);
    expect(grownBy(was, materializedIds(to))).toBeNull();
    expect(natureChanges(from, to).size).toBe(0);
  });

  it('a replaced annotation that stays a component one adds nothing', () => {
    const from = materialize(base(), 'A');
    const to: Project = {
      ...from,
      annotations: from.annotations.map((a) => ({ ...a })),
    };
    const was = materializedIds(from);
    expect(grownBy(was, materializedIds(to))).toBeNull();
    expect(natureChanges(from, to).size).toBe(0);
  });

  it('a removal is not a growth', () => {
    const from = materialize(materialize(base(), 'A'), 'B');
    const to = removeAnnotation(from, 'A_B_text');
    const was = materializedIds(from);
    const now = materializedIds(to);
    expect(now.has('B')).toBe(false);
    expect(grownBy(was, now)).toBeNull();
    expect([...natureChanges(from, to)]).toEqual(['B']);
  });

  it('a set read in full has no recorded growth, and neither have two unrelated sets', () => {
    const one = materializedIds(materialize(base(), 'A'));
    const other = materializedIds(materialize(base(), 'B'));
    expect(grownBy(one, other)).toBeNull();
    expect(grownBy(one, one)).toBeNull();
  });

  it('a pair that left the ring is forgotten, so the caller builds in full', () => {
    const sets: ReadonlySet<string>[] = [];
    let p = materialize(base(), 'A');
    sets.push(materializedIds(p));
    for (let i = 0; i < 6; i++) {
      p = { ...p, markings: [...p.markings, raw(`X${i}`, r(i * 6, 450, 5, 5))] };
      p = materialize(p, `X${i}`);
      sets.push(materializedIds(p));
    }
    const at = (i: number) => sets[i] as ReadonlySet<string>;
    // The ring holds the last four growths: the first two are gone, the last one is there.
    expect(grownBy(at(0), at(1))).toBeNull();
    expect(grownBy(at(1), at(2))).toBeNull();
    expect(sorted(grownBy(at(5), at(6)))).toEqual(['X5']);
  });

  it('growths in a row answer as one: the ids added along the chain, as far as the ring holds it', () => {
    const sets: ReadonlySet<string>[] = [];
    let p = materialize(base(), 'A');
    sets.push(materializedIds(p));
    for (let i = 0; i < 6; i++) {
      p = { ...p, markings: [...p.markings, raw(`X${i}`, r(i * 6, 450, 5, 5))] };
      p = materialize(p, `X${i}`);
      sets.push(materializedIds(p));
    }
    const at = (i: number) => sets[i] as ReadonlySet<string>;
    expect(sorted(grownBy(at(4), at(6)))).toEqual(['X4', 'X5']);
    expect(sorted(grownBy(at(2), at(6)))).toEqual(['X2', 'X3', 'X4', 'X5']);
    // Five steps back: the first of them left the ring.
    expect(grownBy(at(1), at(6))).toBeNull();
    // Never the other way round, and never from a set to itself.
    expect(grownBy(at(6), at(4))).toBeNull();
    expect(grownBy(at(6), at(6))).toBeNull();
  });

  it('the recorded ids are read-only data: a later version cannot change them', () => {
    const from = materialize(base(), 'A');
    const mid = materialize(from, 'B');
    const added = grownBy(materializedIds(from), materializedIds(mid));
    materialize(mid, 'N');
    expect(sorted(added)).toEqual(['B']);
  });
});

describe('natureChanges from the growth', () => {
  it('gives the ids the annotations made materialized', () => {
    const from = materialize(base(), 'A');
    const to = materialize(from, 'B');
    expect([...natureChanges(from, to)]).toEqual(['B']);
  });

  it('is the walk of both sets on random sequences of additions, removals and replacements', () => {
    let seed = 7;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const ids = ['A', 'B', 'N'];
    let p = base();
    for (let k = 0; k < 120; k++) {
      const id = ids[Math.floor(rand() * ids.length)] as string;
      const roll = Math.floor(rand() * 5);
      let next: Project;
      const has = (suffix: string) =>
        p.annotations.some((a) => a.id === `A_${id}_${suffix}`);
      if (roll === 0) next = has('text') ? p : materialize(p, id);
      else if (roll === 1) next = secondComponent(p, id);
      else if (roll === 2)
        next = p.annotations.some((a) => a.id === `A_${id}_text`)
          ? removeAnnotation(p, `A_${id}_text`)
          : p;
      else if (roll === 3) next = has('plain') ? p : plainTyped(p, id);
      else next = { ...p, annotations: p.annotations.map((a) => ({ ...a })) };
      // The answer is the walk's, whether or not the growth was recorded.
      expect(sorted(natureChanges(p, next)), `step ${k}`).toEqual(
        sorted(walked(p, next)),
      );
      p = next;
    }
  });
});

// Stage #4508 (SC5), decision 15a: the grown set is layered, and answers as the full build does.
describe('the layered materialized set', () => {
  it('random appended annotations: members and order equal the full build, and grownBy is the pure addition', () => {
    let seed = 7;
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const ids = Array.from({ length: 40 }, (_, i) => `M${i}`);
    const order = [...ids].sort(() => rand() - 0.5);
    const roots = [
      raw('A', r(0, 0, 500, 400)),
      ...ids.map((id) => raw(id, r(10, 10, 20, 20))),
    ];
    let current = materialize(structureProject(roots), 'A');
    for (let step = 0; step < 30; step++) {
      const pick = order[step] as string;
      const before = materializedIds(current);
      const next = materialize(current, pick);
      const now = materializedIds(next);
      const fresh = { ...next, annotations: [...next.annotations] };
      expect([...now]).toEqual([...materializedIds(fresh)]);
      expect(now.size).toBe(materializedIds(fresh).size);
      for (const id of ids) expect(now.has(id)).toBe(materializedIds(fresh).has(id));
      if (now !== before) expect(sorted(grownBy(before, now))).toEqual([pick]);
      current = next;
    }
  });
});
