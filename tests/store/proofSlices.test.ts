// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  nextPaint,
  PROOF_SLICE_MS,
  runInSlices,
  yieldToBrowser,
} from '../../src/store/proofSlices';

// Stage #4339, decision 3: the proofs run on the main thread in short slices with real yields.

/** A steps object of `count` steps, each one advancing the fake clock by `cost` ms. */
function fakeSteps(count: number, cost: number, clock: { t: number }) {
  let left = count;
  const calls: number[] = [];
  return {
    calls,
    next(): boolean {
      if (left === 0) return false;
      left -= 1;
      clock.t += cost;
      calls.push(clock.t);
      return true;
    },
  };
}

describe('runInSlices', () => {
  it('runs every step and reports it finished', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(5, 1, clock);
    const yieldNow = vi.fn(async () => undefined);
    const result = await runInSlices(steps, { now: () => clock.t, yieldNow });
    expect(result).toBe('done');
    expect(steps.calls).toHaveLength(5);
    expect(yieldNow).not.toHaveBeenCalled();
  });

  it('yields once a slice reaches 8 ms and never starts a step past it', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(10, 3, clock);
    const slices: number[] = [];
    const yieldNow = vi.fn(async () => {
      slices.push(steps.calls.length);
    });
    await runInSlices(steps, { now: () => clock.t, yieldNow });
    // 3 + 3 + 3 = 9 ms ≥ 8: the third step crosses the slice, so the yield comes right after it.
    expect(PROOF_SLICE_MS).toBe(8);
    expect(slices).toEqual([3, 6, 9]);
    expect(steps.calls).toHaveLength(10);
  });

  it('a slice with one step that alone crosses 8 ms yields after that step', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(3, 50, clock);
    const slices: number[] = [];
    await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => {
        slices.push(steps.calls.length);
      },
    });
    // The step is never interrupted; the yield comes after each one (the last yield is the cost of
    // not knowing whether more steps follow).
    expect(slices).toEqual([1, 2, 3]);
  });

  it('stops between steps when cancelled and reports it', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(10, 3, clock);
    let cancelled = false;
    const result = await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => {
        cancelled = true;
      },
      cancelled: () => cancelled,
    });
    expect(result).toBe('cancelled');
    expect(steps.calls).toHaveLength(3);
  });

  it('can be resumed on the same steps after a cancel', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(7, 3, clock);
    let stop = true;
    const first = await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => undefined,
      cancelled: () => stop && steps.calls.length >= 3,
    });
    expect(first).toBe('cancelled');
    stop = false;
    const second = await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => undefined,
    });
    expect(second).toBe('done');
    expect(steps.calls).toHaveLength(7);
  });

  it('calls onSlice after each yield so the state can be published', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(6, 4, clock);
    const onSlice = vi.fn();
    await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => undefined,
      onSlice,
    });
    expect(onSlice).toHaveBeenCalledTimes(3);
  });

  it('does not publish a slice when it was cancelled during the yield', async () => {
    const clock = { t: 0 };
    const steps = fakeSteps(6, 4, clock);
    const onSlice = vi.fn();
    let cancelled = false;
    const outcome = await runInSlices(steps, {
      now: () => clock.t,
      yieldNow: async () => {
        cancelled = true;
      },
      cancelled: () => cancelled,
      onSlice,
    });
    expect(outcome).toBe('cancelled');
    expect(onSlice).not.toHaveBeenCalled();
  });

  it('lets a throwing step reject', async () => {
    await expect(
      runInSlices(
        {
          next() {
            throw new Error('boom');
          },
        },
        { now: () => 0, yieldNow: async () => undefined },
      ),
    ).rejects.toThrow('boom');
  });
});

describe('yieldToBrowser', () => {
  it('resolves on a later macrotask, after the microtasks', async () => {
    const order: string[] = [];
    const yielded = yieldToBrowser().then(() => order.push('yield'));
    await Promise.resolve();
    order.push('microtask');
    await yielded;
    expect(order).toEqual(['microtask', 'yield']);
  });
});

describe('nextPaint', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('waits for an animation frame, then yields', async () => {
    let frame: (() => void) | undefined;
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      frame = cb;
      return 1;
    });
    let done = false;
    const painted = nextPaint().then(() => {
      done = true;
    });
    await yieldToBrowser();
    expect(done).toBe(false);
    frame?.();
    await painted;
    expect(done).toBe(true);
  });

  it('falls back after 100 ms when no frame comes (a hidden tab)', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    let done = false;
    const painted = nextPaint().then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(99);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(5);
    await painted;
    expect(done).toBe(true);
  });

  it('resolves with a yield where there is no requestAnimationFrame', async () => {
    vi.stubGlobal('requestAnimationFrame', undefined);
    await expect(nextPaint()).resolves.toBeUndefined();
  });
});
