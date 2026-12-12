import { describe, expect, it } from 'vitest';
import {
  FIT_PADDING,
  MAX_ZOOM,
  MIN_ZOOM,
  canvasToScreen,
  centerOn,
  fitRect,
  keepCenter,
  panBy,
  pinch,
  revealRect,
  screenToCanvas,
  WHEEL_ZOOM_STEP,
  wheelAction,
  zoomAt,
} from '../../src/canvas/viewport';
import { shortcutFor } from '../../src/app/shortcuts';

const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('viewport', () => {
  const v = { x: 100, y: 50, scale: 2 };

  it('converts screen ↔ canvas', () => {
    const p = { x: 10, y: 20 };
    expect(canvasToScreen(v, p)).toEqual({ x: 120, y: 90 });
    close(screenToCanvas(v, canvasToScreen(v, p)), p);
  });

  it('zoom keeps the point under the cursor fixed', () => {
    const anchor = { x: 300, y: 200 };
    const before = screenToCanvas(v, anchor);
    const zoomed = zoomAt(v, anchor, 1.5);
    expect(zoomed.scale).toBeCloseTo(3);
    close(screenToCanvas(zoomed, anchor), before);
  });

  it('zoom respects the limits', () => {
    expect(zoomAt(v, { x: 0, y: 0 }, 1e6).scale).toBe(MAX_ZOOM);
    expect(zoomAt(v, { x: 0, y: 0 }, 1e-9).scale).toBe(MIN_ZOOM);
  });

  it('pan shifts without changing the scale', () => {
    expect(panBy(v, 5, -5)).toEqual({ x: 105, y: 45, scale: 2 });
  });

  it('fits and centers the rectangle', () => {
    const fitted = fitRect(
      { x: 0, y: 0, width: 2000, height: 1000 },
      { width: 400, height: 800 },
      0,
    );
    expect(fitted.scale).toBeCloseTo(0.2);
    close(canvasToScreen(fitted, { x: 1000, y: 500 }), { x: 200, y: 400 });
    // With a margin, the rectangle fits inside it.
    const padded = fitRect(
      { x: 0, y: 0, width: 2000, height: 1000 },
      { width: 400, height: 800 },
      20,
    );
    expect(canvasToScreen(padded, { x: 0, y: 0 }).x).toBeCloseTo(20);
  });

  it('pinch: spreading the fingers zooms in around the midpoint', () => {
    const a0 = { x: 100, y: 100 };
    const b0 = { x: 200, y: 100 };
    const a1 = { x: 50, y: 100 };
    const b1 = { x: 250, y: 100 };
    const mid = { x: 150, y: 100 };
    const before = screenToCanvas(v, mid);
    const next = pinch(v, a0, b0, a1, b1);
    expect(next.scale).toBeCloseTo(4);
    close(screenToCanvas(next, mid), before);
  });

  it('pinch: moving both fingers together pans', () => {
    const next = pinch(
      v,
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 5 },
      { x: 15, y: 5 },
    );
    expect(next).toEqual({ x: 105, y: 55, scale: 2 });
  });
});

describe('wheelAction', () => {
  const ev = (o: Partial<Parameters<typeof wheelAction>[0]> = {}) => ({
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...o,
  });
  const factorOf = (a: ReturnType<typeof wheelAction>) =>
    a.kind === 'zoom' ? a.factor : NaN;

  it('a plain wheel pans by (−deltaX, −deltaY) and never zooms', () => {
    expect(wheelAction(ev({ deltaX: 12, deltaY: 40 }), false)).toEqual({
      kind: 'pan',
      dx: -12,
      dy: -40,
    });
  });

  it('Shift on a vertical-only wheel pans sideways; with a deltaX it does not swap', () => {
    expect(wheelAction(ev({ deltaY: 40, shiftKey: true }), false)).toEqual({
      kind: 'pan',
      dx: -40,
      dy: 0,
    });
    expect(wheelAction(ev({ deltaX: 5, deltaY: 40, shiftKey: true }), false)).toEqual({
      kind: 'pan',
      dx: -5,
      dy: -40,
    });
  });

  it('Ctrl and ⌘ with a 100 px click zoom ×1.25', () => {
    for (const k of ['ctrlKey', 'metaKey'] as const) {
      const a = wheelAction(ev({ deltaY: -100, [k]: true }), false);
      expect(factorOf(a)).toBeCloseTo(1.25, 3);
    }
  });

  it('a pinch-size Ctrl event zooms by exp(0.05)', () => {
    expect(factorOf(wheelAction(ev({ deltaY: -5, ctrlKey: true }), false))).toBeCloseTo(
      Math.exp(0.05),
      6,
    );
  });

  it('deltaMode 1 (lines) is 16× the pixels', () => {
    expect(wheelAction(ev({ deltaY: 3, deltaMode: 1 }), false)).toEqual({
      kind: 'pan',
      dx: -0,
      dy: -48,
    });
  });

  it('with the option on, a plain wheel zooms as before and Shift still pans', () => {
    expect(factorOf(wheelAction(ev({ deltaY: -100 }), true))).toBeCloseTo(
      Math.exp(100 * 0.0015),
      6,
    );
    expect(wheelAction(ev({ deltaY: 40, shiftKey: true }), true).kind).toBe('pan');
  });

  it('Alt changes nothing', () => {
    const base = ev({ deltaY: 40 });
    expect(wheelAction({ ...base, altKey: true } as typeof base, false)).toEqual(
      wheelAction(base, false),
    );
  });

  it('the Ctrl/⌘ click factor equals the Ctrl+= factor', () => {
    const key = shortcutFor({
      key: '=',
      code: 'Equal',
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
      altKey: false,
    });
    expect(key).toEqual({ kind: 'zoom', factor: WHEEL_ZOOM_STEP });
  });
});

describe('center', () => {
  const size = { width: 400, height: 800 };

  it('keeps the zoom when the rectangle fits well', () => {
    const v = centerOn(
      { x: 0, y: 0, scale: 1 },
      { x: 100, y: 100, width: 200, height: 200 },
      size,
    );
    expect(v).toEqual({ x: 0, y: 200, scale: 1 });
  });

  it('adjusts the zoom for rectangles that are too large or too small', () => {
    const big = centerOn(
      { x: 0, y: 0, scale: 1 },
      { x: 0, y: 0, width: 800, height: 100 },
      size,
    );
    expect(big.scale).toBeCloseTo(0.25);
    const small = centerOn(
      { x: 0, y: 0, scale: 1 },
      { x: 0, y: 0, width: 10, height: 10 },
      size,
    );
    expect(small.scale).toBeCloseTo(20);
    expect(small.x).toBeCloseTo(200 - 5 * 20);
  });

  // Finding 2.3 of round #812 (stage #294, R25.20): a click on a Marking tree row calls
  // `centerSelection()` -> `centerOn()`, which re-zooms when the marking is under 15% or over 80% of
  // the canvas. It is the documented behavior (same on `main`); the script presses Shift+2 after it.
  it('re-zooms a ruler-3.05 view when the rectangle is outside 15%–80% of the canvas', () => {
    const wide = { width: 1000, height: 700 };
    const tooSmall = centerOn(
      { x: 0, y: 0, scale: 3.05 },
      { x: 100, y: 100, width: 44, height: 26 },
      wide,
    );
    expect(tooSmall.scale).not.toBeCloseTo(3.05);
    const tooBig = centerOn(
      { x: 0, y: 0, scale: 3.05 },
      { x: 100, y: 100, width: 300, height: 100 },
      wide,
    );
    expect(tooBig.scale).toBeCloseTo((3.05 * 0.5) / ((300 * 3.05) / 1000));
    expect(tooBig.scale).toBeLessThan(3.05);
    const fits = centerOn(
      { x: 0, y: 0, scale: 3.05 },
      { x: 100, y: 100, width: 150, height: 100 },
      wide,
    );
    expect(fits.scale).toBe(3.05);
  });
});

describe('revealRect', () => {
  const size = { width: 400, height: 300 };
  const v = { x: 0, y: 0, scale: 1 };

  it('already in view: returns the same view', () => {
    expect(revealRect(v, { x: 100, y: 100, width: 50, height: 50 }, size)).toBe(v);
  });

  it('out of view: minimal pan, without changing the zoom', () => {
    const r = revealRect(v, { x: 500, y: 100, width: 50, height: 50 }, size, 10);
    expect(r.scale).toBe(1);
    expect(r.x).toBe(400 - 10 - 550);
    expect(r.y).toBe(0);
    const left = revealRect(v, { x: -200, y: 100, width: 50, height: 50 }, size, 10);
    expect(left.x).toBe(210);
  });

  it('keepCenter keeps the center point (in canvas units) and the scale', () => {
    const from = { width: 800, height: 600 };
    const to = { width: 536, height: 480 };
    const next = keepCenter(v, from, to);
    expect(next.scale).toBe(v.scale);
    close(
      screenToCanvas(next, { x: to.width / 2, y: to.height / 2 }),
      screenToCanvas(v, { x: from.width / 2, y: from.height / 2 }),
    );
  });

  it('keepCenter without a size change returns the same viewport', () => {
    const size = { width: 800, height: 600 };
    expect(keepCenter(v, size, { ...size })).toBe(v);
  });
});

describe('fitRect with a reserved foot (fix CL1, 1.4)', () => {
  it('keeps the reserved pixels at the foot free and centers above them', () => {
    const rect = { x: 0, y: 0, width: 400, height: 400 };
    const size = { width: 800, height: 600 };
    const plain = fitRect(rect, size);
    const reserved = fitRect(rect, size, FIT_PADDING, 120);
    expect(reserved.scale).toBeLessThan(plain.scale);
    const bottom = reserved.y + rect.height * reserved.scale;
    expect(bottom).toBeLessThanOrEqual(size.height - 120 - FIT_PADDING + 1e-6);
    const top = reserved.y;
    expect(top).toBeGreaterThanOrEqual(FIT_PADDING - 1e-6);
  });
});
