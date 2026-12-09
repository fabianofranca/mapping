import { cpus } from 'node:os';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { expect } from 'vitest';

/**
 * Checks a time budget and prints the measure with `console.info`, to record the baseline
 * and compare later (`npm run test:perf`). The limit does not change: the `expect` is the same as before.
 * `label` tells apart the measures of the same test; the test name goes along.
 */
export function expectBelow(value: number, limit: number, label?: string): void {
  const test = expect.getState().currentTestName ?? '';
  const name = label === undefined ? test : `${test} › ${label}`;
  console.info(`[perf] ${name}: ${value.toFixed(3)} ms (limit ${limit} ms)`);
  expect(value, label).toBeLessThan(limit);
}

let gcFunction: (() => void) | undefined;

/**
 * Forces a garbage collection, so it does not fall inside a time sample (stage #1698).
 * Uses `globalThis.gc` when it exists; otherwise turns on `--expose-gc` at run time
 * (`v8.setFlagsFromString`) and gets the function with `vm.runInNewContext('gc')`, only once.
 * The `execArgv: ['--expose-gc']` of #1095 does not work: the `perf-app` project runs in `vmThreads`
 * (worker threads), and Node refuses V8 flags in the `execArgv` of a worker
 * (`ERR_WORKER_INVALID_EXEC_ARGV`).
 */
export function collectGarbage(): void {
  if (gcFunction === undefined) {
    const existing = (globalThis as { gc?: unknown }).gc;
    if (typeof existing === 'function') {
      gcFunction = existing as () => void;
    } else {
      setFlagsFromString('--expose-gc');
      const created: unknown = runInNewContext('gc');
      gcFunction =
        typeof created === 'function' ? (created as () => void) : () => undefined;
    }
  }
  gcFunction();
}

export interface BudgetOptions {
  warmup?: number;
  samples?: number;
  rounds?: number;
  now?: () => number;
  collect?: () => void;
}

export interface BudgetMeasure {
  /** Smallest median among the batches: it is the one that counts for the limit. */
  median: number;
  /** Quartiles of the batch that gave the smallest median (only for the record). */
  p25: number;
  p75: number;
  /** The median of each batch, in the order they ran (only for the record). */
  medians: number[];
}

/**
 * Measures `run` for a tight time budget (stage #1698): `warmup` unmeasured runs
 * (10 by default) and `rounds` batches (3) of `samples` samples (41; always odd). At each sample,
 * `collect()` outside the timing (gc by default) before reading the clock. Instantiating and drawing in Konva
 * allocates a lot, and the time tail came from collections and CPU contention inside the samples. Under
 * contention, the bad phase of the runner covered the 41 samples in a row and the median of a single batch only went past
 * 4 ms (phase CL1); so the smallest median among the batches counts, which follows the cost of the
 * code and not the phase of the machine (a real regression raises all of them). For the limit the `median` counts; the
 * quartiles and `medians` serve only for the record.
 */
export function measureBudget(
  run: () => void,
  options: BudgetOptions = {},
): BudgetMeasure {
  const {
    warmup = 10,
    samples = 41,
    rounds = 3,
    now = () => performance.now(),
    collect = collectGarbage,
  } = options;
  for (let i = 0; i < warmup; i++) run();
  const batches: BudgetMeasure[] = [];
  for (let r = 0; r < rounds; r++) {
    const times: number[] = [];
    for (let i = 0; i < samples; i++) {
      collect();
      const start = now();
      run();
      times.push(now() - start);
    }
    times.sort((a, b) => a - b);
    const at = (q: number): number =>
      times[Math.floor((times.length - 1) * q)] ?? Number.NaN;
    batches.push({ median: at(0.5), p25: at(0.25), p75: at(0.75), medians: [] });
  }
  const medians = batches.map((b) => b.median);
  const best = batches.reduce((a, b) => (b.median < a.median ? b : a));
  return { median: best.median, p25: best.p25, p75: best.p75, medians };
}

/** Number of small records the runner reference load allocates; sets its cost at 2 ms or more on an idle container. */
const RUNNER_LOAD_SIZE = 4_000;

/**
 * A deterministic pure-JS load with no DOM, Konva or I/O (stage #4724, decision 7): it allocates a fixed number of small objects
 * with string keys, sorts them by key and builds a `Map`. Its median says how fast this runner is right now; it returns the map's
 * size, the same on every call.
 */
export function runnerReferenceLoad(): number {
  const items: { key: string; n: number }[] = [];
  for (let i = 0; i < RUNNER_LOAD_SIZE; i++) {
    items.push({ key: `k${((i * 7919) % RUNNER_LOAD_SIZE).toString(36)}-${i}`, n: i });
  }
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const map = new Map<string, { key: string; n: number }>();
  for (const item of items) map.set(item.key, item);
  return map.size;
}

/**
 * The base of the runner factor: the median of `runnerReferenceLoad` on the CI runner (stage #4724, decision 9). Source: the
 * highest per-job `runner` value of the `[perf]` lines among 6 completed `build` jobs of PR #4755 on 2026-12-09 (runs 48358323694
 * and 48360305836; jobs 148497601914, 148505071625, 148516712758, 148523636679, 148531422818, 148539726536), all with both bases
 * unset: 4.288 ms (job 148497601914, AMD EPYC 9V74), rounded up to 0.01 ms. 3 of the 6 jobs were of the slow class (nested case at
 * 4 ms or more). A later recalibration repeats this rule on new CI data. `null` means no base, factor 1.
 */
export const RUNNER_REFERENCE_MS: number | null = 4.29;

/** Largest factor of the runner calibration. */
const RUNNER_FACTOR_MAX = 2;

/** `clamp(referenceMs / base, 1, 2)`; 1 with no base. It only loosens, never tightens, and by at most 2×. */
export function runnerFactor(referenceMs: number, baseMs: number | null): number {
  if (baseMs === null) return 1;
  return Math.min(RUNNER_FACTOR_MAX, Math.max(1, referenceMs / baseMs));
}

export interface RunnerMeasure {
  /** The lowest median of the reference load among the batches, in ms. */
  referenceMs: number;
  baseMs: number | null;
  factor: number;
  cpu: string;
}

export interface RunnerOptions extends BudgetOptions {
  /** Base in ms. Default `RUNNER_REFERENCE_MS`. */
  base?: number | null;
  /** The load to time. Default `runnerReferenceLoad`. */
  load?: () => unknown;
  /** The cpu label. Default the first cpu's model. */
  cpu?: string;
}

/** Times the reference load (`measureBudget`, the lowest median among the batches) and derives the factor of the runner. */
export function measureRunner(options: RunnerOptions = {}): RunnerMeasure {
  const {
    base = RUNNER_REFERENCE_MS,
    load = runnerReferenceLoad,
    cpu,
    ...budget
  } = options;
  const referenceMs = measureBudget(() => void load(), budget).median;
  return {
    referenceMs,
    baseMs: base,
    factor: runnerFactor(referenceMs, base),
    cpu: cpu ?? cpus()[0]?.model ?? 'unknown',
  };
}

/**
 * Like `expectBelow`, for a limit that follows the speed of the runner: expects `value < limit × factor` and prints the `[perf]`
 * line with the limit, the factor, the effective limit, the runner's reference time, its base and cpu.
 */
export function expectBelowCalibrated(
  value: number,
  limit: number,
  runner: RunnerMeasure,
  label?: string,
): void {
  const test = expect.getState().currentTestName ?? '';
  const name = label === undefined ? test : `${test} › ${label}`;
  const effective = limit * runner.factor;
  const base = runner.baseMs === null ? 'none' : String(runner.baseMs);
  console.info(
    `[perf] ${name}: ${value.toFixed(3)} ms (limit ${limit} ms × ${Number(runner.factor.toFixed(3))} = ${Number(effective.toFixed(3))} ms; ` +
      `runner ${Number(runner.referenceMs.toFixed(3))} ms, base ${base} ms, cpu ${runner.cpu})`,
  );
  expect(value, label).toBeLessThan(effective);
}

export interface RoundsOptions {
  warmup?: number;
  samples?: number;
  rounds?: number;
  collect?: () => void;
}

/**
 * Measures a round that times its own metrics (stage #4724, decision 8): `warmup` unmeasured rounds, then `rounds` batches of
 * `samples` rounds, `collect()` before each one outside the timing. Per metric, the lowest median among the batches counts (as in
 * `measureBudget`: a bad phase of the runner that covers a whole batch does not decide).
 */
export function measureRounds<M extends Record<string, number>>(
  round: () => M,
  options: RoundsOptions = {},
): M {
  const { warmup = 3, samples = 15, rounds = 3, collect = collectGarbage } = options;
  for (let i = 0; i < warmup; i++) round();
  const best: Record<string, number> = {};
  for (let r = 0; r < rounds; r++) {
    const batch: Record<string, number[]> = {};
    for (let i = 0; i < samples; i++) {
      collect();
      for (const [metric, value] of Object.entries(round()))
        (batch[metric] ??= []).push(value);
    }
    for (const [metric, values] of Object.entries(batch)) {
      const median =
        [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * 0.5)] ??
        Number.NaN;
      best[metric] = Math.min(best[metric] ?? Number.POSITIVE_INFINITY, median);
    }
  }
  return best as M;
}
