// The draft of the merge review's Edit (stage #5731, decisions 75, 77 and 80): a project store in memory.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createTag,
  parseSpecText,
  setFieldValue,
  type Change,
  type JsonValue,
  type Project,
} from '../../src/model';
import { createEditDraft } from '../../src/store/editDraft';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { emptyProject } from '../model/fixtures';

const SPEC = 'tests/fixtures/merge-fields/merge-fields.spec.json';

function project(): Project {
  const parsed = parseSpecText(readFileSync(SPEC, 'utf8'));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  for (const id of ['M1', 'M2']) {
    p = createMarking(p, {
      id,
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
  }
  p = createTag(p, { id: 'T1', set: 'topics', name: 'one', color: '#1E88E5' });
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: 'merge-fields', typeId: 'all' },
  });
  p = addAnnotation(p, {
    id: 'F1',
    markingId: 'M2',
    layerId: p.layers.find((l) => !l.spec)?.id ?? 'L1',
    name: 'Free',
    entries: [{ id: 'FE1', key: 'k', value: 'v' }],
  });
  p = setFieldValue(p, 'A1', 'text', 'ours');
  return setFieldValue(p, 'A1', 'count', 3);
}

const change = (
  entity: 'marking' | 'annotation',
  entityId: string,
  field: string,
  to: JsonValue = null,
): Change => ({
  id: 'c1',
  kind: 'update',
  entity,
  entityId,
  imageId: null,
  markingId: null,
  field,
  from: null,
  to,
});

const values = (key: string, to: JsonValue = null) =>
  change('annotation', 'A1', `values.${key}`, to);

function draftOf(p: Project, c: Change, start: JsonValue | undefined) {
  const draft = createEditDraft(p, c, start);
  if (!draft) throw new Error('no draft');
  return draft;
}

describe('createEditDraft', () => {
  it('starts from the value given: the saved edit, else ours, else empty', () => {
    const p = project();
    expect(draftOf(p, values('text'), 'saved').value.value).toBe('saved');
    expect(draftOf(p, values('text'), 'ours').value.value).toBe('ours');
    expect(draftOf(p, values('text'), undefined).value.value).toBeNull();
    expect(draftOf(p, change('marking', 'M1', 'name'), undefined).value.value).toBe('');
    expect(draftOf(p, change('marking', 'M1', 'name'), 'Door').value.value).toBe('Door');
  });

  it('gives the value Details would have stored', () => {
    const p = project();
    const details = createProjectStore();
    details.load(p);
    const actions = createProjectActions(details);
    const draft = draftOf(p, values('count'), 3);
    for (const store of [actions, draft.actions]) {
      store.setFieldValue('A1', ['count'], 7.5);
    }
    expect(draft.value.value).toBe(
      details.project.value?.annotations.find((a) => a.id === 'A1')?.values?.count,
    );
    draft.actions.setFieldValue('A1', ['text'], null);
    const name = draftOf(p, change('marking', 'M1', 'name'), 'a');
    name.actions.renameMarking('M1', '  Door  ');
    expect(name.value.value).toBe('Door');
  });

  it('edits only the value of a pair', () => {
    const p = project();
    const to = { id: 'FE1', key: 'theirs-k', value: 'theirs' };
    const c = change('annotation', 'F1', 'entries.FE1', to);
    const draft = draftOf(p, c, { id: 'FE1', key: 'k', value: 'ours' });
    draft.actions.updateEntry('F1', 'FE1', { key: 'k', value: 'mine' });
    expect(draft.value.value).toEqual({ ...to, value: 'mine' });
  });

  it('has a draft for a table, and none for an entity that is gone', () => {
    const p = project();
    // Decision 85 of #5731: a table is edited in the Table window, over its draft.
    expect(createEditDraft(p, values('rows'), undefined)).not.toBeNull();
    expect(
      createEditDraft(p, change('annotation', 'GONE', 'values.text'), 'x'),
    ).toBeNull();
  });

  it('changes only the draft: the project given and its history stay as they were', () => {
    const p = project();
    const before = structuredClone(p);
    const app = createProjectStore();
    app.load(p);
    const draft = draftOf(p, values('text'), 'ours');
    draft.actions.setFieldValue('A1', ['text'], 'mine');
    expect(draft.value.value).toBe('mine');
    expect(p).toEqual(before);
    expect(app.project.value).toBe(p);
    expect(app.canUndo.value).toBe(false);
  });
});
