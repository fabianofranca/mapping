import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SPEC_VALUE_MAPPING_FORMAT_VERSION,
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpec,
  serialize,
  setFieldValue,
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

// Stage #5319, A1 (decisions 11b to 11d): `get_code_hints` writes a free color through `{hex}` and leaves out the
// argument of a theme role translated to `null`; the two fields share the `containerColor` parameter, so there is one
// argument and it is the first one passed.

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC = {
  format: 'mapping-spec',
  formatVersion: SPEC_VALUE_MAPPING_FORMAT_VERSION,
  id: 'ds',
  name: 'Free color',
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
          id: 'button',
          name: 'Button',
          fields: [
            { key: 'label', type: 'string' },
            { key: 'role', type: 'enum', options: ['none', 'primary', 'surface'] },
            { key: 'color', type: 'color' },
          ],
          code: {
            compose: {
              symbol: 'Button',
              path: 'Button.kt',
              params: {
                label: 'text',
                role: 'containerColor',
                color: 'containerColor',
              },
              values: {
                role: {
                  primary: 'MaterialTheme.colorScheme.primary',
                  surface: 'MaterialTheme.colorScheme.surface',
                  none: null,
                },
              },
              formats: { color: 'Color(0xFF{hex})' },
            },
          },
        },
      ],
    },
  ],
};

function build(spec: unknown): Project {
  const parsed = parseSpec(spec);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: idGen('LV') });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  const layerId = layerOf(p, 'ds', 'ui');
  const add = (id: string, x: number, values: Record<string, string>) => {
    p = createMarking(p, {
      id: `M${id}`,
      containerId: 'I1',
      rect: { x, y: 0, width: 50, height: 50 },
      name: id,
    });
    p = addTypedAnnotation(p, {
      id,
      markingId: `M${id}`,
      layerId,
      type: { specId: 'ds', typeId: 'button' },
    });
    for (const [k, v] of Object.entries(values)) p = setFieldValue(p, id, k, v);
  };
  add('FREE', 0, { label: 'Go', role: 'none', color: '#6750A4' });
  add('ROLE', 100, { label: 'Go', role: 'primary', color: '#6750A4' });
  add('NONE', 200, { label: 'Go', role: 'none' });
  return p;
}

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-mcp-free-color-'));
  const source = build(SPEC);
  const dir = join(root, 'projetos', 'free');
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

interface Arg {
  readonly field: string;
  readonly name: string;
  readonly value: unknown;
}

/** The `args` of the button annotation in the hints tree of a marking. */
async function argsOf(marking: string): Promise<Arg[]> {
  const h = ok(
    await mcp.call<Json>('get_code_hints', {
      ref: `mapping://free/m/${codeOf(uuidFor(marking))}`,
      platform: 'compose',
    }),
  );
  const found: Arg[][] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (typeof node === 'object' && node !== null) {
      const record = node as Record<string, unknown>;
      if (record.type === 'ds/button' && Array.isArray(record.args)) {
        found.push(record.args as Arg[]);
      }
      Object.values(record).forEach(walk);
    }
  };
  walk(h.tree);
  return found[0] ?? [];
}

describe('get_code_hints: a free color and a null role', () => {
  it('writes Color(0xFF6750A4) and omits the role argument', async () => {
    const args = await argsOf('MFREE');
    expect(args.filter((a) => a.name === 'containerColor')).toEqual([
      { field: 'color', name: 'containerColor', value: 'Color(0xFF6750A4)' },
    ]);
    expect(args.map((a) => a.field)).toEqual(['label', 'color']);
  });

  it('with a role filled in, the role is the one argument of the parameter', async () => {
    const args = await argsOf('MROLE');
    expect(args.filter((a) => a.name === 'containerColor')).toEqual([
      {
        field: 'role',
        name: 'containerColor',
        value: 'MaterialTheme.colorScheme.primary',
      },
    ]);
  });

  it('with nothing else to pass, the null role leaves no containerColor argument but an empty color', async () => {
    const args = await argsOf('MNONE');
    expect(args.filter((a) => a.field === 'role')).toEqual([]);
    expect(args.filter((a) => a.name === 'containerColor')).toHaveLength(1);
  });
});
