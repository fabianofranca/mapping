import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  setFieldValue,
  setTableCell,
  type Project,
} from '../../src/model';
import { Roots } from '../../mcp/paths';
import { createServer } from '../../mcp/server';
import { decodeImage, encodeImage } from '../../mcp/image/codecs';
import { createRaster, type Raster } from '../../mcp/image/raster';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #4119, NT6 (decision 22): the issue's `variations` payload (sections, each with its options) draws the same
// through `render_container`, `render_marking`, `get_marking_image`, `measure_component` and `plan_changes`: the
// stored marking and the batch that creates it give the same pixels, and the outer column hugs its inner rows.

const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';
const MARKING = 'aaaaaaaa-0000-4000-8000-000000000002';
const ANNOTATION = 'eeeeeeee-0000-4000-8000-000000000001';
const RECT = { x: 20, y: 30, width: 200, height: 100 };

const text = (field: string, extra: Record<string, unknown> = {}) => ({
  type: 'text',
  text: { $field: field, default: '' },
  width: 'hug',
  height: 'hug',
  font: { size: 12, lineHeight: 16 },
  color: '#000000',
  ...extra,
});

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 34,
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
          id: 'variations',
          name: 'Variations',
          component: 'components/variations.json',
          fields: [
            { key: 'state', type: 'string', default: 'enabled' },
            {
              key: 'variations',
              type: 'table',
              columns: [
                { key: 'section', type: 'string' },
                { key: 'label', type: 'string' },
                {
                  key: 'options',
                  type: 'table',
                  columns: [
                    { key: 'value', type: 'string' },
                    { key: 'state', type: 'enum', options: ['available', 'selected'] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'variations',
  name: 'Variations',
  size: { width: 200, height: 100 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column', gap: 4, padding: 8 },
    fill: '#FFFFFF',
    children: [
      text('state'),
      {
        type: 'repeat',
        field: 'variations',
        gap: 2,
        template: {
          type: 'frame',
          layout: { type: 'row', gap: 6 },
          width: 'hug',
          height: 'hug',
          children: [
            text('section'),
            text('label'),
            {
              type: 'repeat',
              field: 'options',
              direction: 'row',
              gap: 4,
              template: {
                type: 'frame',
                layout: { type: 'row', gap: 2 },
                width: 'hug',
                height: 'hug',
                children: [text('value'), text('state')],
              },
            },
          ],
        },
      },
    ],
  },
};

/** The issue's payload, in the order the model takes the rows (no `url`: it is not a column here). */
const VARIATIONS = [
  {
    section: 'Color:',
    label: 'Black',
    options: [
      { value: 'Black', state: 'selected' },
      { value: 'White', state: 'available' },
    ],
  },
  {
    section: 'Size:',
    label: 'M',
    options: [
      { value: 'S', state: 'available' },
      { value: 'M', state: 'selected' },
    ],
  },
];

let base: string;
let client: Client;

/** A project folder with a solid image; `stored` also holds the marking with the rows. */
async function writeProject(name: string, stored: boolean): Promise<void> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(SPEC));
  writeFileSync(join(lib, 'components', 'variations.json'), JSON.stringify(COMPONENT));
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
  if (stored) p = withMarking(p);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

function withMarking(project: Project): Project {
  const layerId = project.layers.find((l) => l.spec?.layerId === 'ui')!.id;
  let p = createMarking(project, { id: MARKING, containerId: PHOTO, rect: RECT });
  p = addTypedAnnotation(p, {
    id: ANNOTATION,
    markingId: MARKING,
    layerId,
    type: { specId: 'lib', typeId: 'variations' },
  });
  p = setFieldValue(p, ANNOTATION, 'state', 'enabled');
  VARIATIONS.forEach((variation, i) => {
    const row = `V${i + 1}`;
    p = addTableRow(p, ANNOTATION, 'variations', row);
    p = setTableCell(p, ANNOTATION, 'variations', row, 'section', variation.section);
    p = setTableCell(p, ANNOTATION, 'variations', row, 'label', variation.label);
    variation.options.forEach((option, j) => {
      const id = `O${i + 1}${j + 1}`;
      p = addTableRow(p, ANNOTATION, 'variations', id, { rowId: row, column: 'options' });
      p = setTableCell(p, ANNOTATION, 'variations', id, 'value', option.value);
      p = setTableCell(p, ANNOTATION, 'variations', id, 'state', option.state);
    });
  });
  return p;
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-render-nested-'));
  await writeProject('stored', true);
  await writeProject('batch', false);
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

async function raster(reply: Reply): Promise<Raster> {
  return (await decodeImage(Buffer.from(reply.image!, 'base64'))).raster;
}

/** The batch that creates what `stored` holds, at the same rect. */
function createOps(variations: unknown = VARIATIONS) {
  return [
    {
      op: 'create_marking',
      as: '$vars',
      container: 'mapping://batch/i/bbbbbbbb',
      rect: RECT,
      annotation: {
        type: 'lib/variations',
        values: { state: 'enabled', variations },
      },
    },
  ];
}

const STORED_MARKING = 'mapping://stored/m/aaaaaaaa';
const STORED_CONTAINER = 'mapping://stored/i/bbbbbbbb';

const inkPixels = (r: Raster): number => {
  let n = 0;
  for (let i = 0; i < r.data.length; i += 4)
    if (r.data[i] === 0 && r.data[i + 1] === 0 && r.data[i + 2] === 0) n += 1;
  return n;
};

describe('the nested repeat through the MCP tools', () => {
  it('plan_changes accepts the issue payload with nested rows', async () => {
    const plan = ok(
      await call('plan_changes', { project: 'batch', operations: createOps() }),
    );
    expect(plan.json.errors ?? []).toEqual([]);
  });

  it('render_marking draws the sections and their options, the same from a batch and from the stored marking', async () => {
    const stored = ok(
      await call('render_marking', { project: 'stored', ref: STORED_MARKING }),
    );
    const batch = ok(
      await call('render_marking', {
        project: 'batch',
        ref: '$vars',
        operations: createOps(),
      }),
    );
    expect(stored.image).toBeDefined();
    expect(batch.image).toBe(stored.image);
    // The component's white fill with black text on it: the options' text is drawn.
    expect(inkPixels(await raster(stored))).toBeGreaterThan(40);
  });

  it('render_container draws the same pixels from the batch and from the stored project', async () => {
    const stored = ok(
      await call('render_container', { project: 'stored', ref: STORED_CONTAINER }),
    );
    const batch = ok(
      await call('render_container', {
        project: 'batch',
        ref: 'mapping://batch/i/bbbbbbbb',
        operations: createOps(),
      }),
    );
    expect(batch.image).toBe(stored.image);
  });

  it('get_marking_image shows the same drawing as render_marking', async () => {
    const shown = ok(
      await call('get_marking_image', { project: 'stored', ref: STORED_MARKING }),
    );
    const drawn = ok(
      await call('render_marking', { project: 'stored', ref: STORED_MARKING }),
    );
    expect(await raster(shown)).toEqual(await raster(drawn));
  });

  it('more rows draw more: the options change the pixels', async () => {
    const withRows = ok(
      await call('render_marking', {
        project: 'batch',
        ref: '$vars',
        operations: createOps(),
      }),
    );
    const without = ok(
      await call('render_marking', {
        project: 'batch',
        ref: '$vars',
        operations: createOps([
          { section: 'Color:', label: 'Black', options: [] },
          { section: 'Size:', label: 'M', options: [] },
        ]),
      }),
    );
    expect(inkPixels(await raster(withRows))).toBeGreaterThan(
      inkPixels(await raster(without)),
    );
  });

  it('measure_component: the outer column hugs its inner rows (more rows, more height; more options, more width)', async () => {
    const measure = async (values: Record<string, unknown>) =>
      ok(
        await call('measure_component', {
          project: 'batch',
          specId: 'lib',
          type: 'variations',
          values,
        }),
      ).json as {
        units: { width: number; height: number };
        follows: Record<string, boolean>;
      };
    const one = await measure({ variations: [VARIATIONS[0]] });
    const two = await measure({ variations: VARIATIONS });
    expect(one.follows).toEqual({ width: true, height: true });
    expect(two.units.height).toBeGreaterThan(one.units.height);
    const fewer = await measure({
      variations: [{ ...VARIATIONS[0], options: [VARIATIONS[0]!.options[0]] }],
    });
    expect(one.units.width).toBeGreaterThan(fewer.units.width);
  });
});
