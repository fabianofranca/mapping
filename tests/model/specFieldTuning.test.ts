// Stage #5100, B1 (decisions 1, 2, 4 and 5): `placeholder` on a top-level `string` field, `swatches` on a `color` field,
// and `$any` / `$style` in a `visibleWhen` (on a field and on a group). All of them are valid only from
// `SPEC_FIELD_RESOURCES_FORMAT_VERSION`; below it each key is `only allowed with formatVersion N` at its exact path.
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FIELD_RESOURCES_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
} from '../../src/model/spec';
import {
  fieldDisplay,
  fieldShows,
  shownAt,
  type SpecVisibleWhen,
} from '../../src/model/specFieldDisplay';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_FIELD_RESOURCES_FORMAT_VERSION;

/** A spec with one type: a text, an enum, a number, a color and an object. */
function base(formatVersion: number = V): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 's',
    name: 'S',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 't',
            name: 'T',
            fields: [
              { key: 'text', type: 'string' },
              { key: 'card', type: 'enum', options: ['light', 'dark', 'compact'] },
              { key: 'size', type: 'number' },
              { key: 'tint', type: 'color' },
              {
                key: 'obj',
                type: 'object',
                fields: [
                  { key: 'inner', type: 'string' },
                  { key: 'mode', type: 'enum', options: ['a', 'b'] },
                ],
              },
              {
                key: 'rows',
                type: 'table',
                columns: [
                  { key: 'name', type: 'string' },
                  { key: 'shade', type: 'color' },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

const fields = (s: Json): Json[] => s.layers[0].annotationTypes[0].fields;
const type = (s: Json): Json => s.layers[0].annotationTypes[0];
const field = (s: Json, key: string): Json => fields(s).find((f) => f.key === key)!;

function issues(spec: Json): { path: string; message: string }[] {
  const result = parseSpec(spec);
  if (result.ok) return [];
  return result.issues.map(({ path, message }) => ({ path, message }));
}

const FIELDS = 'layers[0].annotationTypes[0].fields';
const ONLY = `only allowed with formatVersion ${V}`;

describe('the format version constant', () => {
  it('is accepted, current and the highest of the list', () => {
    expect(SPEC_FORMAT_VERSIONS).toContain(V);
    expect(SPEC_FORMAT_VERSIONS.at(-1)).toBe(SPEC_FORMAT_VERSION);
    expect(parseSpec(base()).ok).toBe(true);
  });
});

describe('placeholder', () => {
  it('is valid on a top-level string field', () => {
    const spec = base();
    field(spec, 'text').placeholder = 'Write your comment here.';
    const result = parseSpec(spec);
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
    if (result.ok) {
      const parsed = result.spec.layers[0]!.annotationTypes[0]!.fields[0]!;
      expect((parsed as { placeholder?: string }).placeholder).toBe(
        'Write your comment here.',
      );
    }
  });

  it('is refused below the version, at its exact path', () => {
    const spec = base(V - 1);
    field(spec, 'text').placeholder = 'x';
    expect(issues(spec)).toContainEqual({
      path: `${FIELDS}[0].placeholder`,
      message: ONLY,
    });
  });

  it('cannot be empty', () => {
    const spec = base();
    field(spec, 'text').placeholder = '';
    expect(issues(spec)).toContainEqual({
      path: `${FIELDS}[0].placeholder`,
      message: 'cannot be empty',
    });
  });

  it.each(['card', 'size', 'tint', 'obj', 'rows'])(
    'is refused on the %s field',
    (key) => {
      const spec = base();
      field(spec, key).placeholder = 'x';
      const index = fields(spec).findIndex((f) => f.key === key);
      expect(issues(spec).map((i) => i.path)).toContain(
        `${FIELDS}[${index}].placeholder`,
      );
    },
  );

  it('is refused on a table column and on an inner field of an object', () => {
    const column = base();
    field(column, 'rows').columns[0].placeholder = 'x';
    expect(issues(column).map((i) => i.path)).toContain(
      `${FIELDS}[5].columns[0].placeholder`,
    );
    const inner = base();
    field(inner, 'obj').fields[0].placeholder = 'x';
    expect(issues(inner).map((i) => i.path)).toContain(
      `${FIELDS}[4].fields[0].placeholder`,
    );
  });
});

describe('swatches', () => {
  it('accepts 1 to 24 distinct #RRGGBB values on a color field', () => {
    const one = base();
    field(one, 'tint').swatches = ['#FFF1A8'];
    expect(parseSpec(one).ok).toBe(true);
    const many = base();
    field(many, 'tint').swatches = Array.from(
      { length: 24 },
      (_, i) => `#${(i + 16).toString(16).padStart(2, '0')}0000`,
    );
    expect(parseSpec(many).ok).toBe(true);
  });

  it('is accepted on a color column too', () => {
    const spec = base();
    field(spec, 'rows').columns[1].swatches = ['#FFF1A8', '#D6E8FF'];
    expect(parseSpec(spec).ok).toBe(true);
  });

  it('is refused below the version, at its exact path', () => {
    const spec = base(V - 1);
    field(spec, 'tint').swatches = ['#FFF1A8'];
    expect(issues(spec)).toContainEqual({
      path: `${FIELDS}[3].swatches`,
      message: ONLY,
    });
  });

  it('refuses an empty list, more than 24, a bad value and a repeat ignoring case', () => {
    const empty = base();
    field(empty, 'tint').swatches = [];
    expect(issues(empty).map((i) => i.path)).toContain(`${FIELDS}[3].swatches`);

    const tooMany = base();
    field(tooMany, 'tint').swatches = Array.from(
      { length: 25 },
      (_, i) => `#${(i + 16).toString(16).padStart(2, '0')}0000`,
    );
    expect(issues(tooMany).map((i) => i.path)).toContain(`${FIELDS}[3].swatches`);

    const bad = base();
    field(bad, 'tint').swatches = ['#FFF1A8', 'red'];
    expect(issues(bad).map((i) => i.path)).toContain(`${FIELDS}[3].swatches[1]`);

    const repeated = base();
    field(repeated, 'tint').swatches = ['#FFF1A8', '#fff1a8'];
    expect(issues(repeated).map((i) => i.path)).toContain(`${FIELDS}[3].swatches[1]`);
  });

  it.each(['text', 'card', 'size'])('is refused on the %s field (not a color)', (key) => {
    const spec = base();
    field(spec, key).swatches = ['#FFF1A8'];
    const index = fields(spec).findIndex((f) => f.key === key);
    expect(issues(spec).map((i) => i.path)).toContain(`${FIELDS}[${index}].swatches`);
  });
});

describe('visibleWhen $any and $style: validation', () => {
  it('accepts $any with one or more conditions, and $style true or false', () => {
    const spec = base();
    field(spec, 'text').visibleWhen = {
      $any: [{ card: ['light', 'dark'] }, { $style: true }],
    };
    field(spec, 'size').visibleWhen = { $style: false };
    field(spec, 'tint').visibleWhen = { $any: [{ size: 3 }] };
    const result = parseSpec(spec);
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts them on a field group', () => {
    const spec = base();
    type(spec).fieldGroups = [
      {
        id: 'look',
        name: 'Look',
        visibleWhen: { $any: [{ card: 'dark' }, { $style: true }] },
      },
      { id: 'more', name: 'More', visibleWhen: { $style: false } },
    ];
    field(spec, 'tint').group = 'look';
    field(spec, 'size').group = 'more';
    const result = parseSpec(spec);
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('is refused below the version, at the exact path of each key', () => {
    const spec = base(V - 1);
    field(spec, 'text').visibleWhen = { $any: [{ card: 'dark' }] };
    field(spec, 'size').visibleWhen = { $style: true };
    expect(issues(spec)).toEqual(
      expect.arrayContaining([
        { path: `${FIELDS}[0].visibleWhen.$any`, message: ONLY },
        { path: `${FIELDS}[2].visibleWhen.$style`, message: ONLY },
      ]),
    );
  });

  it('is refused below the version on a group too', () => {
    const spec = base(V - 1);
    type(spec).fieldGroups = [{ id: 'g', name: 'G', visibleWhen: { $style: true } }];
    field(spec, 'text').group = 'g';
    expect(issues(spec)).toContainEqual({
      path: 'layers[0].annotationTypes[0].fieldGroups[0].visibleWhen.$style',
      message: ONLY,
    });
  });

  it('refuses an empty $any, a non-list, a non-object item and a nested $any', () => {
    const cases: [unknown, string][] = [
      [[], `${FIELDS}[0].visibleWhen.$any`],
      ['x', `${FIELDS}[0].visibleWhen.$any`],
      [[1], `${FIELDS}[0].visibleWhen.$any[0]`],
      [[{}], `${FIELDS}[0].visibleWhen.$any[0]`],
      [[{ $any: [{ card: 'dark' }] }], `${FIELDS}[0].visibleWhen.$any[0].$any`],
    ];
    for (const [value, path] of cases) {
      const spec = base();
      field(spec, 'text').visibleWhen = { $any: value };
      expect(
        issues(spec).map((i) => i.path),
        JSON.stringify(value),
      ).toContain(path);
    }
  });

  it('refuses a $style that is not a boolean', () => {
    const spec = base();
    field(spec, 'text').visibleWhen = { $style: 'yes' };
    expect(issues(spec).map((i) => i.path)).toContain(`${FIELDS}[0].visibleWhen.$style`);
  });

  it('checks the items of $any like a condition (unknown field, itself, value, own group)', () => {
    const unknown = base();
    field(unknown, 'text').visibleWhen = { $any: [{ nope: 'x' }] };
    expect(issues(unknown).map((i) => i.path)).toContain(
      `${FIELDS}[0].visibleWhen.$any[0].nope`,
    );

    const self = base();
    field(self, 'text').visibleWhen = { $any: [{ text: 'x' }] };
    expect(issues(self).map((i) => i.path)).toContain(
      `${FIELDS}[0].visibleWhen.$any[0].text`,
    );

    const value = base();
    field(value, 'text').visibleWhen = { $any: [{ card: 'nope' }] };
    expect(issues(value).map((i) => i.path)).toContain(
      `${FIELDS}[0].visibleWhen.$any[0].card`,
    );

    const group = base();
    type(group).fieldGroups = [
      { id: 'g', name: 'G', visibleWhen: { $any: [{ size: 1 }] } },
    ];
    field(group, 'size').group = 'g';
    expect(issues(group).map((i) => i.path)).toContain(
      'layers[0].annotationTypes[0].fieldGroups[0].visibleWhen.$any[0].size',
    );
  });

  it('a required field cannot carry a $style condition', () => {
    const spec = base();
    Object.assign(field(spec, 'text'), { required: true, visibleWhen: { $style: true } });
    expect(issues(spec).map((i) => i.path)).toContain(`${FIELDS}[0].required`);
  });

  it('an inner field of an object takes neither key', () => {
    const any = base();
    field(any, 'obj').fields[0].visibleWhen = { $any: [{ mode: 'a' }] };
    expect(issues(any).map((i) => i.path)).toContain(
      `${FIELDS}[4].fields[0].visibleWhen.$any`,
    );
    const style = base();
    field(style, 'obj').fields[0].visibleWhen = { $style: true };
    expect(issues(style).map((i) => i.path)).toContain(
      `${FIELDS}[4].fields[0].visibleWhen.$style`,
    );
  });

  it('the usual conditions of an inner field still work', () => {
    const spec = base();
    field(spec, 'obj').fields[0].visibleWhen = { mode: 'a' };
    expect(parseSpec(spec).ok).toBe(true);
  });
});

describe('visibleWhen $any and $style: the resolver', () => {
  const text = { key: 'text', type: 'string' };
  const card = { key: 'card', type: 'enum', default: 'light' };
  const withWhen = (when: SpecVisibleWhen) => ({
    fields: [card, { ...text, visibleWhen: when }],
  });

  it('$style true shows only with a style; false only without', () => {
    const on = withWhen({ $style: true });
    expect(fieldDisplay(on, {}, new Set(), true).hidden).toEqual([]);
    expect(fieldDisplay(on, {}, new Set(), false).hidden).toEqual(['text']);
    expect(fieldDisplay(on, {}, new Set()).hidden).toEqual(['text']);
    const off = withWhen({ $style: false });
    expect(fieldDisplay(off, {}, new Set(), true).hidden).toEqual(['text']);
    expect(fieldDisplay(off, {}, new Set(), false).hidden).toEqual([]);
    expect(fieldDisplay(off, {}, new Set()).hidden).toEqual([]);
  });

  it('$any holds when any item holds; each item reads its keys as all of them', () => {
    const when: SpecVisibleWhen = {
      $any: [{ card: ['dark', 'compact'] }, { $style: true }],
    };
    const type = withWhen(when);
    expect(fieldDisplay(type, { card: 'dark' }, new Set(), false).hidden).toEqual([]);
    expect(fieldDisplay(type, { card: 'light' }, new Set(), false).hidden).toEqual([
      'text',
    ]);
    expect(fieldDisplay(type, { card: 'light' }, new Set(), true).hidden).toEqual([]);
  });

  it('$any next to another key means all of them', () => {
    const when: SpecVisibleWhen = { size: 1, $any: [{ card: 'dark' }, { $style: true }] };
    const type = {
      fields: [
        card,
        { key: 'size', type: 'number', default: 1 },
        { ...text, visibleWhen: when },
      ],
    };
    expect(fieldDisplay(type, { card: 'dark' }, new Set(), false).hidden).toEqual([]);
    expect(fieldDisplay(type, { card: 'dark', size: 2 }, new Set(), true).hidden).toEqual(
      ['text'],
    );
  });

  it('a group condition with $style hides the group and its fields', () => {
    const groupType = {
      fields: [{ ...text, group: 'g' }],
      fieldGroups: [
        { id: 'g', name: 'G', visibleWhen: { $style: true } as SpecVisibleWhen },
      ],
    };
    expect(fieldDisplay(groupType, {}, new Set(), false).items).toEqual([]);
    expect(fieldDisplay(groupType, {}, new Set(), true).items.map((i) => i.kind)).toEqual(
      ['group'],
    );
  });

  it('fieldShows and shownAt take whether the annotation has a style', () => {
    const when: SpecVisibleWhen = { $any: [{ card: 'dark' }, { $style: true }] };
    const field = { key: 'text', visibleWhen: when };
    expect(fieldShows(field, {}, [card, field], undefined, true)).toBe(true);
    expect(fieldShows(field, {}, [card, field], undefined, false)).toBe(false);
    expect(fieldShows(field, { card: 'dark' }, [card, field])).toBe(true);
    const type = { fields: [card, { ...text, visibleWhen: when }] };
    expect(shownAt(type, ['text'], {}, true)).toBe(true);
    expect(shownAt(type, ['text'], {}, false)).toBe(false);
    expect(shownAt(type, ['text'], {})).toBe(false);
  });

  it('a keep key still shows a hidden field', () => {
    const type = withWhen({ $style: true });
    expect(fieldDisplay(type, {}, new Set(['text']), false).hidden).toEqual([]);
  });
});
