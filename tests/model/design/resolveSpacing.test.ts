import { describe, expect, it } from 'vitest';
import { resolveDesign, screenMarginOf } from '../../../src/model';
import {
  FILL,
  componentsOf,
  frame,
  slot,
  specOf,
  token,
  tokensOf,
} from './designSupport';

// `spacing.scale` and `spacing.screenMargin` of `resolveDesign` (stage #3585, decision 16): one test
// per step of each value. The libraries are small and inline; their names are made up.

const SPACE_TOKENS = tokensOf({
  'space-4': token(4, 'space'),
  'space-8': token(8, 'space'),
  'space-16': token(16, 'space'),
  'space-24': token(24, 'space'),
});

const scaleOf = (spec = specOf(), components = componentsOf({})) =>
  resolveDesign(spec, components).spacing.scale;

describe('spacing.scale: declared', () => {
  it('takes a token group, with the token name on each step', () => {
    const spec = specOf({
      tokens: SPACE_TOKENS,
      design: { spacing: { scale: { $tokens: 'space' } } },
    });
    expect(scaleOf(spec)).toEqual({
      source: 'declared',
      steps: [
        { value: 4, token: 'space-4' },
        { value: 8, token: 'space-8' },
        { value: 16, token: 'space-16' },
        { value: 24, token: 'space-24' },
      ],
    });
  });

  it('takes a list of numbers and tokens, ascending and without repeats', () => {
    const spec = specOf({
      tokens: SPACE_TOKENS,
      design: {
        spacing: { scale: [24, { $token: 'space-8' }, 8, 2, { $token: 'space-16' }] },
      },
    });
    expect(scaleOf(spec)).toEqual({
      source: 'declared',
      steps: [
        { value: 2 },
        { value: 8, token: 'space-8' },
        { value: 16, token: 'space-16' },
        { value: 24 },
      ],
    });
  });

  it('wins over tokens that read as spacing', () => {
    const spec = specOf({
      tokens: SPACE_TOKENS,
      design: { spacing: { scale: [10, 20] } },
    });
    expect(scaleOf(spec).steps.map((s) => s.value)).toEqual([10, 20]);
  });
});

describe('spacing.scale: tokens', () => {
  it('takes the number tokens of a group that reads as spacing', () => {
    const spec = specOf({
      tokens: tokensOf({
        'inset-s': token(6, 'spacing'),
        'inset-m': token(12, 'spacing'),
        radius: token(3, 'corner'),
      }),
    });
    expect(scaleOf(spec)).toEqual({
      source: 'tokens',
      steps: [
        { value: 6, token: 'inset-s' },
        { value: 12, token: 'inset-m' },
      ],
    });
  });

  it('takes the number tokens whose name reads as spacing, with no group', () => {
    const spec = specOf({
      tokens: tokensOf({
        'gap-small': 5,
        'gap-large': 20,
        'corner-small': 3,
      }),
    });
    expect(scaleOf(spec).source).toBe('tokens');
    expect(scaleOf(spec).steps).toEqual([
      { value: 5, token: 'gap-small' },
      { value: 20, token: 'gap-large' },
    ]);
  });

  it('leaves out the deprecated and removed tokens', () => {
    const spec = specOf({
      tokens: tokensOf({
        'space-1': token(1, 'space', 'deprecated'),
        'space-2': token(2, 'space', 'removed'),
        'space-8': token(8, 'space'),
        'space-16': token(16, 'space'),
      }),
    });
    expect(scaleOf(spec).steps.map((s) => s.value)).toEqual([8, 16]);
  });

  it('keeps the first token of a repeated value', () => {
    const spec = specOf({
      tokens: tokensOf({
        'space-a': token(8, 'space'),
        'space-b': token(8, 'space'),
        'space-c': token(12, 'space'),
      }),
    });
    expect(scaleOf(spec).steps).toEqual([
      { value: 8, token: 'space-a' },
      { value: 12, token: 'space-c' },
    ]);
  });

  it('is not taken when the tokens give fewer than two distinct values', () => {
    const spec = specOf({
      tokens: tokensOf({ 'space-a': token(8, 'space'), 'space-b': token(8, 'space') }),
    });
    expect(scaleOf(spec).source).toBe('default');
  });

  it('ignores number tokens that read as something else, and non-number tokens', () => {
    const spec = specOf({
      tokens: tokensOf({
        'color-ink': '#112233',
        'size-title': token(20, 'type'),
        'space-8': token(8, 'space'),
      }),
    });
    expect(scaleOf(spec).source).toBe('default');
  });
});

/** A component that spends each listed value in a layout. */
const withLayout = (layout: unknown) => ({ template: frame(layout) });

describe('spacing.scale: tokens that are typographic', () => {
  it('leaves letter spacing and line spacing out of the scale', () => {
    const spec = specOf({
      tokens: tokensOf({
        'space-1': token(4, 'space'),
        'space-2': token(8, 'space'),
        'letter-spacing': token(0.5),
        'line-spacing': token(2),
      }),
    });
    const scale = resolveDesign(spec, componentsOf({})).spacing.scale;
    expect(scale.source).toBe('tokens');
    expect(scale.steps.map((s) => s.value)).toEqual([4, 8]);
  });
});

describe('spacing.scale: components', () => {
  it('counts gap, lineGap and padding (a number, a pair, a list of four) of a layout', () => {
    const components = componentsOf({
      a: withLayout({ type: 'column', gap: 8, lineGap: 16, padding: 24 }),
      b: withLayout({ type: 'row', gap: 8, padding: [16, 24] }),
      c: withLayout({ type: 'row', padding: [4, 8, 12, 8] }),
    });
    expect(scaleOf(specOf(), components)).toEqual({
      source: 'components',
      steps: [{ value: 8 }, { value: 16 }, { value: 24 }],
    });
  });

  it('counts the gap of a repeat', () => {
    const components = componentsOf({
      a: {
        template: frame(
          { type: 'column', gap: 8 },
          {
            type: 'repeat',
            field: 'rows',
            gap: 16,
            template: frame({ type: 'row', gap: 12 }),
          },
        ),
      },
      b: {
        template: frame(
          { type: 'column', gap: 8, padding: 12 },
          { type: 'repeat', count: 3, gap: 16, template: frame({ type: 'row' }) },
        ),
      },
    });
    expect(scaleOf(specOf(), components).steps.map((s) => s.value)).toEqual([8, 12, 16]);
  });

  it('reads a $token of a number token, keeping the token name', () => {
    const spec = specOf({
      tokens: tokensOf({ 'edge-a': 8, 'edge-b': 16, 'edge-c': 24 }),
    });
    const components = componentsOf({
      a: withLayout({
        type: 'column',
        gap: { $token: 'edge-a' },
        padding: { $token: 'edge-b' },
      }),
      b: withLayout({
        type: 'row',
        gap: 8,
        padding: [{ $token: 'edge-b' }, { $token: 'edge-c' }],
      }),
      c: withLayout({ type: 'row', gap: { $token: 'edge-c' } }),
    });
    expect(scaleOf(spec, components)).toEqual({
      source: 'components',
      steps: [
        { value: 8, token: 'edge-a' },
        { value: 16, token: 'edge-b' },
        { value: 24, token: 'edge-c' },
      ],
    });
  });

  it('skips the stroke gap and every other expression', () => {
    const stroked = {
      type: 'rect',
      name: 'edge',
      stroke: { color: '#000', width: 1, dash: [2, 2], gap: { size: 8 } },
    };
    const components = componentsOf({
      a: {
        template: frame(
          { type: 'column', gap: { $field: 'gap' }, padding: { $switch: 'size' } },
          stroked,
        ),
      },
      b: {
        template: frame(
          { type: 'row', gap: { $token: 'missing' }, padding: -4 },
          stroked,
        ),
      },
    });
    expect(scaleOf(specOf(), components).source).toBe('default');
  });

  it('does not count a value that occurs once', () => {
    const components = componentsOf({
      a: withLayout({ type: 'column', gap: 8, padding: 16 }),
      b: withLayout({ type: 'column', gap: 8, padding: 16 }),
      c: withLayout({ type: 'column', gap: 8, padding: 16 }),
      d: withLayout({ type: 'column', gap: 12 }),
    });
    // 8 and 16 occur many times, 12 once: two counted values are not enough.
    expect(scaleOf(specOf(), components).source).toBe('default');
  });

  it('falls to the default with fewer than three counted values', () => {
    const components = componentsOf({
      a: withLayout({ type: 'column', gap: 8, padding: 16 }),
      b: withLayout({ type: 'column', gap: 8, padding: 16 }),
    });
    expect(scaleOf(specOf(), components).source).toBe('default');
  });

  it('comes after the tokens step: tokens that read as spacing win', () => {
    const spec = specOf({
      tokens: tokensOf({ 'space-8': token(8, 'space'), 'space-12': token(12, 'space') }),
    });
    const components = componentsOf({
      a: withLayout({ type: 'column', gap: 4, padding: 20 }),
      b: withLayout({ type: 'column', gap: 4, padding: 20, lineGap: 6 }),
      c: withLayout({ type: 'column', lineGap: 6, padding: 20, gap: 4 }),
    });
    expect(scaleOf(spec, components).source).toBe('tokens');
  });
});

describe('spacing.scale: default', () => {
  it('is the base 4 with its eight steps', () => {
    expect(scaleOf()).toEqual({
      source: 'default',
      base: 4,
      steps: [4, 8, 12, 16, 24, 32, 48, 64].map((value) => ({ value })),
    });
  });

  it('does not throw without design, tokens, components or types', () => {
    const spec = specOf({ types: [] });
    expect(() => resolveDesign(spec, componentsOf({}))).not.toThrow();
    expect(() => resolveDesign(spec)).not.toThrow();
  });
});

const marginOf = (spec = specOf(), components = componentsOf({})) =>
  resolveDesign(spec, components).spacing.screenMargin;

/** A component that fills both axes, has a slot, and pads its root. */
const screenWith = (padding: unknown, sizing: unknown = FILL, withSlot = true) => ({
  sizing,
  template: frame({ type: 'column', padding }, ...(withSlot ? [slot] : [])),
});

describe('spacing.screenMargin: declared', () => {
  it('takes a number', () => {
    const spec = specOf({ design: { spacing: { screenMargin: 20 } } });
    expect(marginOf(spec)).toEqual({ source: 'declared', value: { value: 20 } });
  });

  it('takes a number token, with its name', () => {
    const spec = specOf({
      tokens: SPACE_TOKENS,
      design: { spacing: { screenMargin: { $token: 'space-16' } } },
    });
    expect(marginOf(spec)).toEqual({
      source: 'declared',
      value: { value: 16, token: 'space-16' },
    });
  });

  it('takes a map by class, with a class left out', () => {
    const spec = specOf({
      tokens: SPACE_TOKENS,
      containerClasses: [
        {
          id: 'window',
          name: 'Window',
          by: 'width',
          classes: [
            { id: 'compact', name: 'Compact', below: 600 },
            { id: 'medium', name: 'Medium', below: 840 },
            { id: 'expanded', name: 'Expanded' },
          ],
        },
      ],
      design: {
        spacing: {
          screenMargin: {
            by: 'window',
            values: { compact: { $token: 'space-16' }, expanded: 24 },
          },
        },
      },
    });
    expect(marginOf(spec)).toEqual({
      source: 'declared',
      by: 'window',
      values: { compact: { value: 16, token: 'space-16' }, expanded: { value: 24 } },
    });
  });
});

describe('spacing.screenMargin: components', () => {
  const margin = (padding: unknown, sizing?: unknown, withSlot?: boolean) =>
    marginOf(specOf(), componentsOf({ screen: screenWith(padding, sizing, withSlot) }));

  it('reads a single padding value', () => {
    expect(margin(20)).toEqual({ source: 'components', value: { value: 20 } });
  });

  it('reads the second item of a pair (the horizontal one)', () => {
    expect(margin([8, 20])).toEqual({ source: 'components', value: { value: 20 } });
  });

  it('reads a list of four with equal sides', () => {
    expect(margin([8, 20, 8, 20])).toEqual({
      source: 'components',
      value: { value: 20 },
    });
  });

  it('skips a list of four with different sides', () => {
    expect(margin([8, 20, 8, 12]).source).toBe('default');
  });

  it('skips an expression', () => {
    expect(margin({ $field: 'margin' }).source).toBe('default');
    expect(margin([8, { $field: 'margin' }]).source).toBe('default');
  });

  it('reads a $token of a number token, keeping its name', () => {
    const spec = specOf({ tokens: SPACE_TOKENS });
    const components = componentsOf({ screen: screenWith({ $token: 'space-16' }) });
    expect(marginOf(spec, components)).toEqual({
      source: 'components',
      value: { value: 16, token: 'space-16' },
    });
  });

  it('needs a component that fills both axes and has a slot', () => {
    expect(margin(20, { width: 'fill', height: 'hug' }).source).toBe('default');
    expect(margin(20, { width: 'fill' }).source).toBe('default');
    expect(margin(20, null).source).toBe('default');
    expect(margin(20, FILL, false).source).toBe('default');
  });

  it('takes the most frequent value', () => {
    const components = componentsOf({
      a: screenWith(24),
      b: screenWith(16),
      c: screenWith(16),
    });
    expect(marginOf(specOf(), components)).toEqual({
      source: 'components',
      value: { value: 16 },
    });
  });

  it('takes the smallest value on a tie', () => {
    const components = componentsOf({ a: screenWith(24), b: screenWith(12) });
    expect(marginOf(specOf(), components)).toEqual({
      source: 'components',
      value: { value: 12 },
    });
  });
});

describe('spacing.screenMargin: default', () => {
  it('is the neutral default by width when nothing declares a margin', () => {
    expect(marginOf()).toEqual({ source: 'default' });
  });
});

describe('screenMarginOf', () => {
  const declaredByClass = () =>
    resolveDesign(
      specOf({
        containerClasses: [
          {
            id: 'window',
            name: 'Window',
            by: 'width',
            classes: [
              { id: 'compact', name: 'Compact', below: 600 },
              { id: 'medium', name: 'Medium', below: 840 },
              { id: 'expanded', name: 'Expanded' },
            ],
          },
        ],
        design: {
          spacing: {
            screenMargin: { by: 'window', values: { compact: 12, expanded: 32 } },
          },
        },
      }),
    );

  it('gives the declared value of the container class', () => {
    expect(
      screenMarginOf(declaredByClass(), { width: 360, classes: { window: 'compact' } }),
    ).toEqual({
      value: 12,
      source: 'declared',
    });
    expect(
      screenMarginOf(declaredByClass(), { width: 900, classes: { window: 'expanded' } })
        .value,
    ).toBe(32);
  });

  it('gives the default by width to a class the map leaves out', () => {
    expect(
      screenMarginOf(declaredByClass(), { width: 700, classes: { window: 'medium' } }),
    ).toEqual({
      value: 24,
      source: 'default',
    });
    expect(
      screenMarginOf(declaredByClass(), { width: 500, classes: { window: 'medium' } }),
    ).toEqual({
      value: 16,
      source: 'default',
    });
  });

  it('gives the default by width to a container with no class in the set', () => {
    expect(screenMarginOf(declaredByClass(), { width: 400, classes: {} }).value).toBe(16);
  });

  it('gives the single declared value to every container, with its token', () => {
    const resolved = resolveDesign(
      specOf({
        tokens: SPACE_TOKENS,
        design: { spacing: { screenMargin: { $token: 'space-8' } } },
      }),
    );
    expect(screenMarginOf(resolved, { width: 1200, classes: {} })).toEqual({
      value: 8,
      token: 'space-8',
      source: 'declared',
    });
  });

  it('gives 16 below 600 units and 24 from 600 up by default', () => {
    const resolved = resolveDesign(specOf());
    const at = (width: number) => screenMarginOf(resolved, { width, classes: {} });
    expect(at(599)).toEqual({ value: 16, source: 'default' });
    expect(at(600)).toEqual({ value: 24, source: 'default' });
    expect(at(1280).value).toBe(24);
    expect(at(0).value).toBe(16);
  });

  it('gives the inferred value with the source components', () => {
    const resolved = resolveDesign(
      specOf(),
      componentsOf({ screen: screenWith([8, 20]) }),
    );
    expect(screenMarginOf(resolved, { width: 360, classes: {} })).toEqual({
      value: 20,
      source: 'components',
    });
  });
});
