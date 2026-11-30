import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  type Project,
  type Rect,
} from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import { addSized, libraryWith, rectOf } from '../support/materializedSizeLibrary';

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

function setup() {
  const lib = libraryWith({}, { container: { width: 400, height: 300 } });
  let p: Project = addSized(lib, lib.base, 'BAR', 'bar', r(40, 230, 10, 10));
  p = layoutTrees(p, lib.catalog, approximateMeasurer).project;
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
  store.load(p);
  return { store, actions };
}

// CL2, 8.1 (stage #3136): a `fill` marking that reaches the container's edge moves right (field and drag), and the
// layout gives it the width of the room, in one undo entry.
describe('a fill marking at the container edge moves right', () => {
  it('X field', () => {
    const { store, actions } = setup();
    const cur = () => store.project.value as Project;
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 40, width: 360 });
    const res = actions.adjustMarkingRect('BAR', 'x', 100);
    expect(res.ok).toBe(true);
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 100, width: 300, height: 48 });
    store.undo();
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 40, width: 360, height: 48 });
    expect(store.undo()).toBe(false);
  });
  it('drag', () => {
    const { store, actions } = setup();
    const cur = () => store.project.value as Project;
    store.beginGesture();
    actions.previewMarkingMove('BAR', 60, 0);
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 100, width: 300 });
    expect(actions.finishMarkingMove('BAR', 60, 0).ok).toBe(true);
    store.commitGesture();
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 100, width: 300 });
    store.undo();
    expect(rectOf(cur(), 'BAR')).toMatchObject({ x: 40, width: 360 });
  });
});
