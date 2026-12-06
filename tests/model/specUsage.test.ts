// `formatVersion` 30 (stage #3588, FC1; decisions 1 to 4): `usage` on a type (when to use it, when not,
// the other names people ask for it by, its emphasis and the types it is confused with). It is kept as
// written and is outside the version contract (`diffSpecs` ignores it). A type without it is never an
// error and never a warning.
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
  serializeSpec,
  specWarnings,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ONLY_V30 = 'only allowed with formatVersion 30';
const TYPE = 'layers[0].annotationTypes[0]';
const EMPTY_LIST = 'cannot be empty; remove the key or list at least one item';

/** A specialization with a button (enum `variant`) and a second layer with other types. */
function base(edit?: (type: Json, spec: Json) => void, formatVersion = 30): Json {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [
          {
            id: 'button',
            name: 'Button',
            fields: [
              {
                key: 'variant',
                type: 'enum',
                options: ['primary', 'secondary', 'ghost'],
              },
              { key: 'label', type: 'string' },
              {
                key: 'rows',
                type: 'table',
                columns: [{ key: 'tone', type: 'enum', options: ['a', 'b'] }],
              },
            ],
          },
          { id: 'link', name: 'Link', fields: [] },
        ],
      },
      {
        id: 'bars',
        name: 'Bars',
        color: '#445566',
        annotationTypes: [{ id: 'app-bar', name: 'App bar', fields: [] }],
      },
    ],
  };
  edit?.(spec.layers[0].annotationTypes[0], spec);
  return spec;
}

/** The problems of the specialization as `path: message` (empty when valid). */
function problems(edit: (type: Json, spec: Json) => void, formatVersion = 30): string[] {
  const result = parseSpec(base(edit, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

const usage = (value: unknown) => (type: Json) => {
  type.usage = value;
};

describe('the version', () => {
  it('is 30, the last of the accepted list', () => {
    expect(SPEC_FORMAT_VERSION).toBe(31);
    expect(SPEC_FORMAT_VERSIONS[SPEC_FORMAT_VERSIONS.length - 1]).toBe(31);
  });

  it('refuses usage below 30, at the type', () => {
    const edit = usage({ when: 'An action.' });
    expect(problems(edit, 29)).toEqual([`${TYPE}.usage: ${ONLY_V30}`]);
    expect(problems(edit, 21)).toEqual([`${TYPE}.usage: ${ONLY_V30}`]);
  });

  it('parses a version 30 file without usage as before', () => {
    expect(problems(() => undefined)).toEqual([]);
  });

  it('accepts usage on a type with a component and on one without', () => {
    const result = parseSpec(
      base((type) => {
        type.component = 'components/button.json';
        type.usage = { when: 'An action.' };
      }),
    );
    expect(result.ok).toBe(true);
  });
});

describe('the shape', () => {
  it.each([
    ['when', { when: 'An action the person takes.' }],
    ['whenNot', { whenNot: 'To go somewhere else, use a link.' }],
    ['aliases', { aliases: ['action', 'call to action'] }],
    ['emphasis as a level', { emphasis: 'high' }],
    ['emphasis by field', { emphasis: { field: 'variant', high: ['primary'] } }],
    ['related', { related: ['link', 'app-bar'] }],
  ])('accepts %s alone', (_name, value) => {
    expect(problems(usage(value))).toEqual([]);
  });

  it('accepts all five keys together, with the three levels of an emphasis by field', () => {
    expect(
      problems(
        usage({
          when: 'An action.',
          whenNot: 'To go elsewhere.',
          aliases: ['action'],
          emphasis: {
            field: 'variant',
            high: ['primary'],
            medium: ['secondary'],
            low: ['ghost'],
          },
          related: ['link'],
        }),
      ),
    ).toEqual([]);
  });

  it('accepts each level as an emphasis', () => {
    for (const level of ['high', 'medium', 'low']) {
      expect(problems(usage({ emphasis: level }))).toEqual([]);
    }
  });

  it('refuses an unknown key of usage and of an emphasis by field', () => {
    expect(problems(usage({ when: 'x', color: 'red' }))).toEqual([
      `${TYPE}.usage: unknown property: "color"`,
    ]);
    expect(
      problems(usage({ emphasis: { field: 'variant', high: ['primary'], top: [] } })),
    ).toEqual([`${TYPE}.usage.emphasis: unknown property: "top"`]);
  });

  it('refuses an empty object', () => {
    expect(problems(usage({}))).toEqual([`${TYPE}.usage: cannot be empty`]);
  });

  it('refuses a value that is not an object', () => {
    expect(problems(usage('when'))).toEqual([`${TYPE}.usage: must be an object`]);
    expect(problems(usage(['when']))).toEqual([`${TYPE}.usage: must be an object`]);
  });
});

describe('when and whenNot', () => {
  it.each(['when', 'whenNot'])('refuses an empty %s, after trimming', (key) => {
    expect(problems(usage({ [key]: '   ' }))).toEqual([
      `${TYPE}.usage.${key}: cannot be empty`,
    ]);
    expect(problems(usage({ [key]: '' }))).toEqual([
      `${TYPE}.usage.${key}: cannot be empty`,
    ]);
  });

  it.each(['when', 'whenNot'])('accepts %s of 400 characters and refuses 401', (key) => {
    expect(problems(usage({ [key]: 'a'.repeat(400) }))).toEqual([]);
    expect(problems(usage({ [key]: 'a'.repeat(401) }))).toEqual([
      `${TYPE}.usage.${key}: at most 400 characters`,
    ]);
  });

  it('refuses a value that is not a text', () => {
    expect(problems(usage({ when: 3 }))).toEqual([`${TYPE}.usage.when: must be text`]);
  });
});

describe('aliases', () => {
  it('refuses an empty list', () => {
    expect(problems(usage({ aliases: [] }))).toEqual([
      `${TYPE}.usage.aliases: ${EMPTY_LIST}`,
    ]);
  });

  it('accepts 16 aliases and refuses 17', () => {
    const names = (n: number) => Array.from({ length: n }, (_v, i) => `name ${i}`);
    expect(problems(usage({ aliases: names(16) }))).toEqual([]);
    expect(problems(usage({ aliases: names(17) }))).toEqual([
      `${TYPE}.usage.aliases: at most 16 aliases`,
    ]);
  });

  it('refuses an empty item and one over 48 characters, at the item', () => {
    expect(problems(usage({ aliases: ['ok', '  '] }))).toEqual([
      `${TYPE}.usage.aliases[1]: cannot be empty`,
    ]);
    expect(problems(usage({ aliases: ['a'.repeat(48)] }))).toEqual([]);
    expect(problems(usage({ aliases: ['a'.repeat(49)] }))).toEqual([
      `${TYPE}.usage.aliases[0]: at most 48 characters`,
    ]);
  });

  it('refuses a repeated alias at the second, after trimming and fold', () => {
    expect(problems(usage({ aliases: ['Action', ' action '] }))).toEqual([
      `${TYPE}.usage.aliases[1]: alias "action" repeated`,
    ]);
    expect(problems(usage({ aliases: ['Caf\u00e9', 'cafe', 'CAFE'] }))).toEqual([
      `${TYPE}.usage.aliases[1]: alias "cafe" repeated`,
      `${TYPE}.usage.aliases[2]: alias "CAFE" repeated`,
    ]);
  });

  it('refuses a value that is not a list', () => {
    expect(problems(usage({ aliases: 'action' }))).toEqual([
      `${TYPE}.usage.aliases: must be a list of texts`,
    ]);
  });
});

describe('emphasis', () => {
  it('refuses a value that is neither a level nor an object', () => {
    const text = 'must be "high", "medium" or "low", or an object with "field"';
    expect(problems(usage({ emphasis: 'urgent' }))).toEqual([
      `${TYPE}.usage.emphasis: ${text}`,
    ]);
    expect(problems(usage({ emphasis: 3 }))).toEqual([`${TYPE}.usage.emphasis: ${text}`]);
    expect(problems(usage({ emphasis: ['high'] }))).toEqual([
      `${TYPE}.usage.emphasis: ${text}`,
    ]);
  });

  it('requires the field of an object', () => {
    expect(problems(usage({ emphasis: { high: ['primary'] } }))).toEqual([
      `${TYPE}.usage.emphasis.field: required`,
    ]);
  });

  it('refuses a field that is not a top-level enum of the type', () => {
    for (const field of ['label', 'rows', 'tone', 'missing']) {
      expect(problems(usage({ emphasis: { field, high: ['primary'] } }))).toEqual([
        `${TYPE}.usage.emphasis.field: the type "button" has no enum field "${field}"`,
      ]);
    }
  });

  it('needs at least one level', () => {
    expect(problems(usage({ emphasis: { field: 'variant' } }))).toEqual([
      `${TYPE}.usage.emphasis: an emphasis by field needs high, medium or low`,
    ]);
  });

  it('refuses an empty level', () => {
    expect(problems(usage({ emphasis: { field: 'variant', high: [] } }))).toEqual([
      `${TYPE}.usage.emphasis.high: ${EMPTY_LIST}`,
    ]);
  });

  it('refuses an option the field does not have, at the item', () => {
    expect(
      problems(usage({ emphasis: { field: 'variant', low: ['ghost', 'tertiary'] } })),
    ).toEqual([
      `${TYPE}.usage.emphasis.low[1]: the field "variant" has no option "tertiary"`,
    ]);
  });

  it('refuses an option listed twice, in the same level or in another, at the second place', () => {
    expect(
      problems(usage({ emphasis: { field: 'variant', high: ['primary', 'primary'] } })),
    ).toEqual([
      `${TYPE}.usage.emphasis.high[1]: the option "primary" is already in "high"`,
    ]);
    expect(
      problems(
        usage({
          emphasis: { field: 'variant', high: ['primary'], medium: ['primary'] },
        }),
      ),
    ).toEqual([
      `${TYPE}.usage.emphasis.medium[0]: the option "primary" is already in "high"`,
    ]);
  });
});

describe('related', () => {
  it('refuses an empty list', () => {
    expect(problems(usage({ related: [] }))).toEqual([
      `${TYPE}.usage.related: ${EMPTY_LIST}`,
    ]);
  });

  it('accepts 12 related types and refuses 13', () => {
    const ids = (n: number) => Array.from({ length: n }, (_v, i) => `t${i}`);
    const withTypes = (n: number) => (type: Json, spec: Json) => {
      spec.layers[1].annotationTypes.push(
        ...ids(13).map((id) => ({ id, name: id, fields: [] })),
      );
      type.usage = { related: ids(n) };
    };
    expect(problems(withTypes(12))).toEqual([]);
    expect(problems(withTypes(13))).toEqual([
      `${TYPE}.usage.related: at most 12 related types`,
    ]);
  });

  it('refuses a type that does not exist, at the item; any layer counts', () => {
    expect(problems(usage({ related: ['link', 'app-bar', 'nope'] }))).toEqual([
      `${TYPE}.usage.related[2]: type "nope" does not exist in the specialization`,
    ]);
  });

  it('refuses the type itself', () => {
    expect(problems(usage({ related: ['button'] }))).toEqual([
      `${TYPE}.usage.related[0]: a type cannot be related to itself`,
    ]);
  });

  it('refuses a repeated id, at the list', () => {
    expect(problems(usage({ related: ['link', 'link'] }))).toEqual([
      `${TYPE}.usage.related: repeated values`,
    ]);
  });
});

describe('as written, outside the version contract, no warning', () => {
  const full = {
    when: 'An action the person takes.',
    whenNot: 'To go elsewhere, use a link.',
    aliases: ['action'],
    emphasis: { field: 'variant', high: ['primary'], low: ['ghost'] },
    related: ['link'],
  };

  it('keeps the key as written and writes it back unchanged', () => {
    const parsed = parseSpec(base(usage(full)));
    if (!parsed.ok) throw new Error('expected a valid specialization');
    expect(parsed.spec.layers[0]?.annotationTypes[0]?.usage).toEqual(full);
    const again = parseSpec(JSON.parse(serializeSpec(parsed.spec)));
    if (!again.ok) throw new Error('expected a valid specialization');
    expect(again.spec.layers[0]?.annotationTypes[0]?.usage).toEqual(full);
  });

  it('is not part of the version contract: diffSpecs reports nothing', () => {
    const parse = (edit?: (type: Json) => void) => {
      const result = parseSpec(base(edit));
      if (!result.ok) throw new Error('expected a valid specialization');
      return result.spec;
    };
    const without = parse();
    const withUsage = parse(usage(full));
    const changed = parse(usage({ ...full, when: 'Another sentence.' }));
    expect(diffSpecs(without, withUsage)).toEqual(diffSpecs(without, without));
    expect(diffSpecs(withUsage, changed)).toEqual(diffSpecs(without, without));
    expect(diffSpecs(withUsage, without)).toEqual(diffSpecs(without, without));
  });

  it('gives no warning for a type without usage, whether or not others declare it', () => {
    for (const edit of [undefined, usage(full)]) {
      const result = parseSpec(base(edit));
      if (!result.ok) throw new Error('expected a valid specialization');
      expect(specWarnings(result.spec)).toEqual([]);
    }
    const old = parseSpec(base(undefined, 29));
    if (!old.ok) throw new Error('expected a valid specialization');
    expect(specWarnings(old.spec)).toEqual([]);
  });
});
