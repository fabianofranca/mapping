import { describe, expect, it } from 'vitest';
import {
  GROWTH_LIMIT,
  GROWTH_OPTIONS,
  GROWTH_REFERENCE_RATIOS,
  expectLinearGrowth,
  growthRetry,
  measureGrowth,
  measureGrowthAsync,
} from '../../support/growth';

// The growth helper with synthetic functions: the linear one passes and the quadratic one (double loop) fails on the ratio.
interface Work {
  readonly size: number;
  readonly markings?: readonly { readonly id: string }[];
}
const build = (n: number): Work => ({ size: n });

function linear(w: Work): number {
  let sum = 0;
  for (let i = 0; i < w.size * 400; i++) sum += i % 7;
  return sum;
}

/** Short linear (< 1 ms at n), the case that fluctuated most with sequential measurement. */
function shortLinear(w: Work): number {
  let sum = 0;
  for (let i = 0; i < w.size * 30; i++) sum += i % 7;
  return sum;
}

function quadratic(w: Work): number {
  let sum = 0;
  for (let i = 0; i < w.size * 4; i++) {
    for (let j = 0; j < w.size; j++) sum += (i + j) % 7;
  }
  return sum;
}

/** Fake clock and collector: time only moves when the test says so, so nothing depends on real time. */
function fakeEnvironment() {
  const state = { t: 0 };
  const log: string[] = [];
  return {
    state,
    log,
    now: () => {
      log.push('now');
      return state.t;
    },
    collect: () => {
      log.push('collect');
    },
  };
}

/**
 * Reference items with a known cost: the load reads the `id` of each item once per call, so each call advances the fake clock by
 * `cost(size)` and logs `reference:<size>`.
 */
function timedItems(
  env: ReturnType<typeof fakeEnvironment>,
  cost: (size: number) => number,
): (w: Work) => readonly { readonly id: string }[] {
  return (w) => [
    {
      get id() {
        env.log.push(`reference:${w.size}`);
        env.state.t += cost(w.size);
        return 'x';
      },
    },
  ];
}

describe('growth helper', () => {
  it('the linear function passes (ratio close to 4×)', GROWTH_OPTIONS, () => {
    const result = expectLinearGrowth('synthetic linear', { build, run: linear });
    expect(result.ratio).toBeLessThan(GROWTH_LIMIT);
    expect(result.n).toBe(1250);
    expect(result.largeN).toBe(5000);
  });

  it('the short linear function (< 1 ms at n) passes', GROWTH_OPTIONS, () => {
    const result = expectLinearGrowth('synthetic short linear', {
      build,
      run: shortLinear,
    });
    expect(result.ratio).toBeLessThan(GROWTH_LIMIT);
  });

  it('the quadratic function fails on the ratio (close to 16×)', GROWTH_OPTIONS, () => {
    const result = measureGrowth({ build, run: quadratic });
    expect(result.ratio).toBeGreaterThan(GROWTH_LIMIT);
    expect(() =>
      expectLinearGrowth('synthetic quadratic', { build, run: quadratic }),
    ).toThrow();
  });

  it('the ceiling is 6×', () => {
    expect(GROWTH_LIMIT).toBe(6);
  });

  it('each run measures a new version of the project, at both sizes', () => {
    const seen = new Set<Work>();
    measureGrowth({
      build,
      run: (w) => {
        seen.add(w);
        return 0;
      },
      warmup: 1,
      runs: 3,
      minSampleMs: 0,
      now: fakeEnvironment().now,
    });
    // (warmup + rounds) per size, all different objects
    expect(seen.size).toBe(8);
  });

  it('n and 4n are interleaved, with the order alternating per round', () => {
    const env = fakeEnvironment();
    const order: number[] = [];
    measureGrowth({
      build,
      run: (w) => {
        order.push(w.size);
        return 0;
      },
      warmup: 0,
      runs: 4,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    expect(order).toEqual([1250, 5000, 5000, 1250, 1250, 5000, 5000, 1250]);
  });

  it('collects once per round, outside the measured time, and measures the reference after the pair', () => {
    const env = fakeEnvironment();
    measureGrowth({
      build,
      prepare: () => env.log.push('prepare'),
      run: () => env.log.push('run'),
      referenceItems: timedItems(env, () => 1),
      warmup: 0,
      runs: 2,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    const pair = ['prepare', 'now', 'run', 'now', 'prepare', 'now', 'run', 'now'];
    const reference = ['now', 'reference', 'now', 'now', 'reference', 'now'];
    const round = [
      'collect',
      ...pair,
      ...reference.map((e) => (e === 'reference' ? 'ref' : e)),
    ];
    expect(env.log.map((e) => (e.startsWith('reference') ? 'ref' : e))).toEqual([
      ...round,
      ...round,
    ]);
  });

  it('the warmup is the same at both sizes', () => {
    const count: Record<number, number> = { 1250: 0, 5000: 0 };
    measureGrowth({
      build,
      run: (w) => {
        count[w.size] = (count[w.size] ?? 0) + 1;
        return 0;
      },
      warmup: 25,
      runs: 3,
      minSampleMs: 0,
      now: fakeEnvironment().now,
      collect: () => undefined,
    });
    expect(count).toEqual({ 1250: 28, 5000: 28 });
  });

  it('prepare runs right before its run and outside the measured time', () => {
    const env = fakeEnvironment();
    let prepared: Work | null = null;
    const result = measureGrowth({
      build,
      prepare: (w) => {
        prepared = w;
        env.state.t += 1000; // costly, but outside the measurement
      },
      run: (w) => {
        expect(prepared).toBe(w);
        env.state.t += w.size / 1250; // 1 ms at n, 4 ms at 4n
      },
      warmup: 2,
      runs: 5,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    expect(result.smallMs).toBeCloseTo(1, 9);
    expect(result.largeMs).toBeCloseTo(4, 9);
    expect(result.ratio).toBeCloseTo(4, 9);
  });

  it('the ratio is the one of the medians of a known sample, with the quartiles of the pairwise ratios', () => {
    const env = fakeEnvironment();
    const durations: Record<number, number[]> = {
      1250: [1, 9, 2, 8, 3],
      5000: [4, 40, 5, 50, 6],
    };
    const next: Record<number, number> = { 1250: 0, 5000: 0 };
    const result = measureGrowth({
      build,
      run: (w) => {
        const list = durations[w.size] ?? [];
        env.state.t += list[next[w.size] ?? 0] ?? 0;
        next[w.size] = (next[w.size] ?? 0) + 1;
      },
      warmup: 0,
      runs: 5,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    expect(result.smallMs).toBe(3);
    expect(result.largeMs).toBe(6);
    expect(result.ratio).toBe(2);
    // pairwise ratios: 4, 4.44, 2.5, 6.25, 2 → sorted: 2, 2.5, 4, 4.44, 6.25
    expect(result.ratioQ1).toBeCloseTo(2.5, 9);
    expect(result.ratioQ3).toBeCloseTo(40 / 9, 9);
  });

  it('the async version interleaves the same way, with prepare before each run and the reference after the pair', async () => {
    const env = fakeEnvironment();
    await measureGrowthAsync({
      build,
      prepare: async () => {
        env.log.push('prepare');
      },
      run: async () => {
        env.log.push('run');
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 0,
      runs: 2,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    const pair = ['prepare', 'now', 'run', 'now', 'prepare', 'now', 'run', 'now'];
    const round = ['collect', ...pair, 'now', 'ref', 'now', 'now', 'ref', 'now'];
    expect(env.log.map((e) => (e.startsWith('reference') ? 'ref' : e))).toEqual([
      ...round,
      ...round,
    ]);
  });

  it('the async version also repeats k times per sample, the same k at both sizes', async () => {
    const env = fakeEnvironment();
    const runs: Record<number, number> = { 1250: 0, 5000: 0 };
    const result = await measureGrowthAsync({
      build,
      run: async (w) => {
        runs[w.size] = (runs[w.size] ?? 0) + 1;
        env.state.t += (0.5 * w.size) / 1250;
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 3,
      runs: 2,
      now: env.now,
      collect: env.collect,
    });
    expect(result.repeat).toBe(4);
    expect(runs).toEqual({ 1250: 3 + 2 * 4, 5000: 3 + 2 * 4 });
    expect(result.smallMs).toBeCloseTo(0.5, 9);
    expect(result.largeMs).toBeCloseTo(2, 9);
  });
});

describe('minimum sample by repetition', () => {
  /** The case's run costs `ms` at n and `ms × size / 1250` at any size. */
  function costing(env: ReturnType<typeof fakeEnvironment>, ms: number) {
    return (w: Work) => {
      env.state.t += (ms * w.size) / 1250;
    };
  }

  it('k comes from the warm-up at n and is the same at n and 4n', () => {
    const env = fakeEnvironment();
    const counts: Record<number, number> = { 1250: 0, 5000: 0 };
    const cost = costing(env, 0.5);
    const result = measureGrowth({
      build,
      run: (w) => {
        counts[w.size] = (counts[w.size] ?? 0) + 1;
        cost(w);
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 3,
      runs: 2,
      now: env.now,
      collect: env.collect,
    });
    // ceil(2 / 0.5) = 4 versions per sample
    expect(result.repeat).toBe(4);
    expect(counts).toEqual({ 1250: 3 + 2 * 4, 5000: 3 + 2 * 4 });
    // the sample is the elapsed time over k
    expect(result.smallMs).toBeCloseTo(0.5, 9);
    expect(result.largeMs).toBeCloseTo(2, 9);
    expect(result.ratio).toBeCloseTo(4, 9);
  });

  it('k only looks at the last 12 warm-up rounds', () => {
    const env = fakeEnvironment();
    let round = 0;
    const result = measureGrowth({
      build,
      run: (w) => {
        // the first 20 warm-up runs at n take 0.01 ms; the last 12 take 1 ms
        if (w.size === 1250) round++;
        env.state.t += w.size === 1250 && round <= 20 ? 0.01 : w.size / 1250;
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 32,
      runs: 1,
      now: env.now,
      collect: env.collect,
    });
    expect(result.repeat).toBe(2);
  });

  it('k is capped at 32 and is 1 when the run at n already takes 2 ms or more', () => {
    const fast = fakeEnvironment();
    const tiny = measureGrowth({
      build,
      run: costing(fast, 0.001),
      referenceItems: timedItems(fast, () => 1),
      warmup: 2,
      runs: 1,
      now: fast.now,
      collect: fast.collect,
    });
    expect(tiny.repeat).toBe(32);
    const slow = fakeEnvironment();
    const long = measureGrowth({
      build,
      run: costing(slow, 2),
      referenceItems: timedItems(slow, () => 1),
      warmup: 2,
      runs: 1,
      now: slow.now,
      collect: slow.collect,
    });
    expect(long.repeat).toBe(1);
    expect(long.smallMs).toBeCloseTo(2, 9);
  });

  it('minSampleMs 0 turns the repetition off', () => {
    const env = fakeEnvironment();
    const result = measureGrowth({
      build,
      run: costing(env, 0.01),
      referenceItems: timedItems(env, () => 1),
      warmup: 2,
      runs: 1,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    expect(result.repeat).toBe(1);
  });

  it('builds and prepares the k versions outside the timing, with one clock pair per sample', () => {
    const env = fakeEnvironment();
    measureGrowth({
      build,
      prepare: () => env.log.push('prepare'),
      run: (w) => {
        env.log.push('run');
        env.state.t += w.size / 1250; // 1 ms at n: k = 2
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 1,
      runs: 1,
      now: env.now,
      collect: env.collect,
    });
    const warmCase = ['prepare', 'now', 'run', 'now', 'prepare', 'now', 'run', 'now'];
    const warmReference = ['now', 'reference', 'now', 'now', 'reference', 'now'];
    const sample = ['prepare', 'prepare', 'now', 'run', 'run', 'now'];
    const referenceSample = ['now', 'reference', 'reference', 'now'];
    expect(env.log.map((e) => (e.startsWith('reference') ? 'reference' : e))).toEqual([
      ...warmCase,
      ...warmReference,
      'collect',
      ...sample,
      ...sample,
      ...referenceSample,
      ...referenceSample,
    ]);
  });

  it('the default minimum sample is 2 ms', () => {
    const env = fakeEnvironment();
    const result = measureGrowth({
      build,
      run: costing(env, 0.25),
      referenceItems: timedItems(env, () => 1),
      warmup: 2,
      runs: 1,
      now: env.now,
      collect: env.collect,
    });
    expect(result.repeat).toBe(8);
  });
});

describe('reference load', () => {
  it('is measured after the case pair, in the same alternating order', () => {
    const env = fakeEnvironment();
    measureGrowth({
      build,
      run: (w) => {
        env.log.push(`run:${w.size}`);
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 0,
      runs: 2,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
    expect(env.log.filter((e) => e !== 'now' && e !== 'collect')).toEqual([
      'run:1250',
      'run:5000',
      'reference:1250',
      'reference:5000',
      'run:5000',
      'run:1250',
      'reference:5000',
      'reference:1250',
    ]);
  });

  it('has its own warm-up and its own k, the same at both sizes', () => {
    const env = fakeEnvironment();
    const result = measureGrowth({
      build,
      run: (w) => {
        env.state.t += (2 * w.size) / 1250;
      },
      // the reference takes 0.5 ms per call at both sizes: k = 4
      referenceItems: timedItems(env, () => 0.5),
      warmup: 3,
      runs: 2,
      now: env.now,
      collect: env.collect,
    });
    expect(result.repeat).toBe(1);
    const calls = env.log.filter((e) => e.startsWith('reference'));
    // warm-up: 3 rounds × 2 sizes, one call each; measured: 2 rounds × 2 sizes × k = 4
    expect(calls).toHaveLength(3 * 2 + 2 * 2 * 4);
    expect(result.referenceRatio).toBeCloseTo(1, 9);
  });

  it('uses referenceItems when given, even if the project has markings', () => {
    const reads = { markings: 0, items: 0 };
    const counting = (key: 'markings' | 'items', count: number) =>
      Array.from({ length: count }, () => ({
        get id() {
          reads[key]++;
          return 'x';
        },
      }));
    measureGrowth({
      build: (n) => ({ size: n, markings: counting('markings', n) }),
      run: () => 0,
      referenceItems: (w) => counting('items', w.size / 625),
      warmup: 0,
      runs: 1,
      minSampleMs: 0,
      collect: () => undefined,
    });
    expect(reads.markings).toBe(0);
    expect(reads.items).toBe(2 + 8);
  });

  it('else uses the markings, when the large project has factor times as many', () => {
    const reads = { markings: 0 };
    const items = (count: number) =>
      Array.from({ length: count }, () => ({
        get id() {
          reads.markings++;
          return 'x';
        },
      }));
    measureGrowth({
      build: (n) => ({ size: n, markings: items(n / 625) }),
      run: () => 0,
      warmup: 0,
      runs: 1,
      minSampleMs: 0,
      collect: () => undefined,
    });
    // one run of the reference at n (2 markings) and one at 4n (8)
    expect(reads.markings).toBe(2 + 8);
  });

  it('else builds synthetic records when the markings are not at the case factor', () => {
    const reads = { markings: 0 };
    const items = (count: number) =>
      Array.from({ length: count }, () => ({
        get id() {
          reads.markings++;
          return 'x';
        },
      }));
    const result = measureGrowth({
      build: (n) => ({ size: n, markings: items(3) }),
      run: () => 0,
      warmup: 0,
      runs: 1,
      minSampleMs: 0,
      collect: () => undefined,
    });
    expect(reads.markings).toBe(0);
    expect(Number.isFinite(result.referenceRatio)).toBe(true);
  });
});

describe('calibrated ratio', () => {
  /** The case always measures 4× and the reference measures `reference`×, with a base for n. */
  function measureWith(reference: number, base: number | undefined) {
    const env = fakeEnvironment();
    return measureGrowth({
      build,
      run: (w) => {
        env.state.t += w.size / 1250;
      },
      referenceItems: timedItems(env, (size) =>
        size === 1250 ? 1 : (reference * 1) / 1,
      ),
      referenceRatios: base === undefined ? {} : { 1250: base },
      warmup: 2,
      runs: 3,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    });
  }

  it('is exported with a base for each n the scale cases use (CP2, from CI)', () => {
    expect(Object.keys(GROWTH_REFERENCE_RATIOS).map(Number)).toEqual([
      20, 250, 1250, 2500,
    ]);
    for (const base of Object.values(GROWTH_REFERENCE_RATIOS))
      expect(base).toBeGreaterThan(1);
  });

  it('with no base the divisor is 1', () => {
    const result = measureWith(3, undefined);
    expect(result.referenceBase).toBeNull();
    expect(result.divisor).toBe(1);
    expect(result.calibratedRatio).toBeCloseTo(4, 9);
  });

  it('a reference ratio below the base gives divisor 1 (it never tightens)', () => {
    const result = measureWith(1.5, 2);
    expect(result.referenceBase).toBe(2);
    expect(result.referenceRatio).toBeCloseTo(1.5, 9);
    expect(result.divisor).toBe(1);
    expect(result.calibratedRatio).toBeCloseTo(4, 9);
  });

  it('a reference ratio above the base divides the ratio by its excess', () => {
    const result = measureWith(2.6, 2);
    expect(result.divisor).toBeCloseTo(1.3, 9);
    expect(result.calibratedRatio).toBeCloseTo(4 / 1.3, 9);
    expect(result.ratio).toBeCloseTo(4, 9);
  });

  it('the divisor never goes above 1.5', () => {
    const result = measureWith(10, 2);
    expect(result.divisor).toBe(1.5);
    expect(result.calibratedRatio).toBeCloseTo(4 / 1.5, 9);
  });

  it('a quadratic ratio (13×) still fails with the biggest divisor', () => {
    const env = fakeEnvironment();
    expect(() =>
      expectLinearGrowth('quadratic with a loaded reference', {
        build,
        run: (w) => {
          env.state.t += (w.size / 1250) * (w.size === 1250 ? 1 : 3.25);
        },
        referenceItems: timedItems(env, (size) => (size === 1250 ? 1 : 100)),
        referenceRatios: { 1250: 2 },
        warmup: 1,
        runs: 3,
        minSampleMs: 0,
        now: env.now,
        collect: env.collect,
      }),
    ).toThrow();
  });
});

describe('adaptive batches', () => {
  /** Case that measures `ratios[batch]` in each batch (3 rounds per batch, one run per size per round). */
  function measureBatches(ratios: readonly number[]) {
    const env = fakeEnvironment();
    let large = 0;
    const options = {
      build,
      run: (w: Work) => {
        if (w.size === 1250) {
          env.state.t += 1;
          return;
        }
        env.state.t += ratios[Math.floor(large / 3)] ?? 1;
        large++;
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 0,
      runs: 3,
      minSampleMs: 0,
      now: env.now,
      collect: env.collect,
    };
    return { options, count: () => large, result: measureGrowth(options) };
  }

  it('a first batch below 6× is the only one', () => {
    const { result, count } = measureBatches([5.9, 1, 1]);
    expect(result.batches).toHaveLength(1);
    expect(result.calibratedRatio).toBeCloseTo(5.9, 9);
    expect(count()).toBe(3);
  });

  it('a second batch only runs while the calibrated ratio is 6× or more, and the lowest counts', () => {
    const { result, count } = measureBatches([8, 5, 9]);
    expect(result.batches).toHaveLength(2);
    expect(result.batches[0]).toBeCloseTo(8, 9);
    expect(result.batches[1]).toBeCloseTo(5, 9);
    expect(result.calibratedRatio).toBeCloseTo(5, 9);
    expect(result.ratio).toBeCloseTo(5, 9);
    expect(count()).toBe(6);
  });

  it('there are at most 3 batches, and the lowest of them counts even above 6×', () => {
    const { result, count } = measureBatches([8, 6.5, 9, 1]);
    expect(result.batches).toHaveLength(3);
    expect(result.calibratedRatio).toBeCloseTo(6.5, 9);
    expect(count()).toBe(9);
  });

  it('the batches use the same k and no new warm-up', () => {
    const env = fakeEnvironment();
    let runsAtN = 0;
    let large = 0;
    const result = measureGrowth({
      build,
      run: (w) => {
        if (w.size === 1250) {
          runsAtN++;
          env.state.t += 1;
        } else {
          env.state.t += large++ < 12 ? 8 : 1;
        }
      },
      referenceItems: timedItems(env, () => 1),
      warmup: 4,
      runs: 3,
      now: env.now,
      collect: env.collect,
    });
    // k = 2 from the warm-up (1 ms at n); the large runs in the warm-up and in batch 1 and 2 are slow
    expect(result.repeat).toBe(2);
    expect(result.batches.length).toBeGreaterThan(1);
    expect(runsAtN).toBe(4 + result.batches.length * 3 * 2);
  });

  it('expectLinearGrowth fails with three batches at 6× or more', () => {
    const env = fakeEnvironment();
    expect(() =>
      expectLinearGrowth('three bad batches', {
        build,
        run: (w) => {
          env.state.t += w.size === 1250 ? 1 : 7;
        },
        referenceItems: timedItems(env, () => 1),
        warmup: 0,
        runs: 3,
        minSampleMs: 0,
        now: env.now,
        collect: env.collect,
      }),
    ).toThrow();
  });

  it('expectLinearGrowth passes when the second batch is below 6×', () => {
    expect(() =>
      expectLinearGrowth('recovers on the 2nd batch', measureBatches([8, 5]).options),
    ).not.toThrow();
  });
});

describe('growthRetry', () => {
  it('GROWTH_RETRY=0 turns the retry off', () => {
    expect(growthRetry({ GROWTH_RETRY: '0' })).toBe(0);
  });

  it('an integer from 0 to 9 is itself', () => {
    expect(growthRetry({ GROWTH_RETRY: '5' })).toBe(5);
  });

  it('absent is 2', () => {
    expect(growthRetry({})).toBe(2);
  });

  it('invalid is 2', () => {
    expect(growthRetry({ GROWTH_RETRY: 'x' })).toBe(2);
    expect(growthRetry({ GROWTH_RETRY: '-1' })).toBe(2);
    expect(growthRetry({ GROWTH_RETRY: '10' })).toBe(2);
    expect(growthRetry({ GROWTH_RETRY: '' })).toBe(2);
  });
});
