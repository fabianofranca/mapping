import { describe, expect, it } from 'vitest';
import { approximateMeasurer, createStyle, type Project } from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { SPEC_ID, componentProject, testCatalog } from '../model/componentFixtures';
import { LAYER, TYPE, addChip, addStyle, ann, chipProject } from '../model/styleFixtures';

// Style actions (stage #4147, TS7, decisions 16 to 18 and 29): applying, detaching and resetting a style, and
// creating from one. Each action is exactly one undo entry.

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

/** How many undo entries exist (undoes everything and redoes). */
function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

/** Chip project with two styles and the annotation A1 (no style). */
function styled(): Project {
  let p = chipProject();
  p = addStyle(p, 'S1', { tint: '#FF0000', size: 'l', label: 'Hello' }, 'Alert');
  p = addStyle(p, 'S2', { tint: '#00FF00' }, 'Calm');
  return addChip(p, 'A1');
}

describe('style actions — one undo entry each', () => {
  it('applyStyle sets the style, clears the linked fields it sets and is one entry', () => {
    const { store, actions } = setup(styled());
    expect(actions.applyStyle('A1', 'S1')).toEqual({ ok: true, value: undefined });
    const a = ann(current(store), 'A1');
    expect(a.style).toBe('S1');
    expect(a.values?.tint).toBeNull();
    expect(a.values?.label).toBe('Hello');
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(ann(current(store), 'A1').style).toBeUndefined();
  });

  it('applyStyle refuses a style of another type without writing', () => {
    let p = styled();
    p = addStyle(p, 'SO', { tint: '#0000FF' }, 'Other', 'other');
    const { store, actions } = setup(p);
    const result = actions.applyStyle('A1', 'SO');
    expect(result).toMatchObject({ ok: false, error: 'style-type-mismatch' });
    expect(undoDepth(store)).toBe(0);
  });

  it('detachStyle writes the style values and drops the link in one entry', () => {
    const { store, actions } = setup(styled());
    actions.applyStyle('A1', 'S1');
    expect(actions.detachStyle('A1').ok).toBe(true);
    const a = ann(current(store), 'A1');
    expect(a.style).toBeUndefined();
    expect(a.values?.tint).toBe('#FF0000');
    expect(a.values?.size).toBe('l');
    expect(undoDepth(store)).toBe(2);
    store.undo();
    expect(ann(current(store), 'A1').style).toBe('S1');
  });

  it('resetStyleField clears one override in one entry; resetStyle clears all of them', () => {
    const { store, actions } = setup(styled());
    actions.applyStyle('A1', 'S1');
    actions.setFieldValue('A1', 'tint', '#123456');
    actions.setFieldValue('A1', 'size', 's');
    expect(ann(current(store), 'A1').values).toMatchObject({
      tint: '#123456',
      size: 's',
    });
    expect(actions.resetStyleField('A1', 'tint').ok).toBe(true);
    expect(ann(current(store), 'A1').values).toMatchObject({ tint: null, size: 's' });
    expect(actions.resetStyle('A1').ok).toBe(true);
    expect(ann(current(store), 'A1').values).toMatchObject({ tint: null, size: null });
    // apply, two edits, reset of one field, reset of all
    expect(undoDepth(store)).toBe(5);
    store.undo();
    expect(ann(current(store), 'A1').values?.size).toBe('s');
  });

  it('applying the style it already has resets it, still one entry', () => {
    const { store, actions } = setup(styled());
    actions.applyStyle('A1', 'S1');
    actions.setFieldValue('A1', 'tint', '#123456');
    expect(actions.applyStyle('A1', 'S1').ok).toBe(true);
    expect(ann(current(store), 'A1').values?.tint).toBeNull();
    expect(undoDepth(store)).toBe(3);
  });

  it('the actions do nothing to a project that is read only', () => {
    const { store, actions } = setup(styled());
    store.load(styled(), { readOnly: true });
    expect(actions.applyStyle('A1', 'S1')).toMatchObject({ ok: false });
    expect(ann(current(store), 'A1').style).toBeUndefined();
  });
});

describe('creating from a style (decision 16)', () => {
  it('addTypedAnnotation with a style stores the linked fields empty and copies the rest, in one entry', () => {
    const { store, actions } = setup(
      addStyle(chipProject(), 'S1', { tint: '#FF0000', label: 'Hi' }, 'Alert'),
    );
    const result = actions.addTypedAnnotation('M1', LAYER, TYPE, null, null, 'S1');
    expect(result.ok).toBe(true);
    if (!result.ok || !result.value) return;
    const a = ann(current(store), result.value);
    expect(a.style).toBe('S1');
    expect(a.values?.tint).toBeNull();
    expect(a.values?.label).toBe('Hi');
    expect(undoDepth(store)).toBe(1);
  });

  it('addComponent with a style creates the instance already using it, in one entry', () => {
    let p = componentProject();
    p = createStyle(
      p,
      {
        id: 'ST',
        type: { specId: SPEC_ID, typeId: 'text' },
        name: 'Loud',
        values: { kind: 'b', label: 'Shout' },
      },
      {},
    );
    const { store, actions } = setup(p);
    const result = actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      style: 'ST',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const a = current(store).annotations.find(
      (x) => x.markingId === result.value.markingId,
    );
    expect(a?.style).toBe('ST');
    expect(a?.values?.kind).toBeNull();
    expect(a?.values?.label).toBe('Shout');
    expect(undoDepth(store)).toBe(1);
  });
});
