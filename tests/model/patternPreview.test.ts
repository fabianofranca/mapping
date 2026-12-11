import { describe, expect, it } from 'vitest';
import { buildCatalog, type Catalog, type CatalogPattern } from '../../src/model/catalog';
import { approximateMeasurer } from '../../src/model';
import {
  patternPreview,
  type PatternPreview,
  type PatternPreviewArgs,
} from '../../src/model/patternPreview';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../support/screenLibraries';

// The drawing of a pattern (stage #3658, phase A2, decision 15): the preview project and the composed scene. One scene
// per tree (the main one and each state), in the first ready-made size the pattern applies in, in the given mode.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const catalog = buildCatalog(libraryFiles(UI), { proofs: false });
const patternOf = (id: string, from: Catalog = catalog): CatalogPattern =>
  from.patterns.find((p) => p.pattern.id === id) as CatalogPattern;

function preview(id: string, extra: Partial<PatternPreviewArgs> = {}): PatternPreview {
  return patternPreview({
    catalog,
    pattern: patternOf(id),
    measure: approximateMeasurer,
    ...extra,
  });
}

function okPreview(id: string, extra: Partial<PatternPreviewArgs> = {}) {
  const out = preview(id, extra);
  if (!out.ok) throw new Error(out.problem);
  return out;
}

describe('patternPreview: the preview size', () => {
  it('takes the first ready-made size whose classes the pattern applies in', () => {
    // `team-list` applies in compact and medium windows: the Phone (360 wide) is compact.
    expect(okPreview('team-list').size).toMatchObject({ width: 360, height: 800 });
  });

  it('gives the Desktop size to a pattern that applies only in an expanded window', () => {
    expect(okPreview('team-list-wide').size).toMatchObject({ width: 1280, height: 800 });
  });

  it('takes the first ready-made size when the pattern has no appliesIn', () => {
    const base = patternOf('team-list');
    const pattern = { ...base.pattern, appliesIn: undefined };
    const out = patternPreview({
      catalog,
      pattern: { ...base, pattern },
      measure: approximateMeasurer,
    });
    if (!out.ok) throw new Error(out.problem);
    expect(out.size).toMatchObject({ width: 360, height: 800 });
  });

  it('falls back to 360 x 800 when the library has no ready-made sizes', () => {
    const spec = catalog.spec;
    if (spec === null) throw new Error('no spec');
    const bare: Catalog = { ...catalog, spec: { ...spec, containers: undefined } };
    const out = patternPreview({
      catalog: bare,
      pattern: patternOf('team-list', bare),
      measure: approximateMeasurer,
    });
    if (!out.ok) throw new Error(out.problem);
    expect(out.size).toMatchObject({ width: 360, height: 800 });
  });
});

describe('patternPreview: the scenes', () => {
  it('draws the main tree as one frame of the preview size', () => {
    const out = okPreview('team-list');
    const main = out.trees[0]!;
    expect(main.stateId).toBeNull();
    expect(main.problem).toBeNull();
    const scene = main.scene!;
    expect(scene.type).toBe('frame');
    expect(scene.width).toBe(360);
    expect(scene.height).toBe(800);
    expect(scene.children.length).toBeGreaterThan(3);
  });

  it('gives each state its own scene, in the order of the file, after the main tree', () => {
    const file = patternOf('team-list').file!;
    const out = okPreview('team-list');
    expect(out.trees.map((tree) => tree.stateId)).toEqual([
      null,
      ...file.states.map((s) => s.id),
    ]);
    expect(out.trees.slice(1).map((tree) => tree.name)).toEqual(
      file.states.map((s) => s.name ?? s.id),
    );
    for (const tree of out.trees) {
      expect(tree.scene?.width).toBe(360);
      expect(tree.scene?.children.length).toBeGreaterThan(0);
    }
    expect(out.trees[1]!.scene).not.toBe(out.trees[0]!.scene);
  });

  it('gives a pattern with no states one scene', () => {
    expect(okPreview('team-list-wide').trees).toHaveLength(1);
  });

  it('keeps one child per drawn marking, each at its laid-out rect', () => {
    const out = okPreview('team-list');
    const scene = out.trees[0]!.scene!;
    for (const child of scene.children) {
      const [, , , , x, y] = child.transform;
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
    // The first child is the pattern's root: it covers the container from its corner.
    const first = scene.children[0]!;
    expect(first.transform[4]).toBe(0);
    expect(first.transform[5]).toBe(0);
    const xs = new Set(scene.children.map((c) => `${c.transform[4]},${c.transform[5]}`));
    expect(xs.size).toBeGreaterThan(1);
  });

  it('is the same for the same inputs, apart from the ids the batch rules draw', () => {
    const unid = (out: PatternPreview) =>
      JSON.stringify(out).replace(/"id":"[^"]*"/g, '"id":""');
    expect(unid(preview('team-list'))).toBe(unid(preview('team-list')));
  });

  it('draws in the mode given: the scenes resolve its tokens', () => {
    const light = okPreview('team-list', { mode: { theme: 'light' } });
    const dark = okPreview('team-list', { mode: { theme: 'dark' } });
    expect(JSON.stringify(dark.trees[0]!.scene)).not.toBe(
      JSON.stringify(light.trees[0]!.scene),
    );
    expect(JSON.stringify(light.trees[0]!.scene)).toContain('#FFFFFF');
    expect(JSON.stringify(dark.trees[0]!.scene)).toContain('#121212');
  });
});

describe('patternPreview: problems', () => {
  it('gives a problem, not a scene, for a tree that does not create', () => {
    const base = patternOf('team-list');
    const file = base.file!;
    const broken: CatalogPattern = {
      ...base,
      file: {
        ...file,
        states: [
          { ...file.states[0]!, tree: { type: 'ui/not-a-type' } as never },
          ...file.states.slice(1),
        ],
      },
    };
    const out = patternPreview({
      catalog,
      pattern: broken,
      measure: approximateMeasurer,
    });
    if (!out.ok) throw new Error(out.problem);
    expect(out.trees[0]!.problem).toBeNull();
    expect(out.trees[0]!.scene).not.toBeNull();
    expect(out.trees[1]!.scene).toBeNull();
    expect(out.trees[1]!.problem).toEqual(expect.any(String));
    expect(out.trees[2]!.scene).not.toBeNull();
  });

  it('gives the pattern problem when its file did not load', () => {
    const base = patternOf('team-list');
    const out = patternPreview({
      catalog,
      pattern: { ...base, file: null },
      measure: approximateMeasurer,
    });
    expect(out.ok).toBe(false);
  });

  it('gives a problem for a catalog with no specialization', () => {
    const out = patternPreview({
      catalog: { ...catalog, spec: null },
      pattern: patternOf('team-list'),
      measure: approximateMeasurer,
    });
    expect(out.ok).toBe(false);
  });
});
