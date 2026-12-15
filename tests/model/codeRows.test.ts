// Stage #5128, B2 (decisions 22 and 23): `code.<platform>.rows`, the constructor (or the key/value map) of the rows
// of a `table` field. The shape and its checks, the `variants` merge and the table argument of `codeBlueprint`.
import { describe, expect, it } from 'vitest';
import {
  SPEC_ROWS_ICONS_FORMAT_VERSION,
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  codeBlueprint,
  findByCode,
  createMarking,
  parseSpec,
  resolveCode,
  setFieldValue,
  type Project,
  type SpecCode,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { idGen, layerOf, withRows } from './specFixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_ROWS_ICONS_FORMAT_VERSION;
const TYPE = 'layers[0].annotationTypes[0]';

/** A `tabs` type with a `table` field `items` (title, icon, key), a `kind` enum and the given `code`. */
function raw(code: Json, formatVersion = V): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'lib',
    name: 'Lib',
    version: 1,
    platforms: [{ id: 'compose', name: 'Compose', language: 'kotlin' }],
    layers: [
      {
        id: 'ui',
        name: 'UI',
        color: '#1E88E5',
        annotationTypes: [
          {
            id: 'tabs',
            name: 'Tabs',
            fields: [
              { key: 'kind', type: 'enum', options: ['a', 'b'] },
              { key: 'label', type: 'string' },
              {
                key: 'items',
                type: 'table',
                columns: [
                  { key: 'title', type: 'string' },
                  { key: 'icon', type: 'icon' },
                  { key: 'tone', type: 'enum', options: ['x', 'y'] },
                  { key: 'size', type: 'number' },
                ],
              },
            ],
            code: { compose: code },
          },
        ],
      },
    ],
  };
}

const codeOf = (rows: Json, extra: Json = {}): Json => ({
  symbol: 'Tabs',
  params: { items: 'items' },
  rows: { items: rows },
  ...extra,
});

function problems(spec: Json): { path: string; message: string }[] {
  const result = parseSpec(spec);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
}

describe('code.rows: shape and checks', () => {
  it('accepts a constructor with params, values and formats', () => {
    const result = parseSpec(
      raw(
        codeOf({
          symbol: 'Row',
          params: { title: 'title', size: 'size' },
          values: { icon: { add: 'X' }, tone: { x: 'Tone.X' } },
          formats: { size: '{value}.dp' },
        }),
      ),
    );
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts a key/value map', () => {
    const result = parseSpec(raw(codeOf({ map: { key: 'title', value: 'size' } })));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('refuses neither symbol nor map, and both', () => {
    expect(problems(raw(codeOf({ params: { title: 'title' } })))).toContainEqual({
      path: `${TYPE}.code.compose.rows.items`,
      message: 'declare exactly one of symbol or map',
    });
    expect(
      problems(raw(codeOf({ symbol: 'Row', map: { key: 'title', value: 'size' } }))),
    ).toContainEqual({
      path: `${TYPE}.code.compose.rows.items`,
      message: 'declare exactly one of symbol or map',
    });
  });

  it('refuses a key that is not a table field of the type', () => {
    const at = (key: string) => ({
      path: `${TYPE}.code.compose.rows.${key}`,
      message: `"${key}" is not a table field`,
    });
    const code = (key: string) => ({
      symbol: 'Tabs',
      rows: { [key]: { symbol: 'Row' } },
    });
    expect(problems(raw(code('label')))).toContainEqual(at('label'));
    expect(problems(raw(code('nowhere')))).toContainEqual(at('nowhere'));
  });

  it('refuses a column that does not exist, at its path', () => {
    const list = problems(
      raw(
        codeOf({
          symbol: 'Row',
          params: { nope: 'x' },
          values: { ghost: { a: 'b' } },
          formats: { gone: '{value}' },
        }),
      ),
    );
    const base = `${TYPE}.code.compose.rows.items`;
    expect(list.map((i) => i.path).sort()).toEqual(
      [`${base}.formats.gone`, `${base}.params.nope`, `${base}.values.ghost`].sort(),
    );
    expect(list.find((i) => i.path.endsWith('params.nope'))?.message).toBe(
      '"nope" is not a column of "items"',
    );
  });

  it('takes `values` only on an enum or icon column', () => {
    const list = problems(
      raw(codeOf({ symbol: 'Row', values: { title: { a: 'b' }, tone: { z: 'Q' } } })),
    );
    const base = `${TYPE}.code.compose.rows.items.values`;
    expect(list).toContainEqual({
      path: `${base}.title`,
      message: '"title" must be an enum or icon column of the table',
    });
    expect(list).toContainEqual({
      path: `${base}.tone.z`,
      message: '"z" is not in the options of "tone"',
    });
  });

  it('refuses a `formats` template without {value}', () => {
    const list = problems(
      raw(codeOf({ symbol: 'Row', formats: { size: 'no placeholder' } })),
    );
    expect(list.map((i) => i.path)).toEqual([
      `${TYPE}.code.compose.rows.items.formats.size`,
    ]);
  });

  it('needs two distinct columns in `map`', () => {
    const same = problems(raw(codeOf({ map: { key: 'title', value: 'title' } })));
    expect(same.map((i) => i.path)).toEqual([
      `${TYPE}.code.compose.rows.items.map.value`,
    ]);
    const missing = problems(raw(codeOf({ map: { key: 'title', value: 'nope' } })));
    expect(missing).toContainEqual({
      path: `${TYPE}.code.compose.rows.items.map.value`,
      message: '"nope" is not a column of "items"',
    });
  });

  it('refuses `params` and `path` beside a `map`', () => {
    const list = problems(
      raw(codeOf({ map: { key: 'title', value: 'size' }, params: { title: 'x' } })),
    );
    expect(list.map((i) => i.path)).toEqual([`${TYPE}.code.compose.rows.items.params`]);
  });

  it('checks the path like `code.path`', () => {
    const list = problems(raw(codeOf({ symbol: 'Row', path: '../escape.kt' })));
    expect(list.map((i) => i.path)).toEqual([`${TYPE}.code.compose.rows.items.path`]);
  });

  it('is only allowed from the new version, at the exact path', () => {
    const list = problems(raw(codeOf({ symbol: 'Row' }), V - 1));
    expect(list).toContainEqual({
      path: `${TYPE}.code.compose.rows`,
      message: `only allowed with formatVersion ${V}`,
    });
  });

  it('is checked inside a `variants` case too', () => {
    const spec = raw({
      symbol: 'Tabs',
      variants: {
        field: 'kind',
        cases: { a: { rows: { label: { symbol: 'Row' } } } },
      },
    });
    expect(problems(spec)).toContainEqual({
      path: `${TYPE}.code.compose.variants.cases.a.rows.label`,
      message: '"label" is not a table field',
    });
    const old = raw(
      {
        symbol: 'Tabs',
        variants: { field: 'kind', cases: { a: { rows: { items: { symbol: 'Row' } } } } },
      },
      V - 1,
    );
    expect(problems(old)).toContainEqual({
      path: `${TYPE}.code.compose.variants.cases.a.rows`,
      message: `only allowed with formatVersion ${V}`,
    });
  });
});

describe('code.rows: variants', () => {
  const code = (): SpecCode => {
    const result = parseSpec(
      raw({
        symbol: 'Tabs',
        rows: { items: { symbol: 'Row', params: { title: 'title' } } },
        variants: {
          field: 'kind',
          cases: {
            a: {
              rows: { items: { symbol: 'RowA', params: { icon: 'icon' } } },
            },
          },
        },
      }),
    );
    if (!result.ok) throw new Error(result.errors.join('\n'));
    const found = result.spec.layers[0]?.annotationTypes[0]?.code?.compose;
    if (!found) throw new Error('no code');
    return found;
  };

  it('a case adds or replaces `rows` per table key', () => {
    const resolved = resolveCode(code(), { kind: 'a' }, []);
    expect(resolved.rows).toEqual({
      items: { symbol: 'RowA', params: { icon: 'icon' } },
    });
  });

  it('the base `rows` stay when the case has none', () => {
    const resolved = resolveCode(code(), { kind: 'b' }, []);
    expect(resolved.rows).toEqual({
      items: { symbol: 'Row', params: { title: 'title' } },
    });
  });

  it('a case keeps the keys of the base that it does not name', () => {
    const base: SpecCode = {
      symbol: 'T',
      rows: { items: { symbol: 'Row' }, more: { symbol: 'More' } },
      variants: {
        field: 'kind',
        cases: { a: { rows: { items: { symbol: 'RowA' } } } },
      },
    };
    const fields = [{ key: 'kind', type: 'enum', options: ['a'] }] as never;
    const resolved = resolveCode(base, { kind: 'a' }, fields);
    expect(resolved.rows).toEqual({
      items: { symbol: 'RowA' },
      more: { symbol: 'More' },
    });
  });
});

/** The `tabs` type applied to a project with one marking; `rowsValue` fills `items`. */
function projectWith(
  code: Json,
  rowsValue: Json[],
  formatVersion = V,
  tweak?: (spec: Json) => void,
): Project {
  const source = raw(code, formatVersion);
  tweak?.(source);
  const parsed = parseSpec(source);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: idGen('LV') });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  p = createMarking(p, {
    id: 'MT',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 50, height: 50 },
    name: 'T',
  });
  p = addTypedAnnotation(p, {
    id: 'T',
    markingId: 'MT',
    layerId: layerOf(p, 'lib', 'ui'),
    type: { specId: 'lib', typeId: 'tabs' },
  });
  return withRows(p, 'T', 'items', rowsValue);
}

const ROWS: Json[] = [
  { _id: 'r1', title: 'Home', icon: 'add', tone: 'x', size: 4 },
  { _id: 'r2', title: 'Search', icon: 'close', tone: 'y', size: null },
  { _id: 'r3', title: '', icon: 'add', tone: null, size: 8 },
];

function itemsArg(p: Project): Json {
  const annotation = codeBlueprint(p, 'MT', 'compose').root.annotations[0];
  const arg = annotation?.params.find((param) => param.key === 'items');
  if (!arg) throw new Error('no items argument');
  return arg as unknown as Json;
}

describe('code.rows: the table argument', () => {
  it('a table without `rows` stays as today (the plain rows)', () => {
    const p = projectWith({ symbol: 'Tabs', params: { items: 'items' } }, ROWS);
    expect(itemsArg(p).value).toEqual([
      { title: 'Home', icon: 'add', tone: 'x', size: 4 },
      { title: 'Search', icon: 'close', tone: 'y', size: null },
      { title: null, icon: 'add', tone: null, size: 8 },
    ]);
  });

  it('a constructor gives a list of calls, in row order, empty cells left out', () => {
    const p = projectWith(
      codeOf({
        symbol: 'TabMetadata',
        params: { title: 'title', icon: 'icon' },
        values: { icon: { add: 'IconToken.IC_ADD' } },
      }),
      ROWS,
    );
    expect(itemsArg(p).value).toEqual([
      {
        call: 'TabMetadata',
        args: [
          { key: 'title', name: 'title', value: 'Home' },
          { key: 'icon', name: 'icon', value: 'IconToken.IC_ADD' },
        ],
      },
      {
        call: 'TabMetadata',
        args: [
          { key: 'title', name: 'title', value: 'Search' },
          // an untranslated value is passed as is
          { key: 'icon', name: 'icon', value: 'close' },
        ],
      },
      {
        call: 'TabMetadata',
        args: [{ key: 'icon', name: 'icon', value: 'IconToken.IC_ADD' }],
      },
    ]);
  });

  it('applies `formats` to a cell and follows the columns in the table order', () => {
    const p = projectWith(
      codeOf({
        symbol: 'Row',
        params: { size: 'size', title: 'title' },
        formats: { size: '{value}.dp' },
      }),
      ROWS,
    );
    const calls = itemsArg(p).value as Json[];
    expect(calls[0]!.args.map((a: Json) => a.key)).toEqual(['title', 'size']);
    expect(calls[0]!.args[1]).toEqual({ key: 'size', name: 'size', value: '4.dp' });
    expect(calls[1]!.args.map((a: Json) => a.key)).toEqual(['title']);
  });

  it('a row with every cell empty still gives its (empty) call', () => {
    const p = projectWith(codeOf({ symbol: 'Row', params: { title: 'title' } }), [
      { _id: 'r1', title: '', icon: null, tone: null, size: null },
    ]);
    expect(itemsArg(p).value).toEqual([{ call: 'Row', args: [] }]);
  });

  it('an empty table is an empty list', () => {
    const p = projectWith(codeOf({ symbol: 'Row', params: { title: 'title' } }), []);
    expect(itemsArg(p).value).toEqual([]);
  });

  it('a `calls` factory argument is left out when its only field is an empty table', () => {
    const code = {
      symbol: 'Tabs',
      params: { items: 'config.items' },
      calls: { config: 'Config' },
      rows: { items: { symbol: 'Row', params: { title: 'title' } } },
    };
    const paramsOf = (p: Project) =>
      codeBlueprint(p, 'MT', 'compose').root.annotations[0]!.params as unknown as Json[];
    expect(paramsOf(projectWith(code, []))).toEqual([]);
    const filledIn = paramsOf(projectWith(code, ROWS));
    expect(filledIn.map((param) => param.call)).toEqual(['Config']);
    expect((filledIn[0]!.args as Json[]).map((arg) => arg.name)).toEqual(['items']);
  });

  it('a `calls` factory argument is left out when its only field is an empty `map` table', () => {
    const code = {
      symbol: 'Tabs',
      params: { items: 'config.items' },
      calls: { config: 'Config' },
      rows: { items: { map: { key: 'title', value: 'size' } } },
    };
    const p = projectWith(code, []);
    expect(codeBlueprint(p, 'MT', 'compose').root.annotations[0]!.params).toEqual([]);
  });

  it('a `map` gives { key cell: value cell }, a repeated key keeping the first row', () => {
    const p = projectWith(codeOf({ map: { key: 'title', value: 'size' } }), [
      { _id: 'r1', title: 'a', icon: null, tone: null, size: 1 },
      { _id: 'r2', title: '', icon: null, tone: null, size: 2 },
      { _id: 'r3', title: 'b', icon: null, tone: null, size: 3 },
      { _id: 'r4', title: 'a', icon: null, tone: null, size: 4 },
    ]);
    expect(itemsArg(p).value).toEqual({ a: 1, b: 3 });
  });

  it('a `map` translates the cells by `values` and `formats`', () => {
    const p = projectWith(
      codeOf({
        map: { key: 'title', value: 'icon' },
        values: { icon: { add: 'IconToken.IC_ADD' } },
      }),
      ROWS,
    );
    expect(itemsArg(p).value).toEqual({
      Home: 'IconToken.IC_ADD',
      Search: 'close',
    });
  });

  it('a `map` row whose value cell is empty gives null', () => {
    const p = projectWith(codeOf({ map: { key: 'title', value: 'size' } }), ROWS);
    expect(itemsArg(p).value).toEqual({ Home: 4, Search: null });
  });

  it('the case of `variants` that chooses another constructor wins', () => {
    const p = projectWith(
      {
        symbol: 'Tabs',
        params: { items: 'items' },
        rows: { items: { symbol: 'Base', params: { title: 'title' } } },
        variants: {
          field: 'kind',
          cases: {
            a: { rows: { items: { symbol: 'CaseA', params: { title: 'title' } } } },
          },
        },
      },
      ROWS.slice(0, 1),
    );
    const chosen = setFieldValue(p, 'T', 'kind', 'a');
    expect((itemsArg(chosen).value as Json[])[0]!.call).toBe('CaseA');
    expect((itemsArg(p).value as Json[])[0]!.call).toBe('Base');
  });
});

describe('code.rows: a column key that names a member of Object.prototype', () => {
  const withConstructorColumn = (spec: Json): void => {
    spec.layers[0].annotationTypes[0].fields[2].columns.push({
      key: 'constructor',
      type: 'string',
    });
  };

  it('does not read the prototype for `formats` or `values` of a `constructor` column', () => {
    const p = projectWith(
      codeOf({
        symbol: 'Row',
        params: { title: 'title', constructor: 'ctor' },
        formats: { title: '<{value}>' },
        values: { tone: { x: 'Tone.X' } },
      }),
      [{ _id: 'r1', title: 'Home', constructor: 'X' }],
      V,
      withConstructorColumn,
    );
    expect(itemsArg(p).value).toEqual([
      {
        call: 'Row',
        args: [
          { key: 'title', name: 'title', value: '<Home>' },
          { key: 'constructor', name: 'ctor', value: 'X' },
        ],
      },
    ]);
  });
});

describe('code.rows: find by code', () => {
  const p = projectWith({ symbol: 'Tabs', params: { items: 'items' } }, ROWS);

  it('finds the type by the symbol or the path of a row constructor', () => {
    const withRowsCode = projectWith(
      {
        symbol: 'Tabs',
        rows: { items: { symbol: 'TabMetadata', path: 'ui/TabMetadata.kt' } },
      },
      ROWS,
    );
    expect(
      findByCode(withRowsCode, { symbol: 'TabMetadata' }).map((m) => m.typeId),
    ).toEqual(['tabs']);
    expect(
      findByCode(withRowsCode, { path: 'TabMetadata.kt' }).map((m) => m.typeId),
    ).toEqual(['tabs']);
    expect(findByCode(withRowsCode, { symbol: 'Tabs' }).map((m) => m.typeId)).toEqual([
      'tabs',
    ]);
    expect(findByCode(withRowsCode, { symbol: 'Other' })).toEqual([]);
    // With both, the same constructor must match both.
    expect(findByCode(withRowsCode, { symbol: 'TabMetadata', path: 'Tabs.kt' })).toEqual(
      [],
    );
    expect(findByCode(p, { symbol: 'TabMetadata' })).toEqual([]);
  });
});
