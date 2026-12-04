// FD2 (#3818, decisions 10 to 16 of #3088): the DTCG reader and the merge into the library's `tokens`.
// The three fixtures of `tests/fixtures/dtcg/` (a made-up design system) import as one document and as
// `base` plus `light` and `dark` on the axis `theme`; the edge cases use small inline documents.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  importTokens,
  type ImportDocument,
  type ImportReport,
  type ImportResult,
} from '../../../src/model/dtcg/importTokens';

type Json = Record<string, unknown>;

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(`tests/fixtures/dtcg/${name}.tokens.json`, 'utf8'));
}

const BASE: ImportDocument = { label: 'base.tokens.json', content: fixture('base') };
const LIGHT: ImportDocument = {
  label: 'light.tokens.json',
  content: fixture('light'),
  axis: 'theme',
  entry: 'light',
};
const DARK: ImportDocument = {
  label: 'dark.tokens.json',
  content: fixture('dark'),
  axis: 'theme',
  entry: 'dark',
};

function done(result: ImportResult): {
  tokens: Json;
  values: Json;
  report: ImportReport;
} {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return {
    tokens: result.tokens as unknown as Json,
    values: result.tokens.values as unknown as Json,
    report: result.report,
  };
}

/** The value of a token without its wrapper. */
const valueOf = (values: Json, name: string): unknown => {
  const entry = values[name];
  return typeof entry === 'object' && entry !== null && '$value' in entry
    ? (entry as Json).$value
    : entry;
};

const doc = (content: unknown, extra: Partial<ImportDocument> = {}): ImportDocument => ({
  label: 'doc',
  content,
  ...extra,
});

describe('the base fixture alone, with no tokens in the library', () => {
  const { tokens, values, report } = done(importTokens(undefined, [BASE]));

  it('declares no axis and keeps every converted token as a plain value', () => {
    expect(tokens.axes).toBeUndefined();
    expect(tokens.modes).toBeUndefined();
    expect(JSON.stringify(values)).not.toContain('$axis');
    expect(report.axes).toEqual({ added: [], rewritten: false });
  });

  it('converts colors from the 2025.10 object and from draft strings', () => {
    expect(valueOf(values, 'brand')).toBe('#3366e6');
    expect(valueOf(values, 'accent')).toBe('#ff8000');
    expect(valueOf(values, 'veil')).toBe('#00000080');
  });

  it('converts dimensions: px as is, rem times 16 (an extended group included)', () => {
    expect(valueOf(values, 'space-small')).toBe(8);
    expect(valueOf(values, 'space-medium')).toBe(16);
    expect(valueOf(values, 'space-large')).toBe(32);
    expect(valueOf(values, 'radius-small')).toBe(4);
    expect(valueOf(values, 'radius-medium')).toBe(16);
    expect(valueOf(values, 'radius-large')).toBe(32);
  });

  it('converts families, weights and numbers (an inferred number included)', () => {
    expect(valueOf(values, 'font-family-body')).toBe(
      '"Lumen Sans", Helvetica, sans-serif',
    );
    expect(valueOf(values, 'code')).toBe('"Lumen Mono"');
    expect(valueOf(values, 'regular')).toBe(400);
    expect(valueOf(values, 'strong')).toBe(700);
    expect(valueOf(values, 'disabled')).toBe(0.38);
    expect(valueOf(values, 'modal')).toBe(1000);
  });

  it('converts typography and a single shadow into composites, with both alias forms', () => {
    expect(valueOf(values, 'text-body')).toEqual({
      family: { $token: 'font-family-body' },
      size: 16,
      weight: { $token: 'regular' },
      lineHeight: 1.5,
      letterSpacing: 0.2,
    });
    expect(valueOf(values, 'title')).toEqual({
      family: { $token: 'font-family-body' },
      size: 24,
      weight: 700,
      lineHeight: 1.25,
    });
    expect(valueOf(values, 'card')).toEqual({
      color: '#00000033',
      x: 0,
      y: 2,
      blur: 8,
      spread: 0,
    });
    expect(valueOf(values, 'link')).toEqual({ $token: 'accent' });
    expect(valueOf(values, 'focus')).toEqual({ $token: 'accent' });
  });

  it('keeps the description and puts the parent path in $group', () => {
    expect(values.brand).toEqual({
      $value: '#3366e6',
      $description: 'The main brand color.',
      $group: 'color',
    });
    expect((values.accent as Json).$group).toBe('color-brand');
    expect((values['space-small'] as Json).$group).toBe('space');
    expect((values['modal'] as Json).$group).toBe('layer');
    expect((values['regular'] as Json).$group).toBe('font-weight');
  });

  it('reports each rename, a leaf that repeats and the -2 suffix included', () => {
    expect(report.renamed).toEqual([
      { path: 'color.brand.onBrand', name: 'color-brand-on-brand' },
      { path: 'color.brand.on-brand', name: 'color-brand-on-brand-2' },
      { path: 'space.small', name: 'space-small' },
      { path: 'space.medium', name: 'space-medium' },
      { path: 'space.large', name: 'space-large' },
      { path: 'radius.small', name: 'radius-small' },
      { path: 'radius.medium', name: 'radius-medium' },
      { path: 'radius.large', name: 'radius-large' },
      { path: 'font.family.body', name: 'font-family-body' },
      { path: 'text.body', name: 'text-body' },
    ]);
    expect(valueOf(values, 'color-brand-on-brand')).toBe('#ffffff');
    expect(valueOf(values, 'color-brand-on-brand-2')).toBe('#fafafa');
  });

  it('reports each dropped token with its fixed reason', () => {
    expect(report.dropped).toEqual([
      { path: 'color.brand.wide', reason: 'color space "display-p3" has no hex' },
      { path: 'space.huge', reason: 'unit "em" is not px or rem' },
      { path: 'radius.huge', reason: 'unit "em" is not px or rem' },
      { path: 'elevation.stack', reason: 'a list of shadows is not supported' },
      { path: 'elevation.sunken', reason: 'an inset shadow is not supported' },
      { path: 'motion.quick', reason: 'type "duration" is not supported' },
      { path: 'motion.ease', reason: 'type "cubicBezier" is not supported' },
      { path: 'note', reason: 'no $type, and the value does not show its type' },
    ]);
  });

  it('counts what it ignores and what it converted', () => {
    expect(report.ignored).toEqual({
      $extensions: 1,
      $deprecated: 1,
      groupDescriptions: 2,
    });
    expect(report.converted).toBe(23);
    expect(report.replaced).toEqual([]);
    expect(report.kept).toBe(0);
    expect(report.overridden).toEqual([]);
  });
});

describe('base plus light and dark on the axis theme', () => {
  const { tokens, values, report } = done(importTokens(undefined, [BASE, LIGHT, DARK]));

  it('declares the axis in the order of the documents', () => {
    expect(tokens.axes).toEqual({ theme: ['light', 'dark'] });
    expect(report.axes).toEqual({ added: ['theme'], rewritten: false });
    expect(Object.keys(tokens)).toEqual(['axes', 'values']);
  });

  it('writes $axis where the entries differ and a plain value where they agree', () => {
    expect(valueOf(values, 'surface')).toEqual({
      $axis: 'theme',
      light: '#ffffff',
      dark: '#1b1b1f',
    });
    expect(valueOf(values, 'text')).toEqual({
      $axis: 'theme',
      light: '#1b1b1f',
      dark: '#e6e1e5',
    });
    expect(valueOf(values, 'outline')).toBe('#79747e');
    expect(valueOf(values, 'primary')).toEqual({ $token: 'brand' });
  });

  it('lets the base fill an entry the axis document lacks, and reports who overrode the base', () => {
    expect(valueOf(values, 'hint')).toEqual({
      $axis: 'theme',
      light: '#8a8a8a',
      dark: '#9e9e9e',
    });
    expect(report.overridden).toEqual([{ path: 'color.hint', by: 'light.tokens.json' }]);
  });

  it('drops a token missing in an entry when the base has no value for it', () => {
    expect(values.scrim).toBeUndefined();
    expect(report.dropped.at(-1)).toEqual({
      path: 'color.scrim',
      reason: 'missing in entry light',
    });
    expect(report.converted).toBe(27);
  });
});

describe('merging into the library', () => {
  it('replaces a token of the same name, keeps the others and reports both', () => {
    const current = {
      modes: ['light', 'dark'],
      values: { accent: '#000000', other: 7 },
    };
    const { tokens, values, report } = done(
      importTokens(current, [
        doc({ color: { accent: { $type: 'color', $value: '#ff8000' } } }),
      ]),
    );
    expect(tokens.modes).toEqual(['light', 'dark']);
    expect(Object.keys(values)).toEqual(['accent', 'other']);
    expect(valueOf(values, 'accent')).toBe('#ff8000');
    expect(valueOf(values, 'other')).toBe(7);
    expect(report.replaced).toEqual(['accent']);
    expect(report.kept).toBe(1);
  });

  it('drops a replacement that would break a token the library already has, and keeps the library one', () => {
    const heading = {
      family: 'Inter',
      size: 20,
      weight: 600,
      lineHeight: 1.2,
      letterSpacing: 0,
    };
    const current = {
      values: { heading, 'heading-size': { $token: 'heading.size' }, other: 7 },
    };
    const { values, report } = done(
      importTokens(current, [
        doc({
          heading: { $type: 'number', $value: 4 },
          extra: { $type: 'number', $value: 1 },
        }),
      ]),
    );
    expect(values.heading).toEqual(heading);
    expect(valueOf(values, 'extra')).toBe(1);
    expect(report.replaced).toEqual([]);
    expect(report.kept).toBe(3);
    expect(report.dropped).toEqual([
      {
        path: 'heading',
        reason: expect.stringContaining('heading-size') as unknown as string,
      },
    ]);
  });

  it('still refuses when the library had the problem before the import', () => {
    const result = importTokens({ values: { bad: { $token: 'missing' } } }, [
      doc({ extra: { $type: 'number', $value: 1 } }),
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('invalid-arguments');
  });

  it('refuses an axis the library declares with other entries', () => {
    const result = importTokens(
      { axes: { theme: ['light', 'dark', 'sepia'] }, values: {} },
      [BASE, LIGHT, DARK],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('invalid-arguments');
      expect(result.message).toContain('light, dark, sepia');
      expect(result.message).toContain('light, dark');
    }
  });

  it('accepts an axis the library already declares with the same entries', () => {
    const current = { axes: { theme: ['light', 'dark'] }, values: {} };
    const { tokens, report } = done(importTokens(current, [LIGHT, DARK]));
    expect(tokens.axes).toEqual({ theme: ['light', 'dark'] });
    expect(report.axes).toEqual({ added: [], rewritten: false });
  });

  it('writes the entries in the order the library declares, whatever the order of the documents', () => {
    const current = { axes: { theme: ['light', 'dark'] }, values: {} };
    const { values } = done(importTokens(current, [DARK, LIGHT]));
    expect(Object.keys(valueOf(values, 'surface') as Json)).toEqual([
      '$axis',
      'light',
      'dark',
    ]);
  });

  it('rewrites modes as axes when another axis arrives, and the per-mode values with them', () => {
    const current = {
      modes: ['light', 'dark'],
      values: { ink: { light: '#111111', dark: '#eeeeee' }, gap: 4 },
    };
    const { tokens, values, report } = done(
      importTokens(current, [
        doc(
          { color: { $type: 'color', tone: { $value: '#101010' } } },
          {
            axis: 'contrast',
            entry: 'standard',
          },
        ),
        doc(
          { color: { $type: 'color', tone: { $value: '#000000' } } },
          {
            axis: 'contrast',
            entry: 'high',
          },
        ),
      ]),
    );
    expect(tokens.modes).toBeUndefined();
    expect(tokens.axes).toEqual({
      mode: ['light', 'dark'],
      contrast: ['standard', 'high'],
    });
    expect(report.axes).toEqual({ added: ['contrast'], rewritten: true });
    expect(valueOf(values, 'ink')).toEqual({
      $axis: 'mode',
      light: '#111111',
      dark: '#eeeeee',
    });
    expect(valueOf(values, 'gap')).toBe(4);
  });

  it('keeps modes when the documents use the axis mode with the same entries', () => {
    const current = { modes: ['light', 'dark'], values: {} };
    const { tokens, report } = done(
      importTokens(current, [
        doc({ a: { $type: 'number', $value: 1 } }, { axis: 'mode', entry: 'light' }),
        doc({ a: { $type: 'number', $value: 2 } }, { axis: 'mode', entry: 'dark' }),
      ]),
    );
    expect(tokens.modes).toEqual(['light', 'dark']);
    expect(tokens.axes).toBeUndefined();
    expect(report.axes.rewritten).toBe(false);
  });
});

describe('axes from several documents', () => {
  const number = (n: number): Json => ({ n: { $type: 'number', $value: n } });

  it('refuses two documents with the same axis and entry', () => {
    const result = importTokens(undefined, [
      doc(number(1), { axis: 'theme', entry: 'light' }),
      doc(number(2), { axis: 'theme', entry: 'light' }),
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('invalid-arguments');
  });

  it('keeps a token found on two axes in the first one and reports the other', () => {
    const { values, tokens, report } = done(
      importTokens(undefined, [
        { label: 'a1', content: number(1), axis: 'theme', entry: 'light' },
        { label: 'a2', content: number(2), axis: 'theme', entry: 'dark' },
        { label: 'b1', content: number(3), axis: 'density', entry: 'compact' },
        { label: 'b2', content: number(4), axis: 'density', entry: 'roomy' },
      ]),
    );
    expect(tokens.axes).toEqual({
      theme: ['light', 'dark'],
      density: ['compact', 'roomy'],
    });
    expect(valueOf(values, 'n')).toEqual({ $axis: 'theme', light: 1, dark: 2 });
    expect(report.overridden).toEqual([{ path: 'n', by: 'axis theme' }]);
  });

  it('lets a later base document override an earlier one', () => {
    const { values, report } = done(
      importTokens(undefined, [
        { label: 'first', content: number(1) },
        { label: 'second', content: number(2) },
      ]),
    );
    expect(valueOf(values, 'n')).toBe(2);
    expect(report.overridden).toEqual([{ path: 'n', by: 'second' }]);
  });
});

describe('the reader', () => {
  it('follows an $extends with its own tokens winning and drops a cycle', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          one: { $type: 'number', a: { $value: 1 }, b: { $value: 2 } },
          two: { $extends: '{one}', b: { $value: 3 } },
          loop: { $extends: '{loop}', x: { $type: 'number', $value: 1 } },
        }),
      ]),
    );
    expect(valueOf(values, 'one-a')).toBe(1);
    expect(valueOf(values, 'two-a')).toBe(1);
    expect(valueOf(values, 'two-b')).toBe(3);
    expect(valueOf(values, 'x')).toBe(1);
    expect(report.dropped.map((d) => d.reason)).toContain('$extends makes a cycle');
  });

  it('drops an $extends that names one of its own ancestors instead of overflowing the stack', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({ a: { b: { $extends: '{a}', x: { $value: 1, $type: 'number' } } } }),
      ]),
    );
    expect(valueOf(values, 'x')).toBe(1);
    expect(report.dropped.map((d) => d.reason)).toContain('$extends makes a cycle');
  });

  it('drops a cycle that goes through two groups and a child', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          a: { x: { $extends: '{b}', n: { $value: 1, $type: 'number' } } },
          b: { y: { $extends: '{a}', m: { $value: 2, $type: 'number' } } },
        }),
      ]),
    );
    expect(valueOf(values, 'a-x-n')).toBe(1);
    expect(valueOf(values, 'b-y-m')).toBe(2);
    expect(report.dropped.map((d) => d.reason)).toContain('$extends makes a cycle');
  });

  it('resolves an alias to the $root token of a group, in curly and pointer form', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          color: {
            accent: { $root: { $type: 'color', $value: '#ff0000' } },
            link: { $type: 'color', $value: '{color.accent.$root}' },
            ptr: { $type: 'color', $value: { $ref: '#/color/accent/$root' } },
          },
        }),
      ]),
    );
    expect(valueOf(values, 'link')).toEqual({ $token: 'accent' });
    expect(valueOf(values, 'ptr')).toEqual({ $token: 'accent' });
    expect(report.dropped).toEqual([]);
  });

  it('takes the type of the group, and the $type of the token over it', () => {
    const { values } = done(
      importTokens(undefined, [
        doc({
          g: { $type: 'color', a: { $value: '#fff' }, b: { $type: 'number', $value: 3 } },
        }),
      ]),
    );
    expect(valueOf(values, 'a')).toBe('#ffffff');
    expect(valueOf(values, 'b')).toBe(3);
  });

  it('reads a draft color string, the weight names, the dimension strings and a font stack', () => {
    const { values } = done(
      importTokens(undefined, [
        doc({
          c1: { $type: 'color', $value: 'rgba(255, 0, 0, 0.5)' },
          c2: { $type: 'color', $value: '#abcd' },
          w: { $type: 'fontWeight', $value: 'semi-bold' },
          d: { $type: 'dimension', $value: '12px' },
          f: { $type: 'fontFamily', $value: ['Open Sans', 'serif'] },
        }),
      ]),
    );
    expect(valueOf(values, 'c1')).toBe('#ff000080');
    expect(valueOf(values, 'c2')).toBe('#aabbccdd');
    expect(valueOf(values, 'w')).toBe(600);
    expect(valueOf(values, 'd')).toBe(12);
    expect(valueOf(values, 'f')).toBe('"Open Sans", serif');
  });

  it('turns a $ref to a field of a composite into name.field', () => {
    const { values } = done(
      importTokens(undefined, [
        doc({
          text: {
            body: {
              $type: 'typography',
              $value: { fontFamily: 'Sans', fontSize: { value: 14, unit: 'px' } },
            },
          },
          size: { $type: 'dimension', $value: { $ref: '#/text/body/fontSize' } },
          same: { $type: 'dimension', $value: '{text.body.fontSize}' },
        }),
      ]),
    );
    expect(valueOf(values, 'size')).toEqual({ $token: 'body.size' });
    expect(valueOf(values, 'same')).toEqual({ $token: 'body.size' });
  });

  it('reports a failing $extends once, even when another group extends that group', () => {
    const { report } = done(
      importTokens(undefined, [
        doc({
          a: { $extends: '{zz}', t: { $type: 'number', $value: 1 } },
          b: { $extends: '{a}', u: { $type: 'number', $value: 2 } },
        }),
      ]),
    );
    expect(report.dropped).toEqual([
      { path: 'a', reason: 'the $extends does not point to a group' },
    ]);
  });

  it('does not take a name of Object.prototype for a weight or a composite field', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          weight: { $type: 'fontWeight', $value: 'constructor' },
          body: {
            $type: 'typography',
            $value: { fontFamily: 'Inter', fontSize: { value: 16, unit: 'px' } },
          },
          odd: { $type: 'number', $value: '{body.constructor}' },
        }),
      ]),
    );
    expect(Object.keys(values)).toEqual(['body']);
    expect(report.dropped).toEqual([
      { path: 'weight', reason: 'the font weight is not a number or a known name' },
      { path: 'odd', reason: 'the token "body" has no field "constructor"' },
    ]);
  });

  it('drops an alias to a dropped token, and one that points nowhere', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          gone: { $type: 'duration', $value: { value: 1, unit: 'ms' } },
          viaGone: { $type: 'number', $value: '{gone}' },
          lost: { $type: 'number', $value: '{nowhere.at.all}' },
          fine: { $type: 'number', $value: 1 },
        }),
      ]),
    );
    expect(Object.keys(values)).toEqual(['fine']);
    expect(report.dropped).toEqual([
      { path: 'gone', reason: 'type "duration" is not supported' },
      { path: 'viaGone', reason: 'alias to a dropped token: gone' },
      { path: 'lost', reason: 'alias target not found: nowhere.at.all' },
    ]);
  });

  it('drops a token the library check refuses, with the check message, and what aliases it', () => {
    const { values, report } = done(
      importTokens(undefined, [
        doc({
          mix: { $type: 'number', $value: 1 },
          cyc: { $type: 'number', $value: '{cyc}' },
          onCyc: { $type: 'number', $value: '{cyc}' },
          bad: { $type: 'color', $value: { $token: 'x' } },
        }),
      ]),
    );
    expect(Object.keys(values)).toEqual(['mix']);
    expect(report.dropped.find((d) => d.path === 'cyc')?.reason).toBe(
      'token cycle: cyc → cyc',
    );
    expect(report.dropped.find((d) => d.path === 'onCyc')?.reason).toBe(
      'alias to a dropped token: cyc',
    );
  });

  it('refuses what is not a DTCG document, with the path of the first problem', () => {
    const notObject = importTokens(undefined, [doc([1, 2])]);
    expect(notObject.ok).toBe(false);
    if (!notObject.ok) expect(notObject.code).toBe('dtcg-invalid');
    const bare = importTokens(undefined, [doc({ color: { brand: 'red' } })]);
    expect(bare.ok).toBe(false);
    if (!bare.ok) {
      expect(bare.code).toBe('dtcg-invalid');
      expect(bare.path).toBe('color.brand');
    }
    const noValue = importTokens(undefined, [doc({ a: { b: { $type: 'color' } } })]);
    expect(noValue.ok).toBe(false);
    if (!noValue.ok) expect(noValue.path).toBe('a.b');
  });

  it('uses the whole path for every name with names: "path"', () => {
    const { values, report } = done(
      importTokens(
        undefined,
        [
          doc({
            g: { $type: 'number', a: { $value: 1 } },
            top: { $type: 'number', $value: 2 },
          }),
        ],
        {
          names: 'path',
        },
      ),
    );
    expect(Object.keys(values)).toEqual(['g-a', 'top']);
    expect(report.renamed).toEqual([{ path: 'g.a', name: 'g-a' }]);
  });
});
