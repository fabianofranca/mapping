// Stage #5128, B1 (decision 19): `values` on an `icon` field. `sources[].values` maps an origin value to an icon name;
// `code.<platform>.values` maps an icon name to code text. Valid from `SPEC_ROWS_ICONS_FORMAT_VERSION`; before it,
// `only allowed in enum fields` as today.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SPEC_ROWS_ICONS_FORMAT_VERSION,
  codeBlueprint,
  parseSpec,
  setFieldValue,
  type Project,
} from '../../src/model';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { codeProject } from './specFixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_ROWS_ICONS_FORMAT_VERSION;

/** A spec with one `icon` field `glyph` (and an `enum` for the base case), `sources` and `code` as given. */
function raw(
  over: {
    sources?: Json[];
    code?: Json;
    formatVersion?: number;
    columnSources?: Json[];
  } = {},
): Json {
  return {
    format: 'mapping-spec',
    formatVersion: over.formatVersion ?? V,
    id: 'lib',
    name: 'Lib',
    version: 1,
    platforms: [{ id: 'android', name: 'Android' }],
    layers: [
      {
        id: 'c',
        name: 'C',
        color: '#112233',
        annotationTypes: [
          {
            id: 'button',
            name: 'Button',
            fields: [
              {
                key: 'glyph',
                type: 'icon',
                ...(over.sources ? { sources: over.sources } : {}),
              },
              { key: 'kind', type: 'enum', options: ['a', 'b'] },
              {
                key: 'rows',
                type: 'table',
                columns: [
                  {
                    key: 'mark',
                    type: 'icon',
                    ...(over.columnSources ? { sources: over.columnSources } : {}),
                  },
                ],
              },
            ],
            ...(over.code ? { code: over.code } : {}),
          },
        ],
      },
    ],
  };
}

function problems(spec: Json): { path: string; message: string }[] {
  const result = parseSpec(spec);
  return result.ok ? [] : result.issues.map(({ path, message }) => ({ path, message }));
}

const SRC = (values: Record<string, string>) => ({
  system: 'design',
  name: 'Glyph',
  values,
});
const FIELD = 'layers[0].annotationTypes[0].fields[0]';

describe('values on an icon field: sources', () => {
  it('is valid at the new version', () => {
    const result = parseSpec(raw({ sources: [SRC({ plus: 'add', gear: 'brand:cog' })] }));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('is valid on an icon table column', () => {
    const result = parseSpec(raw({ columnSources: [SRC({ plus: 'add' })] }));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('keeps `only allowed in enum fields` before the new version', () => {
    const list = problems(raw({ formatVersion: V - 1, sources: [SRC({ plus: 'add' })] }));
    expect(list).toContainEqual({
      path: `${FIELD}.sources[0].values`,
      message: 'only allowed in enum fields',
    });
  });

  it('refuses a target that is not an icon name, at the value', () => {
    const list = problems(raw({ sources: [SRC({ plus: 'add', bad: 'Not An Icon!' })] }));
    expect(list.map((i) => i.path)).toEqual([`${FIELD}.sources[0].values.bad`]);
  });
});

describe('values on an icon field: code', () => {
  const code = (values: Json, extra: Json = {}) => ({
    android: {
      symbol: 'Button',
      params: { glyph: 'icon' },
      values: { glyph: values },
      ...extra,
    },
  });

  it('is valid at the new version, in the base and in a variants case', () => {
    const spec = raw({
      code: code(
        { add: 'IconToken.IC_ADD' },
        {
          variants: {
            field: 'kind',
            cases: { a: { values: { glyph: { close: 'IconToken.IC_CLOSE' } } } },
          },
        },
      ),
    });
    const result = parseSpec(spec);
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('keeps `must be an enum field of the type` before the new version', () => {
    const list = problems(
      raw({ formatVersion: V - 1, code: code({ add: 'IconToken.IC_ADD' }) }),
    );
    expect(list).toContainEqual({
      path: 'layers[0].annotationTypes[0].code.android.values.glyph',
      message: '"glyph" must be an enum field of the type',
    });
  });

  it('refuses a key that is not an icon name, at the key', () => {
    const list = problems(raw({ code: code({ add: 'X', 'Bad Key!': 'Y' }) }));
    expect(list.map((i) => i.path)).toEqual([
      'layers[0].annotationTypes[0].code.android.values.glyph.Bad Key!',
    ]);
  });

  it('refuses a key that is not an icon name in a variants case', () => {
    const list = problems(
      raw({
        code: code(
          {},
          {
            variants: {
              field: 'kind',
              cases: { a: { values: { glyph: { 'Bad Key!': 'Y' } } } },
            },
          },
        ),
      }),
    );
    expect(list.map((i) => i.path)).toEqual([
      'layers[0].annotationTypes[0].code.android.variants.cases.a.values.glyph.Bad Key!',
    ]);
  });
});

describe('values on an icon field: level 2 of validateLibrary', () => {
  const DIR = 'tests/fixtures/icons';
  const files = (spec: Json): LibraryFile[] =>
    ['components/badge.json', 'icons/set.json']
      .map((path) => ({
        path,
        text: readFileSync(join(DIR, path), 'utf8'),
      }))
      .concat([{ path: 'icons.spec.json', text: JSON.stringify(spec) }]);

  function withIconField(extra: Json): Json {
    const spec = JSON.parse(readFileSync(join(DIR, 'icons.spec.json'), 'utf8')) as Json;
    spec.formatVersion = V;
    spec.platforms = [{ id: 'android', name: 'Android' }];
    const type = spec.layers[0].annotationTypes[0];
    type.fields.push({ key: 'glyph', type: 'icon', ...extra.field });
    if (extra.code) type.code = extra.code;
    return spec;
  }

  it('warns once for a source target outside the set, at its path', () => {
    const spec = withIconField({
      field: { sources: [SRC({ plus: 'check', gear: 'nowhere' })] },
    });
    const report = validateLibrary({ files: files(spec) });
    expect(report.errors).toEqual([]);
    const warns = report.issues.filter((i) => i.code?.startsWith('library.icon'));
    expect(warns.map((w) => w.path)).toEqual([
      'layers[0].annotationTypes[0].fields[2].sources[0].values.gear',
    ]);
  });

  it('warns for a code key outside the set, at its path', () => {
    const spec = withIconField({
      field: {},
      code: {
        android: { symbol: 'Badge', values: { glyph: { check: 'X', nowhere: 'Y' } } },
      },
    });
    const report = validateLibrary({ files: files(spec) });
    expect(report.errors).toEqual([]);
    const warns = report.issues.filter((i) => i.code?.startsWith('library.icon'));
    expect(warns.map((w) => w.path)).toEqual([
      'layers[0].annotationTypes[0].code.android.values.glyph.nowhere',
    ]);
  });

  it('a name inside the set and a pack icon are quiet', () => {
    const spec = withIconField({
      field: { sources: [SRC({ plus: 'check', gear: 'brand:cog' })] },
    });
    const report = validateLibrary({ files: files(spec) });
    expect(report.issues.filter((i) => i.code?.startsWith('library.icon'))).toEqual([]);
  });
});

describe('values on an icon field: get_code_hints arguments', () => {
  /** The SDUI project with an `icone` icon field on the button, translated by `android` `values`. */
  function project(value: string): Project {
    const p = codeProject();
    const custom: Project = {
      ...p,
      specializations: p.specializations.map((s) => {
        if (s.id !== 'sdui' || !s.spec) return s;
        const spec = structuredClone(s.spec);
        const button = spec.layers
          .flatMap((layer) => layer.annotationTypes)
          .find((type) => type.id === 'button');
        const android = button?.code?.android;
        if (!button || !android) throw new Error('fixture changed');
        button.fields.push({ key: 'icone', type: 'icon' });
        android.params = { ...android.params, icone: 'icon' };
        android.values = { ...android.values, icone: { add: 'IconToken.IC_ADD' } };
        return { ...s, spec };
      }),
    };
    return setFieldValue(custom, 'AB', 'icone', value);
  }

  /** The value of the `icone` parameter of the annotation `AB` in the blueprint. */
  function iconParam(p: Project): unknown {
    const found: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (typeof node === 'object' && node !== null) {
        const record = node as Record<string, unknown>;
        if (record.annotationId === 'AB' && Array.isArray(record.params)) {
          found.push(
            (record.params as { key: string; value: unknown }[]).find(
              (x) => x.key === 'icone',
            )?.value,
          );
        }
        Object.values(record).forEach(walk);
      }
    };
    walk(codeBlueprint(p, 'MF', 'android').root);
    return found[0];
  }

  it('translates an icon value through `code.<platform>.values`', () => {
    expect(iconParam(project('add'))).toBe('IconToken.IC_ADD');
  });

  it('passes an untranslated icon value as is', () => {
    expect(iconParam(project('close'))).toBe('close');
  });
});
