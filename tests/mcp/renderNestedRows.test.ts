import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
  setTableCell,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { decodeImage, encodeImage } from '../../mcp/image/codecs';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #4134, A3: the four types of `tests/fixtures/nested-rows/` (a polyline, a `$join` and a runs table that read
// the sub-table of the current row in a `repeat`) draw through `measure_component` and `render_marking`, over the
// same in-memory calls the stdio server answers. The pixel checks read the known colors of the preview rows.

const FIXTURE = 'tests/fixtures/nested-rows';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';

interface Kind {
  readonly type: string;
  readonly field: string;
  readonly marking: string; // a uuid whose first 8 characters are the reference code
  readonly annotation: string;
  readonly origin: { x: number; y: number };
  readonly size: { width: number; height: number };
}

const KINDS: Record<string, Kind> = {
  series: {
    type: 'series-chart',
    field: 'series',
    marking: 'a1a1a1a1-0000-4000-8000-000000000001',
    annotation: 'e1e1e1e1-0000-4000-8000-000000000001',
    origin: { x: 10, y: 10 },
    size: { width: 320, height: 140 },
  },
  metrics: {
    type: 'metric-table',
    field: 'metrics',
    marking: 'a2a2a2a2-0000-4000-8000-000000000001',
    annotation: 'e2e2e2e2-0000-4000-8000-000000000001',
    origin: { x: 350, y: 10 },
    size: { width: 320, height: 132 },
  },
  groups: {
    type: 'option-groups',
    field: 'groups',
    marking: 'a3a3a3a3-0000-4000-8000-000000000001',
    annotation: 'e3e3e3e3-0000-4000-8000-000000000001',
    origin: { x: 10, y: 170 },
    size: { width: 320, height: 100 },
  },
  rich: {
    type: 'rich-rows',
    field: 'items',
    marking: 'a4a4a4a4-0000-4000-8000-000000000001',
    annotation: 'e4e4e4e4-0000-4000-8000-000000000001',
    origin: { x: 350, y: 170 },
    size: { width: 320, height: 120 },
  },
};

const previewOf = (kind: Kind): unknown[] => {
  const file = JSON.parse(
    readFileSync(join(FIXTURE, 'components', `${kind.type}.json`), 'utf8'),
  ) as { preview: Record<string, unknown[]> };
  return file.preview[kind.field]!;
};

type Row = Record<string, unknown>;

/** Writes the rows of the preview, at every level, through the model's row operations. */
function fillRows(
  p: Project,
  kind: Kind,
  rows: Row[],
  parent?: { rowId: string; column: string },
): Project {
  let next = p;
  for (const row of rows) {
    const id = `R${Math.abs(hash(JSON.stringify(row) + (parent?.rowId ?? '')))}`;
    next = addTableRow(next, kind.annotation, kind.field, id, parent);
    for (const [key, value] of Object.entries(row)) {
      next = Array.isArray(value)
        ? fillRows(next, kind, value as Row[], { rowId: id, column: key })
        : setTableCell(next, kind.annotation, kind.field, id, key, value as string);
    }
  }
  return next;
}

function hash(s: string): number {
  let h = 7;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 1_000_003;
  return h;
}

let base: string;
let client: Client;

async function writeProject(name: string): Promise<void> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'nested-rows');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(FIXTURE, lib, { recursive: true });
  const photo = createRaster(700, 320);
  for (let i = 0; i < photo.data.length; i += 4) photo.data.set([255, 255, 255, 255], i);
  writeFileSync(join(dir, 'images', 'photo.png'), await encodeImage(photo, 'png'));
  const parsed = parseSpecText(
    readFileSync(join(FIXTURE, 'nested-rows.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  let p: Project = projectWithLayer({
    name,
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: PHOTO, file: 'images/photo.png', width: 700, height: 320 });
  p = applySpecialization(p, parsed.spec, { packageSpecName: 'nested-rows.spec.json' });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'rows')!.id;
  for (const kind of Object.values(KINDS)) {
    p = createMarking(p, {
      id: kind.marking,
      containerId: PHOTO,
      rect: { ...kind.origin, ...kind.size },
    });
    p = addTypedAnnotation(p, {
      id: kind.annotation,
      markingId: kind.marking,
      layerId,
      type: { specId: 'nested-rows', typeId: kind.type },
    });
    p = fillRows(p, kind, previewOf(kind) as Row[]);
  }
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-render-nested-rows-'));
  await writeProject('rows');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  readonly image: string | undefined;
}

async function call(name: string, args: Record<string, unknown>): Promise<Reply> {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string; data?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  return {
    isError: result.isError === true,
    json: JSON.parse(text),
    image: content.find((c) => c.type === 'image')?.data,
  };
}

const ok = (reply: Reply): Reply => {
  expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
  return reply;
};

const refOf = (kind: Kind): string => `mapping://rows/m/${kind.marking.slice(0, 8)}`;

async function draw(kind: Kind, operations?: unknown[]): Promise<Raster> {
  const reply = ok(
    await call('render_marking', { project: 'rows', ref: refOf(kind), operations }),
  );
  expect(reply.json.warnings ?? []).toEqual([]);
  return (await decodeImage(Buffer.from(reply.image!, 'base64'))).raster;
}

/** The bounding box of the pixels within `tolerance` (per channel) of a color, or undefined with none. */
function box(r: Raster, color: [number, number, number], tolerance = 24) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < r.height; y++) {
    for (let x = 0; x < r.width; x++) {
      const i = (y * r.width + x) * 4;
      if (
        Math.abs(r.data[i]! - color[0]) <= tolerance &&
        Math.abs(r.data[i + 1]! - color[1]) <= tolerance &&
        Math.abs(r.data[i + 2]! - color[2]) <= tolerance
      ) {
        count += 1;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  return count === 0 ? undefined : { minX, minY, maxX, maxY, count };
}

const BLUE: [number, number, number] = [0x25, 0x63, 0xeb];
const RED: [number, number, number] = [0xdc, 0x26, 0x26];
const GREEN: [number, number, number] = [0x16, 0xa3, 0x4a];
const PURPLE: [number, number, number] = [0x7c, 0x3a, 0xed];

describe('the nested-rows package through the MCP tools', () => {
  it('measure_component answers each type with its preview rows', async () => {
    for (const kind of Object.values(KINDS)) {
      const reply = ok(
        await call('measure_component', {
          project: 'rows',
          specId: 'nested-rows',
          type: kind.type,
          values: { [kind.field]: previewOf(kind) },
        }),
      );
      const units = reply.json.units as { width: number; height: number };
      expect(units.width).toBeGreaterThan(0);
      expect(units.height).toBeGreaterThan(0);
    }
  });

  it('Series chart: the three lines share one scale (the highest series reaches the top, the others stay lower)', async () => {
    const r = await draw(KINDS.series!);
    const blue = box(r, BLUE)!;
    const red = box(r, RED)!;
    const green = box(r, GREEN)!;
    // Revenue (up to 100) sets the maximum: its line touches the top of the box.
    expect(green.minY).toBeLessThanOrEqual(3);
    // Visits (up to 40) and Signups (up to 12) stay below 60% and 88% of the box from the top.
    expect(blue.minY).toBeGreaterThan(r.height * 0.5);
    expect(red.minY).toBeGreaterThan(blue.minY);
  });

  it('Metric table: each sparkline fills its own box (own range), whatever its scale', async () => {
    const r = await draw(KINDS.metrics!);
    // Three rows of 36 px with a 6 px gap, after 6 px of padding; the sparkline runs from x = 94 to x = 294.
    for (const row of [0, 1, 2]) {
      const top = 6 + row * 42;
      const band = createRaster(r.width, 36);
      for (let y = 0; y < 36; y++) {
        band.data.set(
          r.data.subarray((top + y) * r.width * 4, (top + y + 1) * r.width * 4),
          y * r.width * 4,
        );
      }
      const line = box(band, PURPLE)!;
      expect(line.maxY - line.minY).toBeGreaterThanOrEqual(30);
      expect(line.minX).toBeLessThan(100);
      expect(line.maxX).toBeGreaterThan(285);
    }
  });

  it('Option groups: more options in a group draw more text', async () => {
    const kind = KINDS.groups!;
    const annotation = `mapping://rows/a/${kind.annotation.slice(0, 8)}`;
    const base = await draw(kind);
    const more = await draw(kind, [
      {
        op: 'update_annotation',
        annotation,
        values: {
          groups: [
            {
              name: 'Color',
              options: [{ value: 'Black' }, { value: 'White' }, { value: 'Green' }],
            },
            { name: 'Size', options: [{ value: 'S' }, { value: 'M' }, { value: 'L' }] },
          ],
        },
      },
    ]);
    const ink = (r: Raster): number => box(r, [0x1f, 0x29, 0x37], 40)?.count ?? 0;
    expect(ink(base)).toBeGreaterThan(50);
    expect(ink(more)).toBeGreaterThan(ink(base));
  });

  it('Rich rows: the alert color only appears in the row that has an alert piece', async () => {
    const r = await draw(KINDS.rich!);
    const alert = box(r, RED)!;
    // The first item (a title and a line) ends before y = 38 + 8; the alert piece sits in the second item's line.
    expect(alert.minY).toBeGreaterThanOrEqual(54);
    expect(alert.count).toBeGreaterThan(10);
  });
});
