import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getComponent } from '../../mcp/componentTools';
import { Roots } from '../../mcp/paths';
import { Refs } from '../../mcp/items';
import { specializationView } from '../../mcp/views';
import { addContainer, applySpecialization, parseSpec, type Spec } from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { idGen } from '../model/specFixtures';

// Stage #4557, OB1 (decision 21): `get_component` and `get_specialization` show the inner fields of an
// `object` field, nested under it (`fields`), at every level and in an object column of a table.

type Json = Record<string, unknown>;
interface FieldView {
  key: string;
  type: string;
  default?: unknown;
  options?: string[];
  optionSet?: string;
  columns?: FieldView[];
  fields?: FieldView[];
}

const LONG = Array.from({ length: 20 }, (_, i) => `option-${i}`);

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 35,
  id: 'composite',
  name: 'Composite',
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
          fields: [
            { key: 'title', type: 'string' },
            {
              key: 'variant',
              type: 'object',
              fields: [
                { key: 'kind', type: 'enum', options: LONG, default: 'option-1' },
                { key: 'label', type: 'string', visibleWhen: { kind: 'option-1' } },
                {
                  key: 'form',
                  type: 'object',
                  fields: [{ key: 'name', type: 'string', required: true }],
                },
              ],
            },
            {
              key: 'items',
              type: 'table',
              columns: [
                {
                  key: 'price',
                  type: 'object',
                  fields: [
                    { key: 'amount', type: 'number' },
                    { key: 'unit', type: 'enum', options: LONG },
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

/** The keys of a field view and, indented one level per object or table level, those below it. */
function outline(fields: readonly FieldView[], depth = 0): string[] {
  return fields.flatMap((f) => [
    `${'  '.repeat(depth)}${f.key}:${f.type}`,
    ...outline(f.fields ?? f.columns ?? [], depth + 1),
  ]);
}

const EXPECTED = [
  'title:string',
  'variant:object',
  '  kind:enum',
  '  label:string',
  '  form:object',
  '    name:string',
  'items:table',
  '  price:object',
  '    amount:number',
  '    unit:enum',
];

describe('get_component shows the inner fields of an object', () => {
  let base: string;
  let roots: Roots;

  beforeAll(() => {
    base = mkdtempSync(join(tmpdir(), 'object-fields-read-'));
    mkdirSync(join(base, 'lib'));
    writeFileSync(join(base, 'lib', 'composite.spec.json'), JSON.stringify(SPEC));
    roots = new Roots([base]);
  });

  afterAll(() => rmSync(base, { recursive: true, force: true }));

  const read = async (): Promise<Json & { fields: FieldView[]; optionSets?: Json }> =>
    (await getComponent(roots, { path: join(base, 'lib'), type: 'avatar' })) as never;

  it('nests the inner fields under the object, at every level and in an object column', async () => {
    const view = await read();
    expect(outline(view.fields)).toEqual(EXPECTED);
  });

  it('an object has no options or default of its own; an inner enum keeps its default', async () => {
    const { fields } = await read();
    const variant = fields.find((f) => f.key === 'variant')!;
    expect(variant.options).toBeUndefined();
    expect('default' in variant).toBe(false);
    expect(variant.fields?.find((f) => f.key === 'kind')?.default).toBe('option-1');
  });

  it('a long option list shared by an inner field and an object column comes once in optionSets', async () => {
    const view = await read();
    const sets = view.optionSets as Record<string, string[]>;
    const kind = view.fields.find((f) => f.key === 'variant')!.fields![0]!;
    const unit = view.fields.find((f) => f.key === 'items')!.columns![0]!.fields![1]!;
    expect(kind.optionSet).toBeDefined();
    expect(unit.optionSet).toBe(kind.optionSet);
    expect(sets[kind.optionSet!]).toEqual(LONG);
  });
});

describe('get_specialization shows the inner fields of an object', () => {
  it('the written spec carries each object with its inner fields', () => {
    const parsed = parseSpec(SPEC);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    let project = applySpecialization(emptyProject(), parsed.spec as Spec, {
      newId: idGen('LS'),
    });
    project = addContainer(project, { id: 'I1', file: 'a.png', width: 10, height: 10 });
    const refs = new Refs({ project, specWarnings: [] } as never);
    const view = specializationView(refs, 'composite') as unknown as {
      spec: { layers: { annotationTypes: { fields: FieldView[] }[] }[] };
    };
    const fields = view.spec.layers[0]!.annotationTypes[0]!.fields;
    expect(outline(fields)).toEqual(EXPECTED);
  });
});
