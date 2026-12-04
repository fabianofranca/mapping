// The pure placement of a pasted block (stage #3249 CP1, decision 6).
import { describe, expect, it } from 'vitest';
import {
  PASTE_GAP,
  fits,
  placeBeside,
  placeInContainer,
  placeOnCanvas,
} from '../../src/model/pastePlacement';
import { rc } from '../support/pasteWorld';

const size = { width: 100, height: 50 };

describe('placeOnCanvas', () => {
  it('centers the block on the point when nothing is in the way', () => {
    expect(placeOnCanvas(size, { x: 500, y: 500 }, [rc(0, 0, 100, 100)])).toEqual({
      x: 450,
      y: 475,
    });
  });

  it('ignores where the block came from: only its extent counts', () => {
    const block = { x: 5000, y: 5000, ...size };
    expect(placeOnCanvas(block, { x: 50, y: 50 }, [rc(0, 0, 100, 100)])).not.toEqual({
      x: 0,
      y: 25,
    });
    expect(placeOnCanvas(block, { x: 500, y: 500 }, [rc(0, 0, 100, 100)])).toEqual({
      x: 450,
      y: 475,
    });
  });

  it('goes beside the edge nearest the point, at the gap, when it would overlap a screen', () => {
    const screen = rc(0, 0, 1000, 800);
    const at = placeOnCanvas(size, { x: 950, y: 400 }, [screen]);
    expect(at.x).toBe(1000 + PASTE_GAP);
    expect(at.y).toBe(375);
  });
});

describe('placeInContainer and fits', () => {
  const bounds = rc(0, 0, 400, 300);

  it('centers on a point inside, and on the container otherwise', () => {
    expect(placeInContainer(size, { x: 100, y: 100 }, bounds)).toEqual({ x: 50, y: 75 });
    expect(placeInContainer(size, { x: 900, y: 900 }, bounds)).toEqual({
      x: 150,
      y: 125,
    });
    expect(placeInContainer(size, null, bounds)).toEqual({ x: 150, y: 125 });
  });

  it('clamps inside the container, in whole units', () => {
    expect(placeInContainer(size, { x: 399, y: 299 }, bounds)).toEqual({
      x: 300,
      y: 250,
    });
    expect(placeInContainer(size, { x: 1, y: 1 }, bounds)).toEqual({ x: 0, y: 0 });
  });

  it('fits compares the extent only', () => {
    expect(fits(size, bounds)).toBe(true);
    expect(fits({ width: 401, height: 10 }, bounds)).toBe(false);
  });
});

describe('placeBeside', () => {
  const target = rc(100, 100, 50, 50);
  const area = rc(0, 0, 400, 300);

  it('goes to the right of the target at the gap, tops aligned', () => {
    expect(placeBeside({ size, target, obstacles: [], area, inContainer: true })).toEqual(
      {
        x: 150 + PASTE_GAP,
        y: 100,
      },
    );
  });

  it('goes to the nearest free spot of the area when a sibling is in the way', () => {
    const sibling = rc(166, 100, 100, 50);
    const at = placeBeside({
      size,
      target,
      obstacles: [sibling],
      area,
      inContainer: true,
    });
    expect(at).not.toEqual({ x: 166, y: 100 });
    const inside = at.x >= 0 && at.y >= 0 && at.x + 100 <= 400 && at.y + 50 <= 300;
    expect(inside).toBe(true);
  });

  it('is clamped inside the area of a container with no room, and leaves it on the canvas', () => {
    const full = rc(0, 0, 400, 300);
    const crowded = { size, target: full, obstacles: [], area: full };
    expect(placeBeside({ ...crowded, inContainer: true })).toEqual({ x: 300, y: 0 });
    const out = placeBeside({ ...crowded, inContainer: false });
    expect(out.x >= 400 || out.y >= 300).toBe(true);
  });
});
