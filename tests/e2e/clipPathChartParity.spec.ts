// CL2 and CL4 of #3436: Konva × MCP raster parity of a frame's `clipPath` and of the `polyline` node (the Line chart's two
// linear series and the Sparkline's smooth curve with a gap), in a real Chromium. The Ticket (an evenodd path
// with a hole, the frame's own gray fill whole outside it) and the Cutout (a speech bubble mirrored in `rtl`, with a
// slot that crosses the path's edge) of `tests/fixtures/clip-path-chart/`, drawn by the app's canvas (Konva,
// `renderScene`) and by the MCP raster (`paintScene`), over white, at 100% and 400%, and compared pixel by pixel with
// the tolerances of `blendParity.spec.ts`, plus the color at probe points inside the path, in the hole and outside it.
// A Tile in the Cutout's slot that crosses the circle is drawn whole in both (decision 6: the path does not cut a
// slot's child marking). Does not open the app: mounts Konva on a blank page (like `blendParity.spec.ts`).
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { build, type Plugin } from 'esbuild';

const CHANNEL_TOLERANCE = 24;
const MAX_MEAN_DIFF = 1.5;
const MAX_OUTLIER_SHARE = 0.03;
/** The two renderers' colors at a probe point away from an edge (8-bit rounding). */
const PROBE_TOLERANCE = 4;

const ENTRY = `
import Konva from 'konva/lib/Core';
import { Layer } from 'konva/lib/Layer';
import { Stage } from 'konva/lib/Stage';
import { renderScene } from './src/canvas/components/renderScene';
import { approximateMeasurer, instantiate } from './src/model/components/instantiate';
import { createRaster } from './mcp/image/raster';
import { paintScene } from './mcp/image/sceneRaster';
Konva.autoDrawEnabled = false;
// Instantiates each item (component, values, rect) and draws them in order on Konva and on the raster at \`zoom\`,
// over white; returns the pixel comparison (per channel) and the color of each renderer at the probe points.
window.draw = (items, width, height, zoom, tolerance, probes) => {
  const scenes = items.map((item) => ({
    root: instantiate(item.component, item.values, item.rect, { measure: approximateMeasurer }).root,
    warnings: [],
  }));
  const w = width * zoom; const h = height * zoom;
  const host = document.body.appendChild(document.createElement('div'));
  const stage = new Stage({ container: host, width: w, height: h });
  stage.scale({ x: zoom, y: zoom });
  const layer = new Layer();
  stage.add(layer);
  for (const scene of scenes) layer.add(renderScene(scene).root);
  layer.draw();
  const data = layer.getCanvas()._canvas.getContext('2d').getImageData(0, 0, w, h).data;
  host.remove();
  const target = createRaster(w, h);
  target.data.fill(255);
  paintScene(target, scenes, approximateMeasurer, { clip: { x: 0, y: 0, width: w, height: h }, scaleX: zoom, scaleY: zoom });
  const konva = new Uint8ClampedArray(w * h * 3);
  const raster = new Uint8ClampedArray(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) {
      konva[i * 3 + c] = Math.round(data[i * 4 + c] * a + 255 * (1 - a));
      raster[i * 3 + c] = target.data[i * 4 + c];
    }
  }
  let sum = 0; let outliers = 0; let max = 0;
  for (let i = 0; i < w * h; i++) {
    let off = false;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(konva[i * 3 + c] - raster[i * 3 + c]);
      sum += d; max = Math.max(max, d);
      if (d > tolerance) off = true;
    }
    if (off) outliers++;
  }
  const at = (px, p) => { const i = (Math.round(p.y * zoom) * w + Math.round(p.x * zoom)) * 3; return [px[i], px[i + 1], px[i + 2]]; };
  return {
    meanDiff: sum / (w * h * 3),
    outlierShare: outliers / (w * h),
    maxDiff: max,
    konva: probes.map((p) => at(konva, p)),
    raster: probes.map((p) => at(raster, p)),
  };
};
`;

const stubFonts: Plugin = {
  name: 'font-stub',
  setup(b) {
    b.onResolve({ filter: /^font:/ }, (args) => ({
      path: args.path,
      namespace: 'font-stub',
    }));
    b.onLoad({ filter: /.*/, namespace: 'font-stub' }, () => ({
      contents: 'export default new Uint8Array(0);',
      loader: 'js',
    }));
  },
};

let bundle = '';

type Rgb = [number, number, number];
type Point = { x: number; y: number };
type Json = Record<string, unknown>;
type Item = { component: Json; values: Json; rect: Json };
type Drawn = {
  meanDiff: number;
  outlierShare: number;
  maxDiff: number;
  konva: Rgb[];
  raster: Rgb[];
};
type Window = {
  draw: (
    items: Item[],
    width: number,
    height: number,
    zoom: number,
    tolerance: number,
    probes: Point[],
  ) => Drawn;
};

const component = (name: string): Json =>
  JSON.parse(
    readFileSync(`tests/fixtures/clip-path-chart/components/${name}.json`, 'utf8'),
  ) as Json;

const WHITE: Rgb = [255, 255, 255];
const GRAY: Rgb = [0xd1, 0xd5, 0xdb];
const BLUE: Rgb = [0x25, 0x63, 0xeb];
const GREEN: Rgb = [0x16, 0xa3, 0x4a];
const PINK: Rgb = [0xdb, 0x27, 0x77];
const RED: Rgb = [0xdc, 0x26, 0x26];
/** `#2563EB40` over white (the Line chart's revenue area) and `#7C3AED33` over white (the Sparkline's area). */
const BLUE_AREA: Rgb = [200, 216, 250];
const VIOLET: Rgb = [0x7c, 0x3a, 0xed];
const VIOLET_AREA: Rgb = [229, 216, 251];

async function draw(
  page: Page,
  items: Item[],
  size: { width: number; height: number },
  zoom: number,
  probes: Point[],
): Promise<Drawn> {
  if (bundle === '') {
    const result = await build({
      stdin: { contents: ENTRY, resolveDir: process.cwd(), loader: 'ts' },
      bundle: true,
      write: false,
      format: 'iife',
      plugins: [stubFonts],
    });
    bundle = result.outputFiles[0]!.text;
  }
  await page.setContent('<body></body>');
  await page.addScriptTag({ content: bundle });
  return page.evaluate(
    ([i, w, h, z, tolerance, p]) =>
      (window as unknown as Window).draw(
        i as Item[],
        w as number,
        h as number,
        z as number,
        tolerance as number,
        p as Point[],
      ),
    [items, size.width, size.height, zoom, CHANNEL_TOLERANCE, probes] as const,
  );
}

function expectParity(drawn: Drawn, expected: Rgb[]): void {
  expect(drawn.meanDiff).toBeLessThanOrEqual(MAX_MEAN_DIFF);
  expect(drawn.outlierShare).toBeLessThanOrEqual(MAX_OUTLIER_SHARE);
  // The renderers agree at each probe, and both are the color the fixture says (not two wrong draws that match).
  expected.forEach((color, p) => {
    for (let c = 0; c < 3; c++) {
      expect(Math.abs(drawn.konva[p]![c]! - color[c]!)).toBeLessThanOrEqual(
        PROBE_TOLERANCE,
      );
      expect(Math.abs(drawn.raster[p]![c]! - color[c]!)).toBeLessThanOrEqual(
        PROBE_TOLERANCE,
      );
    }
  });
}

const TICKET: Item = {
  component: component('ticket'),
  values: {},
  rect: { x: 0, y: 0, width: 160, height: 96 },
};
const CUTOUT: Item = {
  component: component('cutout'),
  values: {},
  rect: { x: 0, y: 0, width: 200, height: 120 },
};
/** The Tile in the Cutout's slot: the bubble sits at (52, 12) and the slot at (56, 0) in it, 40 × 40. */
const TILE: Item = {
  component: component('tile'),
  values: { color: '#DB2777' },
  rect: { x: 108, y: 12, width: 40, height: 40 },
};

/** The rows the component declares as its `preview`. */
const preview = (name: string): Json => (component(name) as { preview: Json }).preview;
const LINE_CHART: Item = {
  component: component('line-chart'),
  values: preview('line-chart'),
  rect: { x: 0, y: 0, width: 320, height: 160 },
};
const SPARKLINE: Item = {
  component: component('sparkline'),
  values: preview('sparkline'),
  rect: { x: 0, y: 0, width: 120, height: 32 },
};

for (const zoom of [1, 4]) {
  test.describe(`at ${zoom * 100}%`, () => {
    test('Ticket: the child is cut to the path with its hole, the gray fill stays whole', async ({
      page,
    }) => {
      const probes = [
        { x: 30, y: 48 },
        { x: 130, y: 20 },
        { x: 80, y: 48 },
        { x: 2, y: 2 },
        { x: 157, y: 93 },
      ];
      const drawn = await draw(page, [TICKET], { width: 160, height: 96 }, zoom, probes);
      expectParity(drawn, [BLUE, BLUE, GRAY, GRAY, GRAY]);
    });

    test('Cutout: the bubble is mirrored in rtl, the tail is at the bottom left', async ({
      page,
    }) => {
      // Center of the circle, the mirrored tail's centroid (22.5, 84) in the bubble, its unmirrored place (125.5, 84)
      // and a corner of the bubble: outside the path.
      const probes = [
        { x: 100, y: 56 },
        { x: 52 + 22, y: 12 + 84 },
        { x: 52 + 74, y: 12 + 84 },
        { x: 54, y: 14 },
      ];
      const drawn = await draw(page, [CUTOUT], { width: 200, height: 120 }, zoom, probes);
      expectParity(drawn, [GREEN, GREEN, WHITE, WHITE]);
    });

    test('Cutout with a Tile in the slot: the Tile crosses the circle and is drawn whole', async ({
      page,
    }) => {
      // A child marking is a drawing of its own (a separate scene root, as the app and the MCP compose it), so the
      // Cutout's path never reaches it. The Tile's corners at the slot's top are outside the circle (center
      // (100, 56), radius 40): a path that cut it would leave them white. (146, 14) is the Tile's top right and
      // (110, 14) its top left.
      const probes = [
        { x: 146, y: 14 },
        { x: 110, y: 14 },
        { x: 128, y: 32 },
        { x: 100, y: 80 },
      ];
      const drawn = await draw(
        page,
        [CUTOUT, TILE],
        { width: 200, height: 120 },
        zoom,
        probes,
      );
      expectParity(drawn, [PINK, PINK, PINK, GREEN]);
    });

    test('Line chart: the revenue line and area and the plain cost line, each on its own range', async ({
      page,
    }) => {
      // The revenue vertex (192, 32) on its blue line, the cost vertex (128, 68) on its red line (above the revenue
      // line there, so it is over white), the revenue area under its line at (100, 155), and the empty corner (40, 20).
      const probes = [
        { x: 192, y: 32 },
        { x: 128, y: 68 },
        { x: 100, y: 155 },
        { x: 40, y: 20 },
      ];
      const drawn = await draw(
        page,
        [LINE_CHART],
        { width: 320, height: 160 },
        zoom,
        probes,
      );
      expectParity(drawn, [BLUE, RED, BLUE_AREA, WHITE]);
    });

    test('Sparkline: a smooth curve on the pinned range, no overshoot, and a gap with nothing drawn', async ({
      page,
    }) => {
      // The flat peak (34, 4) on the line and (34, 1) above it, white (a curve that overshot would paint it); the area
      // under the first run at (20, 31); the gap between the runs at (68, 31) and (68, 10), white; and the area under
      // the second run at (100, 31).
      const probes = [
        { x: 34, y: 4 },
        { x: 34, y: 1 },
        { x: 20, y: 31 },
        { x: 68, y: 31 },
        { x: 68, y: 10 },
        { x: 100, y: 31 },
      ];
      const drawn = await draw(
        page,
        [SPARKLINE],
        { width: 120, height: 32 },
        zoom,
        probes,
      );
      expectParity(drawn, [VIOLET, WHITE, VIOLET_AREA, WHITE, WHITE, VIOLET_AREA]);
    });
  });
}
