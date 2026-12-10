import type { CDPSession, Page } from '@playwright/test';
import type { Point } from './helpers';

// Touch helpers for the e2e (stage #4733). The context needs `hasTouch: true`
// (`test.use({ hasTouch: true })`); the events go through the DevTools protocol, so the page sees
// real `pointerType: 'touch'` pointers (Playwright's own `touchscreen` only taps).

/** The fingers on the screen, by id; each call sends the whole set, as the protocol expects. */
export class Fingers {
  private constructor(private readonly cdp: CDPSession) {}

  static async attach(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  private send(
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    points: readonly Point[],
  ): Promise<unknown> {
    return this.cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
    });
  }

  /** Puts fingers down at `points` (one per finger). */
  down(...points: Point[]): Promise<unknown> {
    return this.send('touchStart', points);
  }

  /** Moves the fingers to `points`. */
  move(...points: Point[]): Promise<unknown> {
    return this.send('touchMove', points);
  }

  /** Lifts all the fingers. */
  up(): Promise<unknown> {
    return this.send('touchEnd', []);
  }

  /** A quick touch. */
  async tap(at: Point): Promise<void> {
    await this.down(at);
    await this.up();
  }

  /** Presses and keeps still for `ms` (longer than the long-press time), then releases when `release`. */
  async hold(at: Point, ms = 700, release = true): Promise<void> {
    await this.down(at);
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (release) await this.up();
  }

  /** Moves from `from` to `to` in steps, with the finger already down. */
  async glide(from: Point, to: Point, steps = 8): Promise<void> {
    for (let i = 1; i <= steps; i++) {
      await this.move({
        x: from.x + ((to.x - from.x) * i) / steps,
        y: from.y + ((to.y - from.y) * i) / steps,
      });
    }
  }

  /** A finger drag: down, glide, up. With `holdMs`, it stays still first (a long press). */
  async drag(from: Point, to: Point, holdMs = 0): Promise<void> {
    await this.down(from);
    if (holdMs > 0) await new Promise((resolve) => setTimeout(resolve, holdMs));
    await this.glide(from, to);
    await this.up();
  }

  /** Two fingers moving apart (a pinch out) around `center`. */
  async pinch(center: Point, from = 20, to = 80, steps = 8): Promise<void> {
    await this.down(
      { x: center.x - from, y: center.y },
      { x: center.x + from, y: center.y },
    );
    for (let i = 1; i <= steps; i++) {
      const d = from + ((to - from) * i) / steps;
      await this.move({ x: center.x - d, y: center.y }, { x: center.x + d, y: center.y });
    }
    await this.up();
  }
}
