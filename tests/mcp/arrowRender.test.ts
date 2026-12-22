import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ARROW_PALETTE,
  addBackgroundContainer,
  addComponentMarking,
  addTypedAnnotation,
  applySpecialization,
  approximateMeasurer,
  createArrow,
  createMarking,
  serialize,
  setFieldValue,
  specFiles,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { decodeImage } from '../../mcp/image/codecs';
import { paintContainerDrawingsWithImages } from '../../mcp/image/containerDrawing';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { catalog as m3Catalog, spec as m3Spec } from '../support/material3Adoption';
import { loadKotlinSpec, packageTexts } from '../e2e/suggestionsKotlinFixture';

// Stage #4306, MV2 (decisions 1 to 3, 10 to 12): the MCP draws the arrows. `render_container` and `render_marking`
// draw the arrows whose two ends are in the drawn space (`arrows`, default true, and the `arrows` count in the
// response); `get_marking_image` of an arrow returns the crop of the arrow and its two ends.

const ID = (n: number, kind = 'a') =>
  `${kind}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SCREEN = ID(1, 'b');
const OTHER = ID(2, 'b');
const A = ID(1, 'd');
const B = ID(2, 'd');
const C = ID(3, 'd');
const PARENT = ID(4, 'd');
const FAR = ID(5, 'd');
const ARROW = ID(1, 'e');
const ARROW_OUT = ID(2, 'e');

const ref = (kind: 'i' | 'm', id: string, project: string) =>
  `mapping://${project}/${kind}/${id.slice(0, 8)}`;

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly image: string | undefined;
}

let base: string;
let client: Client;

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string; data?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
    image: content.find((c) => c.type === 'image')?.data,
  };
}

const ok = (reply: Reply) => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

const errorOf = (reply: Reply) => {
  expect(reply.isError).toBe(true);
  return reply.json.error as { code: string; hint?: string; message: string };
};

async function raster(reply: Reply): Promise<Raster> {
  return (await decodeImage(Buffer.from(reply.image!, 'base64'))).raster;
}

const pixel = (r: Raster, x: number, y: number): [number, number, number] => {
  const at = (y * r.width + x) * 4;
  return [r.data[at]!, r.data[at + 1]!, r.data[at + 2]!];
};

const hexRgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const near = (a: readonly number[], b: readonly number[], tolerance: number) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);

/** Whether any pixel of the box is not white. */
function inked(r: Raster, x0: number, y0: number, x1: number, y1: number): boolean {
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++)
      if (!near(pixel(r, x, y), [255, 255, 255], 6)) return true;
  return false;
}

/** The vertical run of pixels in a column that are close to `color`. */
function runAt(r: Raster, x: number, color: readonly number[]): number {
  let n = 0;
  for (let y = 0; y < r.height; y++) if (near(pixel(r, x, y), color, 40)) n++;
  return n;
}

const RECT_A = { x: 20, y: 100, width: 80, height: 60 };
const RECT_B = { x: 280, y: 100, width: 80, height: 60 };

/** A project (named by its folder) with a white screen, the markings A and B and `build`'s additions. */
function writeProject(
  name: string,
  build: (p: Project) => Project,
  background = '#FFFFFF',
): string {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  let p = projectWithLayer({
    name,
    now: NOW,
    firstLayer: { id: ID(1, 'c'), name: 'Layer 1', color: '#D32F2F' },
  });
  p = addBackgroundContainer(p, { id: SCREEN, width: 400, height: 300, background });
  p = createMarking(p, { id: A, containerId: SCREEN, rect: RECT_A });
  p = createMarking(p, { id: B, containerId: SCREEN, rect: RECT_B });
  p = build(p);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  for (const [path, text] of specFiles(p)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return name;
}

const withArrow =
  (name: string | null, style: 'straight' | 'curve' | 'elbow') => (p: Project) =>
    createArrow(p, { id: ARROW, from: A, to: B, style, name });

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-arrow-render-'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('render_container draws the arrows', () => {
  const light = ARROW_PALETTE.light;

  it('draws an arrow between two markings, none with arrows: false, and counts them', async () => {
    const name = writeProject('between', withArrow(null, 'straight'));
    const ask = (extra: Record<string, unknown> = {}) =>
      call('render_container', { project: name, ref: ref('i', SCREEN, name), ...extra });
    const drawn = ok(await ask());
    expect(drawn.json.arrows).toBe(1);
    const on = await raster(drawn);
    // The straight route runs at the markings' middle height, from A's right edge to B's left edge.
    expect(near(pixel(on, 190, 130), hexRgb(light.stroke), 30)).toBe(true);
    expect(near(pixel(on, 150, 129), hexRgb(light.stroke), 30)).toBe(true);
    const hidden = ok(await ask({ arrows: false }));
    expect(hidden.json.arrows).toBe(0);
    expect(inked(await raster(hidden), 0, 0, 399, 299)).toBe(false);
  });

  it('a render with no arrow in the container is the same as with arrows: false', async () => {
    const withLine = writeProject('with-line', withArrow(null, 'straight'));
    const without = writeProject('without-line', (p) => p);
    const off = ok(
      await call('render_container', {
        project: withLine,
        ref: ref('i', SCREEN, withLine),
        arrows: false,
      }),
    );
    const none = ok(
      await call('render_container', {
        project: without,
        ref: ref('i', SCREEN, without),
      }),
    );
    expect(none.json.arrows).toBe(0);
    expect(await raster(off)).toEqual(await raster(none));
  });

  it('draws the label chip at the middle of the path', async () => {
    const named = writeProject('named', withArrow('rel', 'straight'));
    const plain = writeProject('plain', withArrow(null, 'straight'));
    const top = 130 - (light.lineHeight + 2 * light.haloWidth) / 2;
    const band = [185, Math.round(top) - 1, 195, Math.round(top) + 1] as const;
    const withName = await raster(
      ok(
        await call('render_container', { project: named, ref: ref('i', SCREEN, named) }),
      ),
    );
    const withoutName = await raster(
      ok(
        await call('render_container', { project: plain, ref: ref('i', SCREEN, plain) }),
      ),
    );
    expect(inked(withName, ...band)).toBe(true);
    expect(inked(withoutName, ...band)).toBe(false);
  });

  it('keeps the same sizes at zoom 1 and 2', async () => {
    const name = writeProject('zoom', withArrow(null, 'straight'));
    const at = async (zoom: number) =>
      raster(
        ok(
          await call('render_container', {
            project: name,
            ref: ref('i', SCREEN, name),
            zoom,
          }),
        ),
      );
    const one = await at(1);
    const two = await at(2);
    expect(two.width).toBe(800);
    // The stroke is as thick in output pixels at both zooms (the middle of the route).
    const thick = runAt(one, 190, hexRgb(light.stroke));
    expect(thick).toBeGreaterThan(0);
    expect(Math.abs(runAt(two, 380, hexRgb(light.stroke)) - thick)).toBeLessThanOrEqual(
      1,
    );
  });

  it('does not draw an arrow that leaves the container', async () => {
    const name = writeProject('leaving', (p) => {
      let q = addBackgroundContainer(p, {
        id: OTHER,
        width: 400,
        height: 300,
        background: '#FFFFFF',
        beside: SCREEN,
      });
      q = createMarking(q, { id: C, containerId: OTHER, rect: RECT_A });
      return createArrow(q, { id: ARROW, from: A, to: C, style: 'straight' });
    });
    const reply = ok(
      await call('render_container', { project: name, ref: ref('i', SCREEN, name) }),
    );
    expect(reply.json.arrows).toBe(0);
    expect(inked(await raster(reply), 0, 0, 399, 299)).toBe(false);
  });

  it('draws the arrows of a container with the file palette (light) and with background none', async () => {
    const name = writeProject('none', withArrow(null, 'straight'), '#0B1020');
    const reply = ok(
      await call('render_container', {
        project: name,
        ref: ref('i', SCREEN, name),
        background: 'none',
      }),
    );
    // `none` is transparent, so the light palette's stroke is what the line has.
    expect(near(pixel(await raster(reply), 190, 130), hexRgb(light.stroke), 30)).toBe(
      true,
    );
    const dark = ok(
      await call('render_container', { project: name, ref: ref('i', SCREEN, name) }),
    );
    // On the dark drawn background the dark palette's stroke.
    expect(
      near(pixel(await raster(dark), 190, 130), hexRgb(ARROW_PALETTE.dark.stroke), 30),
    ).toBe(true);
  });
});

describe('render_marking draws only the subtree arrows', () => {
  it('draws the arrow inside the marking and not the one that leaves it', async () => {
    const name = writeProject('subtree', (p) => {
      let q = createMarking(p, {
        id: PARENT,
        containerId: SCREEN,
        rect: { x: 10, y: 80, width: 380, height: 100 },
      });
      q = createMarking(q, {
        id: FAR,
        containerId: SCREEN,
        rect: { x: 20, y: 220, width: 80, height: 60 },
      });
      q = createArrow(q, { id: ARROW, from: A, to: B, style: 'straight' });
      return createArrow(q, { id: ARROW_OUT, from: A, to: FAR, style: 'straight' });
    });
    const whole = ok(
      await call('render_container', { project: name, ref: ref('i', SCREEN, name) }),
    );
    expect(whole.json.arrows).toBe(2);
    const sub = ok(
      await call('render_marking', { project: name, ref: ref('m', PARENT, name) }),
    );
    expect(sub.json.arrows).toBe(1);
    expect(
      ok(
        await call('render_marking', {
          project: name,
          ref: ref('m', PARENT, name),
          arrows: false,
        }),
      ).json.arrows,
    ).toBe(0);
  });
});

describe('an arrow whose end is hidden is not drawn', () => {
  function scene(values: Record<string, string>): Project {
    let p = applySpecialization(
      projectWithLayer({
        name: 'hidden',
        now: NOW,
        firstLayer: { id: 'L1', name: 'Layer 1', color: '#D32F2F' },
      }),
      m3Spec,
      {
        newId: (() => {
          let n = 0;
          return () => `LS${++n}`;
        })(),
        packageSpecName: 'material3-compose.spec.json',
      },
    );
    p = addBackgroundContainer(p, {
      id: 'I1',
      width: 360,
      height: 200,
      background: '#FFFFFF',
    });
    const put = (id: string, typeId: string, rect: object, extra: object = {}) =>
      addComponentMarking(
        p,
        m3Catalog,
        {
          markingId: id,
          annotationId: `A_${id}`,
          containerId: 'I1',
          parentId: null,
          specId: m3Spec.id,
          typeId,
          rect,
          ...extra,
        } as never,
        approximateMeasurer,
      );
    p = put('SW', 'swipe-to-dismiss', { x: 0, y: 0, width: 360, height: 72 }, { values });
    p = put('IC', 'icon', { x: 0, y: 0, width: 56, height: 72 }, { parentId: 'SW' });
    p = createMarking(p, {
      id: 'PM',
      containerId: 'I1',
      rect: { x: 100, y: 120, width: 100, height: 50 },
    });
    return createArrow(p, { id: 'AR', from: 'IC', to: 'PM', style: 'straight' });
  }

  const paint = async (p: Project) => {
    const raster = createRaster(360, 200);
    raster.data.fill(255);
    return paintContainerDrawingsWithImages(
      raster,
      { project: p, catalog: m3Catalog },
      'I1',
      { scaleX: 1, scaleY: 1, clip: { x: 0, y: 0, width: 360, height: 200 } },
      { arrows: { palette: ARROW_PALETTE.light } },
    );
  };

  it('draws it with the slot visible and drops it when the slot is hidden', async () => {
    expect((await paint(scene({ initialValue: 'StartToEnd' }))).arrows).toBe(1);
    expect(
      (
        await paint(
          scene({ initialValue: 'StartToEnd', enableDismissFromStartToEnd: 'false' }),
        )
      ).arrows,
    ).toBe(0);
  });
});

describe('the Relation arrow of the Kotlin library', () => {
  it('an extends arrow in dark has #FF7378 on its line', async () => {
    const spec = loadKotlinSpec();
    const texts = packageTexts();
    const dir = join(base, 'kotlin');
    mkdirSync(dir, { recursive: true });
    let n = 0;
    let p = projectWithLayer({
      name: 'kotlin',
      now: NOW,
      firstLayer: { id: 'L1', name: 'Notes', color: '#1e88e5' },
    });
    p = applySpecialization(p, spec, {
      newId: () => `LS${++n}`,
      packageSpecName: 'kotlin.spec.json',
    });
    p = addBackgroundContainer(p, {
      id: SCREEN,
      width: 400,
      height: 300,
      background: '#0B1020',
    });
    p = createMarking(p, { id: A, containerId: SCREEN, rect: RECT_A });
    p = createMarking(p, { id: B, containerId: SCREEN, rect: RECT_B });
    p = createArrow(p, { id: ARROW, from: A, to: B, style: 'straight' });
    const layer = p.layers.find((l) => l.spec?.layerId === 'kotlin-classes')!;
    p = addTypedAnnotation(p, {
      id: 'REL1',
      markingId: ARROW,
      layerId: layer.id,
      type: { specId: 'kotlin', typeId: 'relation' },
    });
    p = setFieldValue(p, 'REL1', 'kind', 'extends');
    writeFileSync(join(dir, 'mapping.json'), serialize(p));
    for (const [path, text] of specFiles(p)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    for (const [path, text] of texts) {
      const target = join(dir, 'specs', 'kotlin', path);
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, text);
    }
    const reply = ok(
      await call('render_container', {
        project: 'kotlin',
        ref: ref('i', SCREEN, 'kotlin'),
        drawingMode: 'dark',
      }),
    );
    expect(reply.json.arrows).toBe(1);
    // Within a stated tolerance of the dark `accent-interface` token (the line's antialiasing).
    expect(near(pixel(await raster(reply), 190, 130), hexRgb('#FF7378'), 24)).toBe(true);
  });
});

describe('get_marking_image of an arrow', () => {
  it('crops the arrow and both ends, drawn with the arrows', async () => {
    const name = writeProject('image-arrow', withArrow(null, 'straight'));
    const reply = ok(
      await call('get_marking_image', {
        project: name,
        ref: ref('m', ARROW, name),
        padding: 10,
      }),
    );
    const region = reply.json.region as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    for (const end of [RECT_A, RECT_B]) {
      expect(region.x).toBeLessThanOrEqual(end.x);
      expect(region.y).toBeLessThanOrEqual(end.y);
      expect(region.x + region.width).toBeGreaterThanOrEqual(end.x + end.width);
      expect(region.y + region.height).toBeGreaterThanOrEqual(end.y + end.height);
    }
    expect(reply.json).toMatchObject({
      ref: ref('m', ARROW, name),
      mode: 'crop',
      drawing: 'rendered',
      arrows: 1,
    });
    const image = await raster(reply);
    expect(image.width).toBe(reply.json.width);
    // The line is drawn in the crop, at the markings' middle height.
    const y = 130 - region.y;
    expect(
      near(pixel(image, 190 - region.x, y), hexRgb(ARROW_PALETTE.light.stroke), 30),
    ).toBe(true);
  });

  it('shows the whole container with the box outlined in context mode and ignores outlineChildren with a warning', async () => {
    const name = writeProject('image-context', withArrow(null, 'straight'));
    const reply = ok(
      await call('get_marking_image', {
        project: name,
        ref: ref('m', ARROW, name),
        mode: 'context',
        outlineChildren: true,
      }),
    );
    expect(reply.json.region).toEqual({ x: 0, y: 0, width: 400, height: 300 });
    expect(reply.json.markingOutline).toMatchObject({ color: '#FF00FF' });
    expect(String(reply.json.warning)).toContain('outlineChildren');
    expect(reply.json.childrenLegend).toBeUndefined();
  });

  it('keeps the arrow error, with a hint to render_container, for an arrow between containers', async () => {
    const name = writeProject('image-between', (p) => {
      let q = addBackgroundContainer(p, {
        id: OTHER,
        width: 400,
        height: 300,
        background: '#FFFFFF',
        beside: SCREEN,
      });
      q = createMarking(q, { id: C, containerId: OTHER, rect: RECT_A });
      return createArrow(q, { id: ARROW, from: A, to: C });
    });
    const error = errorOf(
      await call('get_marking_image', { project: name, ref: ref('m', ARROW, name) }),
    );
    expect(error.code).toBe('arrow');
    expect(String(error.hint)).toContain('render_container');
  });

  it('render_marking of an arrow keeps the arrow error, with a hint to get_marking_image', async () => {
    const name = writeProject('image-render', withArrow(null, 'straight'));
    const error = errorOf(
      await call('render_marking', { project: name, ref: ref('m', ARROW, name) }),
    );
    expect(error.code).toBe('arrow');
    expect(String(error.hint)).toContain('get_marking_image');
  });
});

describe('get_marking_image on a container without a file shows the arrows', () => {
  it('draws the arrows between the markings in the crop of a marking', async () => {
    const name = writeProject('image-marking', withArrow(null, 'straight'));
    const reply = ok(
      await call('get_marking_image', {
        project: name,
        ref: ref('m', A, name),
        mode: 'context',
      }),
    );
    expect(reply.json.arrows).toBe(1);
    expect(
      near(pixel(await raster(reply), 190, 130), hexRgb(ARROW_PALETTE.light.stroke), 30),
    ).toBe(true);
  });
});
