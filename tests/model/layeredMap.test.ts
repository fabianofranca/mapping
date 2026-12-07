import { describe, expect, it } from 'vitest';
import { layered } from '../../src/model/layeredMap';

// The layered map reads like a plain `Map` built with the same changes (stage #4157, phase CM4): the same entries in
// the same order, `get`, `has` and `size`. Its layers are merged with a factor of 4 (decision 12) and the flattened map
// is kept after the first iteration (decision 13).

/** A small seeded generator, so a failing sequence repeats. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** The layers a layered map holds, read through its fields (the class is not exported). */
function layerCount(map: ReadonlyMap<unknown, unknown>): number {
  const layers = (map as unknown as { layers?: readonly unknown[] }).layers;
  return layers === undefined ? 0 : layers.length;
}

function plainWith(
  base: ReadonlyMap<string, number>,
  changes: ReadonlyMap<string, number>,
): Map<string, number> {
  const plain = new Map(base);
  for (const [key, value] of changes) plain.set(key, value);
  return plain;
}

function expectSameAsPlain(
  actual: ReadonlyMap<string, number>,
  plain: Map<string, number>,
): void {
  expect(actual.size).toBe(plain.size);
  expect([...actual]).toEqual([...plain]);
  expect([...actual.entries()]).toEqual([...plain.entries()]);
  expect([...actual.keys()]).toEqual([...plain.keys()]);
  expect([...actual.values()]).toEqual([...plain.values()]);
  for (const [key, value] of plain) {
    expect(actual.has(key)).toBe(true);
    expect(actual.get(key)).toBe(value);
  }
  expect(actual.has('missing')).toBe(false);
  expect(actual.get('missing')).toBeUndefined();
  const visited: [string, number][] = [];
  actual.forEach((value, key) => visited.push([key, value]));
  expect(visited).toEqual([...plain]);
}

describe('layered', () => {
  it('returns the base itself for no changes', () => {
    const base = new Map([['a', 1]]);
    expect(layered(base, new Map())).toBe(base);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'reads like a plain Map on a random sequence of changes (seed %i)',
    (seed) => {
      const next = random(seed);
      let plain = new Map<string, number>();
      for (let i = 0; i < 20; i++) plain.set(`k${i}`, i);
      let actual: ReadonlyMap<string, number> = new Map(plain);
      for (let step = 0; step < 60; step++) {
        const changes = new Map<string, number>();
        const count = 1 + Math.floor(next() * 5);
        for (let c = 0; c < count; c++) {
          const key = `k${Math.floor(next() * 120)}`;
          changes.set(key, Math.floor(next() * 1000));
        }
        plain = plainWith(plain, changes);
        actual = layered(actual, changes);
        expectSameAsPlain(actual, plain);
      }
    },
  );

  it('keeps an overwritten key in its place and an undefined value readable', () => {
    const base = new Map<string, number | undefined>([
      ['a', 1],
      ['b', 2],
    ]);
    const one = layered(base, new Map<string, number | undefined>([['a', undefined]]));
    const two = layered(one, new Map<string, number | undefined>([['c', 3]]));
    expect([...two]).toEqual([
      ['a', undefined],
      ['b', 2],
      ['c', 3],
    ]);
    expect(two.has('a')).toBe(true);
    expect(two.get('a')).toBeUndefined();
    expect(two.size).toBe(3);
  });

  it('calls forEach with the value, the key, the map itself and the thisArg', () => {
    const map = layered(new Map([['a', 1]]), new Map([['b', 2]]));
    const seen: unknown[] = [];
    const context = { tag: 'ctx' };
    map.forEach(function (this: unknown, value, key, owner) {
      seen.push([this, value, key, owner]);
    }, context);
    expect(seen).toEqual([
      [context, 1, 'a', map],
      [context, 2, 'b', map],
    ]);
  });

  describe('layer bound (decision 12)', () => {
    it.each([100, 1000, 5000])(
      'has at most ceil(log4 N) + 2 layers after %i single-key changes',
      (n) => {
        let map: ReadonlyMap<string, number> = new Map([['root', 0]]);
        let widest = 0;
        for (let i = 0; i < n; i++) {
          map = layered(map, new Map([[`k${i}`, i]]));
          widest = Math.max(widest, layerCount(map));
          expect(layerCount(map)).toBeLessThanOrEqual(
            Math.ceil(Math.log(i + 1) / Math.log(4)) + 2,
          );
        }
        expect(map.size).toBe(n + 1);
        expect(widest).toBeLessThanOrEqual(Math.ceil(Math.log(n) / Math.log(4)) + 2);
      },
    );

    it('also holds on a root too big to be merged into (the 2x factor goes over at about 11,000 changes)', () => {
      const base = new Map<string, number>();
      for (let i = 0; i < 100000; i++) base.set(`b${i}`, i);
      let map: ReadonlyMap<string, number> = base;
      for (let i = 0; i < 16000; i++) {
        map = layered(map, new Map([[`k${i}`, i]]));
        expect(layerCount(map)).toBeLessThanOrEqual(
          Math.ceil(Math.log(i + 1) / Math.log(4)) + 2,
        );
      }
      expect(map.get('k15999')).toBe(15999);
      expect(map.get('b99999')).toBe(99999);
    });
  });

  describe('iteration (decision 13)', () => {
    /** A root that counts how often it is read in full, which is what a flatten does. */
    class CountingMap extends Map<string, number> {
      reads = 0;
      override [Symbol.iterator](): MapIterator<[string, number]> {
        this.reads++;
        return super[Symbol.iterator]();
      }
    }

    function layeredOverCountingRoot(): {
      map: ReadonlyMap<string, number>;
      root: CountingMap;
    } {
      const root = new CountingMap();
      for (let i = 0; i < 50; i++) root.set(`r${i}`, i);
      let map: ReadonlyMap<string, number> = layered(root, new Map([['a', 1]]));
      map = layered(map, new Map([['b', 2]]));
      root.reads = 0;
      return { map, root };
    }

    it('flattens once for two iterations of the same instance', () => {
      const { map, root } = layeredOverCountingRoot();
      expect(layerCount(map)).toBeGreaterThan(0);
      const first = [...map];
      const second = [...map.entries()];
      const keys = [...map.keys()];
      const values = [...map.values()];
      map.forEach(() => undefined);
      expect(second).toEqual(first);
      expect(keys).toEqual(first.map(([key]) => key));
      expect(values).toEqual(first.map(([, value]) => value));
      expect(root.reads).toBe(1);
    });

    it('does not flatten for a lookup', () => {
      const { map, root } = layeredOverCountingRoot();
      expect(map.get('a')).toBe(1);
      expect(map.has('b')).toBe(true);
      expect(map.get('r3')).toBe(3);
      expect(root.reads).toBe(0);
    });

    it('does not change what an earlier iteration returned when a newer version is built', () => {
      const { map } = layeredOverCountingRoot();
      const before = [...map];
      const newer = layered(map, new Map([['c', 3]]));
      expect([...newer].at(-1)).toEqual(['c', 3]);
      expect([...map]).toEqual(before);
      expect(map.has('c')).toBe(false);
    });
  });
});
