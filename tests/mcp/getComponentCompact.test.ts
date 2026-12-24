import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getComponent } from '../../mcp/componentTools';
import { Roots } from '../../mcp/paths';
import type { Spec } from '../../src/model';
import { connect, type Connection } from './workspace';

// Stage #4074, MP5 (decisions 21 to 24): `get_component` is compact by default. The component JSON,
// the `code` view and the external examples' JSON come with `include`; `omitted` says what was left
// out; a long option list shared by several fields comes once in `optionSets`.

type Json = Record<string, unknown>;
interface FieldView {
  key: string;
  type: string;
  options?: string[];
  optionSet?: string;
  optionCount?: number;
  columns?: FieldView[];
}
interface Omitted {
  part: string;
  bytes: number;
}

const ROOT = resolve('.');
const MATERIAL3 = 'tests/fixtures/material3';
const roots = new Roots([ROOT]);
const get = (type: string, include?: string[]): Promise<Json> =>
  getComponent(roots, {
    reference: 'material3-compose',
    type,
    ...(include === undefined ? {} : { include }),
  });
const size = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));
/** UTF-16 units: how the sizes of "What was measured" of #4074 were counted. */
const chars = (value: unknown): number => JSON.stringify(value).length;

// Sizes of the reference library's responses on `main` (the numbers of "What was measured" of #4074).
// The chip and top-app-bar sizes follow A3 of #5319 (icon fields without `suggestions`); the chip's follows A2 of #5441 (the `visible` frame, +166); F3 of #5492 draws the chip and switch visual fields (chip 114278 to 158195, switch 89047 to 97183). CL1.3 of #5658 floors the expanded and collapsed heights at 24 (top-app-bar 61688 to 61876). B2 of #5564 renames the composable selectors (chip 158065 to 160307, date-picker 142749 to 143293). B3 of #5566 renames keys (switch 97089 to 97390) and moves the top app bar action icons to slot children (61791 to 55846). D1 of #5608 adds the `provide` of the `navigationIcon` and `actions` slots (55846 to 59610). C2 of #5569 removes the chip notice and the top app bar subtitle fields and rewrites the switch notes (chip 160307 to 159938, switch 97390 to 97652, top-app-bar 59610 to 53986). C3 of #5570 adds the input mode and its field colors to the date-picker (143293 to 170307).
const MAIN_SIZE: Record<string, number> = {
  chip: 159_938,
  'date-picker': 170_307,
  switch: 97_652,
  'top-app-bar': 53_986,
};

/** `optionSets` expanded back into the fields: what `main` answered. */
function expand(fields: FieldView[], sets: Record<string, string[]>): FieldView[] {
  return fields.map((field) => {
    const { optionSet, optionCount: _count, ...rest } = field;
    void _count;
    const out: FieldView = { ...rest };
    if (optionSet !== undefined) out.options = sets[optionSet]!;
    if (field.columns !== undefined) out.columns = expand(field.columns, sets);
    return out;
  });
}

describe('get_component compact by default (the reference material3-compose)', () => {
  it.each(Object.keys(MAIN_SIZE))(
    '%s: at most half of its size on main',
    async (type) => {
      const answer = await get(type);
      expect(chars(answer)).toBeLessThanOrEqual(MAIN_SIZE[type]! / 2);
    },
  );

  it('chip with no include has no component and no code, and omitted lists them with their bytes', async () => {
    const full = await get('chip', ['component', 'code', 'examples']);
    const answer = await get('chip');
    expect('component' in answer).toBe(false);
    expect('code' in answer).toBe(false);
    expect(answer.hasComponent).toBe(true);
    expect(answer.componentPath).toBe(full.componentPath);
    expect(answer.omitted).toEqual([
      { part: 'component', bytes: size(full.component) },
      { part: 'code', bytes: size(full.code) },
    ]);
    // Absent or empty: the same default.
    expect(await get('chip', [])).toEqual(answer);
  });

  it('the 36-color list is in optionSets once, keyed by the first color field; fields carry optionSet and optionCount', async () => {
    const answer = await get('chip');
    const fields = answer.fields as FieldView[];
    const sets = answer.optionSets as Record<string, string[]>;
    const colorFields = fields.filter((f) => f.optionSet !== undefined);
    expect(colorFields.length).toBeGreaterThan(10);
    const firstColor = fields.find(
      (f) => f.type === 'enum' && f.optionSet !== undefined,
    )!;
    expect(Object.keys(sets)).toEqual([firstColor.key]);
    expect(sets[firstColor.key]).toHaveLength(36);
    for (const field of colorFields) {
      expect(field.optionSet).toBe(firstColor.key);
      expect(field.optionCount).toBe(36);
      expect('options' in field).toBe(false);
    }
  });

  it('a short enum (composable, 7 options) stays inline', async () => {
    const answer = await get('chip');
    const composable = (answer.fields as FieldView[]).find(
      (f) => f.key === 'composable',
    )!;
    expect(composable.options).toHaveLength(7);
    expect(composable.optionSet).toBeUndefined();
    expect(composable.optionCount).toBeUndefined();
  });

  it.each(Object.keys(MAIN_SIZE))(
    "%s with all three parts: component and code are main's, and expanding optionSets gives main's fields",
    async (type) => {
      const compact = await get(type);
      const full = await get(type, ['component', 'code', 'examples']);
      const rebuilt = {
        ...compact,
        fields: expand(
          compact.fields as FieldView[],
          (compact.optionSets ?? {}) as Record<string, string[]>,
        ),
      };
      expect(full.component).toEqual(
        JSON.parse(
          readFileSync(
            join(ROOT, 'libraries/material3-compose', full.componentPath as string),
            'utf8',
          ),
        ),
      );
      // The size on main is the compact answer, plus the parts, with every list expanded.
      const expanded: Json & { fields: FieldView[] } = {
        ...full,
        fields: expand(
          full.fields as FieldView[],
          (full.optionSets ?? {}) as Record<string, string[]>,
        ),
      };
      delete expanded.optionSets;
      delete expanded.omitted;
      expect(chars(expanded)).toBe(MAIN_SIZE[type]);
      expect(rebuilt.fields).toEqual(expanded.fields);
      expect(full.omitted).toBeUndefined();
    },
  );

  it('a part asked for alone brings only that part', async () => {
    const component = await get('chip', ['component']);
    expect(component.component).toBeTruthy();
    expect('code' in component).toBe(false);
    expect((component.omitted as Omitted[]).map((o) => o.part)).toEqual(['code']);
    const code = await get('chip', ['code']);
    expect(code.code).toBeTruthy();
    expect('component' in code).toBe(false);
    expect((code.omitted as Omitted[]).map((o) => o.part)).toEqual(['component']);
  });

  it('invalid argument: an unknown part is an argument error', async () => {
    await expect(get('chip', ['nope'])).rejects.toMatchObject({
      code: 'invalid-arguments',
    });
  });
});

describe('get_component through the tool, with a library on disk', () => {
  let base: string;
  let mcp: Connection;

  beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'get-component-compact-'));
    const lib = join(base, 'lib');
    cpSync(MATERIAL3, lib, { recursive: true });
    const specFile = join(lib, 'material3.spec.json');
    const spec = JSON.parse(readFileSync(specFile, 'utf8')) as Spec;
    const types = spec.layers.flatMap((l) => l.annotationTypes);
    const button = types.find((t) => t.id === 'm3-button')!;
    button.examples = [
      ...(button.examples ?? []),
      { name: 'External', system: 'sdui', file: 'examples/settings.sdui.json' },
      { name: 'Accents', system: 'sdui', file: 'examples/accents.json' },
    ];
    writeFileSync(
      join(lib, 'examples/accents.json'),
      JSON.stringify({ text: '日本語のテキスト' }),
    );
    // A type with no component, with a 20-option list shared by a field and a table column.
    const options = Array.from({ length: 20 }, (_, i) => `option-${i}`);
    const plain = types.find((t) => t.id === 'm3-card')!;
    delete plain.component;
    delete plain.doc;
    delete plain.examples;
    delete plain.labelField;
    delete plain.code;
    delete plain.sources;
    plain.fields = [
      { key: 'first', type: 'enum', options },
      {
        key: 'rows',
        type: 'table',
        columns: [
          { key: 'pick', type: 'enum', options },
          { key: 'short', type: 'enum', options: ['a', 'b'] },
        ],
      },
      { key: 'again', type: 'enum', options },
    ] as never;
    // The column is the first holder of another list, shared with a later field.
    const other = Array.from({ length: 21 }, (_, i) => `other-${i}`);
    plain.fields.push(
      {
        key: 'grid',
        type: 'table',
        columns: [{ key: 'cell', type: 'enum', options: other }],
      },
      { key: 'last', type: 'enum', options: other },
    );
    writeFileSync(specFile, JSON.stringify(spec));
    mcp = await connect([base], { cwd: base });
  });

  afterAll(async () => {
    await mcp.close();
    rmSync(base, { recursive: true, force: true });
  });

  const call = async (args: Json): Promise<Json> => {
    const result = await mcp.call<Json>('get_component', { path: 'lib', ...args });
    expect(result.isError, JSON.stringify(result.data)).toBe(false);
    return result.data;
  };

  it('an external example without include has no json, and with include: ["examples"] has it as today', async () => {
    const compact = (await call({ type: 'm3-button' })) as {
      examples: Json[];
      omitted?: Omitted[];
    };
    const external = compact.examples.find((e) => e.name === 'External')!;
    expect(external).toEqual({
      name: 'External',
      system: 'sdui',
      file: 'examples/settings.sdui.json',
    });
    const withExamples = (await call({ type: 'm3-button', include: ['examples'] })) as {
      examples: Json[];
    };
    const full = withExamples.examples.find((e) => e.name === 'External')!;
    expect(full.json).toEqual(
      JSON.parse(readFileSync(join(base, 'lib/examples/settings.sdui.json'), 'utf8')),
    );
    const part = compact.omitted!.find((o) => o.part === 'examples')!;
    // Bytes, not UTF-16 units: the `accents.json` example has non-Latin text.
    expect(part.bytes).toBe(size(withExamples.examples) - size(compact.examples));
    expect(compact.omitted!.map((o) => o.part)).toEqual(['component', 'examples']);
  });

  it('a type with no component has no omitted entry for component; include component gives component: null', async () => {
    const compact = await call({ type: 'm3-card' });
    expect(compact.hasComponent).toBe(false);
    expect('component' in compact).toBe(false);
    expect(compact.omitted).toBeUndefined();
    const asked = await call({ type: 'm3-card', include: ['component'] });
    expect(asked.component).toBeNull();
  });

  it('invalid argument: include with an unknown value, or a repeated one, fails the input schema', async () => {
    for (const include of [['nope'], ['code', 'code']]) {
      const result = await mcp.client.callTool({
        name: 'get_component',
        arguments: { path: 'lib', type: 'm3-button', include },
      });
      expect(result.isError).toBe(true);
      const text = (result.content as { text: string }[])[0]!.text;
      expect(text).toMatch(/include/);
    }
  });

  it('columns: a table column with a 20-option list shared with a field goes to optionSets under the first key', async () => {
    const answer = (await call({ type: 'm3-card' })) as {
      fields: FieldView[];
      optionSets: Record<string, string[]>;
    };
    // `first` comes before `rows.pick`; `grid.cell` comes before `last`.
    expect(Object.keys(answer.optionSets)).toEqual(['first', 'grid.cell']);
    const rows = answer.fields.find((f) => f.key === 'rows')!;
    const pick = rows.columns!.find((c) => c.key === 'pick')!;
    expect(pick).toMatchObject({ optionSet: 'first', optionCount: 20 });
    expect('options' in pick).toBe(false);
    // A short list in the same table stays inline.
    expect(rows.columns!.find((c) => c.key === 'short')!.options).toEqual(['a', 'b']);
    const last = answer.fields.find((f) => f.key === 'last')!;
    expect(last).toMatchObject({ optionSet: 'grid.cell', optionCount: 21 });
  });

  it('doc: false leaves the document out and lists it in omitted; the default is unchanged', async () => {
    const withDoc = await getComponent(roots, {
      reference: 'material3-compose',
      type: 'chip',
    });
    expect(typeof withDoc.doc).toBe('string');
    const bytes = size(withDoc.doc);
    const out = await getComponent(roots, {
      reference: 'material3-compose',
      type: 'chip',
      doc: false,
    });
    expect(out).not.toHaveProperty('doc');
    expect(out.omitted as Omitted[]).toContainEqual({ part: 'doc', bytes });
    expect(out.fields).toEqual(withDoc.fields);
    expect((withDoc.omitted as Omitted[]).some((o) => o.part === 'doc')).toBe(false);
  });
});
