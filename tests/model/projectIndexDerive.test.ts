import { describe, expect, it } from 'vitest';
import { addAnnotation, projectIndex, type Marking, type Project } from '../../src/model';
import { layered } from '../../src/model/layeredMap';
import { diffItems } from '../../src/model/indexDerive';
import { mk, multiProjectAnnotated, rect } from './multiSelectionFixtures';

// The index of a version that differs from a recent one by a few items is derived from it (stage #3560, phase BL2).
// Whatever the derivation does, every field must be what the arrays say: the oracle below reads the project's arrays
// directly, the way the full build does, and compares them with the index in the order the arrays give.

/** Reads every field the derivation covers and the arrays' own answer for it. */
function expectIndexToMatchArrays(p: Project): void {
  const index = projectIndex(p);
  const firstById = new Map<string, Marking>();
  for (const m of p.markings) if (!firstById.has(m.id)) firstById.set(m.id, m);
  expect([...index.markings]).toEqual([...firstById]);
  expect(index.markings.size).toBe(firstById.size);

  const children = new Map<string | null, Marking[]>();
  const anchoredBy = new Map<string, Marking[]>();
  const anchorOf = new Map<string, string>();
  const canvasRoots: Marking[] = [];
  for (const m of p.markings) {
    children.set(m.parentId, [...(children.get(m.parentId) ?? []), m]);
    if (m.containerId === null && m.parentId === null) canvasRoots.push(m);
    if (m.anchor == null) continue;
    anchoredBy.set(m.anchor.to, [...(anchoredBy.get(m.anchor.to) ?? []), m]);
    anchorOf.set(m.id, m.anchor.to);
  }
  expect(sorted(index.children)).toEqual(sorted(children));
  expect(index.canvasRoots).toEqual(canvasRoots);
  expect(sorted(index.anchoredBy)).toEqual(sorted(anchoredBy));
  expect(sorted(index.anchorOf)).toEqual(sorted(anchorOf));
  const bySpace = new Map<string | null, Marking[]>();
  for (const m of p.markings)
    bySpace.set(m.containerId, [...(bySpace.get(m.containerId) ?? []), m]);
  expect(sorted(index.markingsBySpace)).toEqual(sorted(bySpace));

  const byMarking = new Map<string, unknown[]>();
  for (const a of p.annotations) {
    byMarking.set(a.markingId, [...(byMarking.get(a.markingId) ?? []), a]);
  }
  expect(index.annotations.size).toBe(new Set(p.annotations.map((a) => a.id)).size);
  expect(sorted(index.annotationsByMarking)).toEqual(sorted(byMarking));
  for (const a of p.annotations) expect(index.annotations.has(a.id)).toBe(true);

  for (const c of p.containers) expect(index.pageOf.get(c.id)).toBe(c.pageId);
  for (const m of p.markings) {
    const page =
      m.containerId === null
        ? m.pageId
        : (index.containers.get(m.containerId)?.pageId ?? null);
    expect(index.pageOf.get(m.id) ?? null).toBe(page);
  }
}

function sorted<K, V>(map: ReadonlyMap<K, V>): [K, V][] {
  return [...map].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

/** Reads the fields of `p`, so a version made from it derives from it. */
function warm(p: Project): Project {
  const index = projectIndex(p);
  void index.markings;
  void index.annotations;
  void index.pageOf;
  void index.children;
  return p;
}

const base = () => warm(multiProjectAnnotated());

const next = (p: Project, change: Partial<Project>): Project => ({ ...p, ...change });

describe('derived project index', () => {
  it('appends a marking and an annotation', () => {
    const p = base();
    const q = addAnnotation(
      next(p, { markings: [...p.markings, mk('new', 'A', rect(10, 10, 20, 20))] }),
      { id: 'nn', markingId: 'new', layerId: 'L1' },
    );
    expectIndexToMatchArrays(q);
    expect(projectIndex(q).markings.get('new')?.id).toBe('new');
    expect(projectIndex(p).markings.has('new')).toBe(false);
  });

  it('replaces a marking in place (same parent and space)', () => {
    const p = base();
    const at = p.markings.findIndex((m) => m.id === 'a2');
    const moved = { ...(p.markings[at] as Marking), rect: rect(160, 160, 100, 100) };
    const markings = p.markings.map((m, i) => (i === at ? moved : m));
    const q = next(p, { markings });
    expectIndexToMatchArrays(q);
    expect(projectIndex(q).markings.get('a2')).toBe(moved);
    expect(
      projectIndex(q)
        .children.get('a1')
        ?.map((m) => m.rect.x),
    ).toEqual([160]);
  });

  it('re-parents the last marking: it goes to the end of the new parent', () => {
    const added = next(base(), {
      markings: [...base().markings, mk('late', 'A', rect(700, 700, 50, 50))],
    });
    warm(added);
    const last = added.markings.length - 1;
    const markings = added.markings.map((m, i) =>
      i === last ? { ...m, parentId: 'a3' } : m,
    );
    const q = next(added, { markings });
    expectIndexToMatchArrays(q);
    expect(
      projectIndex(q)
        .children.get('a3')
        ?.map((m) => m.id),
    ).toEqual(['late']);
    expect(
      projectIndex(q)
        .children.get(null)
        ?.some((m) => m.id === 'late'),
    ).toBe(false);
  });

  it('re-parents a marking that is not the last: the index is built in full', () => {
    const p = base();
    const at = p.markings.findIndex((m) => m.id === 'a3');
    const markings = p.markings.map((m, i) => (i === at ? { ...m, parentId: 'a1' } : m));
    const q = next(p, { markings });
    expectIndexToMatchArrays(q);
    // `a3` sits after `a2` in the array, so it comes after it under `a1`.
    expect(
      projectIndex(q)
        .children.get('a1')
        ?.map((m) => m.id),
    ).toEqual(['a2', 'a3']);
  });

  it('appends an anchored marking and a canvas root', () => {
    const p = base();
    const anchored = mk('anch', 'A', rect(5, 5, 10, 10), {
      anchor: { to: 'a1' },
    } as Partial<Marking>);
    const root = mk('root', null, rect(2000, 2000, 30, 30));
    const q = next(p, { markings: [...p.markings, anchored, root] });
    expectIndexToMatchArrays(q);
    expect(projectIndex(q).anchorOf.get('anch')).toBe('a1');
    expect(projectIndex(q).canvasRoots.at(-1)?.id).toBe('root');
  });

  it('keeps the first of repeated ids, as the full build does', () => {
    const p = base();
    const twin = mk('a1', 'A', rect(0, 0, 5, 5));
    const q = next(p, { markings: [...p.markings, twin] });
    expectIndexToMatchArrays(q);
    expect(projectIndex(q).markings.get('a1')).toBe(
      p.markings.find((m) => m.id === 'a1'),
    );
  });

  it('builds in full when a marking is removed or the change is large', () => {
    const p = base();
    const removed = next(p, { markings: p.markings.filter((m) => m.id !== 'a2') });
    expectIndexToMatchArrays(removed);
    const many = next(p, {
      markings: [
        ...p.markings,
        ...Array.from({ length: 100 }, (_, i) => mk(`bulk${i}`, 'A', rect(i, i, 5, 5))),
      ],
    });
    expectIndexToMatchArrays(many);
  });

  it('follows a chain of derived versions (the layers merge as they grow)', () => {
    let p = base();
    for (let i = 0; i < 40; i++) {
      p = next(p, { markings: [...p.markings, mk(`chain${i}`, 'A', rect(i, i, 5, 5))] });
      p = addAnnotation(p, { id: `ca${i}`, markingId: `chain${i}`, layerId: 'L1' });
      expect(projectIndex(p).markings.get(`chain${i}`)?.id).toBe(`chain${i}`);
    }
    expectIndexToMatchArrays(p);
  });
});

describe('diffItems', () => {
  const item = (id: string, v = 0) => ({ id, v });

  it('reports replaced and appended items', () => {
    const a = [item('x'), item('y')];
    const b = [a[0] as (typeof a)[number], item('y', 1), item('z')];
    const delta = diffItems(a, b);
    expect(delta?.changed.map(([from, to]) => [from.v, to.v])).toEqual([[0, 1]]);
    expect(delta?.changedAt).toEqual([1]);
    expect(delta?.added.map((i) => i.id)).toEqual(['z']);
    expect(delta?.size).toBe(3);
  });

  it('gives up on a removal, another id in the same place or too many changes', () => {
    const a = [item('x'), item('y')];
    expect(diffItems(a, [item('x')])).toBeNull();
    expect(diffItems(a, [item('x'), item('other')])).toBeNull();
    const big = Array.from({ length: 70 }, (_, i) => item(`i${i}`));
    expect(diffItems(a, [...a, ...big])).toBeNull();
    expect(diffItems(a, [...a, ...big], Infinity)).toBeNull();
    expect(
      diffItems(
        big,
        big.map((x) => ({ ...x })),
      ),
    ).toBeNull();
    expect(
      diffItems(
        big,
        big.map((x) => ({ ...x })),
        Infinity,
      )?.changed,
    ).toHaveLength(70);
  });
});

describe('layered map', () => {
  it('reads like a map made by setting the changes on a copy, in the same order', () => {
    const root = new Map([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
    let map: ReadonlyMap<string, number> = root;
    const plain = new Map(root);
    for (let i = 0; i < 60; i++) {
      const changes = new Map<string, number>([
        [`k${i}`, i],
        [['a', 'b', 'c'][i % 3] as string, 100 + i],
      ]);
      map = layered(map, changes);
      for (const [key, value] of changes) plain.set(key, value);
      expect(map.size).toBe(plain.size);
      expect(map.get(`k${i}`)).toBe(i);
      expect(map.has('missing')).toBe(false);
    }
    expect([...map]).toEqual([...plain]);
    expect([...map.keys()]).toEqual([...plain.keys()]);
    expect([...map.values()]).toEqual([...plain.values()]);
    const seen: string[] = [];
    map.forEach((_value, key) => seen.push(key));
    expect(seen).toEqual([...plain.keys()]);
  });

  it('never changes the base or the earlier versions', () => {
    const root = new Map([['a', 1]]);
    const one = layered(root, new Map([['b', 2]]));
    const two = layered(one, new Map([['a', 9]]));
    expect([...root]).toEqual([['a', 1]]);
    expect([...one]).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
    expect([...two]).toEqual([
      ['a', 9],
      ['b', 2],
    ]);
  });

  it('returns the base for no changes and finds a value that is undefined', () => {
    const root = new Map<string, number | undefined>([['a', 1]]);
    expect(layered(root, new Map())).toBe(root);
    const withUndefined = layered(root, new Map([['a', undefined]]));
    expect(withUndefined.has('a')).toBe(true);
    expect(withUndefined.get('a')).toBeUndefined();
  });
});
