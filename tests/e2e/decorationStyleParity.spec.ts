// DS2 of #3287: the dotted and dashed text decoration of the app's canvas draws the same pattern as the MCP's PNG
// (`dotCenters` / `dashRanges` of `src/model/components/decoration.ts`), in a real Chromium. A black text line with an
// `underline` or a `line-through` decoration is drawn by `renderScene` at 100% and 400%; the ink of the decoration
// band is summed per pixel column (the alpha of the layer, no antialiasing guesswork) and its runs, in node units
// (pixels / zoom), must land within 1 px of the expected dots and dashes of the line, which restart at its left edge.
//
// The underline sits below the glyphs of `nnnn…` (no descenders), so its band is the last group of inked rows. The
// line-through of `nnnn…` would cross the glyph bodies, so it is drawn over periods instead: their ink sits on the
// baseline and the line, a quarter of the font size above it, is the first group of inked rows, apart from them.
// Does not open the app: mounts Konva on a blank page (like `richRunsParity.spec.ts`).
import { expect, test, type Page } from '@playwright/test';
import { build, type Plugin } from 'esbuild';
import { dashRanges, dotCenters } from '../../src/model/components/decoration';

const FONT_SIZE = 28;
const TOLERANCE = 1;

const ENTRY = `
import Konva from 'konva/lib/Core';
import { Layer } from 'konva/lib/Layer';
import { Stage } from 'konva/lib/Stage';
import { renderScene } from './src/canvas/components/renderScene';
import { approximateMeasurer, instantiate } from './src/model/components/instantiate';
Konva.autoDrawEnabled = false;
// Draws the component at \`zoom\` and returns the line's width and left edge (node units), the rows of the decoration
// band (the last group of inked rows for an underline, the first one for a line-through) and the summed alpha of each
// pixel column inside the band.
window.draw = (component, width, height, zoom, last) => {
  const { root } = instantiate(component, {}, { x: 0, y: 0, width, height }, { measure: approximateMeasurer });
  const w = width * zoom; const h = height * zoom;
  const host = document.body.appendChild(document.createElement('div'));
  const stage = new Stage({ container: host, width: w, height: h });
  stage.scale({ x: zoom, y: zoom });
  const layer = new Layer();
  stage.add(layer);
  layer.add(renderScene({ root, warnings: [] }).root);
  layer.draw();
  const data = layer.getCanvas()._canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const text = layer.find('Text')[0];
  const lineWidth = Math.round(text.textArr[0].width);
  const x0 = text.getAbsolutePosition().x / zoom;
  host.remove();
  const rowInk = [];
  for (let y = 0; y < h; y++) {
    let ink = 0;
    for (let x = 0; x < w; x++) ink = Math.max(ink, data[(y * w + x) * 4 + 3]);
    rowInk.push(ink > 64);
  }
  let top = last ? rowInk.lastIndexOf(true) : rowInk.indexOf(true);
  let bottom = top;
  const step = last ? -1 : 1;
  while (rowInk[(last ? top : bottom) + step]) {
    if (last) top--; else bottom++;
  }
  const weights = [];
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = top; y <= bottom; y++) sum += data[(y * w + x) * 4 + 3] / 255;
    weights.push(sum);
  }
  return { lineWidth, x0, top, bottom, weights };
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

type Drawn = {
  lineWidth: number;
  x0: number;
  top: number;
  bottom: number;
  weights: number[];
};
type Window = {
  draw: (c: object, w: number, h: number, zoom: number, last: boolean) => Drawn;
};

const SIZE = { width: 240, height: 60 };
const GLYPHS = 'nnnnnnnnnn';
const PERIODS = '.'.repeat(20);

function component(
  text: string,
  decoration: 'underline' | 'line-through',
  decorationStyle: 'dotted' | 'dashed',
): object {
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: 'decoration-style',
    name: 'Decoration style',
    size: SIZE,
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          name: 'line',
          anchors: { left: 0, top: 0 },
          width: SIZE.width,
          height: SIZE.height,
          text,
          color: '#000000',
          font: { size: FONT_SIZE, lineHeight: 34, decoration, decorationStyle },
        },
      ],
    },
  };
}

async function draw(
  page: Page,
  file: object,
  zoom: number,
  last: boolean,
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
    ([c, w, h, z, l]) =>
      (window as unknown as Window).draw(
        c as object,
        w as number,
        h as number,
        z as number,
        l as boolean,
      ),
    [file, SIZE.width, SIZE.height, zoom, last] as const,
  );
}

/** The runs of columns that carry ink, in node units from the line's left edge: start, end and weighted center. */
function inkRuns(
  drawn: Drawn,
  zoom: number,
  share: number,
): Array<{ start: number; end: number; center: number }> {
  const peak = Math.max(...drawn.weights);
  const runs: Array<{ start: number; end: number; center: number }> = [];
  let first = -1;
  const close = (last: number): void => {
    let sum = 0;
    let moment = 0;
    for (let x = first; x <= last; x++) {
      sum += drawn.weights[x]!;
      moment += drawn.weights[x]! * (x + 0.5);
    }
    runs.push({
      start: first / zoom - drawn.x0,
      end: (last + 1) / zoom - drawn.x0,
      center: moment / sum / zoom - drawn.x0,
    });
    first = -1;
  };
  drawn.weights.forEach((weight, x) => {
    const inked = weight > share * peak;
    if (inked && first < 0) first = x;
    if (!inked && first >= 0) close(x - 1);
  });
  if (first >= 0) close(drawn.weights.length - 1);
  return runs;
}

const CASES = [
  ['underline', GLYPHS],
  ['line-through', PERIODS],
] as const;

for (const zoom of [1, 4]) {
  for (const [decoration, text] of CASES) {
    test(`${decoration} dotted at ${zoom * 100}%: the dots sit where dotCenters puts them`, async ({
      page,
    }) => {
      const drawn = await draw(
        page,
        component(text, decoration, 'dotted'),
        zoom,
        decoration === 'underline',
      );
      const expected = dotCenters(drawn.lineWidth, FONT_SIZE);
      const runs = inkRuns(drawn, zoom, 0.1);
      expect(expected.length).toBeGreaterThan(10);
      expect(runs).toHaveLength(expected.length);
      runs.forEach((run, i) => {
        expect(Math.abs(run.center - expected[i]!)).toBeLessThanOrEqual(TOLERANCE);
      });
    });

    test(`${decoration} dashed at ${zoom * 100}%: the dashes sit where dashRanges puts them`, async ({
      page,
    }) => {
      const drawn = await draw(
        page,
        component(text, decoration, 'dashed'),
        zoom,
        decoration === 'underline',
      );
      const expected = dashRanges(drawn.lineWidth, FONT_SIZE);
      const runs = inkRuns(drawn, zoom, 0.5);
      expect(expected.length).toBeGreaterThan(5);
      expect(runs).toHaveLength(expected.length);
      runs.forEach((run, i) => {
        expect(Math.abs(run.start - expected[i]![0])).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(run.end - expected[i]![1])).toBeLessThanOrEqual(TOLERANCE);
      });
    });
  }
}
