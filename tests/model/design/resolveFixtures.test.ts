import { describe, expect, it } from 'vitest';
import {
  DESIGN_SOURCES,
  draftDesign,
  parseSpec,
  resolveDesign,
  screenMarginOf,
  type DesignComponents,
  type Spec,
} from '../../../src/model';
import {
  SCREEN_LIBRARIES,
  loadScreenLibrary,
  readSpecJson,
  type ScreenLibrary,
} from '../../support/screenLibraries';

// The inference on the two shared libraries of #3584 (stage #3585, decision 22): `ui` is rich and declares
// everything, `blocks` is bare and uses another vocabulary. Every value and source of three cases is pinned.

const SOURCES = ['declared', 'tokens', 'components', 'types', 'default', 'unknown'];

function load(lib: ScreenLibrary): { spec: Spec; components: DesignComponents } {
  const { spec, catalog } = loadScreenLibrary(lib);
  const loaded = catalog.get(lib.id);
  if (loaded === undefined) throw new Error(`no components for ${lib.id}`);
  return { spec, components: loaded.byType };
}

/** The library with `design` removed in memory (the file on disk is untouched). */
function withoutDesign(lib: ScreenLibrary): Spec {
  const json = { ...readSpecJson(lib) };
  delete json.design;
  const parsed = parseSpec(json);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const steps = (...pairs: [number, string?][]) =>
  pairs.map(([value, token]) => (token === undefined ? { value } : { value, token }));

describe('the six words', () => {
  it('are the sources the format knows', () => {
    expect([...DESIGN_SOURCES]).toEqual(SOURCES);
  });
});

describe.each(SCREEN_LIBRARIES)('resolveDesign and draftDesign on $id', (lib) => {
  const { spec, components } = load(lib);

  it('resolveDesign does not throw and every source is one of the six words', () => {
    const resolved = resolveDesign(spec, components);
    expect(SOURCES).toContain(resolved.spacing.scale.source);
    expect(SOURCES).toContain(resolved.spacing.screenMargin.source);
    expect(SOURCES).toContain(resolved.typography.source);
    expect(SOURCES).toContain(resolved.actions.source);
  });

  it('draftDesign does not throw and every source is one of the six words', () => {
    const draft = draftDesign(spec, components);
    expect(Object.keys(draft.sources)).toEqual([
      'spacing.scale',
      'spacing.screenMargin',
      'typography.roles',
      'actions.primary',
    ]);
    for (const source of Object.values(draft.sources)) expect(SOURCES).toContain(source);
  });

  it('resolveDesign does not throw with no components', () => {
    expect(() => resolveDesign(spec)).not.toThrow();
  });

  it('resolveDesign does not throw with the design removed', () => {
    const plain = withoutDesign(lib);
    expect(() => resolveDesign(plain, components)).not.toThrow();
    expect(() => draftDesign(plain, components)).not.toThrow();
  });
});

describe('ui as written', () => {
  const { spec, components } = load(SCREEN_LIBRARIES[0] as ScreenLibrary);
  const resolved = resolveDesign(spec, components);

  it('declares all four values', () => {
    expect(resolved.spacing.scale.source).toBe('declared');
    expect(resolved.spacing.screenMargin.source).toBe('declared');
    expect(resolved.typography.source).toBe('declared');
    expect(resolved.actions.source).toBe('declared');
  });

  it('has the scale of the space group, with the token names', () => {
    expect(resolved.spacing.scale.steps).toEqual(
      steps(
        [4, 'space-4'],
        [8, 'space-8'],
        [12, 'space-12'],
        [16, 'space-16'],
        [24, 'space-24'],
        [32, 'space-32'],
      ),
    );
  });

  it('has the screen margin by window', () => {
    expect(resolved.spacing.screenMargin).toEqual({
      source: 'declared',
      by: 'window',
      values: {
        compact: { value: 16, token: 'space-16' },
        medium: { value: 16, token: 'space-16' },
        expanded: { value: 24, token: 'space-24' },
      },
    });
    const at = (width: number, window: string) =>
      screenMarginOf(resolved, { width, classes: { window } });
    expect(at(360, 'compact')).toEqual({
      value: 16,
      token: 'space-16',
      source: 'declared',
    });
    expect(at(1280, 'expanded')).toEqual({
      value: 24,
      token: 'space-24',
      source: 'declared',
    });
  });

  it('has the type roles of the type group', () => {
    expect(resolved.typography.roles.map((r) => [r.name, r.size, r.token])).toEqual([
      ['type-display', 28, 'type-display'],
      ['type-title', 20, 'type-title'],
      ['type-body', 16, 'type-body'],
      ['type-label', 14, 'type-label'],
      ['type-caption', 12, 'type-caption'],
    ]);
    expect(resolved.typography.sizes).toEqual([12, 14, 16, 20, 28]);
  });

  it('has the primary actions it declares', () => {
    expect(resolved.actions.primary).toEqual([
      { type: 'button', where: { variant: ['primary'] } },
      { type: 'floating-action' },
    ]);
  });
});

describe('ui with the design removed in memory', () => {
  const lib = SCREEN_LIBRARIES[0] as ScreenLibrary;
  const { components } = load(lib);
  const spec = withoutDesign(lib);
  const resolved = resolveDesign(spec, components);

  it('takes the scale from the tokens', () => {
    expect(resolved.spacing.scale.source).toBe('tokens');
    expect(resolved.spacing.scale.steps).toEqual(
      steps(
        [4, 'space-4'],
        [8, 'space-8'],
        [12, 'space-12'],
        [16, 'space-16'],
        [24, 'space-24'],
        [32, 'space-32'],
      ),
    );
  });

  it('takes the type roles from the tokens', () => {
    expect(resolved.typography.source).toBe('tokens');
    expect(resolved.typography.roles.map((r) => [r.name, r.size])).toEqual([
      ['type-display', 28],
      ['type-title', 20],
      ['type-body', 16],
      ['type-label', 14],
      ['type-caption', 12],
    ]);
  });

  it('takes the primary actions from the types: what its design section declares', () => {
    expect(resolved.actions).toEqual({
      source: 'types',
      primary: [
        { type: 'button', where: { variant: ['primary'] } },
        { type: 'floating-action' },
      ],
    });
  });

  it('falls to the default margin: the screen pads its content slot, not its root', () => {
    expect(resolved.spacing.screenMargin).toEqual({ source: 'default' });
    expect(screenMarginOf(resolved, { width: 360, classes: {} }).value).toBe(16);
  });

  it('drafts the groups, the actions and lists the margin as missing', () => {
    const draft = draftDesign(spec, components);
    expect(draft.design).toEqual({
      spacing: { scale: { $tokens: 'space' } },
      typography: { roles: { $tokens: 'type' } },
      actions: {
        primary: [
          { type: 'button', where: { variant: ['primary'] } },
          { type: 'floating-action' },
        ],
      },
    });
    expect(draft.missing).toEqual(['spacing.screenMargin']);
  });
});

describe('blocks', () => {
  const lib = SCREEN_LIBRARIES[1] as ScreenLibrary;
  const { spec, components } = load(lib);
  const resolved = resolveDesign(spec, components);

  it('has no source declared or tokens', () => {
    const sources = [
      resolved.spacing.scale.source,
      resolved.spacing.screenMargin.source,
      resolved.typography.source,
      resolved.actions.source,
    ];
    expect(sources).not.toContain('declared');
    expect(sources).not.toContain('tokens');
  });

  it('takes the scale from the values its components repeat', () => {
    expect(resolved.spacing.scale).toEqual({
      source: 'components',
      steps: steps([2], [6], [8]),
    });
  });

  it('knows its text sizes but no roles', () => {
    expect(resolved.typography).toEqual({
      source: 'components',
      roles: [],
      sizes: [10, 12, 15],
    });
  });

  it('takes the primary action from the types: action where tone is solid', () => {
    expect(resolved.actions).toEqual({
      source: 'types',
      primary: [{ type: 'action', where: { tone: ['solid'] } }],
    });
  });

  it('uses the default margin, by width', () => {
    expect(resolved.spacing.screenMargin).toEqual({ source: 'default' });
    expect(screenMarginOf(resolved, { width: 360, classes: {} })).toEqual({
      value: 16,
      source: 'default',
    });
    expect(screenMarginOf(resolved, { width: 1280, classes: {} }).value).toBe(24);
  });

  it('drafts the scale and the action, and lists the roles and the margin as missing', () => {
    const draft = draftDesign(spec, components);
    expect(draft.sources).toEqual({
      'spacing.scale': 'components',
      'spacing.screenMargin': 'default',
      'typography.roles': 'components',
      'actions.primary': 'types',
    });
    expect(draft.design).toEqual({
      spacing: { scale: [2, 6, 8] },
      actions: { primary: [{ type: 'action', where: { tone: ['solid'] } }] },
    });
    expect(draft.missing).toEqual(['spacing.screenMargin', 'typography.roles']);
  });

  it('accepts its own draft once the file is at the version of design', () => {
    const draft = draftDesign(spec, components);
    const json = { ...readSpecJson(lib), formatVersion: 29, design: draft.design };
    const parsed = parseSpec(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const again = resolveDesign(parsed.spec, components);
    expect(again.spacing.scale).toEqual({
      ...resolved.spacing.scale,
      source: 'declared',
    });
    expect(again.actions).toEqual({ ...resolved.actions, source: 'declared' });
  });
});
