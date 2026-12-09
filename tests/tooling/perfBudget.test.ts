// @vitest-environment node
// Stage #1698, phase OL1: `measureBudget` and `collectGarbage` (`tests/support/perfReport.ts`) with the
// clock and the collector injected, without depending on real time.
import { describe, expect, it, vi } from 'vitest';
import {
  collectGarbage,
  expectBelowCalibrated,
  measureBudget,
  measureRounds,
  measureRunner,
  runnerFactor,
  runnerReferenceLoad,
} from '../support/perfReport';

/** Fake clock: each `run` advances `durations[i]`; `collect` advances `collectCost` outside the measure. */
function harness(durations: number[], collectCost = 0) {
  let clock = 0;
  let runIndex = 0;
  const events: string[] = [];
  let measuring = false;
  const now = (): number => {
    measuring = !measuring;
    return clock;
  };
  const run = (): void => {
    events.push('run');
    clock += durations[runIndex++ % durations.length] ?? 0;
  };
  const collect = (): void => {
    events.push(measuring ? 'collect-inside' : 'collect');
    clock += collectCost;
  };
  return { now, run, collect, events };
}

describe('measureBudget', () => {
  it('runs warmup + rounds × samples times and uses the defaults 10, 3 and 41', () => {
    const h = harness([1]);
    measureBudget(h.run, { now: h.now, collect: h.collect });
    expect(h.events.filter((e) => e === 'run')).toHaveLength(10 + 3 * 41);
    expect(h.events.filter((e) => e === 'collect')).toHaveLength(3 * 41);
  });

  it('collects once per sample, never in the warm-up nor inside the timing', () => {
    const h = harness([2], 100);
    const r = measureBudget(h.run, {
      warmup: 3,
      samples: 5,
      rounds: 1,
      now: h.now,
      collect: h.collect,
    });
    expect(h.events).toEqual([
      'run',
      'run',
      'run',
      ...Array.from({ length: 5 }, () => ['collect', 'run']).flat(),
    ]);
    expect(r.median).toBe(2);
  });

  it('returns the median and the quartiles of a known sample', () => {
    // 9 samples out of order: sorted 1..9; median = 5, p25 = [floor(8·0.25)] = 3, p75 = [6] = 7.
    const h = harness([9, 1, 5, 3, 7, 2, 8, 4, 6]);
    const r = measureBudget(h.run, {
      warmup: 0,
      samples: 9,
      rounds: 1,
      now: h.now,
      collect: h.collect,
    });
    expect(r).toEqual({ median: 5, p25: 3, p75: 7, medians: [5] });
  });

  // Stage #1698, phase CL1: under CPU contention the bad phase covered the 41 samples in a row and the
  // whole median went past 4 ms (11 to 20 ms in the runs under load of the full `test:perf`).
  // The measure now has `rounds` batches of `samples`; the smallest median among them counts.
  it('with several batches the smallest median counts: a whole batch in a bad phase does not count', () => {
    // 3 batches of 3 samples: the 1st under contention (10 ms), the 2nd clean (2 ms), the 3rd average (6 ms).
    const h = harness([10, 10, 10, 2, 2, 2, 6, 6, 6]);
    const r = measureBudget(h.run, {
      warmup: 0,
      samples: 3,
      rounds: 3,
      now: h.now,
      collect: h.collect,
    });
    expect(r.median).toBe(2);
    expect(r.medians).toEqual([10, 2, 6]);
  });

  it('the batches follow the order collect → clock → run and the warm-up only comes before the 1st', () => {
    const h = harness([1]);
    measureBudget(h.run, {
      warmup: 2,
      samples: 2,
      rounds: 2,
      now: h.now,
      collect: h.collect,
    });
    expect(h.events).toEqual([
      'run',
      'run',
      ...Array.from({ length: 4 }, () => ['collect', 'run']).flat(),
    ]);
  });

  it('the quartiles follow the batch of the smallest median', () => {
    // batch 1 (sorted 5,5,5): median 5; batch 2 (sorted 1,2,3): median 2, p25 = 1, p75 = 2.
    const h = harness([5, 5, 5, 3, 1, 2]);
    const r = measureBudget(h.run, {
      warmup: 0,
      samples: 3,
      rounds: 2,
      now: h.now,
      collect: h.collect,
    });
    expect(r).toEqual({ median: 2, p25: 1, p75: 2, medians: [5, 2] });
  });

  it('the warm-up does not enter the measure', () => {
    const h = harness([1000, 1000, 2, 2, 2]);
    const r = measureBudget(h.run, {
      warmup: 2,
      samples: 3,
      rounds: 1,
      now: h.now,
      collect: h.collect,
    });
    expect(r.median).toBe(2);
  });
});

describe('collectGarbage', () => {
  it('can be called without throwing an error', () => {
    expect(() => collectGarbage()).not.toThrow();
    expect(() => collectGarbage()).not.toThrow();
  });
});

// Stage #4724, phase CP2: the runner-speed factor and the rounds measure of the absolute budgets that flaked.
describe('runnerFactor', () => {
  it('is 1 with no base', () => {
    expect(runnerFactor(9, null)).toBe(1);
  });
  it('is 1 at or below the base: it never tightens', () => {
    expect(runnerFactor(2, 3)).toBe(1);
    expect(runnerFactor(3, 3)).toBe(1);
  });
  it('is the ratio to the base between 1 and 2', () => {
    expect(runnerFactor(4.5, 3)).toBeCloseTo(1.5, 10);
  });
  it('is capped at 2: 3× the base gives 2', () => {
    expect(runnerFactor(9, 3)).toBe(2);
  });
});

describe('measureRunner', () => {
  const fixed = (ms: number) => {
    let clock = 0;
    let n = 0;
    return {
      now: () => (n++ % 2 === 0 ? clock : (clock += ms)),
      collect: () => undefined,
      load: () => 0,
    };
  };
  it('returns the reference time, the base, the factor and the cpu', () => {
    const r = measureRunner({
      ...fixed(6),
      base: 3,
      warmup: 0,
      samples: 3,
      rounds: 1,
      cpu: 'test-cpu',
    });
    expect(r).toEqual({ referenceMs: 6, baseMs: 3, factor: 2, cpu: 'test-cpu' });
  });
  it('has factor 1 with no base', () => {
    const r = measureRunner({
      ...fixed(6),
      base: null,
      warmup: 0,
      samples: 3,
      rounds: 1,
    });
    expect(r.factor).toBe(1);
    expect(r.baseMs).toBeNull();
    expect(typeof r.cpu).toBe('string');
  });
});

describe('expectBelowCalibrated', () => {
  const runner = { referenceMs: 4.5, baseMs: 3, factor: 1.5, cpu: 'cpu-x' };
  it('prints the [perf] line with limit × factor, runner, base and cpu', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expectBelowCalibrated(8, 6.5, runner, 'zoom');
    const line = String(info.mock.calls.at(-1)?.[0]);
    info.mockRestore();
    expect(line).toContain('[perf] ');
    expect(line).toContain('› zoom: 8.000 ms');
    expect(line).toContain(
      '(limit 6.5 ms × 1.5 = 9.75 ms; runner 4.5 ms, base 3 ms, cpu cpu-x)',
    );
  });
  it('prints base none with no base', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expectBelowCalibrated(1, 6.5, { ...runner, baseMs: null, factor: 1 });
    const line = String(info.mock.calls.at(-1)?.[0]);
    info.mockRestore();
    expect(line).toContain('base none ms');
  });
  it('passes below limit × factor and fails at or above it', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    expect(() => expectBelowCalibrated(9.7, 6.5, runner)).not.toThrow();
    expect(() => expectBelowCalibrated(9.75, 6.5, runner)).toThrow();
    info.mockRestore();
  });
});

describe('measureRounds', () => {
  it('runs warmup unmeasured rounds, then rounds × samples, collecting before each outside the timing', () => {
    const events: string[] = [];
    measureRounds(
      () => {
        events.push('round');
        return { a: 1 };
      },
      { warmup: 2, samples: 3, rounds: 2, collect: () => events.push('collect') },
    );
    expect(events).toEqual([
      'round',
      'round',
      ...Array.from({ length: 6 }, () => ['collect', 'round']).flat(),
    ]);
  });
  it('uses the defaults warmup 3, samples 15 and rounds 3', () => {
    let rounds = 0;
    let collects = 0;
    measureRounds(
      () => {
        rounds++;
        return { a: 1 };
      },
      { collect: () => collects++ },
    );
    expect(rounds).toBe(3 + 3 * 15);
    expect(collects).toBe(3 * 15);
  });
  it('returns, per metric, the lowest median among the batches', () => {
    // 3 batches of 3 rounds; pan medians 10, 2, 6 and zoom medians 1, 9, 5.
    const pans = [10, 10, 10, 2, 2, 2, 6, 6, 6];
    const zooms = [1, 1, 1, 9, 9, 9, 5, 5, 5];
    let i = 0;
    const r = measureRounds(
      () => {
        const k = i++;
        return { pan: pans[k] ?? 0, zoom: zooms[k] ?? 0 };
      },
      { warmup: 0, samples: 3, rounds: 3, collect: () => undefined },
    );
    expect(r).toEqual({ pan: 2, zoom: 1 });
  });
  it('the warm-up does not enter the measure', () => {
    const values = [1000, 1000, 2, 2, 2];
    let i = 0;
    const r = measureRounds(() => ({ a: values[i++] ?? 0 }), {
      warmup: 2,
      samples: 3,
      rounds: 1,
      collect: () => undefined,
    });
    expect(r).toEqual({ a: 2 });
  });
});

describe('runnerReferenceLoad', () => {
  it('returns the same value on every call', () => {
    const first = runnerReferenceLoad();
    expect(runnerReferenceLoad()).toBe(first);
    expect(runnerReferenceLoad()).toBe(first);
    expect(first).toBeGreaterThan(0);
  });
});
