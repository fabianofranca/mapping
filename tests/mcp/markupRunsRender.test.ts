import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
  setFieldValue,
  type Project,
} from '../../src/model';
import { createServer } from '../../mcp/server';
import { decodeImage, encodeImage } from '../../mcp/image/codecs';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// B3 of #4300 (workstream B, #4558): a component with a `markup` run item draws through `render_marking` exactly
// like the same text written as runs by hand: the library's `inlineFormats` reach the component on load, and
// `expandRepeats` turns the item into those runs before the engine, so the MCP PNG (and the app's scene, which runs
// the same engine) puts the bold and the inline icon where the hand-written runs put them. `measure_component`
// gives the hand-written twin's size.

const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';
const MARKING = 'aaaaaaaa-0000-4000-8000-000000000002';
const ANNOTATION = 'eeeeeeee-0000-4000-8000-000000000001';
const RECT = { x: 20, y: 30, width: 200, height: 100 };

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 40,
  icons: 'icons.json',
  inlineFormats: [
    {
      id: 'html',
      entities: true,
      tags: {
        b: { style: { weight: 700 } },
        img: { icon: { icon: 'star', size: 16 } },
      },
    },
  ],
  id: 'lib',
  name: 'Lib',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'note',
          name: 'Note',
          component: 'components/note.json',
          fields: [{ key: 'body', type: 'string', default: '' }],
        },
      ],
    },
  ],
};

const component = (runs: unknown): Record<string, unknown> => ({
  format: 'mapping-component',
  formatVersion: 4,
  id: 'note',
  name: 'Note',
  size: { width: 200, height: 100 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column', padding: 8 },
    fill: '#FFFFFF',
    children: [
      {
        type: 'text',
        width: 184,
        height: 'hug',
        runs,
        font: { size: 12, lineHeight: 16 },
        color: '#000000',
      },
    ],
  },
});

const BODY = 'Read <b>the terms</b> <img>';
const ICONS = {
  format: 'mapping-icons',
  formatVersion: 1,
  viewBox: [24, 24],
  icons: { star: { paths: [{ d: 'M0 0L24 24' }] } },
};

const MARKUP = component([{ markup: { $field: 'body', default: '' }, format: 'html' }]);
const BY_HAND = component([
  { text: 'Read ' },
  { text: 'the terms', weight: 700 },
  { text: ' ' },
  { icon: 'star', size: 16 },
]);
/** The same text with no tags drawn: nothing bold, no icon. */
const PLAIN = component([{ text: 'Read the terms ' }]);

let base: string;
let client: Client;

async function writeProject(name: string, file: unknown, body: string): Promise<void> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(SPEC));
  writeFileSync(join(lib, 'icons.json'), JSON.stringify(ICONS));
  writeFileSync(join(lib, 'components', 'note.json'), JSON.stringify(file));
  const photo = createRaster(300, 200);
  for (let i = 0; i < photo.data.length; i += 4) photo.data.set([16, 160, 48, 255], i);
  writeFileSync(join(dir, 'images', 'foto.png'), await encodeImage(photo, 'png'));
  const parsed = parseSpecText(JSON.stringify(SPEC));
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  let p: Project = projectWithLayer({
    name,
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: PHOTO, file: 'images/foto.png', width: 300, height: 200 });
  p = applySpecialization(p, parsed.spec, { packageSpecName: 'lib.spec.json' });
  const layerId = p.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  p = createMarking(p, { id: MARKING, containerId: PHOTO, rect: RECT });
  p = addTypedAnnotation(p, {
    id: ANNOTATION,
    markingId: MARKING,
    layerId,
    type: { specId: 'lib', typeId: 'note' },
  });
  p = setFieldValue(p, ANNOTATION, 'body', body);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-markup-runs-'));
  await writeProject('md', MARKUP, BODY);
  await writeProject('hand', BY_HAND, '');
  await writeProject('plain', PLAIN, '');
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  rmSync(base, { recursive: true, force: true });
});

async function draw(project: string): Promise<Raster> {
  const result = await client.callTool({
    name: 'render_marking',
    arguments: { project, ref: `mapping://${project}/m/aaaaaaaa` },
  });
  const content = result.content as { type: string; text?: string; data?: string }[];
  expect(result.isError, content.find((c) => c.type === 'text')?.text).not.toBe(true);
  const image = content.find((c) => c.type === 'image')?.data;
  expect(image).toBeDefined();
  return (await decodeImage(Buffer.from(image!, 'base64'))).raster;
}

const same = (a: Raster, b: Raster): boolean =>
  a.width === b.width &&
  a.height === b.height &&
  Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

describe('the markup run item through render_marking', () => {
  it('draws the same pixels as the text written as runs by hand', async () => {
    const [viaMarkup, byHand] = [await draw('md'), await draw('hand')];
    expect(viaMarkup.height).toBeGreaterThan(40);
    expect(same(viaMarkup, byHand)).toBe(true);
  });

  it('draws the marks: the same words with no bold and no icon look different', async () => {
    const [viaMarkup, plain] = [await draw('md'), await draw('plain')];
    expect(same(viaMarkup, plain)).toBe(false);
  });
});

describe('the markup run item through measure_component', () => {
  const measure = async (project: string, body: string) => {
    const result = await client.callTool({
      name: 'measure_component',
      arguments: { project, specId: 'lib', type: 'note', values: { body } },
    });
    const text = (result.content as { type: string; text?: string }[]).find(
      (c) => c.type === 'text',
    )?.text;
    expect(result.isError, text).not.toBe(true);
    return JSON.parse(text!) as { units: { width: number; height: number } };
  };

  it("gives the hand-written twin's size", async () => {
    const viaMarkup = await measure('md', BODY);
    const byHand = await measure('hand', '');
    expect(viaMarkup.units).toEqual(byHand.units);
  });
});
