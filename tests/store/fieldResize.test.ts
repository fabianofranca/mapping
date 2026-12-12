import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createMarking,
  layoutTrees,
  setFieldValue,
  setMarkingFloating,
  setMarkingLocked,
  type Project,
  type Rect,
} from '../../src/model';
import { createEditorDerived } from '../../src/store/derived';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import { createEditorUi } from '../../src/store/ui';
import {
  addSized,
  libraryWith,
  rectOf,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// Resizing by a field in the store (stage #3136, MZ4, decision 19): the gesture's preview writes the field, so the
// drawing and the tree follow live; the release makes one undo entry; Details' Width and Height edit the field; and
// `resizableAxes` says which axes of which marking have one.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const std = libraryWith();

/** A `sized` S (w 100, h 60) at (100, 100), a `label` L, a `box` B with a label inside, and an observation marking O. */
function project(lib: SizeLibrary = std): Project {
  let p = addSized(lib, lib.base, 'S', 'sized', r(100, 100, 100, 60));
  p = setFieldValue(setFieldValue(p, 'A_S', 'w', 100), 'A_S', 'h', 60);
  p = addSized(lib, p, 'L', 'label', r(400, 100, 40, 20));
  p = addSized(lib, p, 'B', 'box', r(400, 300, 10, 10));
  p = addSized(lib, p, 'BL', 'label', r(404, 304, 5, 5), { parentId: 'B' });
  p = createMarking(p, {
    id: 'O',
    containerId: 'I1',
    rect: r(600, 100, 100, 100),
    name: 'Observation',
  });
  return layoutTrees(p, lib.catalog, approximateMeasurer).project;
}

function setup(lib: SizeLibrary = std) {
  const store = createProjectStore({
    now: () => '2026-11-29T00:00:00.000Z',
    layout: createLayoutHook({
      catalog: () => lib.catalog,
      measure: () => approximateMeasurer,
    }),
  });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => lib.catalog,
    measure: () => approximateMeasurer,
  });
  store.load(project(lib));
  const derived = createEditorDerived(store, createEditorUi(), undefined, {
    catalog: signal(lib.catalog),
    fontsEpoch: signal(0),
  });
  return { store, actions, derived };
}

const current = (store: ProjectStore): Project => store.project.value as Project;
const valuesOf = (p: Project, markingId: string): Record<string, unknown> =>
  (p.annotations.find((a) => a.markingId === markingId)?.values ?? {}) as Record<
    string,
    unknown
  >;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

describe('resizableAxes', () => {
  it('names the axes with a field of each marking that draws a component', () => {
    const { derived } = setup();
    const axes = derived.resizableAxes.value;
    expect(axes.get('S')).toEqual({ width: true, height: true });
    expect(axes.get('L')).toEqual({ width: false, height: false });
    expect(axes.get('B')).toEqual({ width: false, height: false });
  });

  it('has no entry for an observation marking: it keeps the four corners', () => {
    const { derived } = setup();
    expect(derived.resizableAxes.value.has('O')).toBe(false);
  });

  it('is the same object while no axis changes', () => {
    const { derived, actions } = setup();
    const before = derived.resizableAxes.value;
    actions.renameMarking('O', 'Other');
    expect(derived.resizableAxes.value).toBe(before);
  });

  it('follows a switch that takes the field away', () => {
    const lib = libraryWith(
      {
        sized: (c) => ({
          ...c,
          sizing: {
            width: { $switch: 'mode', cases: { fixed: { $field: 'w' } }, default: 'hug' },
            height: { $field: 'h' },
          },
        }),
      },
      {
        spec: (spec) => {
          const s = JSON.parse(JSON.stringify(spec)) as {
            layers: { annotationTypes: { id: string; fields: unknown[] }[] }[];
          };
          s.layers[0]?.annotationTypes
            .find((t) => t.id === 'sized')
            ?.fields.push({
              key: 'mode',
              type: 'enum',
              options: ['fixed', 'hug'],
              default: 'fixed',
            });
          return s;
        },
      },
    );
    const { derived, actions } = setup(lib);
    expect(derived.resizableAxes.value.get('S')).toEqual({ width: true, height: true });
    actions.setFieldValue('A_S', 'mode', 'hug');
    expect(derived.resizableAxes.value.get('S')).toEqual({ width: false, height: true });
  });
});

describe('the resize gesture on a field axis', () => {
  it('the preview writes the field and the drawing follows, in one undo entry on release', () => {
    const { store, actions } = setup();
    expect(actions.beginGesture().ok).toBe(true);
    expect(actions.previewMarkingRect('S', r(100, 100, 140, 60)).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 140, h: 60 });
    expect(rectOf(current(store), 'S')).toEqual(r(100, 100, 140, 60));
    expect(actions.previewMarkingRect('S', r(100, 100, 180, 60)).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 180 });
    expect(actions.finishMarkingRect('S', r(100, 100, 180, 60)).ok).toBe(true);
    actions.commitGesture();
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 180, h: 60 });
    expect(rectOf(current(store), 'S')).toEqual(r(100, 100, 180, 60));
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 100, h: 60 });
    expect(rectOf(current(store), 'S')).toEqual(r(100, 100, 100, 60));
  });

  it('a west drag keeps the east edge', () => {
    const { store, actions } = setup();
    actions.beginGesture();
    actions.previewMarkingRect('S', r(60, 100, 140, 60));
    expect(actions.finishMarkingRect('S', r(60, 100, 140, 60)).ok).toBe(true);
    actions.commitGesture();
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 140 });
    expect(rectOf(current(store), 'S')).toEqual(r(60, 100, 140, 60));
  });

  it('the floors stop it: the minSize and the root maxWidth', () => {
    const { store, actions } = setup();
    actions.beginGesture();
    actions.previewMarkingRect('S', r(100, 100, 3, 3));
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 20, h: 20 });
    actions.previewMarkingRect('S', r(100, 100, 900, 60));
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 400 });
    actions.finishMarkingRect('S', r(100, 100, 900, 60));
    actions.commitGesture();
    expect(undoDepth(store)).toBe(1);
  });

  it('a gesture that ends where it began makes no entry', () => {
    const { store, actions } = setup();
    actions.beginGesture();
    actions.previewMarkingRect('S', r(100, 100, 140, 60));
    actions.previewMarkingRect('S', r(100, 100, 100, 60));
    actions.finishMarkingRect('S', r(100, 100, 100, 60));
    actions.commitGesture();
    expect(undoDepth(store)).toBe(0);
  });

  it('a locked marking is refused', () => {
    const { store, actions } = setup();
    actions.setMarkingLocked('S', true);
    expect(actions.setMarkingRect('S', r(100, 100, 140, 60))).toEqual({
      ok: false,
      error: 'locked',
    });
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 100 });
  });

  it('the tree follows the field: a resized box moves nothing it should not', () => {
    const { store, actions } = setup();
    const before = rectOf(current(store), 'BL');
    actions.beginGesture();
    actions.previewMarkingRect('S', r(100, 100, 140, 60));
    actions.finishMarkingRect('S', r(100, 100, 140, 60));
    actions.commitGesture();
    expect(rectOf(current(store), 'BL')).toEqual(before);
  });

  it('an observation marking resizes by its rectangle, as before', () => {
    const { store, actions } = setup();
    actions.beginGesture();
    actions.previewMarkingRect('O', r(600, 100, 150, 120));
    actions.finishMarkingRect('O', r(600, 100, 150, 120));
    actions.commitGesture();
    expect(rectOf(current(store), 'O')).toEqual(r(600, 100, 150, 120));
    expect(undoDepth(store)).toBe(1);
  });

  it('a materialized marking with no field axis is not resized by a rectangle', () => {
    const { store, actions } = setup();
    const before = current(store);
    actions.beginGesture();
    actions.previewMarkingRect('L', r(400, 100, 200, 90));
    actions.finishMarkingRect('L', r(400, 100, 200, 90));
    actions.commitGesture();
    expect(rectOf(current(store), 'L')).toEqual(rectOf(before, 'L'));
    expect(undoDepth(store)).toBe(0);
  });
});

describe('Details: adjustMarkingRect on a materialized marking', () => {
  it('Width and Height write the field, in one entry each', () => {
    const { store, actions } = setup();
    expect(actions.adjustMarkingRect('S', 'width', 160).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 160, h: 60 });
    expect(actions.adjustMarkingRect('S', 'height', 90).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 160, h: 90 });
    expect(undoDepth(store)).toBe(2);
  });

  it('a value past the floors is clamped, not refused', () => {
    const { store, actions } = setup();
    expect(actions.adjustMarkingRect('S', 'width', 5).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 20 });
    expect(actions.adjustMarkingRect('S', 'width', 5000).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 400 });
  });

  it('an axis without a field changes nothing', () => {
    const { store, actions } = setup();
    expect(actions.adjustMarkingRect('L', 'width', 300).ok).toBe(true);
    expect(rectOf(current(store), 'L').width).toBe(rectOf(project(), 'L').width);
    expect(undoDepth(store)).toBe(0);
  });

  it('x and y still move a loose marking', () => {
    const { store, actions } = setup();
    expect(actions.adjustMarkingRect('S', 'x', 150).ok).toBe(true);
    expect(rectOf(current(store), 'S').x).toBe(150);
  });

  it('a locked marking is refused', () => {
    const { actions } = setup();
    actions.setMarkingLocked('S', true);
    expect(actions.adjustMarkingRect('S', 'width', 160)).toEqual({
      ok: false,
      error: 'locked',
    });
  });

  it('is the lock of the model: a locked marking keeps its field', () => {
    const locked = setMarkingLocked(project(), 'S', true);
    expect(valuesOf(locked, 'S')).toMatchObject({ w: 100 });
  });
});

describe('a floating marking in a perspective', () => {
  /** `S` turned into a floating canvas marking, with a perspective `P` open that shows it. */
  function inPerspective() {
    const lib = std;
    const store = createProjectStore({
      now: () => '2026-11-29T00:00:00.000Z',
      layout: createLayoutHook({
        catalog: () => lib.catalog,
        measure: () => approximateMeasurer,
      }),
    });
    const actions = createProjectActions(store, {
      newId: () => 'N1',
      components: () => lib.catalog,
      measure: () => approximateMeasurer,
      perspective: () => 'P',
    });
    const floated = setMarkingFloating(project(lib), 'S', true);
    store.load({
      ...floated,
      perspectives: [{ id: 'P', name: 'View', items: [{ root: 'S', x: 0, y: 0 }] }],
    });
    return { store, actions };
  }

  it('the drag writes the size field, like on the Main view', () => {
    const { store, actions } = inPerspective();
    const rect = rectOf(current(store), 'S');
    const wanted = { ...rect, width: 200 };
    actions.beginGesture();
    expect(actions.previewMarkingRect('S', wanted).ok).toBe(true);
    expect(actions.finishMarkingRect('S', wanted).ok).toBe(true);
    actions.commitGesture();
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 200 });
    expect(rectOf(current(store), 'S').width).toBe(200);
  });

  it("Details' Width writes the size field", () => {
    const { store, actions } = inPerspective();
    expect(actions.adjustMarkingRect('S', 'width', 180).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 180 });
  });
});

describe('the setMarkingRect action in Main', () => {
  it('resizes a component marking by its fields, like a gesture', () => {
    const { store, actions } = setup();
    expect(actions.setMarkingRect('S', r(100, 100, 150, 80)).ok).toBe(true);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 150, h: 80 });
    expect(rectOf(current(store), 'S')).toEqual(r(100, 100, 150, 80));
  });
});

describe('authorship: a resize is geometry and never an edit (stage #4196)', () => {
  const ANA = { name: 'Ana Costa', email: 'ana@example.com' };
  const markingOf = (p: Project, id: string) => p.markings.find((m) => m.id === id);
  function stamped() {
    const store = createProjectStore({
      now: () => '2026-12-11T09:00:00.000Z',
      author: () => ANA,
      layout: createLayoutHook({
        catalog: () => std.catalog,
        measure: () => approximateMeasurer,
      }),
    });
    const actions = createProjectActions(store, {
      newId: () => 'N1',
      components: () => std.catalog,
      measure: () => approximateMeasurer,
    });
    store.load(project());
    return { store, actions };
  }

  it('the gesture, setMarkingRect and Details stamp no edited, yet a value edit does', () => {
    const { store, actions } = stamped();
    actions.beginGesture();
    actions.previewMarkingRect('S', r(100, 100, 180, 60));
    actions.finishMarkingRect('S', r(100, 100, 180, 60));
    actions.commitGesture();
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 180 });
    expect(markingOf(current(store), 'S')?.edited).toBeUndefined();
    actions.setMarkingRect('S', r(100, 100, 150, 80));
    expect(markingOf(current(store), 'S')?.edited).toBeUndefined();
    actions.adjustMarkingRect('S', 'width', 160);
    expect(valuesOf(current(store), 'S')).toMatchObject({ w: 160 });
    expect(markingOf(current(store), 'S')?.edited).toBeUndefined();
    actions.setFieldValue('A_S', 'w', 170);
    expect(markingOf(current(store), 'S')?.edited?.by).toEqual(ANA);
  });
});
