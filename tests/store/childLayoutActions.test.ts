import { describe, expect, it } from 'vitest';
import {
  addContainer,
  createMarking,
  type Perspective,
  type Project,
} from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { NOW, emptyProject } from '../model/fixtures';

// The child's own layout (stage #5491, A1): the `setChildLayout` store action is one undo entry and is Main only.

function project(perspectives: readonly Perspective[] = []): Project {
  let p = addContainer(emptyProject(), {
    id: 'I1',
    file: 'images/a.png',
    width: 1000,
    height: 1000,
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 100 },
  });
  return { ...p, perspectives };
}

function setup(p: Project, perspective: string | null = null) {
  const store = createProjectStore({ now: () => NOW });
  const actions = createProjectActions(store, {
    newId: () => 'id',
    perspective: () => perspective,
  });
  store.load(p);
  const marking = () => {
    const m = store.project.value?.markings.find((x) => x.id === 'M1');
    if (!m) throw new Error('M1');
    return m;
  };
  return { store, actions, marking };
}

describe('setChildLayout', () => {
  it('sets and clears the keys, one undo entry each', () => {
    const { store, actions, marking } = setup(project());
    expect(actions.setChildLayout('M1', { align: 'end', weight: 2 }).ok).toBe(true);
    expect(marking().align).toBe('end');
    expect(marking().weight).toBe(2);
    expect(actions.setChildLayout('M1', { align: null }).ok).toBe(true);
    expect('align' in marking()).toBe(false);
    expect(store.undo()).toBe(true);
    expect(marking().align).toBe('end');
    expect(store.undo()).toBe(true);
    expect(store.canUndo.value).toBe(false);
    expect(marking().align).toBeUndefined();
  });

  it('refuses a value outside the set and changes nothing', () => {
    const { store, actions } = setup(project());
    const before = store.project.value;
    const result = actions.setChildLayout('M1', { span: 0 });
    expect(result.ok).toBe(false);
    expect(store.project.value).toBe(before);
  });

  it('refuses with principal-only when a perspective is open', () => {
    const view: Perspective = {
      id: 'P',
      name: 'View',
      items: [{ root: 'I1', x: 0, y: 0 }],
    };
    const { store, actions } = setup(project([view]), 'P');
    const before = store.project.value;
    expect(actions.setChildLayout('M1', { align: 'end' })).toEqual({
      ok: false,
      error: 'principal-only',
    });
    expect(store.project.value).toBe(before);
  });
});
