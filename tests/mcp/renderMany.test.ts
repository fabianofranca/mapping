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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  addContainer,
  applySpecialization,
  parseSpecText,
  serialize,
} from '../../src/model';
import { encodeImage } from '../../mcp/image/codecs';
import { createRaster } from '../../mcp/image/raster';
import * as changes from '../../mcp/changes';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { serveRoots } from './createTreeSupport';
import type { Connection } from './workspace';

// B5 (stage #4002, decision 20): `render_container` takes `refs` (2 to 12 containers of one batch or proposal): the
// batch is prepared once and one image per container comes back, in order, with a `containers` list.

const LIBRARY = join(__dirname, '../../libraries/material3-compose');
const FLOW = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/flow24.json'), 'utf8'),
) as Record<string, unknown>[];

interface Reply {
  readonly isError: boolean;
  readonly json: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The base64 data of each returned image, in order. */
  readonly images: string[];
}

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-render-many-'));
  const dir = join(root, 'flow');
  mkdirSync(join(dir, 'images'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'material3-compose'), { recursive: true });
  const spec = parseSpecText(
    readFileSync(join(LIBRARY, 'material3-compose.spec.json'), 'utf8'),
  );
  if (!spec.ok) throw new Error('unreadable library');
  let p = projectWithLayer({
    name: 'Flow',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  p = applySpecialization(p, spec.spec, {
    packageSpecName: 'material3-compose.spec.json',
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  // A second project with two containers on disk (no batch).
  const plain = join(root, 'plain');
  mkdirSync(join(plain, 'images'), { recursive: true });
  let q = projectWithLayer({
    name: 'Plain',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'Free',
      color: '#D32F2F',
    },
  });
  for (const i of [1, 2]) {
    const raster = createRaster(40 + (i - 1) * 20, 30);
    writeFileSync(join(plain, 'images', `p${i}.png`), await encodeImage(raster, 'png'));
    q = addContainer(q, {
      id: `bbbbbbbb-0000-4000-8000-00000000000${i}`,
      file: `images/p${i}.png`,
      width: raster.width,
      height: raster.height,
    });
  }
  writeFileSync(join(plain, 'mapping.json'), serialize(q));
  mcp = await serveRoots([root], [], false);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

async function render(args: Record<string, unknown>): Promise<Reply> {
  const result = await mcp.client.callTool({ name: 'render_container', arguments: args });
  const content = result.content as { type: string; text?: string; data?: string }[];
  return {
    isError: result.isError === true,
    json: JSON.parse(content.find((c) => c.type === 'text')?.text ?? '{}'),
    images: content.filter((c) => c.type === 'image').map((c) => c.data!),
  };
}

const ALIASES = (n: number) => Array.from({ length: n }, (_, i) => `$s${i}`);
const errorCode = (reply: Reply) => {
  expect(reply.isError).toBe(true);
  return (reply.json.error as { code: string }).code;
};

describe('render_container with `refs`', () => {
  it('returns one image per container in order, each equal to the single `ref` render', async () => {
    const aliases = ALIASES(3);
    const many = await render({ project: 'flow', refs: aliases, operations: FLOW });
    expect(many.isError, JSON.stringify(many.json)).toBe(false);
    expect(many.images).toHaveLength(3);
    for (const [i, alias] of aliases.entries()) {
      const single = await render({ project: 'flow', ref: alias, operations: FLOW });
      expect(single.isError).toBe(false);
      expect(many.images[i], alias).toBe(single.images[0]);
    }
  });

  it('lists each container with its ref, alias, size and warnings', async () => {
    const aliases = ALIASES(3);
    const many = await render({ project: 'flow', refs: aliases, operations: FLOW });
    const list = many.json.containers as Record<string, any>[]; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(list).toHaveLength(3);
    for (const [i, alias] of aliases.entries()) {
      const single = await render({ project: 'flow', ref: alias, operations: FLOW });
      expect(list[i]).toMatchObject({
        ref: expect.stringMatching(/^mapping:\/\/flow\/i\//),
        alias,
        width: single.json.width,
        height: single.json.height,
      });
      expect(Array.isArray(list[i]!.warnings)).toBe(true);
    }
    expect(many.json.preview).toMatchObject({ operations: FLOW.length });
  });

  it('prepares the batch once', async () => {
    const spy = vi.spyOn(changes, 'prepareBatch');
    try {
      const many = await render({
        project: 'flow',
        refs: ALIASES(5),
        operations: FLOW,
      });
      expect(many.isError).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('draws containers that are already on disk, with no batch', async () => {
    const many = await render({
      project: 'plain',
      refs: [
        'bbbbbbbb-0000-4000-8000-000000000001',
        'bbbbbbbb-0000-4000-8000-000000000002',
      ],
    });
    expect(many.isError, JSON.stringify(many.json)).toBe(false);
    expect(many.images).toHaveLength(2);
    expect((many.json.containers as { width: number }[]).map((c) => c.width)).toEqual([
      40, 60,
    ]);
  });

  it('is `invalid-arguments` with `compare`, `region`, fewer than 2 or more than 12 refs, or with `ref` as well', async () => {
    const base = { project: 'flow', operations: FLOW };
    const two = ALIASES(2);
    expect(errorCode(await render({ ...base, refs: two, compare: {} }))).toBe(
      'invalid-arguments',
    );
    expect(
      errorCode(
        await render({
          ...base,
          refs: two,
          region: { x: 0, y: 0, width: 10, height: 10 },
        }),
      ),
    ).toBe('invalid-arguments');
    expect(errorCode(await render({ ...base, refs: ALIASES(13) }))).toBe(
      'invalid-arguments',
    );
    expect(errorCode(await render({ ...base, refs: ALIASES(1) }))).toBe(
      'invalid-arguments',
    );
    expect(errorCode(await render({ ...base, refs: two, ref: '$s0' }))).toBe(
      'invalid-arguments',
    );
    expect(errorCode(await render({ ...base }))).toBe('invalid-arguments');
  });

  it('takes 12 containers in less than 3 times one container', async () => {
    const args = { project: 'flow', operations: FLOW };
    await render({ ...args, ref: '$s0' }); // warm-up
    const time = async (refs: string[]) => {
      const start = performance.now();
      const reply =
        refs.length === 1
          ? await render({ ...args, ref: refs[0] })
          : await render({ ...args, refs });
      const ms = performance.now() - start;
      expect(reply.isError, JSON.stringify(reply.json)).toBe(false);
      expect(reply.images).toHaveLength(refs.length);
      return ms;
    };
    const one = Math.min(await time(['$s0']), await time(['$s0']));
    const twelve = Math.min(await time(ALIASES(12)), await time(ALIASES(12)));
    console.info(
      `render_container flow24: 1 container ${one.toFixed(0)} ms, 12 containers ${twelve.toFixed(0)} ms`,
    );
    expect(twelve).toBeLessThan(one * 3);
  });
});
