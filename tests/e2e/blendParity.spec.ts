// FB2 of #3131: Konva × MCP raster parity of `blendMode`, in a real Chromium. One frame per mode with a
// colored fill and a translucent child of another color in that mode, drawn by the app's canvas (Konva, the
// `globalCompositeOperation` of `renderScene`) and by the MCP raster (`paintScene`, the blend formulas of
// `mcp/image/blendModes.ts`), over white, at 100% and 400%, and compared pixel by pixel with the same
// tolerances as `richRunsParity.spec.ts`, plus the color at the center of the overlap, where the mode shows.
// Does not open the app: mounts Konva on a blank page (like `richRunsParity.spec.ts`).
import { expect, test, type Page } from '@playwright/test';
import { build, type Plugin } from 'esbuild';

const CHANNEL_TOLERANCE = 24;
const MAX_MEAN_DIFF = 1.5;
const MAX_OUTLIER_SHARE = 0.03;
/** The two renderers' colors at the overlap's center (8-bit rounding of the two blend implementations). */
const CENTER_TOLERANCE = 4;

const ENTRY = `
import Konva from 'konva/lib/Core';
import { Layer } from 'konva/lib/Layer';
import { Stage } from 'konva/lib/Stage';
import { renderScene } from './src/canvas/components/renderScene';
import { approximateMeasurer, instantiate } from './src/model/components/instantiate';
import { createRaster } from './mcp/image/raster';
import { paintScene } from './mcp/image/sceneRaster';
Konva.autoDrawEnabled = false;
// Instantiates the component and draws it on Konva and on the raster at \`zoom\`, over white; returns the
// pixel comparison (per channel) and the ink box (non-white pixels) of each.
window.draw = (component, values, width, height, zoom, tolerance, sample) => {
  const { root } = instantiate(component, values, { x: 0, y: 0, width, height }, { measure: approximateMeasurer });
  const scene = { root, warnings: [] };
  const w = width * zoom; const h = height * zoom;
  const host = document.body.appendChild(document.createElement('div'));
  const stage = new Stage({ container: host, width: w, height: h });
  stage.scale({ x: zoom, y: zoom });
  const layer = new Layer();
  stage.add(layer);
  layer.add(renderScene(scene).root);
  layer.draw();
  const data = layer.getCanvas()._canvas.getContext('2d').getImageData(0, 0, w, h).data;
  host.remove();
  const target = createRaster(w, h);
  target.data.fill(255);
  paintScene(target, [scene], approximateMeasurer, { clip: { x: 0, y: 0, width: w, height: h }, scaleX: zoom, scaleY: zoom });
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
  const at = (px) => { const i = (Math.round(sample.y * zoom) * w + Math.round(sample.x * zoom)) * 3; return [px[i], px[i + 1], px[i + 2]]; };
  return {
    meanDiff: sum / (w * h * 3),
    outlierShare: outliers / (w * h),
    maxDiff: max,
    konvaCenter: at(konva),
    rasterCenter: at(raster),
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
type Drawn = {
  meanDiff: number;
  outlierShare: number;
  maxDiff: number;
  konvaCenter: Rgb;
  rasterCenter: Rgb;
};
type Window = {
  draw: (
    c: object,
    v: object,
    w: number,
    h: number,
    zoom: number,
    tolerance: number,
    sample: { x: number; y: number },
  ) => Drawn;
};

type Json = Record<string, unknown>;

const SIZE = { width: 200, height: 40 };
/** The center of the child rect: padding 8 + half of its 100 × 24. */
const CENTER = { x: 58, y: 20 };

const MODES = [
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;

/** A frame filled with orange and, inside it, a translucent teal rect in `mode`. */
function component(mode: string): Json {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'blend-parity',
    name: 'Blend parity',
    size: SIZE,
    template: {
      type: 'frame',
      name: 'root',
      fill: '#c86432',
      layout: { type: 'row', align: 'center', gap: 0, padding: [8, 8] },
      children: [
        {
          type: 'rect',
          name: 'shape',
          width: 100,
          height: 24,
          fill: '#64c896',
          opacity: 0.8,
          blendMode: mode,
        },
      ],
    },
  };
}

async function draw(page: Page, file: Json, zoom: number): Promise<Drawn> {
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
    ([c, w, h, z, tolerance, sample]) =>
      (window as unknown as Window).draw(
        c as object,
        {},
        w as number,
        h as number,
        z as number,
        tolerance as number,
        sample as { x: number; y: number },
      ),
    [file, SIZE.width, SIZE.height, zoom, CHANNEL_TOLERANCE, CENTER] as const,
  );
}

function expectParity(drawn: Drawn): void {
  expect(drawn.meanDiff).toBeLessThanOrEqual(MAX_MEAN_DIFF);
  expect(drawn.outlierShare).toBeLessThanOrEqual(MAX_OUTLIER_SHARE);
  for (let c = 0; c < 3; c++) {
    expect(Math.abs(drawn.konvaCenter[c]! - drawn.rasterCenter[c]!)).toBeLessThanOrEqual(
      CENTER_TOLERANCE,
    );
  }
}

for (const zoom of [1, 4]) {
  test.describe(`at ${zoom * 100}%`, () => {
    for (const mode of MODES) {
      test(`${mode}: Konva and raster match, and the mode changes the overlap`, async ({
        page,
      }) => {
        const drawn = await draw(page, component(mode), zoom);
        expectParity(drawn);
        // The blend shows: the overlap is not what the plain translucent paint gives.
        const plain = await draw(page, component('normal'), zoom);
        const moved = Math.max(
          ...[0, 1, 2].map((c) =>
            Math.abs(drawn.konvaCenter[c]! - plain.konvaCenter[c]!),
          ),
        );
        expect(moved).toBeGreaterThan(8);
      });
    }

    test('normal: Konva and raster match', async ({ page }) => {
      expectParity(await draw(page, component('normal'), zoom));
    });
  });
}
