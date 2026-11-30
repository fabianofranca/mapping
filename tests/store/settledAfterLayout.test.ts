import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as model from '../../src/model';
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

// The final operation with materialized markings around (review of stage #3136): the store lays out through
// `layoutAfterOperation` only, and settles clipped to what the operation touched (`settleFrom`), never the whole
// project, so a nudge in a large project costs what it changed.

vi.mock('../../src/model', async (original) => {
  const actual = await original<typeof import('../../src/model')>();
  return {
    ...actual,
    settleHierarchy: vi.fn(actual.settleHierarchy),
    layoutChanged: vi.fn(actual.layoutChanged),
  };
});

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

function setup() {
  const lib = libraryWith({}, { container: { width: 400, height: 300 } });
  let p: Project = addSized(lib, lib.base, 'BAR', 'bar', r(40, 230, 10, 10));
  p = model.createMarking(p, { id: 'O', containerId: 'I1', rect: r(10, 10, 50, 50) });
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

describe('the final operation with materialized markings around', () => {
  beforeEach(() => vi.clearAllMocks());

  it('a nudge settles clipped and lays out only through layoutAfterOperation', () => {
    const { store, actions } = setup();
    expect(actions.moveMarking('O', 5, 0).ok).toBe(true);
    expect(rectOf(store.project.value as Project, 'O')).toEqual(r(15, 10, 50, 50));
    expect(model.settleHierarchy).not.toHaveBeenCalled();
    expect(model.layoutChanged).not.toHaveBeenCalled();
  });

  it('a move of the bar still lays it out in its container', () => {
    const { store, actions } = setup();
    expect(actions.adjustMarkingRect('BAR', 'x', 100).ok).toBe(true);
    expect(rectOf(store.project.value as Project, 'BAR')).toMatchObject({
      x: 100,
      width: 300,
    });
    expect(model.settleHierarchy).not.toHaveBeenCalled();
    expect(model.layoutChanged).not.toHaveBeenCalled();
  });
});
