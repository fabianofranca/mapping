import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  type Perspective,
  type Project,
  setFieldValue,
  type Rect,
} from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import {
  addSized,
  rectOf,
  sizeBase,
  sizeCatalog,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// Fit to materialization in the store (stage #3136, MZ3, decision 20): `fitToMaterialization(ids)` lays out the tree
// of each marking, writes the empty `$field` values (decision 15), is one undo entry (none when nothing changes)
// and is Main only in a perspective.

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** Two trees (`B1` with a label and `B2` with a label) and a `sized`, all with hand-written (wrong) rectangles. */
function stale(): Project {
  let p = addSized(std, std.base, 'B1', 'box', r(20, 20, 10, 10));
  p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
  p = addSized(std, p, 'B2', 'box', r(20, 300, 10, 10));
  p = addSized(std, p, 'L2', 'label', r(28, 308, 5, 5), { parentId: 'B2' });
  p = addSized(std, p, 'S', 'sized', r(20, 600, 123, 77));
  // A rectangle drawn by hand has no value in its size fields (a new instance starts with them written).
  p = setFieldValue(p, 'A_S', 'w', null);
  return setFieldValue(p, 'A_S', 'h', null);
}

function setup(initial: Project = stale(), perspective: string | null = null) {
  const store = createProjectStore({
    now: () => '2026-11-29T00:00:00.000Z',
    layout: createLayoutHook({
      catalog: () => sizeCatalog,
      measure: () => approximateMeasurer,
    }),
  });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => sizeCatalog,
    measure: () => approximateMeasurer,
    perspective: () => perspective,
  });
  // `load` runs no layout: the rectangles stay as the file had them, which is how a project comes from outside.
  store.load(initial);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

const valuesOf = (p: Project, annotationId: string): Record<string, unknown> =>
  p.annotations.find((a) => a.id === annotationId)?.values ?? {};

describe('fitToMaterialization', () => {
  it('lays out the tree of the marking it is given, in one undo entry', () => {
    const { store, actions } = setup();
    const before = current(store);
    const result = actions.fitToMaterialization(['B1']);
    expect(result).toEqual({ ok: true, value: [] });
    const after = current(store);
    const laid = layoutTrees(before, sizeCatalog, approximateMeasurer).project;
    for (const id of ['B1', 'L1']) expect(rectOf(after, id)).toEqual(rectOf(laid, id));
    expect(rectOf(after, 'B1')).not.toEqual(rectOf(before, 'B1'));
    // The other trees were not asked for: they stay as the file had them.
    for (const id of ['B2', 'L2']) expect(rectOf(after, id)).toEqual(rectOf(before, id));
    expect(undoDepth(store)).toBe(1);
    store.undo();
    for (const id of ['B1', 'L1'])
      expect(rectOf(current(store), id)).toEqual(rectOf(before, id));
  });

  it('several markings are fitted in a single undo entry', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.fitToMaterialization(['B1', 'B2', 'S']).ok).toBe(true);
    const laid = layoutTrees(before, sizeCatalog, approximateMeasurer).project;
    for (const id of ['B1', 'L1', 'B2', 'L2'])
      expect(rectOf(current(store), id)).toEqual(rectOf(laid, id));
    expect(undoDepth(store)).toBe(1);
  });

  it('fitting two markings of the same tree lays that tree out once, and a child fits its whole tree', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.fitToMaterialization(['L1', 'B1']).ok).toBe(true);
    const laid = layoutTrees(before, sizeCatalog, approximateMeasurer).project;
    for (const id of ['B1', 'L1'])
      expect(rectOf(current(store), id)).toEqual(rectOf(laid, id));
    expect(undoDepth(store)).toBe(1);
  });

  it('writes an empty $field with the current size (decision 15)', () => {
    const { store, actions } = setup();
    expect(valuesOf(current(store), 'A_S')['w'] ?? null).toBeNull();
    expect(actions.fitToMaterialization(['S']).ok).toBe(true);
    expect(valuesOf(current(store), 'A_S')).toMatchObject({ w: 123, h: 77 });
    expect(rectOf(current(store), 'S')).toEqual(r(20, 600, 123, 77));
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(valuesOf(current(store), 'A_S')['w'] ?? null).toBeNull();
  });

  it('creates no undo entry when the trees already are what their materialization gives', () => {
    const { store, actions } = setup();
    actions.fitToMaterialization(['B1', 'B2', 'S']);
    const fitted = current(store);
    const revision = store.revision.value;
    expect(actions.fitToMaterialization(['B1', 'B2', 'S'])).toEqual({
      ok: true,
      value: [],
    });
    expect(current(store)).toBe(fitted);
    expect(store.revision.value).toBe(revision);
    expect(undoDepth(store)).toBe(1);
  });

  it('refuses an unknown marking', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.fitToMaterialization(['nope']).ok).toBe(false);
    expect(current(store)).toBe(before);
  });
});

describe('fitToMaterialization in a perspective', () => {
  const PERSPECTIVE: Perspective = {
    id: 'P',
    name: 'View',
    hiddenLayers: [],
    items: [{ root: 'I1', x: 0, y: 0 }],
  };

  it('is Main only: with a perspective open it refuses with principal-only and changes nothing', () => {
    const { store, actions } = setup({ ...stale(), perspectives: [PERSPECTIVE] }, 'P');
    const before = current(store);
    expect(actions.fitToMaterialization(['B1'])).toEqual({
      ok: false,
      error: 'principal-only',
    });
    expect(current(store)).toBe(before);
  });

  it('works on the Main one (no perspective open) even if the project has perspectives', () => {
    const { store, actions } = setup({ ...stale(), perspectives: [PERSPECTIVE] }, null);
    expect(actions.fitToMaterialization(['B1']).ok).toBe(true);
    expect(undoDepth(store)).toBe(1);
  });
});
