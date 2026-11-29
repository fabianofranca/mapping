import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  setFieldValue,
  type Project,
  type Rect,
} from '../../../src/model';
import { createEditorDerived } from '../../../src/store/derived';
import { createHarness } from '../../components/harness';
import { buildScaleProject } from '../../model/scaleProject';
import { GROWTH_OPTIONS, expectLinearGrowth } from '../../support/growth';
import { addSized, libraryWith } from '../../support/materializedSizeLibrary';

const CATALOG = libraryWith().catalog;

// Derived editor state in the growth test (#881): a project update in view (new version) and
// reading everything that the canvas, the panel and the list read.
function setup(markings: number) {
  const project = buildScaleProject({ markings });
  const h = createHarness(project);
  const shown = signal<Project | null>(project);
  const derived = createEditorDerived(h.store, h.ui, shown);
  return { project, shown, derived };
}

type Setup = ReturnType<typeof setup>;

function readAll({ derived }: Setup) {
  return [
    derived.visibleLayers.value,
    derived.issues.value,
    derived.annotationsByMarking.value,
    derived.layerDots.value,
    derived.markingVisibility.value,
    derived.canvasVisibility.value,
    derived.incompleteMarkings.value,
    derived.listing.value,
    derived.incompleteList.value,
    derived.incompleteCount.value,
  ] as const;
}

describe('derived state growth (n = 1,250, 4n = 5,000 markings)', () => {
  it('reads everything once and checks that there is something to measure', () => {
    const [layers, , annotations, dots, visibility, , incomplete, listing, , count] =
      readAll(setup(100));
    expect(layers.length).toBeGreaterThan(0);
    expect(annotations.size).toBeGreaterThan(0);
    expect(dots.size).toBeGreaterThan(0);
    expect(visibility.size).toBeGreaterThan(0);
    expect(listing.length).toBeGreaterThan(0);
    expect(count).toBeGreaterThanOrEqual(0);
    expect(incomplete.size).toBeGreaterThanOrEqual(0);
  });

  it(
    'recomputes visible layers, indicators, visibility, pending items and list on a new version',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('editor derived state', {
        build: (n) => {
          const state = setup(n);
          readAll(state);
          return state;
        },
        // `run` receives a shallow copy: `shown` and `derived` are the same, the new version is the project's.
        run: (state) => {
          state.shown.value = { ...state.project };
          return readAll(state);
        },
      });
    },
  );
});

// The pending item "size differs from its materialization" (stage #3136, MZ3): a project of materialized trees (a
// `box` with two `label`s each, so n markings are n/3 trees) with the library's catalog, an edit of one label per
// version. The memo lays out only the tree the edit touched, so the cost stays linear (the scan of the trees'
// inputs), not "n layouts" per edit.
const rect = (x: number, y: number): Rect => ({ x, y, width: 10, height: 10 });

/**
 * `markings` materialized markings as n/3 trees: one tree is built through the model (a `box` with two `label`s) and
 * copied with new ids, spread on a grid of a large container, so building 5,000 markings stays linear.
 */
function materializedProject(markings: number): Project {
  const lib = libraryWith({}, { container: { width: 8000, height: 8000 } });
  let tree = addSized(lib, lib.base, 'B', 'box', rect(0, 0));
  tree = addSized(lib, tree, 'La', 'label', rect(2, 2), { parentId: 'B' });
  tree = addSized(lib, tree, 'Lb', 'label', rect(2, 6), { parentId: 'B' });
  const isTree = (id: string) => ['B', 'La', 'Lb'].includes(id);
  const ownMarkings = tree.markings.filter((m) => isTree(m.id));
  const ownAnnotations = tree.annotations.filter((a) => isTree(a.markingId));
  const copies = Math.ceil(markings / ownMarkings.length);
  const newMarkings: Project['markings'][number][] = [];
  const newAnnotations: Project['annotations'][number][] = [];
  for (let i = 0; i < copies; i += 1) {
    const dx = (i % 100) * 70;
    const dy = Math.floor(i / 100) * 70;
    for (const m of ownMarkings) {
      newMarkings.push({
        ...m,
        id: `${m.id}${i}`,
        parentId: m.parentId === null ? null : `${m.parentId}${i}`,
        rect: { ...m.rect, x: m.rect.x + dx, y: m.rect.y + dy },
      });
    }
    for (const a of ownAnnotations)
      newAnnotations.push({ ...a, id: `${a.id}${i}`, markingId: `${a.markingId}${i}` });
  }
  const bulk: Project = {
    ...lib.base,
    markings: [...lib.base.markings, ...newMarkings],
    annotations: [...lib.base.annotations, ...newAnnotations],
  };
  // Every tree is its materialization: the pending item starts empty.
  return layoutTrees(bulk, lib.catalog, approximateMeasurer).project;
}

function materializedSetup(markings: number) {
  const project = materializedProject(markings);
  const h = createHarness(project);
  const shown = signal<Project | null>(project);
  const components = { catalog: signal(CATALOG), fontsEpoch: signal(0) };
  const derived = createEditorDerived(h.store, h.ui, shown, components);
  return { project, shown, derived, edits: 0 };
}

describe('size-differs pending item growth (n = 1,250, 4n = 5,000 markings)', () => {
  it('flags a tree edited by hand and lays out only that tree on an edit', () => {
    const state = materializedSetup(60);
    expect(state.derived.sizeDiffers.value.size).toBe(0);
    state.shown.value = {
      ...state.project,
      markings: state.project.markings.map((m) =>
        m.id === 'La0' ? { ...m, rect: { ...m.rect, width: m.rect.width + 20 } } : m,
      ),
    };
    expect([...state.derived.sizeDiffers.value.keys()]).toEqual(['La0']);
    expect(state.derived.issues.value.size).toBeGreaterThan(0);
  });

  it(
    'recomputes the pending item per edit, laying out the touched tree only',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('size-differs per edit', {
        build: (n) => {
          const state = materializedSetup(n);
          void state.derived.sizeDiffers.value;
          return state;
        },
        run: (state) => {
          state.edits += 1;
          state.shown.value = setFieldValue(
            state.project,
            'A_La0',
            'text',
            `edit ${state.edits}`,
          );
          return [state.derived.sizeDiffers.value, state.derived.issues.value];
        },
      });
    },
  );
});
