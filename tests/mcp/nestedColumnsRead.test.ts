import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';

// Stage #4119, NT1: a nested table column (formatVersion 34) shows in the MCP reads of the package
// (`get_specialization`, `get_component`), `list_components` is untouched, and `validate_specialization`
// accepts it from 34 and refuses it before, at the exact column path.

interface Column {
  key: string;
  type: string;
  options?: string[];
  columns?: Column[];
}
interface Field {
  key: string;
  type: string;
  columns?: Column[];
}
type Json = Record<string, unknown>;

const NESTED_COLUMNS: Column[] = [
  { key: 'section', type: 'string' },
  {
    key: 'options',
    type: 'table',
    columns: [
      { key: 'value', type: 'string' },
      { key: 'state', type: 'enum', options: ['available', 'selected'] },
    ],
  },
];

function specOf(formatVersion: number): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'picker-lib',
    name: 'Picker library',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'picker',
            name: 'Picker',
            fields: [{ key: 'variations', type: 'table', columns: NESTED_COLUMNS }],
          },
        ],
      },
    ],
  };
}

let root: string;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-nested-cols-'));
  mkdirSync(join(root, 'lib', 'picker'), { recursive: true });
  writeFileSync(
    join(root, 'lib', 'picker', 'picker.spec.json'),
    JSON.stringify(specOf(34)),
  );

  // A project with the specialization applied, for `get_specialization`.
  const dir = join(root, 'projects', 'pickers');
  const specFile = 'specs/picker/picker.spec.json';
  mkdirSync(join(dir, 'specs', 'picker'), { recursive: true });
  writeFileSync(join(dir, specFile), JSON.stringify(specOf(34)));
  const parsed = parseSpecText(JSON.stringify(specOf(34)));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const applied = applySpecialization(
    projectWithLayer({
      name: 'Pickers',
      now: NOW,
      firstLayer: {
        id: 'cccccccc-0000-4000-8000-000000000001',
        name: 'Free',
        color: '#D32F2F',
      },
    }),
    parsed.spec,
    { newId: () => `dddddddd-0000-4000-8000-${String(++n).padStart(12, '0')}` },
  );
  writeFileSync(
    join(dir, 'mapping.json'),
    serialize({
      ...applied,
      specializations: applied.specializations.map((s) => ({ ...s, file: specFile })),
    }),
  );

  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
});

const variationsOf = (fields: Field[]): Field => {
  const field = fields.find((f) => f.key === 'variations');
  expect(field).toBeDefined();
  return field!;
};

describe('nested table columns in the MCP reads', () => {
  it('get_component shows the nested columns of the field', async () => {
    const got = ok(
      await mcp.call<{ type: string; fields: Field[] }>('get_component', {
        path: 'lib/picker',
        type: 'picker',
      }),
    );
    expect(got.type).toBe('picker');
    const variations = variationsOf(got.fields);
    expect(variations.type).toBe('table');
    expect(variations.columns).toMatchObject(NESTED_COLUMNS);
    const options = variations.columns?.find((c) => c.key === 'options');
    expect(options?.type).toBe('table');
    expect(options?.columns?.map((c) => c.key)).toEqual(['value', 'state']);
    expect(options?.columns?.[1]?.options).toEqual(['available', 'selected']);
  });

  it('get_specialization shows the nested columns of the type field', async () => {
    const view = ok(
      await mcp.call<{
        spec: { layers: { annotationTypes: { id: string; fields: Field[] }[] }[] };
      }>('get_specialization', { project: 'pickers', specId: 'picker-lib' }),
    );
    const type = view.spec.layers[0]?.annotationTypes.find((t) => t.id === 'picker');
    const variations = variationsOf(type?.fields ?? []);
    expect(variations.columns).toMatchObject(NESTED_COLUMNS);
    expect(variations.columns?.[1]?.columns?.[1]?.options).toEqual([
      'available',
      'selected',
    ]);
  });

  it('list_components is untouched by the nested columns', async () => {
    const list = ok(
      await mcp.call<{ count: number; components: { type: string }[] }>(
        'list_components',
        { path: 'lib/picker' },
      ),
    );
    expect(Object.keys(list).sort()).toEqual(
      expect.arrayContaining(['count', 'components']),
    );
    expect(list.components.every((c) => !('columns' in c) && !('fields' in c))).toBe(
      true,
    );
  });

  it('validate_specialization accepts the nested column at 34', async () => {
    const result = ok(
      await mcp.call<{ valid: boolean; errors: string[] }>('validate_specialization', {
        text: JSON.stringify(specOf(34)),
      }),
    );
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('validate_specialization refuses it at 33, at the exact column path', async () => {
    const result = ok(
      await mcp.call<{
        valid: boolean;
        errors: string[];
        issues?: { path: string; message: string }[];
      }>('validate_specialization', { text: JSON.stringify(specOf(33)) }),
    );
    expect(result.valid).toBe(false);
    const path = 'layers[0].annotationTypes[0].fields[0].columns[1].type';
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        path,
        message: expect.stringContaining('only allowed with formatVersion 34'),
      }),
    );
    expect(result.errors.some((e) => e.includes(path))).toBe(true);
  });
});
