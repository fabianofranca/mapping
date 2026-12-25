import { describe, expect, it } from 'vitest';
import { mirrorsOf, type Project } from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { NOW } from '../model/fixtures';
import { pagesProject } from './pageHarness';

// Store action `createMirror` and the deletion of an original (stage #5513 MI6, decisions 12 and 18):
// one undo entry each.

function setup() {
  const store: ProjectStore = createProjectStore({ now: () => NOW });
  let n = 0;
  const actions = createProjectActions(store, { newId: () => `N${++n}` });
  store.load(pagesProject());
  const project = () => store.committed.peek() as Project;
  const ids = (id: string) => mirrorsOf(project(), id).map((c) => c.id);
  return { store, actions, project, ids };
}

describe('mirror actions', () => {
  it('createMirror writes ONE undo entry, to the right of the original on its page', () => {
    const s = setup();
    const result = s.actions.createMirror('I1');
    expect(result).toEqual({ ok: true, value: 'N1' });
    expect(s.ids('I1')).toEqual(['N1']);
    const [original, , , mirror] = s.project().containers;
    expect(mirror?.pageId).toBe(original?.pageId);
    expect(mirror?.placement.scale).toBe(original?.placement.scale);
    expect(mirror?.placement.x).toBeGreaterThan(original?.placement.x ?? Infinity);
    s.store.undo();
    expect(s.ids('I1')).toEqual([]);
    expect(s.store.canUndo.value).toBe(false);
  });

  it('createMirror on a mirror mirrors the same original, never a chain', () => {
    const s = setup();
    s.actions.createMirror('I1');
    s.actions.createMirror('N1');
    expect(s.ids('I1')).toEqual(['N1', 'N2']);
    expect(s.ids('N1')).toEqual([]);
  });

  it('deleting an original takes its mirrors in ONE entry and undo brings them back', () => {
    const s = setup();
    s.actions.createMirror('I1');
    s.actions.createMirror('I1');
    const before = s.project();
    expect(s.actions.removeContainer('I1').ok).toBe(true);
    expect(s.project().containers.map((c) => c.id)).toEqual(['I2', 'I3']);
    s.store.undo();
    expect(s.ids('I1')).toEqual(['N1', 'N2']);
    expect(s.project()).toEqual(before);
  });
});
