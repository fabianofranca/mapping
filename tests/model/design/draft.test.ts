import { describe, expect, it } from 'vitest';
import {
  draftDesign,
  parseSpec,
  resolveDesign,
  type DesignComponents,
} from '../../../src/model';
import {
  componentsOf,
  enumField,
  frame,
  specJson,
  specOf,
  token,
  tokensOf,
  type LibraryInput,
} from './designSupport';

// `draftDesign` (stage #3585, decision 17): a `design` section for the library's author to confirm.

const SPACE = tokensOf({
  'space-4': token(4, 'space'),
  'space-8': token(8, 'space'),
  'space-16': token(16, 'space'),
});

const BUTTON = {
  id: 'press',
  role: 'button',
  fields: [enumField('variant', ['primary', 'secondary'])],
};

/** Pastes the draft into the file, parses it and resolves it again. */
function pasted(input: LibraryInput, components: DesignComponents) {
  const draft = draftDesign(specOf(input), components);
  const json = specJson({ ...input, design: draft.design ?? undefined });
  const parsed = parseSpec(json);
  if (!parsed.ok)
    throw new Error(`the draft does not parse:\n${parsed.errors.join('\n')}`);
  return { draft, resolved: resolveDesign(parsed.spec, components) };
}

describe('draftDesign: what it gives', () => {
  it('gives null, the sources and every value as missing for a library with nothing to draft', () => {
    expect(draftDesign(specOf(), componentsOf({}))).toEqual({
      design: null,
      sources: {
        'spacing.scale': 'default',
        'spacing.screenMargin': 'default',
        'typography.roles': 'unknown',
        'actions.primary': 'unknown',
      },
      missing: [
        'spacing.scale',
        'spacing.screenMargin',
        'typography.roles',
        'actions.primary',
      ],
    });
  });

  it('writes a token scale as the group when the tokens are exactly one group', () => {
    const draft = draftDesign(specOf({ tokens: SPACE }), componentsOf({}));
    expect(draft.design).toEqual({ spacing: { scale: { $tokens: 'space' } } });
    expect(draft.sources['spacing.scale']).toBe('tokens');
    expect(draft.missing).not.toContain('spacing.scale');
  });

  it('writes a token scale as a list of tokens when they are not exactly one group', () => {
    const tokens = tokensOf({
      'space-4': token(4, 'space'),
      'space-8': token(8, 'space'),
      'space-16': token(16, 'other'),
      'space-24': token(24, 'space'),
    });
    // `space-16` reads as spacing by name but is in another group: the steps are not one group.
    const draft = draftDesign(specOf({ tokens }), componentsOf({}));
    expect(draft.design?.spacing?.scale).toEqual([
      { $token: 'space-4' },
      { $token: 'space-8' },
      { $token: 'space-16' },
      { $token: 'space-24' },
    ]);
  });

  it('writes a token scale of tokens with no group as a list', () => {
    const draft = draftDesign(
      specOf({ tokens: tokensOf({ 'gap-s': 4, 'gap-m': 8 }) }),
      componentsOf({}),
    );
    expect(draft.design?.spacing?.scale).toEqual([
      { $token: 'gap-s' },
      { $token: 'gap-m' },
    ]);
  });

  it('writes a component scale as a list of numbers', () => {
    const components = componentsOf({
      a: { template: frame({ type: 'column', gap: 8, padding: 16 }) },
      b: { template: frame({ type: 'row', gap: 8, padding: [12, 16], lineGap: 12 }) },
      c: { template: frame({ type: 'row', gap: 4, padding: 4 }) },
    });
    const draft = draftDesign(specOf(), components);
    expect(draft.sources['spacing.scale']).toBe('components');
    expect(draft.design?.spacing?.scale).toEqual([4, 8, 12, 16]);
  });

  it('writes the type roles as the group, or as a list of token names', () => {
    const grouped = draftDesign(
      specOf({
        tokens: tokensOf({ 'type-a': token(20, 'type'), 'type-b': token(16, 'type') }),
      }),
      componentsOf({}),
    );
    expect(grouped.design?.typography).toEqual({ roles: { $tokens: 'type' } });

    const listed = draftDesign(
      specOf({ tokens: tokensOf({ title: { size: 20 }, 'body-size': 16 }) }),
      componentsOf({}),
    );
    expect(listed.design?.typography).toEqual({ roles: ['title', 'body-size'] });
  });

  it('writes the screen margin from the components as a number', () => {
    const components = componentsOf({
      screen: {
        sizing: { width: 'fill', height: 'fill' },
        template: frame(
          { type: 'column', padding: [8, 20] },
          { type: 'slot', id: 'content', name: 'content' },
        ),
      },
    });
    const draft = draftDesign(specOf(), components);
    expect(draft.sources['spacing.screenMargin']).toBe('components');
    expect(draft.design?.spacing?.screenMargin).toBe(20);
  });

  it('writes the primary actions from the types', () => {
    const draft = draftDesign(specOf({ types: [BUTTON] }), componentsOf({}));
    expect(draft.sources['actions.primary']).toBe('types');
    expect(draft.design?.actions).toEqual({
      primary: [{ type: 'press', where: { variant: ['primary'] } }],
    });
  });

  it('leaves out a default or unknown value and lists it in missing', () => {
    const draft = draftDesign(specOf({ types: [BUTTON] }), componentsOf({}));
    expect(draft.design?.spacing).toBeUndefined();
    expect(draft.design?.typography).toBeUndefined();
    expect(draft.missing).toEqual([
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
    ]);
  });

  it('lists the roles as missing when only the component sizes are known', () => {
    const components = componentsOf({
      a: {
        template: frame(
          { type: 'column' },
          { type: 'text', name: 't', font: { size: 14 } },
        ),
      },
    });
    const draft = draftDesign(specOf(), components);
    expect(draft.sources['typography.roles']).toBe('components');
    expect(draft.design).toBeNull();
    expect(draft.missing).toContain('typography.roles');
  });

  it('keeps the declared keys as they are, rules included', () => {
    const design = {
      spacing: { scale: [4, 8] },
      rules: [
        { id: 'lib.cards', topic: 'spacing', text: 'Cards are 8 apart.' },
        { overrides: 'typography.max-sizes', params: { max: 5 }, reason: 'Why.' },
      ],
    };
    const draft = draftDesign(specOf({ types: [BUTTON], design }), componentsOf({}));
    expect(draft.design).toEqual({
      ...design,
      actions: { primary: [{ type: 'press', where: { variant: ['primary'] } }] },
    });
    expect(draft.sources['spacing.scale']).toBe('declared');
    expect(draft.missing).not.toContain('spacing.scale');
  });

  it('gives the declared design when nothing else can be drafted', () => {
    const design = { spacing: { screenMargin: 16 } };
    const draft = draftDesign(specOf({ design }), componentsOf({}));
    expect(draft.design).toEqual(design);
  });

  it('does not change the specialization', () => {
    const spec = specOf({ tokens: SPACE, types: [BUTTON] });
    const before = JSON.stringify(spec);
    draftDesign(spec, componentsOf({}));
    expect(JSON.stringify(spec)).toBe(before);
  });
});

describe('draftDesign: a declared value that does not resolve', () => {
  it('keeps what the author wrote and lists the value as missing', () => {
    const spec = specOf({
      tokens: tokensOf({
        'type-body': token(16, 'type'),
        'body-weight': token(400, 'weights'),
      }),
      design: { typography: { roles: { $tokens: 'weights' } } },
    });
    const draft = draftDesign(spec);
    expect(draft.design?.typography?.roles).toEqual({ $tokens: 'weights' });
    expect(draft.missing).toContain('typography.roles');
  });
});

describe('draftDesign: pasted into the file', () => {
  it('parses with no error and resolves as declared, with the same values', () => {
    const input: LibraryInput = {
      tokens: tokensOf({
        'space-4': token(4, 'space'),
        'space-8': token(8, 'space'),
        'space-16': token(16, 'space'),
        'type-title': token(20, 'type'),
        'type-body': token(16, 'type'),
      }),
      types: [BUTTON],
    };
    const before = resolveDesign(specOf(input), componentsOf({}));
    const { draft, resolved } = pasted(input, componentsOf({}));
    expect(draft.design).not.toBeNull();
    expect(resolved.spacing.scale).toEqual({
      ...before.spacing.scale,
      source: 'declared',
    });
    expect(resolved.typography).toEqual({ ...before.typography, source: 'declared' });
    expect(resolved.actions).toEqual({ ...before.actions, source: 'declared' });
    // The values the draft left out are inferred again, not declared.
    expect(resolved.spacing.screenMargin.source).toBe('default');
  });

  it('round-trips a list of tokens and a list of role names', () => {
    const input: LibraryInput = {
      tokens: tokensOf({
        'gap-s': 4,
        'gap-m': 8,
        title: { size: 20, weight: 700 },
        'body-size': 16,
      }),
    };
    const before = resolveDesign(specOf(input), componentsOf({}));
    const { resolved } = pasted(input, componentsOf({}));
    expect(resolved.spacing.scale).toEqual({
      ...before.spacing.scale,
      source: 'declared',
    });
    expect(resolved.typography).toEqual({ ...before.typography, source: 'declared' });
  });

  it('round-trips a scale and a screen margin from the components', () => {
    const components = componentsOf({
      screen: {
        sizing: { width: 'fill', height: 'fill' },
        template: frame(
          { type: 'column', gap: 8, padding: [16, 24] },
          { type: 'slot', id: 'content', name: 'content' },
        ),
      },
      a: { template: frame({ type: 'row', gap: 8, padding: 16 }) },
      b: { template: frame({ type: 'row', gap: 16, padding: 24 }) },
    });
    const before = resolveDesign(specOf(), components);
    const { draft, resolved } = pasted({}, components);
    expect(draft.sources['spacing.scale']).toBe('components');
    expect(resolved.spacing.scale).toEqual({
      ...before.spacing.scale,
      source: 'declared',
    });
    expect(resolved.spacing.screenMargin).toEqual({
      ...before.spacing.screenMargin,
      source: 'declared',
    });
  });

  it('parses a draft that only keeps the declared design', () => {
    const input: LibraryInput = { design: { spacing: { scale: [4, 8] } } };
    const { resolved } = pasted(input, componentsOf({}));
    expect(resolved.spacing.scale.source).toBe('declared');
  });
});
