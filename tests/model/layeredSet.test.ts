import { describe, expect, it } from 'vitest';
import { layeredSet } from '../../src/model/layeredSet';

// A seeded generator, so a failure repeats.
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('layeredSet', () => {
  it('no ids added: the same set', () => {
    const base = new Set(['a']);
    expect(layeredSet(base, new Set())).toBe(base);
  });

  it('random growth sequences equal the set copied and added to, in members, size and order', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const next = rng(seed);
      let id = 0;
      const full = new Set<string>();
      let layered: ReadonlySet<string> = new Set();
      for (let step = 0; step < 60; step++) {
        const batch = new Set<string>();
        const n = 1 + Math.floor(next() * (step % 7 === 0 ? 40 : 3));
        for (let i = 0; i < n; i++) batch.add(`m${id++}`);
        for (const x of batch) full.add(x);
        layered = layeredSet(layered, batch);
        expect(layered.size).toBe(full.size);
        for (const x of batch) expect(layered.has(x)).toBe(true);
        expect(layered.has('absent')).toBe(false);
        if (step % 5 === 0) expect([...layered]).toEqual([...full]);
      }
      expect([...layered]).toEqual([...full]);
      expect([...layered.keys()]).toEqual([...full]);
      expect([...layered.entries()]).toEqual([...full.entries()]);
      const seen: string[] = [];
      layered.forEach((v, k) => seen.push(`${v}${k}`));
      expect(seen).toEqual([...full].map((x) => `${x}${x}`));
    }
  });
});
