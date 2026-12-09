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

// Stage #4557, OB5: an `object` field (`variant`, with a `kind` enum) draws through `render_marking`,
// `render_container`, `get_marking_image`, `measure_component` and `plan_changes`: the stored marking, a batch that
// repeats its values and a batch that changes `variant.kind` go through the same engine (same pixels for the same
// values; another kind, other pixels).

const LAYER = 'cccccccc-0000-4000-8000-000000000001';
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';
const MARKING = 'aaaaaaaa-0000-4000-8000-000000000002';
const ANNOTATION = 'eeeeeeee-0000-4000-8000-000000000001';
const RECT = { x: 20, y: 30, width: 200, height: 100 };

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 35,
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
          id: 'avatar',
          name: 'Avatar',
          component: 'components/avatar.json',
          fields: [
            {
              key: 'variant',
              type: 'object',
              fields: [
                {
                  key: 'kind',
                  type: 'enum',
                  options: ['initial', 'photo', 'icon'],
                  default: 'initial',
                },
                { key: 'category', type: 'string' },
                { key: 'label', type: 'string' },
                { key: 'url', type: 'string' },
                { key: 'icon', type: 'string' },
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
  id: 'avatar',
  name: 'Avatar',
  size: { width: 200, height: 100 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column', gap: 4, padding: 8 },
    fill: '#FFFFFF',
    children: [
      {
        type: 'text',
        text: { $field: 'variant.category', default: '' },
        width: 'hug',
        height: 'hug',
        font: { size: 12, lineHeight: 16 },
        color: '#000000',
      },
      {
        type: 'text',
        text: {
          $switch: 'variant.kind',
          cases: {
            initial: { $field: 'variant.label', default: '' },
            photo: { $field: 'variant.url', default: '' },
            icon: { $field: 'variant.icon', default: '' },
          },
          default: '',
        },
        width: 'hug',
        height: 'hug',
        font: { size: 18, lineHeight: 22 },
        color: '#000000',
      },
    ],
  },
};

const VARIANT = {
  kind: 'initial',
  category: 'Team',
  label: 'Ana Maria',
  url: 'a.png',
  icon: 'star',
};

let base: string;
let client: Client;

async function writeProject(name: string): Promise<void> {
  const dir = join(base, name);
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(dir, 'images'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(SPEC));
  writeFileSync(join(lib, 'components', 'avatar.json'), JSON.stringify(COMPONENT));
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
    type: { specId: 'lib', typeId: 'avatar' },
  });
  for (const [key, value] of Object.entries(VARIANT))
    p = setFieldValue(p, ANNOTATION, `variant.${key}`, value);
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-render-object-'));
  await writeProject('stored');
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

const STORED_MARKING = 'mapping://stored/m/aaaaaaaa';
const STORED_CONTAINER = 'mapping://stored/i/bbbbbbbb';
const STORED_ANNOTATION = 'mapping://stored/a/eeeeeeee';

const variantOps = (variant: Record<string, string>) => [
  { op: 'update_annotation', annotation: STORED_ANNOTATION, values: { variant } },
];

const inkPixels = (r: Raster): number => {
  let n = 0;
  for (let i = 0; i < r.data.length; i += 4)
    if (r.data[i] === 0 && r.data[i + 1] === 0 && r.data[i + 2] === 0) n += 1;
  return n;
};

const drawMarking = async (operations?: unknown) =>
  raster(
    ok(
      await call('render_marking', {
        project: 'stored',
        ref: STORED_MARKING,
        ...(operations === undefined ? {} : { operations }),
      }),
    ),
  );

describe('an object field through the MCP tools', () => {
  it('plan_changes plans a batch that gives the object', async () => {
    const plan = ok(
      await call('plan_changes', {
        project: 'stored',
        operations: variantOps({ ...VARIANT, kind: 'photo' }),
      }),
    );
    expect(plan.json.errors ?? []).toEqual([]);
  });

  it('render_marking draws the stored object through the dotted paths', async () => {
    expect(inkPixels(await drawMarking())).toBeGreaterThan(20);
  });

  it('a batch hands the same object the same pixels, whether it names the object or the dotted paths', async () => {
    const whole = await drawMarking(variantOps(VARIANT));
    const dotted = await drawMarking([
      {
        op: 'update_annotation',
        annotation: STORED_ANNOTATION,
        values: Object.fromEntries(
          Object.entries(VARIANT).map(([key, value]) => [`variant.${key}`, value]),
        ),
      },
    ]);
    expect(dotted.data).toEqual(whole.data);
    expect(inkPixels(whole)).toBeGreaterThan(20);
  });

  it('another kind changes the pixels', async () => {
    const initial = await drawMarking(variantOps(VARIANT));
    const photo = await drawMarking(variantOps({ ...VARIANT, kind: 'photo' }));
    expect(photo.data).not.toEqual(initial.data);
    expect(inkPixels(photo)).toBeGreaterThan(0);
  });

  it('render_container and get_marking_image draw it', async () => {
    const container = await raster(
      ok(await call('render_container', { project: 'stored', ref: STORED_CONTAINER })),
    );
    expect(container.width).toBe(300);
    expect(inkPixels(container)).toBeGreaterThan(20);
    const shown = ok(
      await call('get_marking_image', { project: 'stored', ref: STORED_MARKING }),
    );
    expect(shown.image).toBeDefined();
  });

  it('measure_component takes the object in `values`: the stored ones and the same ones measure alike, a longer label widens', async () => {
    const measure = async (variant: Record<string, string>) =>
      ok(
        await call('measure_component', {
          project: 'stored',
          specId: 'lib',
          type: 'avatar',
          values: { variant },
        }),
      ).json.units as { width: number; height: number };
    const short = await measure(VARIANT);
    expect(await measure({ ...VARIANT })).toEqual(short);
    const long = await measure({
      ...VARIANT,
      label: `${VARIANT.label} the Third of Name`,
    });
    expect(long.width).toBeGreaterThan(short.width);
  });
});
