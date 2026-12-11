// The long-press timer of one touch press (decision 12 of #4733). The pointer arms it on a
// single touch `pointerdown`; moving past the touch slop, a second pointer, the release and
// the cancel disarm it. The clock is injected so tests do not wait.
import type { Point } from '../viewport';
import { LONG_PRESS_MS, TOUCH_DRAG_THRESHOLD } from './touch';

export interface LongPressClock {
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
}

const REAL_CLOCK: LongPressClock = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class LongPress {
  private timer: unknown = null;
  private origin: Point | null = null;

  constructor(
    private readonly onFire: () => void,
    private readonly clock: LongPressClock = REAL_CLOCK,
  ) {}

  /** Starts counting from a press at `at` (screen); a running count restarts. */
  arm(at: Point): void {
    this.disarm();
    this.origin = at;
    this.timer = this.clock.set(() => {
      this.timer = null;
      this.origin = null;
      this.onFire();
    }, LONG_PRESS_MS);
  }

  /** The finger moved to `to`: past the slop it is not a long press. */
  move(to: Point): void {
    const o = this.origin;
    if (o && Math.hypot(to.x - o.x, to.y - o.y) >= TOUCH_DRAG_THRESHOLD) this.disarm();
  }

  /** Second pointer, release, cancel or destroy. */
  disarm(): void {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = null;
    this.origin = null;
  }
}
