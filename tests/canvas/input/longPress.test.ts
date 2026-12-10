import { describe, expect, it, vi } from 'vitest';
import { LongPress, type LongPressClock } from '../../../src/canvas/input/longPress';
import { LONG_PRESS_MS, TOUCH_DRAG_THRESHOLD } from '../../../src/canvas/input/touch';

/** A manual clock: `advance(ms)` runs the due timers. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: LongPressClock = {
    set: (fn, ms) => {
      timers.set(next, { at: now + ms, fn });
      return next++;
    },
    clear: (id) => void timers.delete(id as number),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, t] of [...timers]) {
      if (t.at <= now) {
        timers.delete(id);
        t.fn();
      }
    }
  };
  return { clock, advance };
}

const setup = () => {
  const { clock, advance } = fakeClock();
  const fire = vi.fn();
  const press = new LongPress(fire, clock);
  return { press, fire, advance };
};

describe('LongPress', () => {
  it('fires once after LONG_PRESS_MS', () => {
    const { press, fire, advance } = setup();
    press.arm({ x: 5, y: 5 });
    advance(LONG_PRESS_MS - 1);
    expect(fire).not.toHaveBeenCalled();
    advance(1);
    advance(LONG_PRESS_MS * 3);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('a move past the slop disarms it; a small one does not', () => {
    const { press, fire, advance } = setup();
    press.arm({ x: 0, y: 0 });
    press.move({ x: TOUCH_DRAG_THRESHOLD - 1, y: 0 });
    advance(LONG_PRESS_MS);
    expect(fire).toHaveBeenCalledTimes(1);
    const other = setup();
    other.press.arm({ x: 0, y: 0 });
    other.press.move({ x: TOUCH_DRAG_THRESHOLD, y: 0 });
    other.advance(LONG_PRESS_MS * 2);
    expect(other.fire).not.toHaveBeenCalled();
  });

  it('disarm (second pointer, release or cancel) before the time stops it', () => {
    const { press, fire, advance } = setup();
    press.arm({ x: 0, y: 0 });
    advance(LONG_PRESS_MS - 10);
    press.disarm();
    advance(LONG_PRESS_MS);
    expect(fire).not.toHaveBeenCalled();
  });

  it('arming again restarts the time', () => {
    const { press, fire, advance } = setup();
    press.arm({ x: 0, y: 0 });
    advance(LONG_PRESS_MS - 10);
    press.arm({ x: 0, y: 0 });
    advance(LONG_PRESS_MS - 10);
    expect(fire).not.toHaveBeenCalled();
    advance(10);
    expect(fire).toHaveBeenCalledTimes(1);
  });
});
