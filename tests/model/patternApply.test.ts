import { describe, expect, it } from 'vitest';
import { buildCatalog, type CatalogPattern } from '../../src/model/catalog';
import {
  createPatternScreen,
  type PatternScreenContext,
} from '../../src/model/patternApply';
import {
  applySpecialization,
  approximateMeasurer,
  layoutAfterOperation,
  type Project,
} from '../../src/model';
import type { IntentNode } from '../../src/model/intentTree';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  loadScreenLibrary,
  type ScreenLibrary,
} from '../support/screenLibraries';

// The screen from a pattern (stage #3658, phase A1, decision 14): `createPatternScreen` creates, in one pure call,
// the container (and one linked container per state) and the pattern's tree laid out as `create_tree` lays it out;
// a tree with a problem leaves the project as it was.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const SIZE = { width: 390, height: 844, background: '#FFFFFF' };

const catalogOf = buildCatalog(libraryFiles(UI), { proofs: false });
const patternOf = (id: string): CatalogPattern =>
  catalogOf.patterns.find((p) => p.pattern.id === id) as CatalogPattern;

const loaded = loadScreenLibrary(UI);

function context(): PatternScreenContext {
  let n = 0;
  return {
    catalog: loaded.catalog,
    measure: approximateMeasurer,
    newId: () => `P${++n}`,
  };
}

function create(id: string, extra: object = {}, base: Project = loaded.base) {
  return createPatternScreen(
    base,
    { pattern: patternOf(id), ...SIZE, states: false, ...extra },
    context(),
  );
}

const inContainer = (p: Project, containerId: string) =>
  p.markings.filter((m) => m.containerId === containerId);

describe('createPatternScreen: the main screen', () => {
  it('creates one container with the size, background and classes, named as the pattern', () => {
    const out = create('team-list', { classes: { window: 'compact' } });
    if (!out.ok) throw new Error(JSON.stringify(out.problems));
    expect(out.containerIds).toHaveLength(1);
    const container = out.project.containers.find((c) => c.id === out.containerIds[0]);
    expect(container).toMatchObject({
      id: 'P1',
      name: 'Team list',
      width: 390,
      height: 844,
      background: '#FFFFFF',
      classes: { window: 'compact' },
    });
    expect(out.project.containers).toHaveLength(loaded.base.containers.length + 1);
    expect(inContainer(out.project, 'P1').length).toBeGreaterThan(3);
  });

  it('puts the screen on the given page', () => {
    const page = loaded.base.pages[0]!.id;
    const out = create('team-list', { page });
    if (!out.ok) throw new Error('not ok');
    expect(out.project.containers.find((c) => c.id === 'P1')?.pageId).toBe(page);
  });

  it('keeps one undo-free pure call: the given project is not changed', () => {
    const before = JSON.stringify(loaded.base);
    create('team-list');
    expect(JSON.stringify(loaded.base)).toBe(before);
  });

  it('gives no variant group without states', () => {
    const out = create('team-list');
    if (!out.ok) throw new Error('not ok');
    expect(
      out.project.containers.find((c) => c.id === 'P1')?.variantGroup,
    ).toBeUndefined();
  });
});

describe('createPatternScreen: the states', () => {
  it('creates one more container per state, beside the previous, with the same size and one variant group', () => {
    const file = patternOf('team-list').file!;
    expect(file.states.length).toBeGreaterThan(0);
    const out = create('team-list', { states: true });
    if (!out.ok) throw new Error(JSON.stringify(out.problems));
    expect(out.containerIds).toHaveLength(1 + file.states.length);
    const made = out.containerIds.map((id) =>
      out.project.containers.find((c) => c.id === id)!,
    );
    const [main, ...states] = made;
    for (const [i, state] of states.entries()) {
      const source = file.states[i]!;
      expect(state.name).toBe(`Team list · ${source.name ?? source.id}`);
      expect([state.width, state.height]).toEqual([390, 844]);
      expect(state.placement.x).toBeGreaterThan(made[i]!.placement.x);
    }
    const groups = new Set(made.map((c) => c.variantGroup));
    expect(groups.size).toBe(1);
    expect(main?.variantGroup).toEqual(expect.any(String));
    for (const id of out.containerIds) {
      expect(inContainer(out.project, id).length).toBeGreaterThan(0);
    }
  });
});

describe('createPatternScreen: the layout', () => {
  it('leaves the trees laid out: laying them out again changes nothing', () => {
    const out = create('team-list', { states: true });
    if (!out.ok) throw new Error(JSON.stringify(out.problems));
    const again = layoutAfterOperation(
      loaded.base,
      out.project,
      loaded.catalog,
      approximateMeasurer,
    );
    expect(again.project.markings).toEqual(out.project.markings);
    const root = inContainer(out.project, out.containerIds[0]!).find(
      (m) => m.parentId === null,
    )!;
    expect(root.rect).toMatchObject({ x: 0, y: 0, width: 390, height: 844 });
  });
});

describe('createPatternScreen: what goes wrong', () => {
  it('returns the problems of a tree and leaves the project untouched', () => {
    const broken: CatalogPattern = {
      ...patternOf('team-list'),
      file: {
        tree: { type: 'ui/no-such-type' },
        states: [],
      },
    };
    const before = JSON.stringify(loaded.base);
    const out = createPatternScreen(
      loaded.base,
      { pattern: broken, ...SIZE, states: false },
      context(),
    );
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.problems.length).toBeGreaterThan(0);
    expect(JSON.stringify(loaded.base)).toBe(before);
  });

  it('fails all or nothing when a state has a problem', () => {
    const file = patternOf('team-list').file!;
    const broken: CatalogPattern = {
      ...patternOf('team-list'),
      file: {
        ...file,
        states: [{ id: 'bad', tree: { type: 'ui/no-such-type' } }],
      },
    };
    const out = createPatternScreen(
      loaded.base,
      { pattern: broken, ...SIZE, states: true },
      context(),
    );
    expect(out.ok).toBe(false);
  });

  it('fails for a pattern whose file did not load', () => {
    const out = createPatternScreen(
      loaded.base,
      { pattern: { ...patternOf('team-list'), file: null }, ...SIZE, states: false },
      context(),
    );
    expect(out.ok).toBe(false);
  });

  it('fails for a size the container rules refuse, with the project untouched', () => {
    const out = create('team-list', { width: 0 });
    expect(out.ok).toBe(false);
  });
});

describe('createPatternScreen: bare type ids and a second library', () => {
  const bare = (node: IntentNode): IntentNode => ({
    ...node,
    type: node.type.replace(/^ui\//, ''),
    ...(node.children === undefined ? {} : { children: node.children.map(bare) }),
  });
  const withBareFile = (): CatalogPattern => {
    const file = patternOf('team-list').file!;
    return {
      ...patternOf('team-list'),
      file: {
        tree: bare(file.tree),
        states: file.states.map((s) => ({ ...s, tree: bare(s.tree) })),
      },
    };
  };
  const twoLibraries = (): Project => {
    let n = 0;
    return applySpecialization(
      loaded.base,
      { ...loaded.spec, id: 'ui2' },
      {
        newId: () => `TW${++n}`,
        packageSpecName: 'ui2.spec.json',
      },
    );
  };

  it("qualifies the file's bare types with the library id, so another library with the same ids does not make them ambiguous", () => {
    const out = createPatternScreen(
      twoLibraries(),
      { pattern: withBareFile(), ...SIZE, states: true, specId: 'ui' },
      context(),
    );
    if (!out.ok) throw new Error(JSON.stringify(out.problems));
    expect(out.containerIds.length).toBeGreaterThan(1);
  });

  it('without the library id the bare types stay ambiguous (what the editor path used to do)', () => {
    const out = createPatternScreen(
      twoLibraries(),
      { pattern: withBareFile(), ...SIZE, states: false },
      context(),
    );
    expect(out.ok).toBe(false);
  });
});
