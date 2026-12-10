// @vitest-environment node
// Stage #4508, SC1: the breakdown of a `.cpuprofile` on a small synthetic profile.
import { describe, expect, it } from 'vitest';
import {
  baseName,
  breakdown,
  topSelf,
  totalMs,
} from '../../scripts/perf/cpuBreakdown.mjs';

const frame = (functionName: string) => ({ functionName, url: '', lineNumber: 0 });

// root -> run2 -> settleFrom -> run2 (recursion) ; run2 -> (garbage collector)
const profile = {
  nodes: [
    { id: 1, callFrame: frame('(root)'), children: [2] },
    { id: 2, callFrame: frame('run2'), children: [3, 5] },
    { id: 3, callFrame: frame('settleFrom'), children: [4] },
    { id: 4, callFrame: frame('run2'), children: [] },
    { id: 5, callFrame: frame('(garbage collector)'), children: [] },
  ],
  // Each sample stands for the delta of the next one (1 ms each; the last reuses its own).
  samples: [2, 3, 4, 4, 5],
  timeDeltas: [1000, 1000, 1000, 1000, 1000],
};

describe('cpuBreakdown', () => {
  it('strips the numeric suffix of a bundled name, not a name that is only digits in parentheses', () => {
    expect(baseName('run2')).toBe('run');
    expect(baseName('settleFrom13')).toBe('settleFrom');
    expect(baseName('(garbage collector)')).toBe('(garbage collector)');
  });

  it('totals the samples', () => {
    expect(totalMs(profile)).toBe(5);
  });

  it('counts each sample once per name, even with the function on the stack twice', () => {
    const rows = breakdown(profile, [
      'run',
      'settleFrom',
      '(garbage collector)',
      'idInUse',
    ]);
    expect(rows.map((r) => [r.name, r.ms])).toEqual([
      ['run', 5],
      ['settleFrom', 3],
      ['(garbage collector)', 1],
      ['idInUse', 0],
    ]);
    expect(rows[0]?.share).toBe(1);
    expect(rows[1]?.share).toBeCloseTo(0.6);
  });

  it('gives the k largest self times, largest first', () => {
    const top = topSelf(profile, 2);
    expect(top.map((r) => [r.name, r.ms])).toEqual([
      ['run', 3],
      ['settleFrom', 1],
    ]);
    expect(top[0]?.share).toBeCloseTo(0.6);
  });
});
