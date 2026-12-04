// The stored structure derived from a recent version (stage #3596, CS1, decision 6): on every sequence of changes the
// derived `Structure` equals the one `storedStructure` builds in full, whether the derivation ran or gave up.
import { describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  removeAnnotation,
  markingsById,
  materializedIds,
  type Marking,
  type Project,
} from '../../src/model';
import { derivedStructure } from '../../src/model/settleStructureDerive';
import { storedStructure, type Structure } from '../../src/model/settleStructure';
import { SPEC_ID } from './componentFixtures';
import { buildLargeProject } from './largeProject';
import {
  COMPONENT_LAYER,
  PLAIN_LAYER,
  r,
  raw,
  structureProject,
} from '../support/structureFixtures';

/** A plain `Map` and array: the derived followers are a layered map, which `toEqual` does not compare with a `Map`. */
const plain = (s: Structure) => ({
  followers: new Map(s.followers),
  invalid: [...s.invalid],
});

/** What the settle asks for a version: the derived structure, with the full build as the reference. */
function structures(p: Project): { derived: Structure; full: Structure } {
  const materialized = materializedIds(p);
  // The derived one first: the full build reads the index, which would hide a derivation that reads it too soon.
  const derived = derivedStructure(p.markings, materialized, p.specializations, () =>
    markingsById(p),
  );
  const byId = materialized.size === 0 ? null : markingsById(p);
  return { derived, full: storedStructure(p.markings, materialized, byId) };
}

/** Reads the derived structure of `p` and checks it against the full build. */
function check(p: Project, step = ''): Structure {
  const { derived, full } = structures(p);
  expect(plain(derived), step).toEqual(plain(full));
  return derived;
}

/** The annotation added, the markings left as the test wrote them (the nature pass of the operation would settle them). */
const typed = (
  p: Project,
  id: string,
  layerId = COMPONENT_LAYER,
  typeId = 'text',
): Project => ({
  ...addTypedAnnotation(p, {
    id: `A_${id}_${typeId}`,
    markingId: id,
    layerId,
    type: { specId: SPEC_ID, typeId },
  }),
  markings: p.markings,
});

/** Replaces one marking (same id, same place in the list). */
const edit = (p: Project, id: string, change: Partial<Marking>): Project => ({
  ...p,
  markings: p.markings.map((m) => (m.id === id ? { ...m, ...change } : m)),
});
const append = (p: Project, ...added: Marking[]): Project => ({
  ...p,
  markings: [...p.markings, ...added],
});

/** `n` materialized markings `K0..K(n-1)` in `I1`, every one but the first with the previous one as its stored parent. */
function chain(n: number): Project {
  const markings = Array.from({ length: n }, (_, i) =>
    raw(`K${i}`, r(i * 10, 0, 8, 8), { parentId: i === 0 ? null : `K${i - 1}` }),
  );
  return structureProject(
    markings,
    markings.map((m) => m.id),
  );
}

describe('the derived stored structure equals the full build', () => {
  it('a plain creation shares the structure of the version it follows', () => {
    const base = chain(6);
    const first = check(base);
    const next = check(append(base, raw('plain', r(500, 500, 20, 20))));
    expect(next.followers).toBe(first.followers);
    expect(next.invalid).toBe(first.invalid);
  });

  it('a plain creation does not read the markings by id', () => {
    const base = chain(6);
    check(base);
    const next = append(base, raw('plain', r(500, 500, 20, 20)));
    const byId = () => {
      throw new Error('the markings by id were read');
    };
    const derived = derivedStructure(
      next.markings,
      materializedIds(next),
      next.specializations,
      byId,
    );
    expect(derived.followers.size).toBe(5);
  });

  it('a materialized creation with a stored parent', () => {
    let p = chain(4);
    check(p);
    p = append(p, raw('K9', r(200, 0, 8, 8), { parentId: 'K2' }));
    p = typed(p, 'K9');
    expect(check(p).followers.get('K9')).toBe('K2');
  });

  it('a re-parent, and a parent that does not exist, then exists', () => {
    let p = chain(4);
    check(p);
    p = edit(p, 'K3', { parentId: 'K0' });
    expect(check(p, 're-parent').followers.get('K3')).toBe('K0');
    p = append(p, raw('K7', r(300, 0, 8, 8), { parentId: 'later' }));
    p = typed(p, 'K7');
    expect(check(p, 'parent missing').invalid).toHaveLength(1);
    p = append(p, raw('later', r(320, 0, 8, 8)));
    expect(check(p, 'parent appears').invalid).toHaveLength(0);
  });

  it('a move to another container or page', () => {
    let p = chain(4);
    p = {
      ...p,
      markings: [...p.markings, raw('canvas', r(0, 0, 8, 8), { container: null })],
    };
    check(p);
    p = edit(p, 'K1', { containerId: null, pageId: 'PG1' });
    check(p, 'the parent moves out: its child is invalid');
    p = edit(p, 'K2', { containerId: null, pageId: 'PG1' });
    check(p, 'the child follows');
    p = edit(p, 'K1', { containerId: 'I1', pageId: null });
    check(p, 'the parent comes back');
  });

  it('a parent made floating or decorative, and a deleted parent', () => {
    let p = chain(5);
    check(p);
    p = edit(p, 'K1', { floating: true });
    check(p, 'floating parent');
    p = edit(p, 'K1', { floating: false, decorative: true });
    check(p, 'decorative parent');
    p = edit(p, 'K1', { decorative: false });
    check(p, 'solid again');
    p = { ...p, markings: p.markings.filter((m) => m.id !== 'K2') };
    check(p, 'deleted parent');
  });

  it('a marking materialized and dematerialized through an annotation', () => {
    let p = structureProject([
      raw('A', r(0, 0, 50, 50)),
      raw('B', r(5, 5, 10, 10), { parentId: 'A' }),
    ]);
    check(p);
    p = typed(p, 'B');
    expect(check(p, 'materialize').followers.get('B')).toBe('A');
    p = typed(p, 'A', PLAIN_LAYER, 'plain');
    check(p, 'a plain annotation');
    p = { ...removeAnnotation(p, 'A_B_text'), markings: p.markings };
    check(p, 'dematerialize');
  });

  it('a cycle made and broken', () => {
    let p = chain(4);
    check(p);
    p = edit(p, 'K0', { parentId: 'K3' });
    expect(check(p, 'cycle made').followers.size).toBe(0);
    p = edit(p, 'K1', { parentId: null });
    check(p, 'cycle broken');
    p = edit(p, 'K0', { parentId: 'K0' });
    check(p, 'a marking that is its own parent');
  });
});

describe('the derived stored structure on random sequences', () => {
  /** A seeded generator, so a failure repeats. */
  function random(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 2 ** 32;
    };
  }

  function step(p: Project, rand: () => number, k: number): Project {
    const ids = p.markings.map((m) => m.id);
    const pick = () => ids[Math.floor(rand() * ids.length)] as string;
    const roll = Math.floor(rand() * 11);
    const newId = `N${k}`;
    switch (roll) {
      case 0:
        return append(p, raw(newId, r(k, 700, 5, 5)));
      case 1:
        return typed(append(p, raw(newId, r(k, 700, 5, 5), { parentId: pick() })), newId);
      case 2:
        return edit(p, pick(), { parentId: rand() < 0.2 ? null : pick() });
      case 3:
        return edit(
          p,
          pick(),
          rand() < 0.5
            ? { containerId: null, pageId: 'PG1' }
            : { containerId: 'I1', pageId: null },
        );
      case 4:
        return edit(p, pick(), { floating: rand() < 0.5 });
      case 5:
        return edit(p, pick(), { decorative: rand() < 0.5 });
      case 6:
        return edit(p, pick(), { rect: r(k, k, 4, 4) });
      case 7:
        return { ...p, markings: p.markings.filter((m) => m.id !== pick()) };
      case 8: {
        const id = pick();
        return p.annotations.some((a) => a.id === `A_${id}_text`) ? p : typed(p, id);
      }
      case 9: {
        const a = p.annotations.find((x) => x.id.endsWith('_text'));
        return a === undefined
          ? p
          : { ...removeAnnotation(p, a.id), markings: p.markings };
      }
      default:
        return append(
          p,
          raw(newId, r(k, 710, 5, 5), { parentId: pick() }),
          raw(`${newId}b`, r(k, 720, 5, 5)),
        );
    }
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'seed %i: 150 steps, each version read in order',
    (seed) => {
      const rand = random(seed);
      let p = chain(12);
      check(p);
      for (let k = 0; k < 150; k++) {
        p = step(p, rand, k);
        // The versions between two reads (as a settle that makes several versions): read only some of them.
        if (rand() < 0.8) check(p, `seed ${seed} step ${k}`);
      }
    },
  );

  it('a version that differs by more than a few items is built in full and still equal', () => {
    const base = buildLargeProject({ images: 4, materialized: true });
    check(base);
    const many = {
      ...base,
      markings: base.markings.map((m, i) => (i % 2 === 0 ? { ...m, parentId: null } : m)),
    };
    check(many);
  });
});
