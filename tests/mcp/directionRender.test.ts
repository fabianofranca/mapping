import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { decodeImage } from '../../mcp/image/codecs';
import type { Raster } from '../../mcp/image/raster';
import { Refs } from '../../mcp/items';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { renderContainer, renderMarking } from '../../mcp/renderImage';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// R2 (#1096, decision 3): `render_container` and `render_marking` with `direction` fix the direction in the
// image, like `drawingMode`. A component with a `row` of two colored children comes out
// mirrored in `rtl` (x' = width − x − w, in the component's space); the container that fixes the
// direction also mirrors without `direction`, and the parameter prevails over what the container fixes.

const LAYER = 'cccccccc-0000-4000-8000-000000000001';

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 15,
  id: 'lib',
  name: 'Lib',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        { id: 'pair', name: 'Par', component: 'components/pair.json', fields: [] },
        { id: 'bar', name: 'Bar', component: 'components/bar.json', fields: [] },
        { id: 'dot', name: 'Dot', component: 'components/dot.json', fields: [] },
      ],
    },
  ],
};

const RED = [220, 20, 20];
const BLUE = [20, 20, 220];
const swatch = (color: string) => ({
  type: 'frame',
  width: 20,
  height: 20,
  fill: color,
});
const PAIR = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'pair',
  name: 'Par',
  size: { width: 100, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'row', align: 'center', justify: 'start' },
    children: [swatch('#DC1414'), swatch('#1414DC')],
  },
};

// M8 of #5896: the bar draws its own swatch at the start and hugs a child marking at the end.
const BAR = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'bar',
  name: 'Bar',
  size: { width: 100, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'row', align: 'center' },
    children: [
      swatch('#DC1414'),
      { type: 'frame', width: 'fill', height: 20 },
      { type: 'slot', id: 'end', width: 'hug', height: 40, layout: { type: 'row' } },
    ],
  },
};
const DOT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'dot',
  name: 'Dot',
  size: { width: 20, height: 20 },
  template: swatch('#1414DC'),
};

let base: string;
let roots: Roots;
let loaded: LoadedProject;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-direction-render-'));
  const dir = join(base, 'screens');
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(SPEC));
  writeFileSync(join(lib, 'components', 'pair.json'), JSON.stringify(PAIR));
  writeFileSync(join(lib, 'components', 'bar.json'), JSON.stringify(BAR));
  writeFileSync(join(lib, 'components', 'dot.json'), JSON.stringify(DOT));
  const parsed = parseSpecText(readFileSync(join(lib, 'lib.spec.json'), 'utf8'));
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  let p = projectWithLayer({
    name: 'Telas',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = applySpecialization(p, parsed.spec, { packageSpecName: 'lib.spec.json' });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'screens'));
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

const PAIR_RECT = { x: 10, y: 10, width: 100, height: 40 };

function screen(extra: Record<string, unknown> = {}): Operation[] {
  return [
    {
      op: 'add_container',
      as: '$screen',
      width: 200,
      height: 80,
      background: '#FFFFFF',
      ...extra,
    } as Operation,
    {
      op: 'create_marking',
      as: '$par',
      container: '$screen',
      rect: PAIR_RECT,
      annotation: { type: 'lib/pair', values: {} },
    },
  ];
}

async function setup(operations: Operation[]) {
  const result: BatchResult = await runBatch(loaded, operations, io);
  expect(result.errors).toEqual([]);
  const refs = new Refs({ ...loaded, project: result.project });
  const id = (alias: string) => (result.aliases.get(alias) as { id: string }).id;
  return {
    refs,
    marking: result.project.markings.find((m) => m.id === id('$par'))!,
    container: result.project.containers.find((c) => c.id === id('$screen'))!,
  };
}

const pixel = (raster: Raster, x: number, y: number): number[] => {
  const i = (y * raster.width + x) * 4;
  return [...raster.data.subarray(i, i + 3)];
};

/** The red and blue colors at the center of each of the two children (relative to the component). */
function swatches(raster: Raster, originX: number): { red: number[]; blue: number[] } {
  return {
    red: pixel(raster, originX + 10, 30),
    blue: pixel(raster, originX + 30, 30),
  };
}

describe('render_container with direction', () => {
  it('ltr: the first child on the left; rtl: mirrored (x′ = width − x − w)', async () => {
    const { refs, container } = await setup(screen());
    const ltr = (
      await decodeImage((await renderContainer(roots, refs, container, {})).image.bytes)
    ).raster;
    // The component spans x from 10 to 110: red at 10..30, blue at 30..50.
    expect(pixel(ltr, 20, 30)).toEqual(RED);
    expect(pixel(ltr, 40, 30)).toEqual(BLUE);
    expect(pixel(ltr, 100, 30)).toEqual([255, 255, 255]);

    const out = await renderContainer(roots, refs, container, { direction: 'rtl' });
    expect(out.json).toMatchObject({ direction: 'rtl' });
    const rtl = (await decodeImage(out.image.bytes)).raster;
    // Red at 80..100 (110 − 10 − 20 = 80), blue at 60..80, empty where it was.
    expect(pixel(rtl, 90, 30)).toEqual(RED);
    expect(pixel(rtl, 70, 30)).toEqual(BLUE);
    expect(pixel(rtl, 20, 30)).toEqual([255, 255, 255]);
    expect(pixel(rtl, 40, 30)).toEqual([255, 255, 255]);
  });

  it('the container that fixes rtl mirrors without direction; direction on the image prevails over the container', async () => {
    const { refs, container } = await setup(screen({ direction: 'rtl' }));
    expect(container.direction).toBe('rtl');
    const own = (
      await decodeImage((await renderContainer(roots, refs, container, {})).image.bytes)
    ).raster;
    expect(swatches(own, 10).red).not.toEqual(RED);
    expect(pixel(own, 90, 30)).toEqual(RED);
    expect(pixel(own, 70, 30)).toEqual(BLUE);

    const forced = (
      await decodeImage(
        (await renderContainer(roots, refs, container, { direction: 'ltr' })).image.bytes,
      )
    ).raster;
    expect(pixel(forced, 20, 30)).toEqual(RED);
    expect(pixel(forced, 40, 30)).toEqual(BLUE);
    const json = (await renderContainer(roots, refs, container, {})).json;
    expect(json).toMatchObject({ direction: null });
  });
});

describe('render_marking with direction', () => {
  it('draws the mirrored marking (the region is its own: red on the right)', async () => {
    const { refs, marking } = await setup(screen());
    const out = await renderMarking(roots, refs, marking, {
      direction: 'rtl',
      background: 'none',
    });
    expect(out.json).toMatchObject({ direction: 'rtl' });
    const { raster } = await decodeImage(out.image.bytes);
    expect(raster.width).toBe(100);
    expect(pixel(raster, 90, 20)).toEqual(RED);
    expect(pixel(raster, 70, 20)).toEqual(BLUE);
    expect(raster.data[(20 * 100 + 10) * 4 + 3]).toBe(0);
  });
});

describe('direction and the child markings of a slot', () => {
  // Only the bar and its child are on the container (the pair of `screen()` is left out).
  const only: Operation[] = [
    screen()[0]!,
    {
      op: 'create_marking',
      as: '$bar',
      container: '$screen',
      rect: PAIR_RECT,
      annotation: { type: 'lib/bar', values: {} },
    },
    {
      op: 'create_marking',
      inside: '$bar',
      rect: { x: 0, y: 0, width: 20, height: 20 },
      annotation: { type: 'lib/dot', values: {} },
    },
  ] as Operation[];

  it('render_container: the child mirrors with the slot, apart from the start of the bar', async () => {
    const result = await runBatch(loaded, only, io);
    expect(result.errors).toEqual([]);
    const refs = new Refs({ ...loaded, project: result.project });
    const container = result.project.containers[0]!;
    const out = await renderContainer(roots, refs, container, { direction: 'rtl' });
    const { raster } = await decodeImage(out.image.bytes);
    // Red (the bar's own start) at 90..110 (y 20..40), blue (the child at the end) at 10..30 (y 10..30).
    expect(pixel(raster, 100, 30)).toEqual(RED);
    expect(pixel(raster, 20, 20)).toEqual(BLUE);
    expect(pixel(raster, 100, 15)).toEqual([255, 255, 255]);
  });

  it('render_marking of the child: the region follows where the child is drawn', async () => {
    const result = await runBatch(loaded, only, io);
    const refs = new Refs({ ...loaded, project: result.project });
    const dot = result.project.markings.find((m) => m.parentId !== null)!;
    const out = await renderMarking(roots, refs, dot, {
      direction: 'rtl',
      background: 'none',
    });
    const { raster } = await decodeImage(out.image.bytes);
    expect(pixel(raster, 10, 10)).toEqual(BLUE);
  });
});
