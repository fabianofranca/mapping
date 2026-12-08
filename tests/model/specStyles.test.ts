// `formatVersion` 31 (stage #4147, TS1): the `color` and `icon` field types, `appearance` on a top-level
// field and example `styles` on a type. Valid from 31; before it `only allowed with formatVersion 31`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  checkSimpleValue,
  defaultFieldValue,
  isLinkedField,
  parseSpec,
  styleableFields,
  type SpecField,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const jsonSchema = JSON.parse(readFileSync('docs/spec.schema.json', 'utf8')) as Record<
  string,
  unknown
>;
const jsonValidator = z.fromJSONSchema(jsonSchema as never);

const TYPE = 'layers[0].annotationTypes[0]';

/** A type with a color, an icon, a string, an enum, a ref and a table (with color and icon columns). */
function spec(formatVersion: number, edit?: (spec: Json) => void): Json {
  const result: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'styles',
    name: 'Styles',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'chip',
            name: 'Chip',
            fields: [
              { key: 'tint', type: 'color', default: '#12ABEF' },
              { key: 'glyph', type: 'icon', default: 'check' },
              { key: 'label', type: 'string' },
              { key: 'size', type: 'enum', options: ['s', 'm'] },
              { key: 'target', type: 'ref', accepts: { tags: ['x'] } },
              {
                key: 'rows',
                type: 'table',
                columns: [
                  { key: 'cellTint', type: 'color' },
                  { key: 'cellIcon', type: 'icon' },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  edit?.(result);
  return result;
}

const issuesOf = (value: Json) => {
  const result = parseSpec(value);
  return result.ok ? [] : result.issues;
};
const field = (s: Json, i: number) => s.layers[0].annotationTypes[0].fields[i];
const withStyles = (styles: unknown) => (s: Json) => {
  s.layers[0].annotationTypes[0].styles = styles;
};
const messageAt = (value: Json, path: string) =>
  issuesOf(value).find((issue) => issue.path === path)?.message;

describe('formatVersion 31: color and icon field types', () => {
  it('31 is the current version', () => {
    expect(SPEC_FORMAT_VERSION).toBe(35);
    expect(SPEC_FORMAT_VERSIONS).toContain(31);
  });

  it('color and icon fields, defaults and table columns are valid in 31', () => {
    expect(issuesOf(spec(31))).toEqual([]);
  });

  it('color and icon types below 31 are refused at the type', () => {
    const issues = issuesOf(spec(30));
    for (const path of [
      `${TYPE}.fields[0].type`,
      `${TYPE}.fields[1].type`,
      `${TYPE}.fields[5].columns[0].type`,
      `${TYPE}.fields[5].columns[1].type`,
    ]) {
      expect(issues, path).toContainEqual(
        expect.objectContaining({ path, message: 'only allowed with formatVersion 31' }),
      );
    }
  });

  it('a color default must be #RRGGBB: "blue" is invalid', () => {
    const edit = (value: unknown) => (s: Json) => {
      field(s, 0).default = value;
    };
    expect(issuesOf(spec(31, edit('#12abef')))).toEqual([]);
    for (const bad of ['blue', '#12ABE', '#12ABEFF', 3]) {
      expect(
        messageAt(spec(31, edit(bad)), `${TYPE}.fields[0].default`),
        String(bad),
      ).toBeDefined();
    }
  });

  it('an icon default is a name or <pack>:<name>', () => {
    const edit = (value: unknown) => (s: Json) => {
      field(s, 1).default = value;
    };
    for (const good of ['check', 'brand:bolt', 'arrow-left_2']) {
      expect(issuesOf(spec(31, edit(good))), good).toEqual([]);
    }
    for (const bad of ['Check', 'two words', ':bolt', 'a:b:c', '', 4]) {
      expect(
        messageAt(spec(31, edit(bad)), `${TYPE}.fields[1].default`),
        String(bad),
      ).toBeDefined();
    }
  });

  it('checkSimpleValue: a color and an icon', () => {
    const parsed = parseSpec(spec(31));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const [tint, glyph] = parsed.spec.layers[0]!.annotationTypes[0]!.fields as [
      SpecField & { type: 'color' },
      SpecField & { type: 'icon' },
    ];
    expect(checkSimpleValue(tint, '#12ABEF')).toBeNull();
    expect(checkSimpleValue(tint, 'blue')).toBe('invalid-value');
    expect(checkSimpleValue(tint, 12)).toBe('invalid-value');
    expect(checkSimpleValue(glyph, 'check')).toBeNull();
    expect(checkSimpleValue(glyph, 'brand:bolt')).toBeNull();
    expect(checkSimpleValue(glyph, 'Bad Name')).toBe('invalid-value');
    expect(defaultFieldValue(tint)).toBe('#12ABEF');
    expect(defaultFieldValue(glyph)).toBe('check');
  });
});

describe('formatVersion 31: appearance on a field', () => {
  const on = (i: number, value: unknown) => (s: Json) => {
    field(s, i).appearance = value;
  };

  it('is valid on a string, enum, color, icon and table field', () => {
    for (const i of [0, 1, 2, 3, 5]) {
      expect(issuesOf(spec(31, on(i, true))), String(i)).toEqual([]);
      expect(issuesOf(spec(31, on(i, false))), String(i)).toEqual([]);
    }
  });

  it('is an error on a ref field and on a table column, at its path', () => {
    expect(
      messageAt(spec(31, on(4, true)), `${TYPE}.fields[4].appearance`),
    ).toBeDefined();
    expect(
      messageAt(
        spec(31, (s) => {
          field(s, 5).columns[0].appearance = true;
        }),
        `${TYPE}.fields[5].columns[0].appearance`,
      ),
    ).toBe('only valid on a field, not on a table column');
  });

  it('a non-boolean value is refused', () => {
    expect(
      messageAt(spec(31, on(0, 'yes')), `${TYPE}.fields[0].appearance`),
    ).toBeDefined();
  });

  it('below 31 it is refused at the exact path, even false', () => {
    for (const value of [true, false]) {
      expect(issuesOf(spec(30, on(2, value)))).toContainEqual(
        expect.objectContaining({
          path: `${TYPE}.fields[2].appearance`,
          message: 'only allowed with formatVersion 31',
        }),
      );
    }
  });

  it('isLinkedField follows decision 4 and the appearance override', () => {
    const f = (type: string, appearance?: boolean) =>
      ({ key: 'k', type, ...(appearance === undefined ? {} : { appearance }) }) as never;
    for (const type of ['enum', 'number', 'color', 'icon']) {
      expect(isLinkedField(f(type)), type).toBe(true);
      expect(isLinkedField(f(type, false)), type).toBe(false);
    }
    for (const type of ['string', 'date', 'table', 'object']) {
      expect(isLinkedField(f(type)), type).toBe(false);
      expect(isLinkedField(f(type, true)), type).toBe(true);
    }
    expect(isLinkedField(f('ref'))).toBe(false);
  });

  it('an object with no appearance is copied; appearance true links it whole', () => {
    const object = { key: 'o', type: 'object', fields: [{ key: 'a', type: 'enum' }] };
    expect(isLinkedField(object as never)).toBe(false);
    expect(isLinkedField({ ...object, appearance: false } as never)).toBe(false);
    expect(isLinkedField({ ...object, appearance: true } as never)).toBe(true);
    expect(styleableFields({ fields: [object] as never[] })).toHaveLength(1);
  });

  it('is outside the version contract; a type change to or from color/icon is breaking', () => {
    const plain = parseSpec(spec(31));
    const marked = parseSpec(spec(31, on(2, true)));
    expect(plain.ok && marked.ok).toBe(true);
    if (!plain.ok || !marked.ok) return;
    expect(diffSpecs(plain.spec, marked.spec)).toEqual([]);
    expect(diffSpecs(marked.spec, plain.spec)).toEqual([]);
    const changed = parseSpec(
      spec(31, (s) => {
        field(s, 0).type = 'string';
      }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(diffSpecs(plain.spec, changed.spec)).toContainEqual(
      expect.objectContaining({ kind: 'breaking', code: 'field-type' }),
    );
  });
});

describe('formatVersion 31: example styles', () => {
  const style = (extra?: Json) => ({
    name: 'Primary',
    description: 'The main one',
    values: { tint: '#6750A4', glyph: 'check', size: 'm', label: 'Go' },
    ...extra,
  });

  it('a valid list is accepted and kept', () => {
    const result = parseSpec(spec(31, withStyles([style(), style({ name: 'Quiet' })])));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.layers[0]?.annotationTypes[0]?.styles?.[0]).toMatchObject({
      name: 'Primary',
    });
  });

  it('table rows are validated per column and have no _id', () => {
    const rows = (value: unknown) =>
      withStyles([{ name: 'A', values: { rows: [value] } }]);
    expect(issuesOf(spec(31, rows({ cellTint: '#000000', cellIcon: 'check' })))).toEqual(
      [],
    );
    expect(
      messageAt(
        spec(31, rows({ cellTint: 'red' })),
        `${TYPE}.styles[0].values.rows[0].cellTint`,
      ),
    ).toBeDefined();
  });

  it('a duplicate name (case-insensitive) is an error at the second name', () => {
    expect(
      messageAt(
        spec(31, withStyles([style(), style({ name: 'primary' })])),
        `${TYPE}.styles[1].name`,
      ),
    ).toBeDefined();
  });

  it('an empty name, a ref value, an unknown field and an unknown key are errors at their paths', () => {
    expect(
      messageAt(spec(31, withStyles([style({ name: ' ' })])), `${TYPE}.styles[0].name`),
    ).toBeDefined();
    const values = (v: Json) => withStyles([{ name: 'A', values: v }]);
    expect(
      messageAt(spec(31, values({ target: null })), `${TYPE}.styles[0].values.target`),
    ).toBeDefined();
    expect(
      messageAt(spec(31, values({ nope: 'x' })), `${TYPE}.styles[0].values.nope`),
    ).toBeDefined();
    expect(
      messageAt(spec(31, values({ tint: 'red' })), `${TYPE}.styles[0].values.tint`),
    ).toBeDefined();
    expect(
      messageAt(spec(31, withStyles([style({ extra: 1 })])), `${TYPE}.styles[0]`),
    ).toBeDefined();
    expect(messageAt(spec(31, withStyles('x')), `${TYPE}.styles`)).toBeDefined();
  });

  it('below 31 the key is refused at its path', () => {
    expect(issuesOf(spec(30, withStyles([style()])))).toContainEqual(
      expect.objectContaining({
        path: `${TYPE}.styles`,
        message: 'only allowed with formatVersion 31',
      }),
    );
  });

  it('styleableFields lists the top-level fields except ref', () => {
    const parsed = parseSpec(spec(31));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const keys = styleableFields(parsed.spec.layers[0]!.annotationTypes[0]!).map(
      (f) => f.key,
    );
    expect(keys).toEqual(['tint', 'glyph', 'label', 'size', 'rows']);
  });

  it('is outside the version contract', () => {
    const plain = parseSpec(spec(31));
    const styled = parseSpec(spec(31, withStyles([style()])));
    expect(plain.ok && styled.ok).toBe(true);
    if (!plain.ok || !styled.ok) return;
    expect(diffSpecs(plain.spec, styled.spec)).toEqual([]);
  });
});

describe('formatVersion 31: the JSON Schema', () => {
  it('accepts color, icon, appearance and styles', () => {
    const value = spec(31, (s) => {
      field(s, 2).appearance = true;
      withStyles([
        { name: 'A', values: { tint: '#000000', rows: [{ cellIcon: 'check' }] } },
      ])(s);
    });
    expect(jsonValidator.safeParse(value).success).toBe(true);
  });

  it('refuses a non-boolean appearance and a style without values', () => {
    expect(
      jsonValidator.safeParse(
        spec(31, (s) => {
          field(s, 2).appearance = 'yes';
        }),
      ).success,
    ).toBe(false);
    expect(jsonValidator.safeParse(spec(31, withStyles([{ name: 'A' }]))).success).toBe(
      false,
    );
  });
});
