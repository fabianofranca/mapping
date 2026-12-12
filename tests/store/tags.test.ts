import { describe, expect, it } from 'vitest';
import type { Project } from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { testCatalog } from '../model/componentFixtures';
import { TAGS, tagProject } from '../support/tagProject';
import { approximateMeasurer } from '../../src/model';

// The tag actions (stage #5100, C3, decisions 28 and 29): creating a tag (also from the Details field, which assigns it)
// and assigning or unassigning one are each exactly one undo entry.

function setup(initial: Project) {
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => testCatalog(),
    measure: () => approximateMeasurer,
  });
  store.load(initial);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;
const valueOf = (store: ProjectStore, id = 'A1') =>
  current(store).annotations.find((a) => a.id === id)?.values?.topics;

/** How many undo entries exist (undoes everything and redoes). */
function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

describe('tag actions — one undo entry each', () => {
  it('createTag adds the tag with the next free color and is one entry', () => {
    const { store, actions } = setup(tagProject(1));
    const result = actions.createTag('topics', 'Layout');
    expect(result).toEqual({ ok: true, value: 'N1' });
    expect(current(store).tags).toMatchObject([
      { id: 'N1', set: 'topics', name: 'Layout' },
    ]);
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(current(store).tags).toBeUndefined();
  });

  it('createTag refuses a name the set already has, whatever the case', () => {
    const { actions } = setup(tagProject(1, TAGS));
    expect(actions.createTag('topics', 'navigation').ok).toBe(false);
  });

  it('assignTag and unassignTag are one entry each', () => {
    const { store, actions } = setup(tagProject(1, TAGS));
    expect(actions.assignTag('A1', 'topics', 'T1').ok).toBe(true);
    expect(valueOf(store)).toEqual(['T1']);
    expect(undoDepth(store)).toBe(1);
    expect(actions.assignTag('A1', 'topics', 'T2').ok).toBe(true);
    expect(valueOf(store)).toEqual(['T1', 'T2']);
    expect(undoDepth(store)).toBe(2);
    expect(actions.unassignTag('A1', 'topics', 'T1').ok).toBe(true);
    expect(valueOf(store)).toEqual(['T2']);
    expect(undoDepth(store)).toBe(3);
    store.undo();
    expect(valueOf(store)).toEqual(['T1', 'T2']);
  });

  it('createAndAssignTag, from the field, creates and assigns in one entry', () => {
    const { store, actions } = setup(tagProject(1, TAGS));
    const result = actions.createAndAssignTag('A1', 'topics', 'Layout');
    expect(result).toEqual({ ok: true, value: 'N1' });
    expect(valueOf(store)).toEqual(['N1']);
    expect(current(store).tags?.map((t) => t.name)).toContain('Layout');
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(valueOf(store) ?? null).toBeNull();
    expect(current(store).tags).toHaveLength(TAGS.length);
  });

  it('createAndAssignTag with a taken name changes nothing', () => {
    const { store, actions } = setup(tagProject(1, TAGS));
    expect(actions.createAndAssignTag('A1', 'topics', 'ERROR').ok).toBe(false);
    expect(valueOf(store) ?? null).toBeNull();
    expect(undoDepth(store)).toBe(0);
  });
});
