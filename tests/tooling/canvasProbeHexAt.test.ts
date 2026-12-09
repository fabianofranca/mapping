import { describe, expect, it } from 'vitest';
import { hexAt, type DecodedImage } from '../e2e/canvasProbe';

/** A 4 x 2 crop whose pixel (x, y) has red = 10 * (y * 4 + x), green and blue 0. */
function crop(): DecodedImage {
  const data = new Uint8ClampedArray(4 * 2 * 4);
  for (let y = 0; y < 2; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      const i = (y * 4 + x) * 4;
      data[i] = 10 * (y * 4 + x);
      data[i + 3] = 255;
    }
  }
  return { width: 4, height: 2, data };
}

describe('canvasProbe hexAt', () => {
  it('reads the pixel a fractional coordinate rounds to', () => {
    expect(hexAt(crop(), 2.4, 1.4)).toBe('#3C0000');
    expect(hexAt(crop(), 2.6, 0.6)).toBe('#460000');
  });

  it('rejects a coordinate that rounds past the last column with the outside message, not another row', () => {
    expect(() => hexAt(crop(), 3.6, 0)).toThrow(/outside the 4 x 2 crop/);
  });

  it('rejects a coordinate that rounds past the last row with the outside message, not a TypeError', () => {
    expect(() => hexAt(crop(), 0, 1.6)).toThrow(/outside the 4 x 2 crop/);
  });
});
