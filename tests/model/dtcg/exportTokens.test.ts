// FD3 (#3819, decisions 20 to 22 of #3088): the types on the way out, the groups, the names and the aliases,
// and what the report says it converted or left out.
import { describe, expect, it } from 'vitest';
import type { SpecTokens } from '../../../src/model/components/tokens';
import {
  exportTokens,
  type ExportOptions,
  type ExportReport,
  type ExportedFile,
} from '../../../src/model/dtcg/exportTokens';

type Json = Record<string, unknown>;

function run(
  tokens: SpecTokens | undefined,
  options: ExportOptions = {},
): { files: readonly ExportedFile[]; report: ExportReport } {
  const result = exportTokens('lib', tokens, options);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result;
}

const doc = (tokens: SpecTokens, options: ExportOptions = {}): Json =>
  run(tokens, options).files[0]!.document;

const names = (items: readonly { name: string }[]): string[] => items.map((i) => i.name);

describe('the types on the way out (decision 21)', () => {
  it('a color is a 2025.10 object with its hex, and an alpha only when it is not 1', () => {
    const out = doc({
      values: {
        opaque: '#336699',
        soft: '#33669980',
        short: '#fff',
        functional: 'rgb(255, 0, 0)',
        angle: 'hsl(120, 100%, 50%)',
      },
    });
    expect(out.opaque).toEqual({
      $type: 'color',
      $value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.6], hex: '#336699' },
    });
    expect((out.soft as Json).$value).toEqual({
      colorSpace: 'srgb',
      components: [0.2, 0.4, 0.6],
      alpha: 0.502,
      hex: '#336699',
    });
    expect((out.short as Json).$value).toMatchObject({
      components: [1, 1, 1],
      hex: '#ffffff',
    });
    expect((out.functional as Json).$value).toMatchObject({ components: [1, 0, 0] });
    expect((out.angle as Json).$value).toMatchObject({ components: [0, 1, 0] });
  });

  it('transparent is alpha 0, and none is the same and reported', () => {
    const { files, report } = run({ values: { clear: 'transparent', nothing: 'none' } });
    const out = files[0]!.document;
    for (const key of ['clear', 'nothing']) {
      expect((out[key] as Json).$value).toMatchObject({ alpha: 0, hex: '#000000' });
    }
    expect(names(report.resolved)).toEqual(['nothing']);
  });

  it('a number is a number, never a dimension', () => {
    expect(doc({ values: { gap: 8, ratio: 1.5 } })).toEqual({
      gap: { $type: 'number', $value: 8 },
      ratio: { $type: 'number', $value: 1.5 },
    });
  });

  it('other text is a font family, a list for a stack', () => {
    expect(
      doc({
        values: { single: 'Inter', stack: '"Mapping Sans", system-ui, sans-serif' },
      }),
    ).toEqual({
      single: { $type: 'fontFamily', $value: 'Inter' },
      stack: { $type: 'fontFamily', $value: ['Mapping Sans', 'system-ui', 'sans-serif'] },
    });
  });

  it('the five font fields are a typography, in px', () => {
    const out = doc({
      values: {
        title: {
          family: 'Inter, sans-serif',
          size: 20,
          weight: 600,
          lineHeight: 1.4,
          letterSpacing: 0.5,
        },
      },
    });
    expect(out.title).toEqual({
      $type: 'typography',
      $value: {
        fontFamily: ['Inter', 'sans-serif'],
        fontSize: { value: 20, unit: 'px' },
        fontWeight: 600,
        lineHeight: 1.4,
        letterSpacing: { value: 0.5, unit: 'px' },
      },
    });
  });

  it('a lineHeight above 3 is px: divided by the size and reported', () => {
    const { files, report } = run({
      values: {
        body: {
          family: 'Inter',
          size: 16,
          weight: 400,
          lineHeight: 24,
          letterSpacing: 0,
        },
      },
    });
    const value = (files[0]!.document.body as Json).$value as Json;
    expect(value.lineHeight).toBe(1.5);
    expect(report.resolved).toEqual([
      { name: 'body.lineHeight', reason: expect.stringContaining('24') },
    ]);
  });

  it('the five shadow fields are a shadow, in px', () => {
    const out = doc({
      values: { lift: { color: '#00000040', x: 0, y: 2, blur: 8, spread: 0 } },
    });
    expect(out.lift).toMatchObject({
      $type: 'shadow',
      $value: {
        offsetX: { value: 0, unit: 'px' },
        offsetY: { value: 2, unit: 'px' },
        blur: { value: 8, unit: 'px' },
        spread: { value: 0, unit: 'px' },
        color: { colorSpace: 'srgb', alpha: 0.251 },
      },
    });
  });

  it('any other composite is a group named after the token, one token per field, and reported', () => {
    const { files, report } = run({
      values: { inset: { top: 4, family: 'Inter' } },
    });
    expect(files[0]!.document.inset).toEqual({
      top: { $type: 'number', $value: 4 },
      family: { $type: 'fontFamily', $value: 'Inter' },
    });
    expect(names(report.resolved)).toEqual(['inset']);
  });

  it('a color the standard cannot hold is left out by name', () => {
    const { files, report } = run({ values: { odd: 'rgb(foo)', fine: 4 } });
    expect(Object.keys(files[0]!.document)).toEqual(['fine']);
    expect(report.leftOut).toEqual([
      { name: 'odd', reason: expect.stringContaining('rgb(foo)') },
    ]);
    expect(report.exported).toBe(1);
  });
});

describe('groups, names and aliases (decision 22)', () => {
  const tokens: SpecTokens = {
    values: {
      'color-brand': { $value: '#336699', $description: 'The brand.', $group: 'color' },
      'brand-soft': { $value: { $token: 'color-brand' }, $group: 'color' },
      gap: 8,
    },
  };

  it('one group per $group, the whole name as the key, the description kept', () => {
    expect(doc(tokens)).toEqual({
      color: {
        'color-brand': {
          $type: 'color',
          $value: { colorSpace: 'srgb', components: [0.2, 0.4, 0.6], hex: '#336699' },
          $description: 'The brand.',
        },
        'brand-soft': { $type: 'color', $value: '{color.color-brand}' },
      },
      gap: { $type: 'number', $value: 8 },
    });
  });

  it('an alias to a token with no group is {name}', () => {
    expect(doc({ values: { base: 8, next: { $token: 'base' } } }).next).toEqual({
      $type: 'number',
      $value: '{base}',
    });
  });

  it('$notices are left out and reported', () => {
    const { files, report } = run({
      values: {
        old: {
          $value: 4,
          $notices: [{ kind: 'deprecated', message: 'use gap' }],
        },
      },
    });
    expect(files[0]!.document.old).toEqual({ $type: 'number', $value: 4 });
    expect(report.leftOut).toEqual([
      { name: 'old', reason: expect.stringContaining('$notices') },
    ]);
  });

  it('an alias with alpha or over, a field alias and a built-in alias are exported as their value, by name', () => {
    const { files, report } = run({
      values: {
        brand: '#336699',
        scrim: { $token: 'brand', alpha: 0.5 },
        title: {
          family: 'Inter',
          size: 20,
          weight: 600,
          lineHeight: 1.4,
          letterSpacing: 0,
        },
        'title-size': { $token: 'title.size' },
        'family-ui': { $token: 'font-sans' },
      },
    });
    const out = files[0]!.document;
    expect((out.scrim as Json).$value).toMatchObject({ alpha: 0.502, hex: '#336699' });
    expect(out['title-size']).toEqual({ $type: 'number', $value: 20 });
    expect((out['family-ui'] as Json).$type).toBe('fontFamily');
    expect(names(report.resolved).sort()).toEqual(['family-ui', 'scrim', 'title-size']);
  });

  it('a composite field that is an alias to a color or a family stays an alias; to a number it is the value', () => {
    const { files, report } = run({
      values: {
        ink: '#112233',
        face: 'Inter',
        gap: 4,
        lift: {
          color: { $token: 'ink' },
          x: { $token: 'gap' },
          y: 2,
          blur: 8,
          spread: 0,
        },
        title: {
          family: { $token: 'face' },
          size: 20,
          weight: 600,
          lineHeight: 1.4,
          letterSpacing: 0,
        },
      },
    });
    const out = files[0]!.document;
    expect(((out.lift as Json).$value as Json).color).toBe('{ink}');
    expect(((out.lift as Json).$value as Json).offsetX).toEqual({ value: 4, unit: 'px' });
    expect(((out.title as Json).$value as Json).fontFamily).toBe('{face}');
    expect(names(report.resolved)).toEqual(['lift.x']);
  });

  it('a name that is also a group name is left out, not written over', () => {
    const { files, report } = run({
      values: { color: 4, brand: { $value: '#336699', $group: 'color' } },
    });
    expect(Object.keys(files[0]!.document)).toEqual(['color']);
    expect(names(report.leftOut)).toEqual(['brand']);
  });
});

describe('the axes and the files (decisions 20 and 22)', () => {
  const tokens: SpecTokens = {
    axes: { theme: ['light', 'dark'], density: ['regular', 'compact'] },
    values: {
      surface: { $value: { $axis: 'theme', light: '#ffffff', dark: '#000000' } },
      gap: { $value: { $axis: 'density', regular: 16, compact: 8 } },
      fixed: 2,
    },
  };

  it('with an axis there is one file per entry, named after the library and the entry', () => {
    const { files } = run(tokens, { axis: 'theme' });
    expect(files.map((f) => [f.name, f.axis, f.entry])).toEqual([
      ['lib.light.tokens.json', 'theme', 'light'],
      ['lib.dark.tokens.json', 'theme', 'dark'],
    ]);
    const hex = (file: ExportedFile): unknown =>
      ((file.document.surface as Json).$value as Json).hex;
    expect(hex(files[0]!)).toBe('#ffffff');
    expect(hex(files[1]!)).toBe('#000000');
  });

  it('another axis is resolved at the selection, once in the report', () => {
    const first = run(tokens, { axis: 'theme' });
    expect(first.report.resolved).toEqual([
      { name: 'axis:density', reason: expect.stringContaining('"regular"') },
    ]);
    expect((first.files[0]!.document.gap as Json).$value).toBe(16);
    const compact = run(tokens, { axis: 'theme', selection: { density: 'compact' } });
    expect((compact.files[1]!.document.gap as Json).$value).toBe(8);
    expect(compact.report.resolved[0]!.reason).toContain('"compact"');
  });

  it('without an axis there is one file at the selection', () => {
    const { files, report } = run(tokens, { selection: { theme: 'dark' } });
    expect(files.map((f) => f.name)).toEqual(['lib.tokens.json']);
    expect(files[0]!.axis).toBeUndefined();
    expect(((files[0]!.document.surface as Json).$value as Json).hex).toBe('#000000');
    expect(names(report.resolved).sort()).toEqual(['axis:density', 'axis:theme']);
  });

  it('an unknown axis or entry is invalid-arguments with the declared ones', () => {
    const cases: ExportOptions[] = [
      { axis: 'size' },
      { selection: { size: 'big' } },
      { selection: { theme: 'sepia' } },
      { axis: 'theme', selection: { theme: 'dark' } },
    ];
    for (const options of cases) {
      const result = exportTokens('lib', tokens, options);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code).toBe('invalid-arguments');
        expect(result.message).toMatch(/theme|light, dark/);
      }
    }
  });

  it('a library with no tokens gives one empty document and says so', () => {
    for (const tokensOf of [undefined, { values: {} } as SpecTokens]) {
      const { files, report } = run(tokensOf);
      expect(files).toEqual([{ name: 'lib.tokens.json', document: {} }]);
      expect(report.exported).toBe(0);
      expect(report.notes[0]).toContain('no tokens');
    }
    expect(exportTokens('lib', undefined, { axis: 'theme' }).ok).toBe(false);
  });
});

describe('the review of the phase', () => {
  it('an alias whose target is left out is written as its value, and reported', () => {
    const { files, report } = run({
      values: {
        bad: 'hsl(abc)',
        ref: { $token: 'bad' },
        ok: '#ffffff',
        fine: { $token: 'ok' },
      },
    });
    const out = files[0]!.document;
    expect(out.bad).toBeUndefined();
    expect(out.fine).toEqual({ $type: 'color', $value: '{ok}' });
    expect(JSON.stringify(out)).not.toContain('{bad}');
    expect(names(report.leftOut)).toContain('bad');
    expect(names(report.leftOut)).toContain('ref');
  });

  it('a channel or an alpha outside 0 to 1 is clamped, like the hex', () => {
    const out = doc({ values: { big: 'rgb(300, 0, 0)', neg: 'rgba(0, 0, 0, -1)' } });
    expect((out.big as Json).$value).toMatchObject({
      components: [1, 0, 0],
      hex: '#ff0000',
    });
    expect(((out.neg as Json).$value as Json).alpha).toBe(0);
  });

  it('with an axis and no values there is one empty file per entry', () => {
    const result = exportTokens(
      'lib',
      { axes: { theme: ['light', 'dark'] }, values: {} },
      { axis: 'theme' },
    );
    expect(result.ok && result.files.map((f) => f.name)).toEqual([
      'lib.light.tokens.json',
      'lib.dark.tokens.json',
    ]);
  });
});
