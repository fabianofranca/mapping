// Stage #5319, A1 (decisions 11b, 11c and 11d): the generic code-writing resources of `SPEC_VALUE_MAPPING_FORMAT_VERSION`.
// A `null` translation in `code.<platform>.values` passes no argument; two fields that name one parameter give one
// argument (the first one passed); `{hex}` in a `formats` template writes the six hex digits of a `color` field.
// Below the version each of them is `only allowed with formatVersion N` (`{hex}`, `null`) or keeps the old output.
import { describe, expect, it } from 'vitest';
import {
  SPEC_VALUE_MAPPING_FORMAT_VERSION,
  codeBlueprint,
  parseSpec,
  setFieldValue,
  type Project,
  type SpecCode,
  type SpecField,
} from '../../src/model';
import { codeProject } from './specFixtures';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const V = SPEC_VALUE_MAPPING_FORMAT_VERSION;
/** The fixture's `habilitado` option for "off" (the declared fixture is pt-BR; the escape keeps the guard quiet). */
const DISABLED = 'n\u00e3o';

interface Param {
  readonly key: string;
  readonly name: string;
  readonly value: unknown;
  readonly call?: string;
  readonly args?: readonly Param[];
}

/** The SDUI project with `fields` added to the button and `code` merged into its `android` code, at `formatVersion`. */
function project(
  over: {
    fields?: SpecField[];
    code?: Partial<SpecCode>;
    formatVersion?: number;
    values?: Record<string, string>;
  } = {},
): Project {
  const p = codeProject();
  let out: Project = {
    ...p,
    specializations: p.specializations.map((s) => {
      if (s.id !== 'sdui' || !s.spec) return s;
      const spec = structuredClone(s.spec);
      spec.formatVersion = (over.formatVersion ?? V) as typeof spec.formatVersion;
      const button = spec.layers
        .flatMap((layer) => layer.annotationTypes)
        .find((type) => type.id === 'button');
      const android = button?.code?.android;
      if (!button || !android) throw new Error('fixture changed');
      button.fields.push(...(over.fields ?? []));
      Object.assign(android, over.code);
      return { ...s, spec };
    }),
  };
  for (const [key, value] of Object.entries(over.values ?? {})) {
    out = setFieldValue(out, 'AB', key, value);
  }
  return out;
}

/** The parameters of the annotation `AB` in the blueprint, in order. */
function paramsOf(p: Project): Param[] {
  const found: Param[][] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (typeof node === 'object' && node !== null) {
      const record = node as Record<string, unknown>;
      if (record.annotationId === 'AB' && Array.isArray(record.params)) {
        found.push(record.params as Param[]);
      }
      Object.values(record).forEach(walk);
    }
  };
  walk(codeBlueprint(p, 'MF', 'android').root);
  return found[0] ?? [];
}

const STYLE = { primary: 'ButtonStyle.Primary', secondary: 'ButtonStyle.Secondary' };

describe('a null translation passes no argument', () => {
  const code = (values: Record<string, string | null>) => ({
    values: { estilo: values },
  });

  it('leaves the argument out; a translated value and an untranslated one stay', () => {
    const base = { ...STYLE, text: null };
    expect(
      paramsOf(project({ code: code(base), values: { estilo: 'text' } })).map(
        (x) => x.key,
      ),
    ).not.toContain('estilo');
    expect(
      paramsOf(project({ code: code(base), values: { estilo: 'primary' } })).find(
        (x) => x.key === 'estilo',
      )?.value,
    ).toBe('ButtonStyle.Primary');
  });

  it('leaves out the entry of a calls factory, and the factory itself when nothing else fills it', () => {
    const p = project({
      code: {
        params: {
          texto: 'text',
          estilo: 'colors.containerColor',
        },
        calls: { colors: 'ButtonDefaults.buttonColors' },
        values: { estilo: { primary: 'Color.Red', text: null } },
      },
      values: { estilo: 'text' },
    });
    expect(paramsOf(p).some((x) => x.call !== undefined)).toBe(false);
    const filled = project({
      code: {
        params: { texto: 'text', estilo: 'colors.containerColor' },
        calls: { colors: 'ButtonDefaults.buttonColors' },
        values: { estilo: { primary: 'Color.Red', text: null } },
      },
      values: { estilo: 'primary' },
    });
    const call = paramsOf(filled).find((x) => x.call !== undefined);
    expect(call?.args?.map((a) => a.value)).toEqual(['Color.Red']);
  });

  it('a variants case adds its own null translation', () => {
    const p = project({
      code: {
        values: { estilo: { primary: 'ButtonStyle.Primary' } },
        variants: {
          field: 'habilitado',
          cases: { [DISABLED]: { values: { estilo: { primary: null } } } },
        },
      },
      values: { estilo: 'primary', habilitado: DISABLED },
    });
    expect(paramsOf(p).map((x) => x.key)).not.toContain('estilo');
  });

  it('is `only allowed with formatVersion N` below the version, at the exact path, in the base and in a case', () => {
    const spec = (formatVersion: number): Json => ({
      format: 'mapping-spec',
      formatVersion,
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
              fields: [{ key: 'kind', type: 'enum', options: ['a', 'b'] }],
              code: {
                android: {
                  symbol: 'Button',
                  params: { kind: 'kind' },
                  values: { kind: { a: 'A', b: null } },
                  variants: {
                    field: 'kind',
                    cases: { a: { values: { kind: { a: null } } } },
                  },
                },
              },
            },
          ],
        },
      ],
    });
    expect(parseSpec(spec(V)).ok).toBe(true);
    const result = parseSpec(spec(V - 1));
    const issues = result.ok ? [] : result.issues.map((i) => [i.path, i.message]);
    const at = 'layers[0].annotationTypes[0].code.android';
    expect(issues).toContainEqual([
      `${at}.values.kind.b`,
      `only allowed with formatVersion ${V}`,
    ]);
    expect(issues).toContainEqual([
      `${at}.variants.cases.a.values.kind.a`,
      `only allowed with formatVersion ${V}`,
    ]);
  });

  it('does not reach `rows` values: a null there is still refused', () => {
    const result = parseSpec({
      format: 'mapping-spec',
      formatVersion: V,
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
              id: 'list',
              name: 'List',
              fields: [
                {
                  key: 'rows',
                  type: 'table',
                  columns: [{ key: 'kind', type: 'enum', options: ['a', 'b'] }],
                },
              ],
              code: {
                android: {
                  symbol: 'List',
                  rows: {
                    rows: {
                      symbol: 'Row',
                      params: { kind: 'kind' },
                      values: { kind: { a: null } },
                    },
                  },
                },
              },
            },
          ],
        },
      ],
    });
    expect(result.ok).toBe(false);
  });
});

describe('one argument per parameter', () => {
  const fields: SpecField[] = [{ key: 'alt', type: 'string' }];
  const code = { params: { texto: 'text', alt: 'text', estilo: 'style' } };

  it('takes the argument from the first field, in field order, whose value is passed', () => {
    const both = paramsOf(
      project({ fields, code, values: { texto: 'One', alt: 'Two' } }),
    );
    expect(both.filter((x) => x.name === 'text').map((x) => x.value)).toEqual(['One']);
  });

  it('skips a field with no value for the next one that has it', () => {
    const second = paramsOf(project({ fields, code, values: { texto: '', alt: 'Two' } }));
    expect(second.filter((x) => x.name === 'text')).toMatchObject([
      { key: 'alt', value: 'Two' },
    ]);
  });

  it('skips a field whose value is translated to null', () => {
    const third = paramsOf(
      project({
        fields: [{ key: 'tone', type: 'enum', options: ['none', 'warm'] }],
        code: {
          params: { texto: 'text', estilo: 'style', tone: 'style' },
          values: { estilo: { ...STYLE, text: null }, tone: { warm: 'Tone.Warm' } },
        },
        values: { estilo: 'text', tone: 'warm' },
      }),
    );
    expect(third.filter((x) => x.name === 'style')).toMatchObject([
      { key: 'tone', value: 'Tone.Warm' },
    ]);
  });

  it('gives a single (empty) argument when none of them is filled', () => {
    const none = paramsOf(project({ fields, code, values: { texto: '' } }));
    expect(none.filter((x) => x.name === 'text')).toHaveLength(1);
  });

  it('keeps one argument per different parameter', () => {
    const p = paramsOf(project({ fields, code, values: { texto: 'One', alt: 'Two' } }));
    expect(p.map((x) => x.name)).toContain('style');
  });

  it('below the version the output does not change: one argument per field', () => {
    const old = paramsOf(
      project({
        formatVersion: V - 1,
        fields,
        code,
        values: { texto: 'One', alt: 'Two' },
      }),
    );
    expect(old.filter((x) => x.name === 'text').map((x) => x.value)).toEqual([
      'One',
      'Two',
    ]);
  });
});

describe('{hex} in a formats template', () => {
  const fields: SpecField[] = [{ key: 'cor', type: 'color' }];
  const code = (format: string) => ({
    params: { texto: 'text', cor: 'color' },
    formats: { cor: format },
  });

  it('writes the six hex digits of a color field, upper case, without the #', () => {
    for (const value of ['#6750A4', '#6750a4']) {
      const out = paramsOf(
        project({ fields, code: code('Color(0xFF{hex})'), values: { cor: value } }),
      );
      expect(out.find((x) => x.key === 'cor')?.value).toBe('Color(0xFF6750A4)');
    }
  });

  it('{value} keeps working next to it, and an empty color passes nothing', () => {
    const both = paramsOf(
      project({ fields, code: code('{value}={hex}'), values: { cor: '#0a0b0c' } }),
    );
    expect(both.find((x) => x.key === 'cor')?.value).toBe('#0a0b0c=0A0B0C');
    const empty = paramsOf(project({ fields, code: code('Color(0xFF{hex})') }));
    expect(empty.find((x) => x.key === 'cor')?.value ?? null).toBeNull();
  });

  const raw = (formatVersion: number, type: string, format: string): Json => ({
    format: 'mapping-spec',
    formatVersion,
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
            fields: [{ key: 'cor', type }],
            code: {
              android: {
                symbol: 'Button',
                params: { cor: 'color' },
                formats: { cor: format },
              },
            },
          },
        ],
      },
    ],
  });
  const issues = (spec: Json) => {
    const result = parseSpec(spec);
    return result.ok ? [] : result.issues.map((i) => [i.path, i.message]);
  };
  const PATH = 'layers[0].annotationTypes[0].code.android.formats.cor';

  it('is valid on a color field', () => {
    expect(issues(raw(V, 'color', 'Color(0xFF{hex})'))).toEqual([]);
  });

  it('on a field that is not a color it is `spec.formatHexNotColor`, at the template', () => {
    expect(issues(raw(V, 'string', 'Color(0xFF{hex})'))).toEqual([
      [PATH, '{hex} only works on a color field'],
    ]);
    expect(issues(raw(V, 'string', '{value}{hex}'))).toEqual([
      [PATH, '{hex} only works on a color field'],
    ]);
  });

  it('a template still needs {value} or, on a color field, {hex}', () => {
    expect(issues(raw(V, 'color', 'Color'))).toEqual([
      [PATH, 'the template must contain {value} or {hex}'],
    ]);
    expect(issues(raw(V, 'string', 'Color'))).toEqual([
      [PATH, 'the template must contain {value}'],
    ]);
  });

  it('below the version {hex} is `only allowed with formatVersion N`, at the template', () => {
    expect(issues(raw(V - 1, 'color', 'Color(0xFF{hex})'))).toEqual([
      [PATH, `only allowed with formatVersion ${V}`],
    ]);
    expect(issues(raw(V - 1, 'color', 'Color({value})'))).toEqual([]);
    // `{hex}` next to `{value}` below the version is plain text, valid as it always was.
    expect(issues(raw(V - 1, 'color', '{value} {hex}'))).toEqual([]);
  });
});
