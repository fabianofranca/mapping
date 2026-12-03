import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../src/model/components/componentFormat';
import type {
  ComponentFile,
  FieldValues,
} from '../../src/model/components/componentFormat';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { paintScene } from '../../mcp/image/sceneRaster';

// A frame's `clipPath` (stage #3436, decisions 3 to 5) in the MCP raster: the children go through the mask of the
// flattened path under its fill rule and the `viewBox` matrix (mirrored in `rtl`), inside the box clip when `clip`
// is true, axis-aligned and rotated. The frame's own fill stays whole.

const FIXTURE = 'tests/fixtures/clip-path-chart/components';
const fixture = (name: string): ComponentFile =>
  JSON.parse(readFileSync(`${FIXTURE}/${name}.json`, 'utf8')) as ComponentFile;

function draw(file: ComponentFile, values: FieldValues = {}): Raster {
  const { width, height } = file.size;
  const { root, warnings } = instantiate(
    file,
    values,
    { x: 0, y: 0, width, height },
    { measure: approximateMeasurer },
  );
  expect(warnings).toEqual([]);
  const raster = createRaster(width, height);
  paintScene(raster, [{ root }], approximateMeasurer, {
    scaleX: 1,
    scaleY: 1,
    clip: { x: 0, y: 0, width, height },
  });
  return raster;
}

const pixel = (raster: Raster, x: number, y: number): number[] => {
  const i = (y * raster.width + x) * 4;
  return [...raster.data.subarray(i, i + 4)];
};

function near(actual: number[], expected: number[], tolerance = 4): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, i) =>
    expect(Math.abs(value - expected[i]!)).toBeLessThanOrEqual(tolerance),
  );
}

const BLUE = [0x25, 0x63, 0xeb, 255];
const GRAY = [0xd1, 0xd5, 0xdb, 255];
const GREEN = [0x16, 0xa3, 0x4a, 255];

describe('MCP raster: frame clipPath', () => {
  describe('Ticket (evenodd path with a hole)', () => {
    const raster = draw(fixture('ticket'));

    it('a pixel inside the path is the child blue', () => {
      near(pixel(raster, 30, 48), BLUE);
      near(pixel(raster, 130, 20), BLUE);
    });

    it('a pixel in the hole is the frame gray: the child is cut, the fill is whole', () => {
      near(pixel(raster, 80, 48), GRAY);
      near(pixel(raster, 70, 48), GRAY);
    });

    it('a pixel in a corner outside the path is the frame gray', () => {
      near(pixel(raster, 2, 2), GRAY);
      near(pixel(raster, 157, 2), GRAY);
      near(pixel(raster, 2, 93), GRAY);
      near(pixel(raster, 157, 93), GRAY);
    });
  });

  describe('Cutout (mirrored speech bubble)', () => {
    const raster = draw(fixture('cutout'));
    // The 96 × 96 bubble sits at (52, 12): its local point (x, y) is (52 + x, 12 + y).

    it('paints the circle and leaves the outside of the bubble transparent', () => {
      near(pixel(raster, 100, 56), GREEN);
      expect(pixel(raster, 54, 14)[3]).toBe(0);
      expect(pixel(raster, 146, 14)[3]).toBe(0);
    });

    it('the tail sits at the bottom left: mirrored, not at the bottom right', () => {
      // The tail's centroid is (73.5, 84) in the viewBox: (22.5, 84) once mirrored, (125.5, 84) not mirrored.
      near(pixel(raster, 52 + 22, 12 + 84), GREEN);
      expect(pixel(raster, 52 + 74, 12 + 84)[3]).toBe(0);
    });
  });

  describe('a built component', () => {
    const component = (frame: Record<string, unknown>, child?: object): ComponentFile =>
      ({
        format: COMPONENT_FORMAT,
        formatVersion: 4,
        id: 'c',
        name: 'C',
        size: { width: 120, height: 120 },
        template: {
          type: 'frame',
          clip: false,
          layout: { type: 'none' },
          children: [
            {
              type: 'frame',
              name: 'f',
              width: 80,
              height: 80,
              layout: { type: 'none' },
              anchors: { left: 20, top: 20 },
              ...frame,
              children: [
                child ?? {
                  type: 'rect',
                  width: 80,
                  height: 80,
                  fill: '#16A34A',
                },
              ],
            },
          ],
        },
      }) as unknown as ComponentFile;

    const leftHalf = { d: 'M0 0H40V80H0Z', viewBox: [80, 80] };

    it('a rotated frame turns its clip with it (clip false and clip true)', () => {
      for (const clip of [false, true]) {
        const raster = draw(component({ rotation: 30, clip, clipPath: leftHalf }));
        // The box center is (60, 60). The local point (-20, 0) lands at (42.7, 50), the local (20, 0) at (77.3, 70).
        near(pixel(raster, 43, 50), GREEN);
        expect(pixel(raster, 77, 70)[3]).toBe(0);
        // Left of the center in the screen but on the right half of the turned box: an unturned clip would paint it.
        expect(pixel(raster, 58, 80)[3]).toBe(0);
        // The turned boundary through the center: just on its left side the pixel is painted.
        near(pixel(raster, 48, 66), GREEN);
      }
    });

    it('a frame scaled by 1.5 scales its clip with it', () => {
      const raster = draw(component({ scale: 1.5, clipPath: leftHalf }));
      // The box is 120 wide around the center (60, 60): the clip's right edge is at the center.
      near(pixel(raster, 20, 60), GREEN);
      expect(pixel(raster, 100, 60)[3]).toBe(0);
    });

    // A path that goes 20 units past the box on every side, and a child larger than the box.
    const wide = { d: 'M-20 -20H80V80H-20Z', viewBox: [60, 60] };
    const big = {
      type: 'rect',
      width: 100,
      height: 100,
      overflow: 'intended',
      fill: '#16A34A',
    };

    it('clip false: only the path clips, so a child larger than the box shows past it', () => {
      const raster = draw(
        component({ width: 60, height: 60, clip: false, clipPath: wide }, big),
      );
      // The box is (20..80); the path ends 20 past it (100); the child starts at the box's corner.
      near(pixel(raster, 90, 90), GREEN);
      expect(pixel(raster, 105, 105)[3]).toBe(0);
    });

    it('clip true: the box clips too (the intersection)', () => {
      const raster = draw(
        component({ width: 60, height: 60, clip: true, clipPath: wide }, big),
      );
      near(pixel(raster, 70, 70), GREEN);
      expect(pixel(raster, 90, 90)[3]).toBe(0);
    });

    it('a path with no area hides every child, and the frame fill stays', () => {
      const raster = draw(
        component({ fill: '#D1D5DB', clipPath: { d: 'M0 0', viewBox: [80, 80] } }),
      );
      near(pixel(raster, 60, 60), GRAY);
    });

    it('an rtl frame with mirror flips the path; ltr leaves it alone', () => {
      const clipPath = { ...leftHalf, mirror: true };
      const rtl = draw(component({ direction: 'rtl', clipPath }));
      near(pixel(rtl, 80, 60), GREEN);
      expect(pixel(rtl, 40, 60)[3]).toBe(0);
      const ltr = draw(component({ clipPath }));
      near(pixel(ltr, 40, 60), GREEN);
      expect(pixel(ltr, 80, 60)[3]).toBe(0);
    });
  });
});
