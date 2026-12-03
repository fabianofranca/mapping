import { describe, expect, it } from 'vitest';
import { resolveDesign } from '../../../src/model';
import { componentsOf, frame, specOf, text, token, tokensOf } from './designSupport';

// `typography.roles` of `resolveDesign` (stage #3585, decision 16): one test per step.

const rolesOf = (spec = specOf(), components = componentsOf({})) =>
  resolveDesign(spec, components).typography;

describe('typography.roles: declared', () => {
  const tokens = tokensOf({
    'type-title': token(20, 'type'),
    'type-body': token(16, 'type'),
    'type-note': token({ size: 12, lineHeight: 1.4, weight: 500 }, 'type'),
  });

  it('takes a token group', () => {
    const spec = specOf({
      tokens,
      design: { typography: { roles: { $tokens: 'type' } } },
    });
    expect(rolesOf(spec)).toEqual({
      source: 'declared',
      roles: [
        { name: 'type-title', size: 20, token: 'type-title' },
        { name: 'type-body', size: 16, token: 'type-body' },
        { name: 'type-note', size: 12, lineHeight: 1.4, weight: 500, token: 'type-note' },
      ],
      sizes: [12, 16, 20],
    });
  });

  it('takes a list of token names, a composite and a number token', () => {
    const spec = specOf({
      tokens,
      design: { typography: { roles: ['type-note', 'type-body'] } },
    });
    const result = rolesOf(spec);
    expect(result.source).toBe('declared');
    expect(result.roles.map((r) => r.name)).toEqual(['type-note', 'type-body']);
    expect(result.sizes).toEqual([12, 16]);
  });

  it('wins over tokens that read as type', () => {
    const spec = specOf({ tokens, design: { typography: { roles: ['type-body'] } } });
    expect(rolesOf(spec).roles).toHaveLength(1);
  });
});

describe('typography.roles: declared group with companion numbers', () => {
  it('does not turn a weight or a line height of the group into a role', () => {
    const spec = specOf({
      tokens: tokensOf({
        'body-size': token(14, 'type'),
        'body-line-height': token(1.5, 'type'),
        'body-weight': token(400, 'type'),
      }),
      design: { typography: { roles: { $tokens: 'type' } } },
    });
    const result = rolesOf(spec);
    expect(result.source).toBe('declared');
    expect(result.roles.map((r) => r.name)).toEqual(['body']);
    expect(result.sizes).toEqual([14]);
  });
});

describe('typography.roles: composites that do not read as type', () => {
  it('leaves out a composite token with a size that is not a type token', () => {
    const spec = specOf({
      tokens: tokensOf({
        'icon-glyph': token({ size: 24 }, 'icon'),
        'type-body': token({ size: 16 }, 'type'),
      }),
    });
    expect(rolesOf(spec).roles.map((r) => r.name)).toEqual(['type-body']);
  });
});

describe('typography.roles: tokens', () => {
  it('takes a composite token with a number size, with its line height and weight', () => {
    const spec = specOf({
      tokens: tokensOf({
        headline: { size: 24, lineHeight: 1.25, weight: 700 },
        caption: { size: 11 },
        shadow: { blur: 4 },
        mixed: { size: '2rem' },
      }),
    });
    expect(rolesOf(spec)).toEqual({
      source: 'tokens',
      roles: [
        { name: 'headline', size: 24, lineHeight: 1.25, weight: 700, token: 'headline' },
        { name: 'caption', size: 11, token: 'caption' },
      ],
      sizes: [11, 24],
    });
  });

  it('takes number tokens named <role>-size, filling in line height and weight', () => {
    const spec = specOf({
      tokens: tokensOf({
        'body-large-size': 18,
        'body-large-line-height': 26,
        'body-large-weight': 400,
        'label-size': 13,
        'icon-size': 24,
      }),
    });
    const result = rolesOf(spec);
    expect(result.source).toBe('tokens');
    expect(result.roles).toEqual([
      {
        name: 'body-large',
        size: 18,
        lineHeight: 26,
        weight: 400,
        token: 'body-large-size',
      },
      { name: 'label', size: 13, token: 'label-size' },
    ]);
    expect(result.sizes).toEqual([13, 18]);
  });

  it('takes the number tokens of a group that reads as type, with the name as the role', () => {
    const spec = specOf({
      tokens: tokensOf({
        'type-title': token(20, 'type'),
        'type-body': token(16, 'type'),
        'type-body-weight': token(400, 'type'),
        'type-body-line-height': token(24, 'type'),
        'type-tracking': token(0.2, 'type'),
        'type-leading': token(1.4, 'type'),
        'type-letter-spacing': token(1, 'type'),
        'type-family': token(99, 'type'),
        'space-8': token(8, 'space'),
      }),
    });
    expect(rolesOf(spec)).toEqual({
      source: 'tokens',
      roles: [
        { name: 'type-title', size: 20, token: 'type-title' },
        {
          name: 'type-body',
          size: 16,
          lineHeight: 24,
          weight: 400,
          token: 'type-body',
        },
      ],
      sizes: [16, 20],
    });
  });

  it('leaves out the deprecated and removed tokens', () => {
    const spec = specOf({
      tokens: tokensOf({
        'type-old': token(30, 'type', 'deprecated'),
        'type-gone': token(31, 'type', 'removed'),
        'type-body': token(16, 'type'),
      }),
    });
    expect(rolesOf(spec).roles.map((r) => r.name)).toEqual(['type-body']);
  });

  it('keeps the first of two tokens that give the same role name', () => {
    const spec = specOf({
      tokens: tokensOf({ title: { size: 20 }, 'title-size': 22 }),
    });
    expect(rolesOf(spec).roles).toEqual([{ name: 'title', size: 20, token: 'title' }]);
  });
});

describe('typography.roles: components', () => {
  it('gives the distinct font sizes of the text nodes, as sizes only', () => {
    const components = componentsOf({
      a: { template: frame({ type: 'column' }, text(16), text(12), text(16)) },
      b: {
        template: frame({ type: 'row' }, text(20), text({ $field: 'size' }), text(12)),
      },
    });
    expect(rolesOf(specOf(), components)).toEqual({
      source: 'components',
      roles: [],
      sizes: [12, 16, 20],
    });
  });

  it('ignores a font size that is not a text node', () => {
    const components = componentsOf({
      a: {
        template: frame(
          { type: 'column' },
          { type: 'rect', name: 'r', font: { size: 99 } },
        ),
      },
    });
    expect(rolesOf(specOf(), components).source).toBe('unknown');
  });

  it('comes after the tokens step', () => {
    const spec = specOf({ tokens: tokensOf({ 'type-body': token(16, 'type') }) });
    const components = componentsOf({
      a: { template: frame({ type: 'row' }, text(13)) },
    });
    expect(rolesOf(spec, components).source).toBe('tokens');
  });
});

describe('typography.roles: unknown', () => {
  it('is empty when nothing gives a role or a size', () => {
    expect(rolesOf()).toEqual({ source: 'unknown', roles: [], sizes: [] });
  });

  it('does not throw without tokens, components or types', () => {
    expect(() => resolveDesign(specOf({ types: [] }))).not.toThrow();
  });
});
