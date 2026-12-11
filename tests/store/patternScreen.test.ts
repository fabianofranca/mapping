import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  buildCatalog,
  variantsOf,
  type CatalogPattern,
  type Project,
} from '../../src/model';
import { viewOf } from './perspectiveHarness';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  loadScreenLibrary,
  type ScreenLibrary,
} from '../support/screenLibraries';

// "New screen" from a pattern (stage #3658, A4, decision 20): `newScreenFromPattern` creates the container and the
// tree (and the state containers, linked) in ONE undo entry, to the right of the rightmost container of the open
// page, and refuses as `importFormat` does.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const library = buildCatalog(libraryFiles(UI), { proofs: false });
const loaded = loadScreenLibrary(UI);
const pattern = (id: string): CatalogPattern =>
  library.patterns.find((p) => p.pattern.id === id) as CatalogPattern;
const PHONE = { width: 390, height: 844, background: '#FFFFFF' };

function setup(options: { readOnly?: boolean; perspective?: string | null } = {}) {
  const store = createProjectStore();
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => loaded.catalog,
    measure: () => approximateMeasurer,
    ...(options.perspective === undefined
      ? {}
      : { perspective: () => options.perspective ?? null }),
  });
  store.load(
    options.perspective === undefined || options.perspective === null
      ? loaded.base
      : {
          ...loaded.base,
          perspectives: [viewOf(loaded.base, { root: 'I1', at: { x: 0, y: 0 } })],
        },
    { readOnly: options.readOnly ?? false },
  );
  const project = () => store.committed.peek() as Project;
  return { store, actions, project };
}

describe('newScreenFromPattern', () => {
  it('creates the container and the tree in one undo entry, to the right of the rightmost container', () => {
    const { store, actions, project } = setup();
    const before = project();
    const result = actions.newScreenFromPattern({
      pattern: pattern('team-list'),
      ...PHONE,
      states: false,
    });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const [id] = result.value.containerIds;
    const created = project().containers.find((c) => c.id === id)!;
    const rightmost = before.containers.find((c) => c.id === 'I1')!;
    expect(created.placement.x).toBeGreaterThan(
      rightmost.placement.x + rightmost.width * rightmost.placement.scale,
    );
    expect(created.name).toBe('Team list');
    expect(project().markings.filter((m) => m.containerId === id).length).toBeGreaterThan(
      3,
    );
    expect(store.undo()).toBe(true);
    expect(project().containers).toHaveLength(before.containers.length);
    expect(project().markings).toHaveLength(before.markings.length);
    expect(store.canUndo.value).toBe(false);
    expect(store.redo()).toBe(true);
    expect(project().containers.some((c) => c.id === id)).toBe(true);
    expect(project().markings.filter((m) => m.containerId === id).length).toBeGreaterThan(
      3,
    );
  });

  it('with states, links one container per state as variants, in the same entry', () => {
    const { store, actions, project } = setup();
    const states = pattern('team-list').file!.states.length;
    expect(states).toBeGreaterThan(0);
    const result = actions.newScreenFromPattern({
      pattern: pattern('team-list'),
      ...PHONE,
      states: true,
    });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const ids = result.value.containerIds;
    expect(ids).toHaveLength(1 + states);
    expect(variantsOf(project(), ids[0]!).map((c) => c.id)).toEqual(ids.slice(1));
    store.undo();
    expect(project().containers.map((c) => c.id)).toEqual(
      loaded.base.containers.map((c) => c.id),
    );
    expect(store.canUndo.value).toBe(false);
  });

  it('is refused while the project is read-only', () => {
    const { store, actions } = setup({ readOnly: true });
    expect(
      actions.newScreenFromPattern({
        pattern: pattern('team-list'),
        ...PHONE,
        states: false,
      }),
    ).toEqual({ ok: false, error: 'read-only' });
    expect(store.canUndo.value).toBe(false);
  });

  it('is refused while a proposal is in review', () => {
    const { store, actions } = setup();
    store.setReviewing('p1');
    expect(
      actions.newScreenFromPattern({
        pattern: pattern('team-list'),
        ...PHONE,
        states: false,
      }),
    ).toEqual({ ok: false, error: 'reviewing' });
  });

  it('is refused with an "Only me" perspective open', () => {
    const { actions } = setup({ perspective: 'V' });
    expect(
      actions.newScreenFromPattern({
        pattern: pattern('team-list'),
        ...PHONE,
        states: false,
      }),
    ).toEqual({ ok: false, error: 'principal-only' });
  });

  it('is refused without a project', () => {
    const actions = createProjectActions(createProjectStore());
    expect(
      actions.newScreenFromPattern({
        pattern: pattern('team-list'),
        ...PHONE,
        states: false,
      }),
    ).toEqual({ ok: false, error: 'no-project' });
  });

  it('returns the problems of a tree the model refuses and changes nothing', () => {
    const { store, actions, project } = setup();
    const before = project();
    const result = actions.newScreenFromPattern({
      pattern: { ...pattern('team-list'), file: null, problem: undefined },
      ...PHONE,
      states: false,
    });
    expect(result).toMatchObject({ ok: false, error: 'pattern-screen' });
    expect(project()).toBe(before);
    expect(store.canUndo.value).toBe(false);
  });
});
