import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addTypedAnnotation,
  createMarking,
  serialize,
  setFieldValue,
  specFiles,
} from '../../src/model';
import { variantsProject } from '../model/variantsFixtures';
import { layerOf } from '../model/specFixtures';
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

// Stage #5492, phase C1 (decisions 24 and 25): `get_code_hints` carries each (type, case) block once in `codes`,
// and each annotation of a type with `variants` names it in `code`.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let root: string;
let mcp: Connection;
const ids: Record<string, string> = {};

function screenProject() {
  let p = variantsProject();
  const layerId = layerOf(p, 'm3', 'ui');
  p = createMarking(p, {
    id: 'MSCREEN',
    containerId: 'I1',
    rect: { x: 0, y: 500, width: 900, height: 400 },
    name: 'screen',
  });
  for (let i = 0; i < 5; i++)
    p = addTypedAnnotation(p, {
      id: `CH${i}`,
      markingId: 'MSCREEN',
      layerId,
      type: { specId: 'm3', typeId: 'button' },
    });
  return p;
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mcp-codeonce-'));
  const source = screenProject();
  // Fill the values after the ids exist: the chips are the base `outlined` x3, `text` and the default.
  let p = source;
  for (const [i, style] of ['outlined', 'outlined', 'outlined', 'text'].entries())
    p = setFieldValue(p, `CH${i}`, 'style', style);
  for (let i = 0; i < 5; i++) p = setFieldValue(p, `CH${i}`, 'label', `Chip ${i}`);
  for (const id of allIds(p)) ids[id] = uuidFor(id);
  const dir = join(root, 'projetos', 'screen');
  mkdirSync(join(dir, 'images'), { recursive: true });
  mkdirSync(join(dir, 'specs'), { recursive: true });
  writeFileSync(join(dir, 'images', 'a.png'), PNG_1X1);
  writeFileSync(join(dir, 'mapping.json'), withUuids(serialize(p), Object.keys(ids)));
  for (const [file, content] of specFiles(p)) writeFileSync(join(dir, file), content);
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
});

const mRef = (key: string) => `mapping://screen/m/${codeOf(ids[key]!)}`;
const hints = async (select?: unknown) =>
  ok(
    await mcp.call<Json>('get_code_hints', {
      ref: mRef('MSCREEN'),
      platform: 'compose',
      ...(select === undefined ? {} : { select }),
    }),
  );
const annotationsOf = (node: Json): Json[] => [
  ...(node.annotations ?? []),
  ...(node.children ?? []).flatMap(annotationsOf),
];

describe('get_code_hints: one block per variation', () => {
  it('holds each (type, case) block once, keyed by case, and names it in each annotation', async () => {
    const h = await hints();
    expect(Object.keys(h.codes).sort()).toEqual([
      'm3/button',
      'm3/button#outlined',
      'm3/button#text',
    ]);
    expect(h.codes['m3/button#outlined'].symbol).toBe(
      'androidx.compose.material3.OutlinedButton',
    );
    expect(h.codes['m3/button#outlined']).not.toHaveProperty('variants');
    const annotations = annotationsOf(h.tree);
    const outlined = annotations.filter((a) =>
      a.args?.some((x: Json) => /Chip [012]/.test(String(x.value))),
    );
    expect(outlined).toHaveLength(3);
    for (const a of outlined) expect(a.code).toBe('m3/button#outlined');
    const text = annotations.find((a) => a.args?.some((x: Json) => x.value === 'Chip 3'));
    expect(text?.code).toBe('m3/button#text');
    // Every `code` names a block in `codes`, and none is an object.
    for (const a of annotations)
      if (a.code !== undefined) expect(h.codes).toHaveProperty([a.code]);
  });

  it('carries each (type, case) block exactly once without select (decision 25)', async () => {
    const h = await hints();
    const named = annotationsOf(h.tree)
      .map((a) => a.code)
      .filter((c) => c !== undefined);
    expect(named).toHaveLength(5);
    expect(named.every((c) => typeof c === 'string')).toBe(true);
    expect(Object.keys(h.codes).sort()).toEqual([...new Set(named)].sort());
    const text = JSON.stringify(h);
    // The resolved block's `definition` is not repeated per annotation: three blocks plus the type's base.
    expect(text.split('"definition"').length - 1).toBe(Object.keys(h.codes).length + 1);
  });

  it('builds `codes` only when selected, and select names it', async () => {
    const only = await hints({ tree: true });
    expect(only.codes ?? {}).toEqual({});
    expect(annotationsOf(only.tree).some((a) => typeof a.code === 'string')).toBe(true);
    const picked = await hints({ codes: true });
    expect(Object.keys(picked.codes).length).toBeGreaterThan(0);
    expect(picked).not.toHaveProperty('tree');
  });
});
