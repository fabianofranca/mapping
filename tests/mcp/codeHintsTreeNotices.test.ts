import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  serialize,
  specFiles,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { idGen, layerOf } from '../model/specFixtures';
import { ok } from './proposalSupport';
import {
  PNG_1X1,
  allIds,
  codeOf,
  connect,
  uuidFor,
  withUuids,
  type Connection,
} from './workspace';

// Stage #5493, phase C1 (decision 30): a tree-only `select` of `get_code_hints` still brings the notices of the
// types in the tree, once per type, in `treeNotices`; with `types` selected nothing changes.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const code = (symbol: string) => ({ compose: { symbol, path: `${symbol}.kt` } });

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 10,
  id: 'av',
  name: 'Tree notices',
  version: 1,
  platforms: [
    {
      id: 'compose',
      name: 'Compose',
      language: 'kotlin',
      repo: { url: 'https://example.com/r', ref: 'v1' },
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: [
        {
          id: 'lazy-column',
          name: 'Lazy column',
          fields: [
            {
              key: 'spacing',
              type: 'string',
              notices: [{ kind: 'pending', message: 'No scrolling on the canvas.' }],
            },
          ],
          notices: [{ kind: 'diverges', message: 'Scrolling is not drawn.' }],
          code: code('LazyColumn'),
        },
        {
          id: 'simple',
          name: 'Simple',
          fields: [{ key: 'title', type: 'string' }],
          code: code('Simple'),
        },
      ],
    },
  ],
};

function build(): Project {
  const parsed = parseSpec(SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: idGen('LV') });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  const layerId = layerOf(p, 'av', 'ui');
  const add = (id: string, typeId: string, rect: [number, number, number]) => {
    p = createMarking(p, {
      id: `M${id}`,
      containerId: 'I1',
      rect: { x: rect[0], y: rect[1], width: rect[2], height: rect[2] },
      name: id,
    });
    p = addTypedAnnotation(p, {
      id,
      markingId: `M${id}`,
      layerId,
      type: { specId: 'av', typeId },
    });
  };
  add('L1', 'lazy-column', [0, 0, 800]);
  add('L2', 'lazy-column', [10, 10, 300]);
  add('S1', 'simple', [400, 400, 100]);
  return p;
}

let root: string;
let mcp: Connection;
const ids: Record<string, string> = {};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mcp-treenotices-'));
  const source = build();
  for (const id of allIds(source)) ids[id] = uuidFor(id);
  const dir = join(root, 'projetos', 'tn');
  mkdirSync(join(dir, 'images'), { recursive: true });
  mkdirSync(join(dir, 'specs'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(
    join(dir, 'mapping.json'),
    withUuids(serialize(source), [...allIds(source)]),
  );
  for (const [file, content] of specFiles(source))
    writeFileSync(join(dir, file), content);
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
});

const hints = async (select?: unknown) =>
  ok(
    await mcp.call<Json>('get_code_hints', {
      ref: `mapping://tn/m/${codeOf(ids.ML1!)}`,
      platform: 'compose',
      ...(select === undefined ? {} : { select }),
    }),
  );

describe('get_code_hints: notices of a tree-only selection', () => {
  it('brings the notices of each type in the tree once, and none for a type without notices', async () => {
    const h = await hints({ tree: true });
    expect(h).not.toHaveProperty('types');
    expect(Object.keys(h.treeNotices)).toEqual(['av/lazy-column']);
    expect(h.treeNotices['av/lazy-column']).toEqual([
      { kind: 'diverges', message: 'Scrolling is not drawn.' },
      { kind: 'pending', message: 'No scrolling on the canvas.', key: 'spacing' },
    ]);
  });

  it('keeps the notices with a node selection under the tree', async () => {
    const h = await hints({ tree: { annotations: { type: true } } });
    expect(h.treeNotices['av/lazy-column']).toHaveLength(2);
  });

  it('changes nothing with `types` selected, or without select', async () => {
    const both = await hints({ tree: true, types: true });
    expect(both).not.toHaveProperty('treeNotices');
    expect(both.types['av/lazy-column'].notices).toHaveLength(2);
    expect(await hints()).not.toHaveProperty('treeNotices');
    expect(await hints({ codes: true })).not.toHaveProperty('treeNotices');
  });
});
