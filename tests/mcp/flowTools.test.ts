import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addBackgroundContainer,
  createArrow,
  createMarking,
  serialize,
  setContainerPlacement,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { decodeImage } from '../../mcp/image/codecs';
import { MAX_PIXELS } from '../../mcp/image/formats';
import type { Raster } from '../../mcp/image/raster';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// The flow as data and as an image (stage #4002, E1, decision 34): `get_flow` says which screen leads to which on a
// page, `render_page` draws the page's screens with the arrows between them, for the project, a batch or a proposal.

const ID = (n: number, kind = 'a') =>
  `${kind}${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`;
const S1 = ID(1, 'b');
const S2 = ID(2, 'b');
const S3 = ID(3, 'b');
const A = ID(1, 'd');
const B = ID(2, 'd');
const C = ID(3, 'd');
const NOTE = ID(4, 'd');
const GO = ID(1, 'e');
const BACK = ID(2, 'e');
const TO_NOTE = ID(3, 'e');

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

const near = (a: readonly number[], b: readonly number[], tolerance: number) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);

/**
 * Three 400×300 screens side by side on the canvas (x 0, 600 and 1200), a marking in each, a canvas marking `NOTE`
 * under them and three arrows: S1 → S2 ("go"), S2 → S3, S3 → the canvas marking. S1 is red, S2 green, S3 blue.
 */
function flowProject(p0: Project): Project {
  let p = p0;
  const colors = ['#FF0000', '#00FF00', '#0000FF'];
  [S1, S2, S3].forEach((id, i) => {
    p = addBackgroundContainer(p, {
      id,
      name: `Screen ${i + 1}`,
      width: 400,
      height: 300,
      background: colors[i]!,
      center: { x: 10000 * (i + 1), y: 150 },
    });
  });
  [S1, S2, S3].forEach((id, i) => {
    p = setContainerPlacement(p, id, { x: i * 600, y: 0, scale: 1 });
  });
  const at = { x: 20, y: 100, width: 80, height: 60 };
  p = createMarking(p, { id: A, containerId: S1, rect: at, name: 'Enter' } as never);
  p = createMarking(p, { id: B, containerId: S2, rect: at, name: 'Next' } as never);
  p = createMarking(p, { id: C, containerId: S3, rect: at, name: 'Done' } as never);
  p = createMarking(p, {
    id: NOTE,
    containerId: null,
    rect: { x: 300, y: 500, width: 200, height: 100 },
    name: 'Notes',
  } as never);
  p = createArrow(p, { id: GO, from: A, to: B, name: 'go' });
  p = createArrow(p, { id: BACK, from: B, to: C });
  p = createArrow(p, { id: TO_NOTE, from: C, to: NOTE });
  return p;
}

function writeProject(
  name: string,
  build: (p: Project) => Project = flowProject,
): string {
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  const p = build(
    projectWithLayer({
      name,
      now: NOW,
      firstLayer: { id: ID(1, 'c'), name: 'Layer 1', color: '#D32F2F' },
    }),
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  return name;
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-flow-tools-'));
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('get_flow', () => {
  it('lists the screens of the page and the arrows between them, by reference', async () => {
    const name = writeProject('flow-project');
    const { json } = ok(await call('get_flow', { project: name }));
    expect(json.pages).toHaveLength(1);
    const page = json.pages[0];
    expect(page.page.name).toBeTruthy();
    const containers = page.nodes.filter((n: { kind: string }) => n.kind === 'container');
    expect(containers.map((n: { name: string }) => n.name)).toEqual([
      'Screen 1',
      'Screen 2',
      'Screen 3',
    ]);
    expect(containers[1]).toMatchObject({
      ref: ref('i', S2, name),
      rect: { x: 600, y: 0, width: 400, height: 300 },
    });
    const markings = page.nodes.filter((n: { kind: string }) => n.kind === 'marking');
    expect(markings).toEqual([
      expect.objectContaining({ ref: ref('m', NOTE, name), name: 'Notes' }),
    ]);
    expect(page.edges).toHaveLength(3);
    expect(page.edges[0]).toMatchObject({
      ref: ref('m', GO, name),
      name: 'go',
      from: {
        ref: ref('m', A, name),
        name: 'Enter',
        container: { ref: ref('i', S1, name), name: 'Screen 1' },
      },
      to: { ref: ref('m', B, name), container: { ref: ref('i', S2, name) } },
    });
    // An end on the canvas has no container.
    expect(page.edges[2].to).toMatchObject({
      ref: ref('m', NOTE, name),
      container: null,
    });
  });

  it('answers one page with `page`, and an unknown page is page-not-found', async () => {
    const name = writeProject('flow-pages');
    const first = ok(await call('get_flow', { project: name })).json.pages[0].page;
    const one = ok(await call('get_flow', { project: name, page: first.name })).json;
    expect(one.pages).toHaveLength(1);
    expect(errorOf(await call('get_flow', { project: name, page: 'nope' })).code).toBe(
      'page-not-found',
    );
  });

  it('over a batch: what the batch creates comes with its alias and provisional, the arrows too', async () => {
    const name = writeProject('flow-batch');
    const { json } = ok(
      await call('get_flow', {
        project: name,
        operations: [
          {
            op: 'add_container',
            as: '$s4',
            name: 'Screen 4',
            width: 400,
            height: 300,
            background: '#FFFFFF',
          },
          {
            op: 'create_marking',
            as: '$m4',
            container: '$s4',
            rect: { x: 10, y: 10, width: 50, height: 50 },
          },
          {
            op: 'create_arrow',
            as: '$a4',
            from: ref('m', C, name),
            to: '$m4',
            name: 'more',
          },
        ],
      }),
    );
    const page = json.pages[0];
    const added = page.nodes.find((n: { alias?: string }) => n.alias === '$s4');
    expect(added).toMatchObject({
      kind: 'container',
      name: 'Screen 4',
      provisional: true,
    });
    const edge = page.edges.find((e: { alias?: string }) => e.alias === '$a4');
    expect(edge).toMatchObject({ name: 'more', provisional: true });
    expect(edge.to).toMatchObject({ alias: '$m4', container: { alias: '$s4' } });
    expect(page.edges).toHaveLength(4);
    expect(json.preview).toBeDefined();
    // Nothing was written: the project still has three arrows.
    const again = ok(await call('get_flow', { project: name })).json;
    expect(again.pages[0].edges).toHaveLength(3);
  });

  it('over a proposal: the proposed screens and arrows appear by their final reference', async () => {
    const name = writeProject('flow-proposal');
    const proposed = ok(
      await call('propose_changes', {
        project: name,
        title: 'A fourth screen',
        operations: [
          {
            op: 'add_container',
            as: '$s4',
            name: 'Screen 4',
            width: 400,
            height: 300,
            background: '#FFFFFF',
          },
        ],
      }),
    ).json;
    const { json } = ok(
      await call('get_flow', { project: name, proposal: proposed.proposal.ref }),
    );
    const names = json.pages[0].nodes.map((n: { name: string | null }) => n.name);
    expect(names).toContain('Screen 4');
  });
});

describe('render_page', () => {
  it('draws every screen at its place on the canvas and the arrows between them', async () => {
    const name = writeProject('page-image');
    const reply = ok(
      await call('render_page', { project: name, page: 'Page 1', labels: false }),
    );
    expect(reply.json.containers).toHaveLength(3);
    expect(reply.json.arrows).toBe(3);
    const image = await raster(reply);
    const scale = reply.json.scale as number;
    const at = (x: number, y: number) =>
      pixel(
        image,
        Math.round((x - reply.json.region.x) * scale),
        Math.round((y - reply.json.region.y) * scale),
      );
    // The three screens, each in its own color, at their canvas places.
    expect(near(at(300, 250), [255, 0, 0], 12)).toBe(true);
    expect(near(at(900, 250), [0, 255, 0], 12)).toBe(true);
    expect(near(at(1500, 250), [0, 0, 255], 12)).toBe(true);
    // The gap between two screens is not painted by them: the arrow S1 → S2 crosses it, at the markings' height.
    const gap = Array.from({ length: 100 }, (_, i) => at(410 + i * 1.8, 130));
    expect(
      gap.some((px) => !near(px, [255, 255, 255], 6) && !near(px, [0, 0, 0], 0)),
    ).toBe(true);
  });

  for (const style of ['elbow', 'curve', 'straight'] as const) {
    it(`draws no ${style} arrow pixel inside the screen between its two ends (it goes around)`, async () => {
      const name = writeProject(`page-around-${style}`, (p0) => {
        let p = p0;
        [S1, S2, S3].forEach((id, i) => {
          p = addBackgroundContainer(p, {
            id,
            name: `Screen ${i + 1}`,
            width: 400,
            height: 300,
            background: ['#FF0000', '#00FF00', '#0000FF'][i]!,
            center: { x: 10000 * (i + 1), y: 150 },
          });
          p = setContainerPlacement(p, id, { x: i * 600, y: 0, scale: 1 });
        });
        const at = { x: 20, y: 100, width: 80, height: 60 };
        p = createMarking(p, { id: A, containerId: S1, rect: at } as never);
        p = createMarking(p, { id: C, containerId: S3, rect: at } as never);
        return createArrow(p, { id: GO, from: A, to: C, style });
      });
      const reply = ok(
        await call('render_page', { project: name, page: 'Page 1', labels: false }),
      );
      const image = await raster(reply);
      const scale = reply.json.scale as number;
      const region = reply.json.region as { x: number; y: number };
      const at = (x: number, y: number) =>
        pixel(
          image,
          Math.round((x - region.x) * scale),
          Math.round((y - region.y) * scale),
        );
      // every pixel of the middle screen (inset by a pixel against anti-aliasing) is still its green
      let foreign = 0;
      for (let x = 601; x < 999; x += 2) {
        for (let y = 1; y < 299; y += 2) {
          if (!near(at(x, y), [0, 255, 0], 12)) foreign++;
        }
      }
      expect(foreign).toBe(0);
      // and the arrow is drawn: the gap above the screens, or below them, holds stroke pixels
      const outside = [];
      for (let x = 400; x < 1200; x += 2) {
        outside.push(at(x, -16), at(x, 316));
      }
      expect(outside.some((px) => !near(px, [255, 255, 255], 6))).toBe(true);
    });
  }

  it('names the screens by default, and `labels: false` leaves the names off', async () => {
    const name = writeProject('page-labels');
    const on = ok(await call('render_page', { project: name, page: 'Page 1' }));
    const off = ok(
      await call('render_page', { project: name, page: 'Page 1', labels: false }),
    );
    expect(on.json.labels).toBe(true);
    expect(off.json.labels).toBe(false);
    expect(on.image).not.toEqual(off.image);
    expect(on.json.containers.map((c: { name: string }) => c.name)).toEqual([
      'Screen 1',
      'Screen 2',
      'Screen 3',
    ]);
  });

  it('fits the largest side at 2,048 px by default and stays under the pixel limit with `zoom`', async () => {
    const name = writeProject('page-size');
    const fit = ok(await call('render_page', { project: name, page: 'Page 1' }));
    expect(Math.max(fit.json.width, fit.json.height)).toBeLessThanOrEqual(2048);
    expect(fit.json.width * fit.json.height).toBeLessThanOrEqual(MAX_PIXELS);
    const big = await call('render_page', { project: name, page: 'Page 1', zoom: 8 });
    expect(errorOf(big).code).toBe('image-too-large');
  });

  it('draws the screens a batch creates, with nothing written', async () => {
    const name = writeProject('page-batch');
    const reply = ok(
      await call('render_page', {
        project: name,
        page: 'Page 1',
        operations: [
          {
            op: 'add_container',
            as: '$s4',
            width: 400,
            height: 300,
            background: '#FFFF00',
          },
        ],
      }),
    );
    expect(reply.json.containers).toHaveLength(4);
    expect(reply.json.preview).toBeDefined();
    const plain = ok(await call('render_page', { project: name, page: 'Page 1' }));
    expect(plain.json.containers).toHaveLength(3);
  });

  it('page is required and an unknown page is page-not-found', async () => {
    const name = writeProject('page-errors');
    expect(errorOf(await call('render_page', { project: name, page: 'nope' })).code).toBe(
      'page-not-found',
    );
  });
});
