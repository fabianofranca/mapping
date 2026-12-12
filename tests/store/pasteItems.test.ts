import { describe, expect, it } from 'vitest';
import * as model from '../../src/model';
import {
  approximateMeasurer,
  layoutTrees,
  type Perspective,
  type Project,
  type Rect,
} from '../../src/model';
import { copySnapshot, type CopyRef } from '../../src/model/copySnapshot';
import { createProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import { NOW } from '../model/fixtures';
import { multiProjectAnnotated } from '../model/multiSelectionFixtures';
import { addSized, libraryWith, rectOf } from '../support/materializedSizeLibrary';

// The paste and the duplicate as store actions (stage #3249, phase CP4, decisions 13 and 14): each one project change
// through `applyCreating`, so one undo entry, the materialized layout on the pasted roots, a perspective's creation
// rules and the read-only lock. The ids come from the store's generator, as every creation's.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const mk = (id: string): CopyRef => ({ kind: 'm', id });
const NO_FILES: ReadonlyMap<string, string> = new Map();

const lib = libraryWith({}, { container: { width: 400, height: 300 } });

/** The container I1 (400 × 300) with two observation markings, a box (a row that hugs) holding a label, and a bar. */
function library(): Project {
  let p: Project = addSized(lib, lib.base, 'BOX', 'box', r(20, 100, 120, 60));
  p = addSized(lib, p, 'LBL', 'label', r(28, 108, 80, 24), { parentId: 'BOX' });
  p = addSized(lib, p, 'BAR', 'bar', r(40, 230, 10, 10));
  p = model.createMarking(p, { id: 'O1', containerId: 'I1', rect: r(200, 20, 50, 50) });
  p = model.createMarking(p, { id: 'O2', containerId: 'I1', rect: r(260, 20, 50, 50) });
  return layoutTrees(p, lib.catalog, approximateMeasurer).project;
}

function setup(project: Project, open: string | null = null) {
  const store = createProjectStore({
    now: () => NOW,
    layout: createLayoutHook({
      catalog: () => lib.catalog,
      measure: () => approximateMeasurer,
    }),
  });
  let n = 0;
  const arrivals: unknown[] = [];
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => lib.catalog,
    measure: () => approximateMeasurer,
    perspective: () => open,
    onArrival: (infos) => arrivals.push(...infos),
  });
  store.load(project);
  return { store, actions, arrivals };
}

const current = (store: ReturnType<typeof setup>['store']): Project =>
  store.project.value as Project;

describe('pasteItems', () => {
  it('pastes into a container as one undo entry: Ctrl+Z removes everything, Ctrl+Y brings it back', () => {
    const { store, actions } = setup(library());
    const before = current(store);
    const snapshot = copySnapshot(before, [mk('O1'), mk('O2')]);

    const result = actions.pasteItems(
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      NO_FILES,
    );

    expect(result.ok).toBe(true);
    const roots = result.ok ? result.value : [];
    expect(roots).toHaveLength(2);
    // The ids come from the store's generator, as every creation's.
    expect(roots.every((root) => root.kind === 'm' && /^N\d+$/.test(root.id))).toBe(true);
    expect(current(store).markings).toHaveLength(before.markings.length + 2);
    const pasted = roots.map((root) =>
      current(store).markings.find((m) => m.id === root.id),
    );
    expect(pasted.every((m) => m?.containerId === 'I1')).toBe(true);

    expect(store.undo()).toBe(true);
    expect(current(store).markings).toBe(before.markings);
    expect(store.canUndo.value).toBe(false);
    const undone = current(store);
    expect(store.redo()).toBe(true);
    expect(current(store).markings).toHaveLength(undone.markings.length + 2);
  });

  it('lays out the pasted roots: a label pasted into a box joins its row and the box grows', () => {
    const { store, actions } = setup(library());
    const before = current(store);
    const snapshot = copySnapshot(before, [mk('LBL')]);
    const boxWidth = rectOf(before, 'BOX').width;

    const result = actions.pasteItems(
      snapshot,
      { kind: 'marking', markingId: 'BOX' },
      NO_FILES,
    );

    expect(result.ok).toBe(true);
    const id = result.ok ? (result.value[0]?.id ?? '') : '';
    const pasted = current(store).markings.find((m) => m.id === id);
    expect(pasted?.parentId).toBe('BOX');
    expect(rectOf(current(store), 'BOX').width).toBeGreaterThan(boxWidth);
    expect(rectOf(current(store), id).width).toBe(rectOf(before, 'LBL').width);
  });

  it('refuses in read-only mode as every action does, writing nothing', () => {
    const { store, actions } = setup(library());
    const snapshot = copySnapshot(current(store), [mk('O1')]);
    const before = current(store);
    store.load(before, { readOnly: true });

    expect(
      actions.pasteItems(
        snapshot,
        { kind: 'container', containerId: 'I1', point: null },
        NO_FILES,
      ),
    ).toEqual({ ok: false, error: 'read-only' });
    expect(actions.duplicateItems([mk('O1')], NO_FILES)).toEqual({
      ok: false,
      error: 'read-only',
    });
    expect(current(store)).toBe(before);
  });

  it('a model refusal (the specialization is no longer applied) pastes nothing and says why', () => {
    const snapshot = copySnapshot(library(), [mk('BAR')]);
    const specId = lib.base.specializations[0]?.id ?? '';
    const bare = setup(model.removeSpecialization(library(), specId, 'delete'));
    const before = current(bare.store);

    const result = bare.actions.pasteItems(
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      NO_FILES,
    );

    expect(result).toEqual({ ok: false, error: 'spec-missing' });
    expect(current(bare.store)).toBe(before);
    expect(bare.store.canUndo.value).toBe(false);
  });
});

describe('duplicateItems', () => {
  it('duplicates as one undo entry and returns the new roots', () => {
    const { store, actions } = setup(library());
    const before = current(store);

    const result = actions.duplicateItems([mk('O1'), mk('O2')], NO_FILES);

    expect(result.ok).toBe(true);
    const roots = result.ok ? result.value : [];
    expect(roots).toHaveLength(2);
    expect(roots.every((root) => /^N\d+$/.test(root.id))).toBe(true);
    expect(current(store).markings).toHaveLength(before.markings.length + 2);

    expect(store.undo()).toBe(true);
    expect(current(store).markings).toBe(before.markings);
    expect(store.canUndo.value).toBe(false);
    expect(store.redo()).toBe(true);
    expect(current(store).markings).toHaveLength(before.markings.length + 2);
  });

  it('lays out a duplicated materialized root: the bar still fills its container', () => {
    const { store, actions } = setup(library());

    const result = actions.duplicateItems([mk('BAR')], NO_FILES);

    expect(result.ok).toBe(true);
    const id = result.ok ? (result.value[0]?.id ?? '') : '';
    const copy = rectOf(current(store), id);
    expect(copy.x + copy.width).toBe(400);
    expect(copy.height).toBe(rectOf(current(store), 'BAR').height);
  });
});

describe('with a perspective open (decision 14)', () => {
  const PERSPECTIVE: Perspective = {
    id: 'P',
    name: 'View',
    items: [
      { root: 'G', x: 1000, y: 1000 },
      { root: 'D', x: 7000, y: 3000 },
      { root: 'E', x: 9000, y: 3000 },
      { root: 'H', x: 400, y: 4000 },
      { root: 'N', x: 100, y: 6000 },
    ],
  };
  const world = (): Project => ({
    ...multiProjectAnnotated(),
    perspectives: [PERSPECTIVE],
  });
  const canvasPoint = { x: 4000, y: 5000 };
  const pageId = (p: Project): string => p.pages[0]?.id ?? 'PG1';

  it('a note and a container enter the perspective, in one undo entry', () => {
    const { store, actions, arrivals } = setup(world(), 'P');
    const before = current(store);
    const snapshot = copySnapshot(before, [mk('N'), { kind: 'i', id: 'D' }]);

    const result = actions.pasteItems(
      snapshot,
      { kind: 'canvas', pageId: pageId(before), point: canvasPoint },
      NO_FILES,
    );

    expect(result.ok).toBe(true);
    const roots = result.ok ? result.value : [];
    const items = current(store).perspectives[0]?.items.map((i) => i.root) ?? [];
    for (const root of roots) expect(items).toContain(root.id);
    expect(arrivals.length).toBeGreaterThan(0);

    expect(store.undo()).toBe(true);
    expect(current(store).perspectives).toEqual(before.perspectives);
    expect(current(store).markings).toBe(before.markings);
    expect(current(store).containers).toBe(before.containers);
  });

  it('a canvas marking that is not floating refuses the whole paste: principal-only', () => {
    const { store, actions } = setup(world(), 'P');
    const before = current(store);
    const snapshot = copySnapshot(before, [mk('N'), mk('H')]);

    const result = actions.pasteItems(
      snapshot,
      { kind: 'canvas', pageId: pageId(before), point: canvasPoint },
      NO_FILES,
    );

    expect(result).toEqual({ ok: false, error: 'principal-only' });
    expect(current(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
  });

  it('a duplicate of a canvas marking refuses the same way', () => {
    const { store, actions } = setup(world(), 'P');
    const before = current(store);

    expect(actions.duplicateItems([mk('H')], NO_FILES)).toEqual({
      ok: false,
      error: 'principal-only',
    });
    expect(current(store)).toBe(before);
  });
});

describe('pasteItems from another project (stage #3869 XP2, decision 11)', () => {
  const spec = { id: 'styles', name: 'Styles', version: 1 } as const;
  const lacking = (p: Project) => copySnapshot(p, [mk('O1')]);

  it('pasteNeeds is a dry check: null when the target has what the copy uses, the first need otherwise', () => {
    const { store, actions } = setup(library());
    const snapshot = lacking(current(store));
    expect(actions.pasteNeeds(snapshot)).toBeNull();

    const needy = { ...snapshot, specs: [spec] };
    const before = current(store);
    expect(actions.pasteNeeds(needy)).toEqual({ code: 'spec-missing', spec: 'Styles' });
    expect(current(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
  });

  it('pasteNeeds is null with no project open', () => {
    const store = createProjectStore({ now: () => NOW });
    const actions = createProjectActions(store, { newId: () => 'N1' });
    expect(actions.pasteNeeds(lacking(library()))).toBeNull();
  });

  it('pastes with foreign: one undo entry, and the store refuses what the target lacks', () => {
    const { store, actions } = setup(library());
    const before = current(store);
    const snapshot = lacking(before);
    const target = { kind: 'container', containerId: 'I1', point: null } as const;

    const result = actions.pasteItems(snapshot, target, NO_FILES, true);
    expect(result.ok).toBe(true);
    expect(current(store).markings).toHaveLength(before.markings.length + 1);
    expect(store.undo()).toBe(true);
    expect(current(store).markings).toBe(before.markings);
    expect(store.canUndo.value).toBe(false);

    const refused = actions.pasteItems(
      { ...snapshot, specs: [spec] },
      target,
      NO_FILES,
      true,
    );
    expect(refused).toEqual({ ok: false, error: 'spec-missing' });
    expect(current(store).markings).toBe(before.markings);
    expect(store.canUndo.value).toBe(false);
  });

  it('keeps the perspective rule: a new canvas marking that is not floating is refused (principal-only)', () => {
    const { store, actions } = setup(
      {
        ...multiProjectAnnotated(),
        perspectives: [{ id: 'P', name: 'View', items: [] }],
      },
      'P',
    );
    const before = current(store);
    const snapshot = copySnapshot(before, [mk('N'), mk('H')]);

    const result = actions.pasteItems(
      snapshot,
      {
        kind: 'canvas',
        pageId: before.pages[0]?.id ?? 'PG1',
        point: { x: 4000, y: 5000 },
      },
      NO_FILES,
      true,
    );

    expect(result).toEqual({ ok: false, error: 'principal-only' });
    expect(current(store)).toBe(before);
  });
});
