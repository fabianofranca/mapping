// B2 (#5106, decision 8 of #5100): `inkOn`, the readable text color over any background (the prototype's algorithm).
import { describe, expect, it } from 'vitest';
import { inkOn } from '../../src/model/inkOn';

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function hue(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

function hueGap(a: string, b: string): number {
  const gap = Math.abs(hue(a) - hue(b));
  return Math.min(gap, 360 - gap);
}

const PASTELS = ['#FFD6D6', '#FFE8C2', '#FFF5BA', '#D4F5D4', '#CDE8FF', '#E6D9FF'];

describe('inkOn', () => {
  it.each(PASTELS)('the pastel fill %s gets a dark ink of the same hue', (fill) => {
    const ink = inkOn(fill);
    expect(ink).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
    expect(luminance(ink)).toBeLessThan(luminance(fill));
    expect(hueGap(ink, fill)).toBeLessThan(6);
  });

  it.each(['#FFFFFF', '#000000', '#0F5C5C', '#D00000', '#808080', '#767676', '#FF0000'])(
    '%s gets an ink with contrast of 4.5:1 or more',
    (fill) => {
      expect(contrast(inkOn(fill), fill)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('a dark teal gets a light ink of the same hue, and a saturated red too', () => {
    for (const fill of ['#0F5C5C', '#D00000']) {
      const ink = inkOn(fill);
      expect(luminance(ink)).toBeGreaterThan(luminance(fill));
      expect(hueGap(ink, fill)).toBeLessThan(6);
    }
  });

  it('every #RRGGBB on a coarse sweep reaches 4.5:1', () => {
    const steps = [0, 51, 102, 153, 204, 255];
    for (const r of steps)
      for (const g of steps)
        for (const b of steps) {
          const fill = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          expect(contrast(inkOn(fill), fill), fill).toBeGreaterThanOrEqual(4.5);
        }
  });

  it('is case-insensitive and gives upper case', () => {
    expect(inkOn('#cdE8ff')).toBe(inkOn('#CDE8FF'));
  });

  it.each([undefined, null, '', 'red', '#FFF', '#GGGGGG', 12, true, {}])(
    'a non-color input (%j) gives the ink for #FFFFFF',
    (input) => {
      expect(inkOn(input)).toBe(inkOn('#FFFFFF'));
      expect(contrast(inkOn(input), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    },
  );
});
