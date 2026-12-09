import { expect } from 'vitest';

/**
 * Growth test (#881, #882, stage #1095; calibrated by stage #4724): measures the same operation with n and 4n markings and requires the
 * calibrated ratio of the medians < 6×. The helper serves the cases of `npm run test:scale` and the growth cases of
 * `npm run test:perf` (`tests/model/performance.test.ts`; `tests/mcp/batchPerf.test.ts` only reads the limit).
 *
 * Why 6×: with the stable measurement (n and 4n interleaved, see below), linear code measures 4.4 to 5.1× at these
 * sizes (1,250 and 5,000 markings), because of a memory effect, not noise: 5,000 markings fall out of the cache and
 * 1,250 do not (`projectIndex` alone, Maps of 5,000 keys, gives ~5×). The quadratic one measures 13 to 17×. The 6× limit
 * separates the two by more than 2.5× and leaves at least 0.8× of slack to every linear case today.
 * The ratio is not negotiable: going over the limit is a defect, not a limit to raise; 6× is the limit calibrated by the measurement, not
 * an adjustment to one case. A case with its center at 5× or more is "documented" in the case itself (where the excess comes from).
 *
 * Sizes and rule for a new case (stage #2300). The default sizes are 1,250 and 5,000; the cases that measure at 2,500 and 10,000 are
 * `perspectiveView` (stage #1968) and `accessibilityAudit` (stage #2300).
 * - Choosing n: the minimum sample no longer comes from n (see "Minimum sample" below), and a larger n is not the remedy for a short run:
 *   the `perspectiveView` ratio grows with n (4.9× at 1,250, 5.4× at 2,500, 9.0× at 5,000 and 7.4× at 10,000, stage #4724), so a larger n
 *   only moves the ratio. The two cases above keep the n they were given before the minimum sample existed.
 * - Choosing `runs`: 21 by default; 41 for cases of a few ms, where the median of few rounds oscillates. More rounds do not replace the
 *   minimum sample (81 and 161 rounds did not narrow `perspectiveView`, #2674).
 * - A ratio that rises with n (the center at 2n above the center at n) is not calibration: it is a defect of the operation, handled as a
 *   `bug` (#2674), never with a larger n or a higher limit.
 *
 * How it measures: after an equal warm-up at both sizes, each round collects garbage once (`globalThis.gc`, outside the timing) and
 * measures one **sample** at n and one at 4n, in alternating order per round.
 * - Minimum sample (stage #4724): a run of a fraction of a millisecond is dominated by the timer and by one preemption of a shared runner.
 *   From the run times at n in the last 12 warm-up rounds, `k = clamp(ceil(minSampleMs / median), 1, 32)` (`minSampleMs` is 2 by default),
 *   the same k at n and at 4n. A sample builds k fresh versions of the project and runs `prepare` on each, all outside the timing, reads
 *   the clock, runs the k versions in order and reads the clock again; the measure is the elapsed time over k. This is not the batch of
 *   repetitions discarded in stage #1095, which raised the center: every repetition has its own fresh version, prepared outside the
 *   timing, and k is the same at both sizes. A case whose run at n takes 2 ms or more keeps k = 1, so its measurement does not change.
 * - Reference load (stage #4724): right after the case's pair, in the same order, the helper measures a memory-bound linear load (a `Map`
 *   from the `id` of each item to the item) at n and at 4n, with its own warm-up and k. Its 4n/n ratio says how much the runner is
 *   inflating the ratio right now. The items are `referenceItems(p)` when the case gives it, else the project's `markings` when the
 *   large project has `factor` times as many, else synthetic records.
 * - Calibrated ratio: `ratio / divisor`, with `divisor = clamp(referenceRatio / GROWTH_REFERENCE_RATIOS[n], 1, 1.5)` (1 with no base for
 *   n). The divisor only loosens, never tightens, and by at most 1.5×: a quadratic case (13 to 17×) still fails with the biggest divisor.
 * - Adaptive batches: a batch is `runs` rounds. A second (and a third) batch runs only while the lowest calibrated ratio so far is 6× or
 *   more, with no new warm-up and the same k; the batch with the lowest calibrated ratio counts.
 */
export const GROWTH_LIMIT = 6;
/** Default sizes: 1,250 and 5,000 markings. */
export const GROWTH_N = 1250;
export const GROWTH_FACTOR = 4;

/**
 * The reference load's 4n/n ratio on the CI runner, by the case's n (the base of the divisor; stage #4724, decision 9). Source: per job,
 * the median of the reference ratios that the `test:scale` cases printed at that n; the base is the highest per-job median among the
 * 5 completed `build` jobs of PR #4755 on 2026-12-09 that ran `test:scale` with both bases unset (jobs 148505071625, 148516712758,
 * 148523636679, 148531422818, 148539726536), rounded up to 0.05: n = 20 4.42 → 4.45, n = 250 4.97 → 5, n = 1,250 7.79 → 7.8,
 * n = 2,500 9.66 → 9.7. A later recalibration repeats this rule on new CI data. An n with no entry has divisor 1.
 */
export const GROWTH_REFERENCE_RATIOS: Readonly<Record<number, number>> = {
  20: 4.45,
  250: 5,
  1250: 7.8,
  2500: 9.7,
};

/** Largest divisor of the calibrated ratio. */
const DIVISOR_MAX = 1.5;
/** Default minimum duration of a timed sample, in ms. */
const MIN_SAMPLE_MS = 2;
/** Warm-up rounds that choose k, and the largest k. */
const K_ROUNDS = 12;
const K_MAX = 32;
/** Batches of `runs` rounds at most. */
const BATCHES_MAX = 3;

/**
 * The retry, from `GROWTH_RETRY` (`0` turns it off; an integer from 0 to 9 is itself; absent or invalid is 2). Pure function
 * exported because `GROWTH_OPTIONS` is evaluated at import. With the interleaved measurement, the retry is a net for the
 * noisy shared runner, not for "operations of a few ms that oscillate"; acceptance runs with `GROWTH_RETRY=0`.
 */
export function growthRetry(env: Record<string, string | undefined>): number {
  const raw = env.GROWTH_RETRY;
  return raw !== undefined && /^[0-9]$/.test(raw) ? Number(raw) : 2;
}

export const GROWTH_OPTIONS = { retry: growthRetry(process.env) };

export interface GrowthResult {
  readonly n: number;
  readonly largeN: number;
  /** Medians of the batch that counted. */
  readonly smallMs: number;
  readonly largeMs: number;
  /** Raw ratio of the medians, of the batch that counted. */
  readonly ratio: number;
  /** Lower and upper quartiles of the 4n/n ratios of each pair (the real slack, for the log). */
  readonly ratioQ1: number;
  readonly ratioQ3: number;
  /** Versions run in each timed sample (`k`), the same at both sizes. */
  readonly repeat: number;
  /** The reference load's 4n/n ratio, of the batch that counted. */
  readonly referenceRatio: number;
  /** The base of the divisor for this n (`GROWTH_REFERENCE_RATIOS`), `null` with none. */
  readonly referenceBase: number | null;
  /** `clamp(referenceRatio / referenceBase, 1, 1.5)`, 1 with no base. */
  readonly divisor: number;
  /** `ratio / divisor`: what is compared with the limit. */
  readonly calibratedRatio: number;
  /** The calibrated ratio of each batch that ran, in order. */
  readonly batches: readonly number[];
}

/** Injectable clock, collector and bases, only for the tests of the helper itself. */
interface MeasureHooks {
  /** Clock in ms. Default `performance.now`. */
  readonly now?: () => number;
  /** Garbage collection before each round. Default `globalThis.gc` (without `--expose-gc`, it does not collect). */
  readonly collect?: () => void;
  /** Bases of the divisor by n. Default `GROWTH_REFERENCE_RATIOS`. */
  readonly referenceRatios?: Readonly<Record<number, number>>;
}

/** What the reference load walks. */
interface ReferenceItem {
  readonly id: string;
}

/** What both option types share; they differ only in `build` (sync, or returning a `Promise`). */
interface GrowthSettings<P extends object> extends MeasureHooks {
  /** The measured operation; always receives a fresh version (`{ ...p }`) so it does not measure the `projectIndex` memo. */
  readonly run: (p: P) => unknown;
  /**
   * Optional: runs on each fresh version before `run`, outside the timing (e.g. the index, which another case already measures). With
   * k > 1 (see the minimum sample) it runs on the k versions of a sample first and `run` follows on each, so it must only prepare its own
   * version: a `prepare` that changes state shared by the versions (a scenario to flush, a session to dispose) needs `minSampleMs: 0`.
   */
  readonly prepare?: (p: P) => unknown;
  readonly n?: number;
  readonly factor?: number;
  /** Warm-up rounds (JIT), equal at both sizes. Default 24. */
  readonly warmup?: number;
  /** Measured rounds per size and batch. Default 21 (the median of few rounds oscillates at sizes of a few ms). */
  readonly runs?: number;
  /** Minimum duration of a timed sample in ms, reached by running k fresh versions. Default 2; 0 turns the repetition off. */
  readonly minSampleMs?: number;
  /** The items of the reference load for a project; default its `markings` at the case's factor, else synthetic records. */
  readonly referenceItems?: (p: P) => readonly ReferenceItem[];
}

export interface GrowthOptions<P extends object> extends GrowthSettings<P> {
  /** Builds the project (or what the operation reads) with `n` markings. */
  readonly build: (n: number) => P;
}

export interface AsyncGrowthOptions<P extends object> extends GrowthSettings<P> {
  readonly build: (n: number) => P | Promise<P>;
}

type SizePair<T> = readonly [T, T];
type Samples = [number[], number[]];

/** The settings with their defaults resolved. */
function resolveSettings<P extends object>(options: GrowthSettings<P>) {
  return {
    n: options.n ?? GROWTH_N,
    factor: options.factor ?? GROWTH_FACTOR,
    warmup: options.warmup ?? 24,
    runs: options.runs ?? 21,
    minSampleMs: options.minSampleMs ?? MIN_SAMPLE_MS,
    now: options.now ?? (() => performance.now()),
    collect: options.collect ?? defaultCollect,
    ratios: options.referenceRatios ?? GROWTH_REFERENCE_RATIOS,
  };
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function quartile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length * q)] ?? 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function defaultCollect(): void {
  (globalThis as { gc?: () => void }).gc?.();
}

/** Indices (0 = n, 1 = 4n) of round `r`: even pairs n then 4n, odd pairs 4n then n. */
function pairOrder(r: number): readonly [0 | 1, 0 | 1] {
  return r % 2 === 0 ? [0, 1] : [1, 0];
}

/** k of a size pair, from the run times at n in the warm-up: `clamp(ceil(minSampleMs / median of the last 12), 1, 32)`. */
export function repeatCount(warmupAtN: readonly number[], minSampleMs: number): number {
  if (minSampleMs <= 0 || warmupAtN.length === 0) return 1;
  const typical = median(warmupAtN.slice(-K_ROUNDS));
  if (typical <= 0) return K_MAX;
  return clamp(Math.ceil(minSampleMs / typical), 1, K_MAX);
}

/** The memory-bound reference load: a `Map` from the id of each item to the item. */
function referenceLoad(items: readonly ReferenceItem[]): number {
  const byId = new Map<string, ReferenceItem>();
  for (const item of items) byId.set(item.id, item);
  return byId.size;
}

/** Keeps the result of the reference load alive, so the engine cannot drop the work. */
const loadSink = { value: 0 };

function syntheticItems(count: number): readonly ReferenceItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `r${i}`,
    rect: { x: i, y: i, width: 10, height: 10 },
  }));
}

/** The items of the reference load at both sizes: the case's `referenceItems`, else `markings` at the case's factor, else synthetic. */
function resolveReferenceItems<P extends object>(
  sizes: SizePair<P>,
  n: number,
  factor: number,
  pick: ((p: P) => readonly ReferenceItem[]) | undefined,
): SizePair<readonly ReferenceItem[]> {
  if (pick) return [pick(sizes[0]), pick(sizes[1])];
  const small = (sizes[0] as { markings?: unknown }).markings;
  const large = (sizes[1] as { markings?: unknown }).markings;
  if (
    Array.isArray(small) &&
    Array.isArray(large) &&
    large.length === factor * small.length
  ) {
    return [small as readonly ReferenceItem[], large as readonly ReferenceItem[]];
  }
  return [syntheticItems(n), syntheticItems(n * factor)];
}

/** One timed sample of the reference load: k calls, one clock pair. */
function timeReference(
  items: readonly ReferenceItem[],
  k: number,
  now: () => number,
): number {
  const start = now();
  for (let j = 0; j < k; j++) loadSink.value += referenceLoad(items);
  return (now() - start) / k;
}

/** One timed sample of the case: k fresh versions prepared outside the timing, one clock pair. */
function timeCase<P extends object>(
  p: P,
  k: number,
  prepare: ((p: P) => unknown) | undefined,
  run: (p: P) => unknown,
  now: () => number,
): number {
  const versions: P[] = [];
  for (let j = 0; j < k; j++) {
    const version = { ...p };
    prepare?.(version);
    versions.push(version);
  }
  const start = now();
  for (const version of versions) run(version);
  return (now() - start) / k;
}

async function timeCaseAsync<P extends object>(
  p: P,
  k: number,
  prepare: ((p: P) => unknown) | undefined,
  run: (p: P) => unknown,
  now: () => number,
): Promise<number> {
  const versions: P[] = [];
  for (let j = 0; j < k; j++) {
    const version = { ...p };
    await prepare?.(version);
    versions.push(version);
  }
  const start = now();
  for (const version of versions) await run(version);
  return (now() - start) / k;
}

/** What a batch measured: the case and the reference, one array of samples per size. */
interface BatchSamples {
  readonly caseMs: Samples;
  readonly referenceMs: Samples;
}

/** A batch with its ratios resolved. */
interface ScoredBatch {
  readonly smallMs: number;
  readonly largeMs: number;
  readonly ratio: number;
  readonly ratioQ1: number;
  readonly ratioQ3: number;
  readonly referenceRatio: number;
  readonly divisor: number;
  readonly calibratedRatio: number;
}

function scoreBatch(batch: BatchSamples, base: number | null): ScoredBatch {
  const [small, large] = batch.caseMs;
  const smallMs = median(small);
  const largeMs = median(large);
  const ratio = largeMs / Math.max(smallMs, 1e-6);
  const referenceRatio =
    median(batch.referenceMs[1]) / Math.max(median(batch.referenceMs[0]), 1e-6);
  const divisor = base === null ? 1 : clamp(referenceRatio / base, 1, DIVISOR_MAX);
  const pairRatios = small.map((s, i) => (large[i] ?? 0) / Math.max(s, 1e-6));
  return {
    smallMs,
    largeMs,
    ratio,
    ratioQ1: quartile(pairRatios, 0.25),
    ratioQ3: quartile(pairRatios, 0.75),
    referenceRatio,
    divisor,
    calibratedRatio: ratio / divisor,
  };
}

/** The batch with the lowest calibrated ratio (the first, on a tie). */
function lowest(scored: readonly ScoredBatch[]): ScoredBatch {
  return scored.reduce((best, b) =>
    b.calibratedRatio < best.calibratedRatio ? b : best,
  );
}

/** Another batch runs only while the lowest calibrated ratio is at the limit or above, up to 3 batches. */
function needsAnotherBatch(scored: readonly ScoredBatch[]): boolean {
  return scored.length < BATCHES_MAX && lowest(scored).calibratedRatio >= GROWTH_LIMIT;
}

function baseFor(n: number, ratios: Readonly<Record<number, number>>): number | null {
  const base = ratios[n];
  return base !== undefined && Number.isFinite(base) && base > 0 ? base : null;
}

function finalize(
  n: number,
  largeN: number,
  repeat: number,
  base: number | null,
  scored: readonly ScoredBatch[],
): GrowthResult {
  const counted = lowest(scored);
  return {
    n,
    largeN,
    smallMs: counted.smallMs,
    largeMs: counted.largeMs,
    ratio: counted.ratio,
    ratioQ1: counted.ratioQ1,
    ratioQ3: counted.ratioQ3,
    repeat,
    referenceRatio: counted.referenceRatio,
    referenceBase: base,
    divisor: counted.divisor,
    calibratedRatio: counted.calibratedRatio,
    batches: scored.map((b) => b.calibratedRatio),
  };
}

/**
 * Measures n and 4n: warms up equally at both (case and reference), chooses k, then runs batches of `runs` rounds, each round with a gc, the
 * case's pair and the reference pair in alternating order. Gives the calibrated ratio of the best batch.
 */
export function measureGrowth<P extends object>(options: GrowthOptions<P>): GrowthResult {
  const { build, run, prepare } = options;
  const { n, factor, warmup, runs, minSampleMs, now, collect, ratios } =
    resolveSettings(options);
  const largeN = n * factor;
  const sizes = [build(n), build(largeN)] as const;
  const items = resolveReferenceItems(sizes, n, factor, options.referenceItems);
  const warmCase: number[] = [];
  const warmReference: number[] = [];
  for (let i = 0; i < warmup; i++) {
    for (const idx of [0, 1] as const) {
      const ms = timeCase(sizes[idx], 1, prepare, run, now);
      if (idx === 0) warmCase.push(ms);
    }
    for (const idx of [0, 1] as const) {
      const ms = timeReference(items[idx], 1, now);
      if (idx === 0) warmReference.push(ms);
    }
  }
  const k = repeatCount(warmCase, minSampleMs);
  const kReference = repeatCount(warmReference, minSampleMs);
  const base = baseFor(n, ratios);
  const scored: ScoredBatch[] = [];
  do {
    const batch: BatchSamples = { caseMs: [[], []], referenceMs: [[], []] };
    for (let r = 0; r < runs; r++) {
      collect();
      for (const idx of pairOrder(r)) {
        batch.caseMs[idx].push(timeCase(sizes[idx], k, prepare, run, now));
      }
      for (const idx of pairOrder(r)) {
        batch.referenceMs[idx].push(timeReference(items[idx], kReference, now));
      }
    }
    scored.push(scoreBatch(batch, base));
  } while (needsAnotherBatch(scored));
  return finalize(n, largeN, k, base, scored);
}

function report(label: string, result: GrowthResult): void {
  const base =
    result.referenceBase === null
      ? 'no base'
      : `base ${result.referenceBase.toFixed(2)}×`;
  console.info(
    `growth · ${label}: n=${result.n} ${result.smallMs.toFixed(2)} ms · ` +
      `4n=${result.largeN} ${result.largeMs.toFixed(2)} ms · ratio ${result.ratio.toFixed(2)}× (limit ${GROWTH_LIMIT}×) · ` +
      `pairwise quartiles ${result.ratioQ1.toFixed(2)}–${result.ratioQ3.toFixed(2)}× · ` +
      `k=${result.repeat} · reference ${result.referenceRatio.toFixed(2)}× (${base}) → divisor ${result.divisor.toFixed(2)} · ` +
      `calibrated ${result.calibratedRatio.toFixed(2)}× · batches [${result.batches.map((b) => b.toFixed(2)).join(', ')}]`,
  );
}

/** Prints the line (so the CI log shows the slack) and requires the calibrated ratio < 6×. */
function assertLinear(label: string, result: GrowthResult): GrowthResult {
  report(label, result);
  expect(result.calibratedRatio, `${label}: 4n/n ratio`).toBeLessThan(GROWTH_LIMIT);
  return result;
}

/** Measures, prints so the CI log shows the slack, and requires the calibrated ratio < 6×. Returns the result. */
export function expectLinearGrowth<P extends object>(
  label: string,
  options: GrowthOptions<P>,
): GrowthResult {
  return assertLinear(label, measureGrowth(options));
}

/** Like `measureGrowth`, for an async operation (`await` on each run). */
export async function measureGrowthAsync<P extends object>(
  options: AsyncGrowthOptions<P>,
): Promise<GrowthResult> {
  const { build, run, prepare } = options;
  const { n, factor, warmup, runs, minSampleMs, now, collect, ratios } =
    resolveSettings(options);
  const largeN = n * factor;
  const sizes = [await build(n), await build(largeN)] as const;
  const items = resolveReferenceItems(sizes, n, factor, options.referenceItems);
  const warmCase: number[] = [];
  const warmReference: number[] = [];
  for (let i = 0; i < warmup; i++) {
    for (const idx of [0, 1] as const) {
      const ms = await timeCaseAsync(sizes[idx], 1, prepare, run, now);
      if (idx === 0) warmCase.push(ms);
    }
    for (const idx of [0, 1] as const) {
      const ms = timeReference(items[idx], 1, now);
      if (idx === 0) warmReference.push(ms);
    }
  }
  const k = repeatCount(warmCase, minSampleMs);
  const kReference = repeatCount(warmReference, minSampleMs);
  const base = baseFor(n, ratios);
  const scored: ScoredBatch[] = [];
  do {
    const batch: BatchSamples = { caseMs: [[], []], referenceMs: [[], []] };
    for (let r = 0; r < runs; r++) {
      collect();
      for (const idx of pairOrder(r)) {
        batch.caseMs[idx].push(await timeCaseAsync(sizes[idx], k, prepare, run, now));
      }
      for (const idx of pairOrder(r)) {
        batch.referenceMs[idx].push(timeReference(items[idx], kReference, now));
      }
    }
    scored.push(scoreBatch(batch, base));
  } while (needsAnotherBatch(scored));
  return finalize(n, largeN, k, base, scored);
}

/** Like `expectLinearGrowth`, for an async operation. */
export async function expectLinearGrowthAsync<P extends object>(
  label: string,
  options: AsyncGrowthOptions<P>,
): Promise<GrowthResult> {
  return assertLinear(label, await measureGrowthAsync(options));
}
