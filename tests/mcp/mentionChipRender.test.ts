import {
  readFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createPerson,
  personColorFor,
  personFilePath,
  serialize,
  serializePerson,
} from '../../src/model';
import { PERSON_DRAWING_COLORS } from '../../src/model/personDrawingColors';
import { mentionChipGeometry } from '../../src/model/components/richText';
import { createServer } from '../../mcp/server';
import { decodeImage, encodeImage } from '../../mcp/image/codecs';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { peopleLibrary, SPEC_ID } from '../support/peopleMentionsLibrary';
import { cpSync } from 'node:fs';

// Stage #4537, C4: the MCP draws a mention chip with the person's photo in the avatar circle (cover, clipped), or
// their initials on their color, in the same geometry as the app. A photo that is missing, corrupt or over the limits
// draws the initials with no warning; a changed photo file is read again (file stamp).

const AT = '2026-12-01T10:00:00.000Z';
const ANA = 'ana@example.com';
const BRUNO = 'bruno@example.com';
const ID_ANA = '11111111-1111-4111-8111-111111111111';
const ID_BRUNO = '22222222-2222-4222-8222-222222222222';
const PHOTO = `${ID_ANA}.webp`;

const base = mkdtempSync(join(tmpdir(), 'mapping-chip-render-'));
const dir = join(base, 'chips');
let client: Client;

function solid(r: number, g: number, b: number, size = 64): Raster {
  const raster = createRaster(size, size);
  for (let i = 0; i < size * size; i++) raster.data.set([r, g, b, 255], i * 4);
  return raster;
}

async function webp(r: number, g: number, b: number): Promise<Uint8Array> {
  return encodeImage(solid(r, g, b), 'webp', { lossless: true });
}

function writePerson(id: string, name: string, email: string, photo: string | null) {
  const person = createPerson({ id, name, email, role: 'Designer', at: AT, photo });
  mkdirSync(join(dir, 'people'), { recursive: true });
  writeFileSync(join(dir, personFilePath(id)), serializePerson(person));
}

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const content = result.content as { type: string; text?: string; data?: string }[];
  const text = content.find((c) => c.type === 'text')?.text ?? '{}';
  const image = content.find((c) => c.type === 'image')?.data;
  return {
    isError: result.isError === true,
    data: JSON.parse(text) as Record<string, unknown>,
    raster:
      image === undefined
        ? null
        : (await decodeImage(new Uint8Array(Buffer.from(image, 'base64')))).raster,
  };
}

const OPERATIONS = [
  { op: 'add_container', as: '$screen', width: 900, height: 600, background: '#FFFFFF' },
  {
    op: 'create_marking',
    as: '$card',
    container: '$screen',
    rect: { x: 10, y: 10, width: 240, height: 96 },
    annotation: {
      type: `${SPEC_ID}/review-card`,
      values: { summary: `Ask @[${ANA}] and @[${BRUNO}]` },
    },
  },
];

async function render() {
  const out = await call('render_marking', {
    project: 'chips',
    ref: '$card',
    operations: OPERATIONS,
    padding: 0,
    zoom: 1,
  });
  expect(out.isError, JSON.stringify(out.data)).toBe(false);
  expect(out.raster).not.toBeNull();
  return { raster: out.raster!, data: out.data };
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  count: number;
}

/** The bounding box and count of the pixels `match` takes. */
function find(raster: Raster, match: (r: number, g: number, b: number) => boolean): Box {
  const box: Box = { x0: Infinity, y0: Infinity, x1: -1, y1: -1, count: 0 };
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++) {
      const i = (y * raster.width + x) * 4;
      if (!match(raster.data[i]!, raster.data[i + 1]!, raster.data[i + 2]!)) continue;
      box.x0 = Math.min(box.x0, x);
      box.y0 = Math.min(box.y0, y);
      box.x1 = Math.max(box.x1, x);
      box.y1 = Math.max(box.y1, y);
      box.count++;
    }
  return box;
}

const isRed = (r: number, g: number, b: number) => r > 235 && g < 25 && b < 25;
const isGreen = (r: number, g: number, b: number) => g > 235 && r < 25 && b < 25;

function hex(color: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function near(color: string) {
  const [cr, cg, cb] = hex(color);
  return (r: number, g: number, b: number) =>
    Math.abs(r - cr) < 6 && Math.abs(g - cg) < 6 && Math.abs(b - cb) < 6;
}

const same = (a: Raster, b: Raster): boolean =>
  a.width === b.width &&
  a.height === b.height &&
  a.data.every((value, i) => value === b.data[i]);

beforeAll(async () => {
  const lib = peopleLibrary({ hug: false });
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync('tests/fixtures/people-mentions', join(dir, 'specs', SPEC_ID), {
    recursive: true,
  });
  // The card draws its summary through a `markdown` item, so each mention is a chip.
  const cardFile = join(dir, 'specs', SPEC_ID, 'components', 'card.json');
  const card = JSON.parse(readFileSync(cardFile, 'utf8')) as {
    template: { children: Record<string, unknown>[] };
  };
  const first = card.template.children[0]!;
  delete first.text;
  first.runs = [{ markdown: { $field: 'summary' } }];
  first.width = 220;
  first.height = 'hug';
  writeFileSync(cardFile, JSON.stringify(card));
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(dir, 'images', 'screen.png'), Buffer.from([0]));
  writeFileSync(join(dir, 'mapping.json'), serialize(lib.base));
  writePerson(ID_ANA, 'Ana', ANA, PHOTO);
  writePerson(ID_BRUNO, 'Bruno', BRUNO, null);
  writeFileSync(join(dir, 'people', PHOTO), await webp(255, 0, 0));

  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

describe('render_marking draws the mention chips with the photo', () => {
  it("draws Ana's photo inside her avatar circle and Bruno's initials on his color", async () => {
    const { raster } = await render();
    const photo = find(raster, isRed);
    const diameter = mentionChipGeometry(14 * 1.2).diameter;
    // The photo covers the circle: a disc of about `diameter` px, not a square.
    expect(photo.x1 - photo.x0 + 1).toBeGreaterThanOrEqual(diameter - 2);
    expect(photo.x1 - photo.x0 + 1).toBeLessThanOrEqual(diameter + 1);
    expect(photo.count).toBeGreaterThan(0.6 * Math.PI * (diameter / 2) ** 2);
    expect(photo.count).toBeLessThan(1.05 * Math.PI * (diameter / 2) ** 2);

    // Bruno has no photo: his circle is his color, with white initials over it.
    const color = PERSON_DRAWING_COLORS[personColorFor(BRUNO)];
    const disc = find(raster, near(color));
    expect(disc.count).toBeGreaterThan(0.5 * Math.PI * (diameter / 2) ** 2);
    expect(disc.x1 - disc.x0 + 1).toBeLessThanOrEqual(diameter + 1);
    const initials = find(
      { ...raster, data: raster.data },
      (r, g, b) => r > 245 && g > 245 && b > 245,
    );
    expect(initials.count).toBeGreaterThan(0);
    // Ana's circle sits left of Bruno's (the text order), on the same line.
    expect(photo.x1).toBeLessThan(disc.x0);
    expect(Math.abs(photo.y0 - disc.y0)).toBeLessThanOrEqual(1);
  });

  it('keeps the chips where they are without the photo (the same layout)', async () => {
    const withPhoto = (await render()).raster;
    const photo = find(withPhoto, isRed);
    const file = join(dir, 'people', PHOTO);
    writeFileSync(file, 'not an image');
    try {
      const without = (await render()).raster;
      expect(without.width).toBe(withPhoto.width);
      expect(without.height).toBe(withPhoto.height);
      // Only Ana's circle changes: every difference lies inside the photo's box.
      for (let y = 0; y < without.height; y++)
        for (let x = 0; x < without.width; x++) {
          const i = (y * without.width + x) * 4;
          const differs = [0, 1, 2, 3].some(
            (k) => without.data[i + k] !== withPhoto.data[i + k],
          );
          if (differs)
            expect(
              x >= photo.x0 - 1 &&
                x <= photo.x1 + 1 &&
                y >= photo.y0 - 1 &&
                y <= photo.y1 + 1,
            ).toBe(true);
        }
    } finally {
      writeFileSync(file, await webp(255, 0, 0));
    }
  });

  it('draws the initials for a corrupt photo and for one over the limits, with no warning', async () => {
    const file = join(dir, 'people', PHOTO);
    const reference = (await render()).raster;
    writeFileSync(file, 'not an image');
    const corrupt = await render();
    expect(find(corrupt.raster, isRed).count).toBe(0);
    expect(corrupt.data.warnings).toBeUndefined();
    writeFileSync(file, Buffer.alloc(1024 * 1024 + 1024, 1));
    const heavy = await render();
    expect(find(heavy.raster, isRed).count).toBe(0);
    expect(heavy.data.warnings).toBeUndefined();
    expect(same(corrupt.raster, heavy.raster)).toBe(true);
    expect(same(corrupt.raster, reference)).toBe(false);
    writeFileSync(file, await webp(255, 0, 0));
  });

  it('draws the new photo after the file changes', async () => {
    const file = join(dir, 'people', PHOTO);
    expect(find((await render()).raster, isRed).count).toBeGreaterThan(0);
    writeFileSync(file, await webp(0, 255, 0));
    // A different size makes the stamp differ even within one `mtime` tick.
    const next = await render();
    expect(find(next.raster, isRed).count).toBe(0);
    expect(find(next.raster, isGreen).count).toBeGreaterThan(0);
    writeFileSync(file, await webp(255, 0, 0));
  });

  it('keeps get_project.people free of photo fields', async () => {
    const out = await call('get_project', { project: 'chips' });
    const people = out.data.people as Record<string, unknown>[];
    expect(people.length).toBe(2);
    for (const person of people)
      expect(Object.keys(person).sort()).toEqual(['email', 'name', 'role']);
    expect(existsSync(join(dir, 'people', PHOTO))).toBe(true);
  });
});
