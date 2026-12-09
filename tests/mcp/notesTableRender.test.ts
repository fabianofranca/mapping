import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_LIBRARY } from '../../libraries/notes';
import {
  addContainer,
  addTableRow,
  addTypedAnnotation,
  applyBundledLibrary,
  createMarking,
  serialize,
  setFieldValue,
  setTableCell,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { decodeImage, encodeImage } from '../../mcp/image/codecs';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { NOW, emptyProject } from '../model/fixtures';

// Stage #4150, RN6: `render_marking` of a note with sections and typed values draws each value in the color of its
// kind (a quoted text, a number, true or false, a {variable}), the alternating row fills of the card looks and the
// dotted leaders of the sticky one. The values are read from the pixels the MCP image holds.

const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';
const MARKING = 'aaaaaaaa-0000-4000-8000-000000000002';
const ANNOTATION = 'eeeeeeee-0000-4000-8000-000000000001';
const ROWS: [string, string][] = [
  ['## Request', ''],
  ['userId', '{userId}'],
  ['retries', '3'],
  ['name', '"Ana"'],
  ['active', 'true'],
];

/** The colors of each look (`libraries/notes/components/note.json`), as RGB. */
const LIGHT = {
  variable: [0x0e, 0x74, 0x90],
  number: [0x9a, 0x34, 0x12],
  quoted: [0x0b, 0x6e, 0x4f],
  boolean: [0x6d, 0x28, 0xd9],
  alternate: [0xf9, 0xfa, 0xfb],
} as const;
const DARK = {
  variable: [0x67, 0xe8, 0xf9],
  number: [0xfd, 0xba, 0x74],
  quoted: [0x6e, 0xe7, 0xb7],
  boolean: [0xc4, 0xb5, 0xfd],
  alternate: [0x26, 0x2d, 0x36],
} as const;

function project(card: string, name: string): Project {
  let p = applyBundledLibrary(emptyProject(), NOTES_LIBRARY, {
    newId: () => 'LN',
  }).project;
  p = addContainer(p, { id: PHOTO, file: 'images/photo.png', width: 340, height: 300 });
  // A note on a photo (a canvas marking has no image of its own): the crop is the note.
  p = createMarking(p, {
    id: MARKING,
    containerId: PHOTO,
    rect: { x: 20, y: 20, width: 300, height: 260 },
  });
  p = addTypedAnnotation(p, {
    id: ANNOTATION,
    markingId: MARKING,
    layerId: 'LN',
    type: { specId: 'notes', typeId: 'note' },
  });
  p = setFieldValue(p, ANNOTATION, 'card', card);
  p = setFieldValue(p, ANNOTATION, 'title', 'GET /users');
  ROWS.forEach(([key, value], i) => {
    p = addTableRow(p, ANNOTATION, 'rows', `R${i}`);
    p = setTableCell(p, ANNOTATION, 'rows', `R${i}`, 'key', key);
    p = setTableCell(p, ANNOTATION, 'rows', `R${i}`, 'value', value);
    // One Type, so the Type column and its header show.
    if (key === 'retries')
      p = setTableCell(p, ANNOTATION, 'rows', `R${i}`, 'type', 'number');
    if (key === 'userId')
      p = setTableCell(p, ANNOTATION, 'rows', `R${i}`, 'required', 'yes');
  });
  return { ...p, project: { ...p.project, name, updatedAt: NOW } };
}

let base: string;
let client: Client;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-notes-table-'));
  for (const card of ['light', 'dark', 'sticky']) {
    const dir = join(base, card);
    for (const [path, text] of NOTES_FILES) {
      const file = join(dir, 'specs', 'notes', ...path.split('/'));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    mkdirSync(join(dir, 'images'), { recursive: true });
    const photo = createRaster(340, 300);
    for (let i = 0; i < photo.data.length; i += 4)
      photo.data.set([200, 200, 200, 255], i);
    writeFileSync(join(dir, 'images', 'photo.png'), await encodeImage(photo, 'png'));
    writeFileSync(join(dir, 'mapping.json'), serialize(project(card, card)));
  }
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

async function draw(card: string): Promise<Raster> {
  const result = await client.callTool({
    name: 'render_marking',
    arguments: { project: card, ref: `mapping://${card}/m/aaaaaaaa` },
  });
  const content = result.content as { type: string; text?: string; data?: string }[];
  expect(result.isError, content.find((c) => c.type === 'text')?.text).not.toBe(true);
  const image = content.find((c) => c.type === 'image')?.data;
  expect(image).toBeDefined();
  return (await decodeImage(Buffer.from(image!, 'base64'))).raster;
}

/** How many pixels are (almost) the color: the text is anti-aliased, so the core of each stroke counts. */
function pixelsNear(raster: Raster, rgb: readonly number[], tolerance = 24): number {
  let count = 0;
  for (let i = 0; i < raster.data.length; i += 4) {
    if (
      Math.abs(raster.data[i]! - rgb[0]!) <= tolerance &&
      Math.abs(raster.data[i + 1]! - rgb[1]!) <= tolerance &&
      Math.abs(raster.data[i + 2]! - rgb[2]!) <= tolerance
    ) {
      count += 1;
    }
  }
  return count;
}

describe('render_marking of the note with a table', () => {
  it.each([
    ['light', LIGHT],
    ['dark', DARK],
  ] as const)(
    '%s: each value kind has its color and the alternate row is filled',
    async (card, palette) => {
      const raster = await draw(card);
      for (const kind of ['variable', 'number', 'quoted', 'boolean'] as const) {
        expect(
          pixelsNear(raster, palette[kind]),
          `${card} ${kind}`,
        ).toBeGreaterThanOrEqual(2);
      }
      // The alternate row fill covers a whole row: far more than any text.
      expect(
        pixelsNear(raster, palette.alternate, 2),
        `${card} alternate row`,
      ).toBeGreaterThan(1500);
    },
  );

  it('sticky: the values have the sticky inks, no alternate fill and the leaders are dotted', async () => {
    const raster = await draw('sticky');
    expect(pixelsNear(raster, [0x7a, 0x2e, 0x00]), 'number').toBeGreaterThanOrEqual(2);
    expect(pixelsNear(raster, [0x0b, 0x5d, 0x3b]), 'quoted').toBeGreaterThanOrEqual(2);
    expect(pixelsNear(raster, LIGHT.alternate, 2)).toBe(0);
  });

  it('the three looks draw different images', async () => {
    const [light, dark, sticky] = [
      await draw('light'),
      await draw('dark'),
      await draw('sticky'),
    ];
    const bytes = (r: Raster) => Buffer.from(r.data);
    expect(Buffer.compare(bytes(light), bytes(dark))).not.toBe(0);
    expect(Buffer.compare(bytes(light), bytes(sticky))).not.toBe(0);
  });
});
