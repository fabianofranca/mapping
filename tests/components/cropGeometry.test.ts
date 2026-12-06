import { describe, expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampSquare,
  clampZoom,
  initialSquare,
  moveSquare,
  zoomOf,
  zoomSquare,
} from '../../src/ui/people/cropGeometry';

const wide = { width: 400, height: 200 };
const tall = { width: 200, height: 400 };

describe('cropGeometry', () => {
  it('at 1x the frame is the shorter side, centered', () => {
    expect(initialSquare(wide)).toEqual({ x: 100, y: 0, size: 200 });
    expect(initialSquare(tall)).toEqual({ x: 0, y: 100, size: 200 });
  });

  it('keeps the zoom between 1x and 4x', () => {
    expect(clampZoom(0.2)).toBe(MIN_ZOOM);
    expect(clampZoom(9)).toBe(MAX_ZOOM);
    expect(clampZoom(Number.NaN)).toBe(MIN_ZOOM);
    expect(clampZoom(2)).toBe(2);
  });

  it('zooming shrinks the frame around its center', () => {
    const at2 = zoomSquare(initialSquare(wide), 2, wide);
    expect(at2).toEqual({ x: 150, y: 50, size: 100 });
    expect(zoomOf(at2, wide)).toBe(2);
    expect(zoomSquare(at2, 1, wide)).toEqual(initialSquare(wide));
  });

  it('zooming out near an edge moves the frame back inside the image', () => {
    const corner = { x: 0, y: 0, size: 50 };
    const out = zoomSquare(corner, 1, wide);
    expect(out).toEqual({ x: 0, y: 0, size: 200 });
  });

  it('moving never leaves the image', () => {
    const sq = { x: 150, y: 50, size: 100 };
    expect(moveSquare(sq, 1000, 1000, wide)).toEqual({ x: 300, y: 100, size: 100 });
    expect(moveSquare(sq, -1000, -1000, wide)).toEqual({ x: 0, y: 0, size: 100 });
    expect(moveSquare(sq, 10, -5, wide)).toEqual({ x: 160, y: 45, size: 100 });
  });

  it('clamps a square that is too large or outside', () => {
    expect(clampSquare({ x: -5, y: 500, size: 900 }, wide)).toEqual({
      x: 0,
      y: 0,
      size: 200,
    });
  });
});
