import type { LibraryReport } from '../model/library';

// Slices of the main thread (stage #4339, decision 3): the drawing proofs of a library run in short
// slices with real yields to the browser, so input and paint never wait for the whole proof. No
// Worker (the model would be duplicated in the single file) and no change to the CSP.

/** A slice runs steps until it reaches this many milliseconds, then yields. */
export const PROOF_SLICE_MS = 8;
/** `nextPaint` does not wait longer than this for a frame (a hidden tab never paints). */
const PAINT_FALLBACK_MS = 100;

/** The state of a library's drawing proofs, as the Catalog shows it. */
export interface ProofState {
  readonly status: 'pending' | 'running' | 'done' | 'failed';
  /** The level-2 report until `done` (and the issues known so far while running), then the full one. */
  readonly report: LibraryReport;
}

/**
 * Gives the browser a turn: a macrotask through `MessageChannel` (no nested-timer clamp), or
 * `setTimeout(0)` where it is missing. A microtask would not let it paint or handle input.
 */
export function yieldToBrowser(): Promise<void> {
  if (typeof MessageChannel === 'function') {
    return new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/**
 * Resolves after the browser painted what was just changed: an animation frame, then a yield,
 * raced with a short timer so a tab that does not paint (hidden) does not stall the caller.
 */
export function nextPaint(): Promise<void> {
  const frame =
    typeof requestAnimationFrame === 'function'
      ? new Promise<void>((resolve) => requestAnimationFrame(() => resolve())).then(
          yieldToBrowser,
        )
      : yieldToBrowser();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const fallback = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PAINT_FALLBACK_MS);
  });
  return Promise.race([frame, fallback]).finally(() => clearTimeout(timer));
}

export interface SliceDeps {
  /** Milliseconds clock (`performance.now`); injectable for tests. */
  readonly now?: () => number;
  /** The yield between slices (`yieldToBrowser`); injectable for tests. */
  readonly yieldNow?: () => Promise<void>;
  /** Checked before each step: `true` stops the run between steps. */
  readonly cancelled?: () => boolean;
  /** Called after each yield, before the next slice: whoever shows the progress publishes it. */
  readonly onSlice?: () => void;
}

/** Anything with a `next()` that runs one step and tells whether there was one (`LibraryProofSteps`). */
export interface Steppable {
  next(): boolean;
}

/**
 * Runs `steps` in slices: `next()` until a slice reaches `PROOF_SLICE_MS` or the steps end, then
 * yields and goes on. A step is never interrupted, and none starts after the cancel. Resolves
 * `done` when no step is left and `cancelled` when stopped (the same steps can be run again to
 * resume); a step that throws rejects.
 */
export async function runInSlices(
  steps: Steppable,
  deps: SliceDeps = {},
): Promise<'done' | 'cancelled'> {
  const now = deps.now ?? (() => performance.now());
  const yieldNow = deps.yieldNow ?? yieldToBrowser;
  const canceled = () => deps.cancelled?.() === true;
  let started = now();
  for (;;) {
    if (canceled()) return 'cancelled';
    if (!steps.next()) return 'done';
    if (now() - started < PROOF_SLICE_MS) continue;
    await yieldNow();
    // Canceled during the yield (a drop, a stop or another library at the head): publish nothing.
    if (canceled()) return 'cancelled';
    deps.onSlice?.();
    started = now();
  }
}
