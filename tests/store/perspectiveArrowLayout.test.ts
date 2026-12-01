import { describe, expect, it } from 'vitest';
import { setArrowLocked, type Perspective, type Project } from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { NOW } from '../model/fixtures';
import { arrowProject } from '../model/arrowFixtures';
import { viewOf } from './perspectiveHarness';

// Arrow layout per perspective in the store (stage #2798, AP2, decisions 5 to 7): with a perspective open the
// style, the route and the sides of an arrow go to that perspective's entry (`perspectives[].arrows`), never to
// `arrows[]`; changing an end's marking stays a project change; the lock freezes everything; "Use Full's layout"
// removes the entry. Fixture: `arrowProject` (arrow `r1` from a1 to a3, both in container A) seen by the
// perspective `V`, which shows only A.

function world(locked = false): Project {
  const base = arrowProject();
  const view = viewOf(base, { root: 'A', at: { x: 0, y: 0 } });
  const withView = { ...base, perspectives: [view] };
  return locked ? setArrowLocked(withView, 'r1', true) : withView;
}

function setup(open: string | null = 'V', project: Project = world()) {
  let clock = 0;
  const store = createProjectStore({
    now: () => new Date(Date.parse(NOW) + ++clock * 1000).toISOString(),
  });
  const actions = createProjectActions(store, {
    newId: () => 'X',
    perspective: () => open,
  });
  store.load(project);
  return { store, actions };
}

type Store = ReturnType<typeof createProjectStore>;

const project = (store: Store): Project => {
  if (!store.project.value) throw new Error('no project');
  return store.project.value;
};
const arrow = (store: Store) => project(store).arrows.find((a) => a.id === 'r1')!;
const perspective = (store: Store): Perspective =>
  project(store).perspectives.find((x) => x.id === 'V')!;
const entry = (store: Store) => perspective(store).arrows?.find((e) => e.arrow === 'r1');

describe('store: arrow layout in a perspective', () => {
  it('setArrowStyle writes the entry and leaves arrows[] as it was', () => {
    const { store, actions } = setup();
    const before = arrow(store);
    expect(actions.setArrowStyle('r1', 'elbow').ok).toBe(true);
    expect(arrow(store)).toEqual(before);
    // The first edit copied what the perspective showed and applied the edit.
    expect(entry(store)).toEqual({
      arrow: 'r1',
      fromSide: before.fromSide,
      toSide: before.toSide,
      points: before.points,
      style: 'elbow',
    });
    expect(store.revision.value).toBe(1);
  });

  it('setArrowRoute no longer refuses with principal-only: it writes the entry', () => {
    const { store, actions } = setup();
    const before = arrow(store);
    expect(actions.setArrowRoute('r1', [{ x: 500, y: 100 }])).toEqual({
      ok: true,
      value: undefined,
    });
    expect(arrow(store)).toEqual(before);
    expect(entry(store)?.points).toEqual([{ x: 500, y: 100 }]);
    expect(entry(store)?.style).toBe(before.style);
  });

  it('setArrowRoute refuses a point that is not finite and writes nothing', () => {
    const { store, actions } = setup();
    expect(actions.setArrowRoute('r1', [{ x: Number.NaN, y: 1 }])).toEqual({
      ok: false,
      error: 'invalid-arrow-route',
    });
    expect(entry(store)).toBeUndefined();
  });

  it('setArrowEndpoint with the same marking writes only the entry side of that end', () => {
    const { store, actions } = setup();
    const before = arrow(store);
    expect(actions.setArrowEndpoint('r1', 'to', before.to, 'left').ok).toBe(true);
    expect(arrow(store)).toEqual(before);
    expect(entry(store)).toMatchObject({ toSide: 'left', fromSide: before.fromSide });
  });

  it('the next edits change only the fields they name', () => {
    const { store, actions } = setup();
    actions.setArrowStyle('r1', 'straight');
    actions.setArrowRoute('r1', [{ x: 500, y: 100 }]);
    expect(entry(store)).toMatchObject({
      style: 'straight',
      points: [{ x: 500, y: 100 }],
    });
    expect(perspective(store).arrows).toHaveLength(1);
  });

  it('in Full the same actions write arrows[] as today', () => {
    const { store, actions } = setup(null);
    actions.setArrowStyle('r1', 'elbow');
    actions.setArrowRoute('r1', [{ x: 500, y: 100 }]);
    actions.setArrowEndpoint('r1', 'to', arrow(store).to, 'left');
    expect(arrow(store)).toMatchObject({
      style: 'elbow',
      points: [{ x: 500, y: 100 }],
      toSide: 'left',
    });
    expect(entry(store)).toBeUndefined();
  });

  it('an edit with no change writes nothing and leaves no undo entry', () => {
    const { store, actions } = setup();
    expect(actions.setArrowStyle('r1', arrow(store).style).ok).toBe(true);
    expect(entry(store)).toBeUndefined();
    expect(store.canUndo.value).toBe(false);
  });

  it('each edit is one undo entry and Ctrl+Z restores the previous state', () => {
    const { store, actions } = setup();
    actions.setArrowStyle('r1', 'elbow');
    expect(store.undo()).toBe(true);
    expect(entry(store)).toBeUndefined();
    expect(store.redo()).toBe(true);
    expect(entry(store)?.style).toBe('elbow');
  });

  it('a waypoint drag in a perspective is one undo entry', () => {
    const { store, actions } = setup();
    actions.beginGesture();
    expect(actions.previewArrowRoute('r1', [{ x: 400, y: 100 }]).ok).toBe(true);
    expect(actions.previewArrowRoute('r1', [{ x: 450, y: 120 }]).ok).toBe(true);
    expect(actions.previewArrowRoute('r1', [{ x: 500, y: 140 }]).ok).toBe(true);
    actions.commitGesture();
    expect(entry(store)?.points).toEqual([{ x: 500, y: 140 }]);
    expect(store.undo()).toBe(true);
    expect(entry(store)).toBeUndefined();
    expect(store.canUndo.value).toBe(false);
  });

  it('a tip drag to another side in a perspective is one undo entry', () => {
    const { store, actions } = setup();
    const before = arrow(store);
    actions.beginGesture();
    actions.previewArrowEndpoint('r1', 'to', before.to, 'top');
    actions.previewArrowEndpoint('r1', 'to', before.to, 'left');
    actions.commitGesture();
    expect(arrow(store)).toEqual(before);
    expect(entry(store)?.toSide).toBe('left');
    expect(store.undo()).toBe(true);
    expect(entry(store)).toBeUndefined();
    expect(store.canUndo.value).toBe(false);
  });

  it('a different marking writes arrows[] and the entry side of that end, in one undo entry', () => {
    const { store, actions } = setup();
    actions.setArrowStyle('r1', 'elbow'); // the perspective now has an entry
    const result = actions.setArrowEndpoint('r1', 'to', 'a2', 'right');
    expect(result.ok).toBe(true);
    expect(arrow(store)).toMatchObject({ to: 'a2', toSide: 'right' });
    expect(entry(store)).toMatchObject({ toSide: 'right', style: 'elbow' });
    expect(store.undo()).toBe(true);
    expect(arrow(store).to).toBe('a3');
    expect(entry(store)).toMatchObject({ toSide: null, style: 'elbow' });
  });

  it('a different marking with no entry in the perspective writes only arrows[]', () => {
    const { store, actions } = setup();
    actions.setArrowEndpoint('r1', 'to', 'a2', 'right');
    expect(arrow(store)).toMatchObject({ to: 'a2', toSide: 'right' });
    expect(entry(store)).toBeUndefined();
  });

  it('useFullArrowLayout removes the entry in one undo entry and Ctrl+Z brings it back', () => {
    const { store, actions } = setup();
    actions.setArrowStyle('r1', 'elbow');
    const saved = entry(store);
    expect(actions.useFullArrowLayout('r1').ok).toBe(true);
    expect(entry(store)).toBeUndefined();
    expect(perspective(store).arrows).toBeUndefined();
    expect(store.undo()).toBe(true);
    expect(entry(store)).toEqual(saved);
  });

  it('useFullArrowLayout without an entry changes nothing and leaves no undo entry', () => {
    const { store, actions } = setup();
    const revision = store.revision.value;
    expect(actions.useFullArrowLayout('r1').ok).toBe(true);
    expect(store.revision.value).toBe(revision);
    expect(store.canUndo.value).toBe(false);
  });

  it('useFullArrowLayout in Full does nothing', () => {
    const { store, actions } = setup(null);
    expect(actions.useFullArrowLayout('r1').ok).toBe(true);
    expect(store.canUndo.value).toBe(false);
  });

  it('the lock freezes the layout in the perspective: every edit and useFullArrowLayout return locked', () => {
    const own = setup();
    own.actions.setArrowStyle('r1', 'elbow');
    // An entry exists, then the arrow gets locked.
    const lockedProject = setArrowLocked(project(own.store), 'r1', true);
    const { store, actions } = setup('V', lockedProject);
    const locked = { ok: false, error: 'locked' };
    expect(actions.setArrowStyle('r1', 'straight')).toEqual(locked);
    expect(actions.setArrowRoute('r1', [{ x: 1, y: 1 }])).toEqual(locked);
    expect(actions.setArrowEndpoint('r1', 'to', 'a3', 'left')).toEqual(locked);
    expect(actions.setArrowEndpoint('r1', 'to', 'a2', null)).toEqual(locked);
    expect(actions.useFullArrowLayout('r1')).toEqual(locked);
    expect(entry(store)?.style).toBe('elbow');
  });

  it('the lock also refuses the first edit (no entry yet)', () => {
    const { store, actions } = setup('V', world(true));
    expect(actions.setArrowStyle('r1', 'elbow')).toEqual({ ok: false, error: 'locked' });
    expect(entry(store)).toBeUndefined();
  });

  it('the review keeps refusing with reviewing', () => {
    const { store, actions } = setup();
    store.setReviewing('P1');
    const reviewing = { ok: false, error: 'reviewing' };
    expect(actions.setArrowStyle('r1', 'elbow')).toEqual(reviewing);
    expect(actions.setArrowRoute('r1', [{ x: 1, y: 1 }])).toEqual(reviewing);
    expect(actions.setArrowEndpoint('r1', 'to', 'a3', 'left')).toEqual(reviewing);
    expect(actions.useFullArrowLayout('r1')).toEqual(reviewing);
    expect(entry(store)).toBeUndefined();
  });
});
