// Format 4, stage #3436 (CL4, decision 12): `curve: "smooth"`, the monotone cubic in x of Fritsch–Carlson
// (d3's `curveMonotoneX`). `monotonePath` is pure: mapped points in, path data out.
import { describe, expect, it } from 'vitest';
import { monotonePath } from '../../../src/model/components/monotoneCurve';

const p = (x: number, y: number) => ({ x, y });

interface Cubic {
  readonly from: readonly [number, number];
  readonly c1: readonly [number, number];
  readonly c2: readonly [number, number];
  readonly to: readonly [number, number];
}

/** The cubic segments of `M x y C … C …` path data (an `L` is a segment with its controls on the chord). */
function segments(d: string): Cubic[] {
  const out: Cubic[] = [];
  let at: [number, number] = [0, 0];
  for (const part of d.match(/[MLC][^MLC]*/g) ?? []) {
    const n = part.slice(1).trim().split(/\s+/).map(Number);
    if (part[0] === 'M') at = [n[0] as number, n[1] as number];
    else if (part[0] === 'L') {
      const to: [number, number] = [n[0] as number, n[1] as number];
      out.push({ from: at, c1: at, c2: to, to });
      at = to;
    } else {
      const to: [number, number] = [n[4] as number, n[5] as number];
      out.push({
        from: at,
        c1: [n[0] as number, n[1] as number],
        c2: [n[2] as number, n[3] as number],
        to,
      });
      at = to;
    }
  }
  return out;
}

const bezier = (a: number, b: number, c: number, d: number, t: number): number =>
  (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;

describe('monotonePath', () => {
  const peak = [p(0, 0), p(10, 40), p(20, 90), p(30, 30), p(40, 30), p(50, 60)];

  it('starts at the first point and ends at the last, through every point', () => {
    const cubics = segments(monotonePath(peak));
    expect(cubics).toHaveLength(5);
    expect(cubics[0]?.from).toEqual([0, 0]);
    expect(cubics.map((c) => c.to)).toEqual(peak.slice(1).map((q) => [q.x, q.y]));
    for (let i = 1; i < cubics.length; i++)
      expect(cubics[i]?.from).toEqual(cubics[i - 1]?.to);
  });

  it('never overshoots between two points, on a series with a peak and a flat stretch', () => {
    for (const c of segments(monotonePath(peak))) {
      const lo = Math.min(c.from[1], c.to[1]);
      const hi = Math.max(c.from[1], c.to[1]);
      for (let i = 0; i <= 20; i++) {
        const y = bezier(c.from[1], c.c1[1], c.c2[1], c.to[1], i / 20);
        expect(y).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(y).toBeLessThanOrEqual(hi + 1e-9);
      }
    }
  });

  it('keeps x increasing along a segment', () => {
    for (const c of segments(monotonePath(peak))) {
      const xs = [0, 0.25, 0.5, 0.75, 1].map((t) =>
        bezier(c.from[0], c.c1[0], c.c2[0], c.to[0], t),
      );
      for (let i = 1; i < xs.length; i++)
        expect(xs[i] as number).toBeGreaterThan(xs[i - 1] as number);
    }
  });

  it('has a horizontal tangent at the peak and across the flat stretch', () => {
    const [, , atPeak, flat] = segments(monotonePath(peak));
    expect(atPeak?.from[1]).toBe(90);
    expect((atPeak as Cubic).c1[1]).toBe(90);
    expect((atPeak as Cubic).c2[1]).toBe(30);
    expect((flat as Cubic).c1[1]).toBe(30);
    expect((flat as Cubic).c2[1]).toBe(30);
  });

  it('gives a straight segment for two points', () => {
    expect(monotonePath([p(0, 5), p(10, 25)])).toBe('M0 5 L10 25');
  });

  it('draws a segment whose x does not increase straight, and curves the rest', () => {
    const d = monotonePath([
      p(0, 0),
      p(10, 20),
      p(20, 10),
      p(20, 50),
      p(30, 40),
      p(40, 90),
    ]);
    expect(d).toContain('L20 50');
    expect(d).not.toMatch(/L20 10/);
    const cubics = segments(d);
    expect(cubics).toHaveLength(5);
    expect(cubics[2]).toMatchObject({ from: [20, 10], to: [20, 50] });
    expect(cubics[2]?.c1).toEqual([20, 10]);
    expect(cubics[0]?.c1).not.toEqual(cubics[0]?.from);
  });

  it('draws a decreasing x straight (a mirror is applied by the caller, not by the curve)', () => {
    expect(monotonePath([p(30, 0), p(20, 10), p(10, 5)])).toBe('M30 0 L20 10 L10 5');
  });

  it('flips every x with `flip`, controls included', () => {
    const plain = segments(monotonePath(peak));
    const flipped = segments(monotonePath(peak, (x) => 100 - x));
    flipped.forEach((c, i) => {
      const q = plain[i] as Cubic;
      const close = (got: readonly [number, number], want: readonly [number, number]) => {
        expect(got[0]).toBeCloseTo(want[0], 3);
        expect(got[1]).toBeCloseTo(want[1], 3);
      };
      close(c.c1, [100 - q.c1[0], q.c1[1]]);
      close(c.c2, [100 - q.c2[0], q.c2[1]]);
      close(c.to, [100 - q.to[0], q.to[1]]);
    });
  });

  it('keeps the numbers short', () => {
    expect(monotonePath([p(0, 0), p(1, 1 / 3), p(2, 1)])).not.toMatch(/\d\.\d{5}/);
  });
});
