import { describe, expect, it } from 'vitest';
import { createStyle, type Project } from '../../src/model';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import {
  SPEC_ID,
  colsProject,
  ann,
  FIELD,
  withItems,
} from '../model/tableColumnsFixture';

// Column and section actions of the Table window (stage #5100, A4, decisions 16 to 19): each one is one undo entry.

function setup(initial: Project) {
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  let n = 0;
  const actions = createProjectActions(store, { newId: () => `n${++n}` });
  store.load(initial);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

const HOLDER = { annotationId: 'A1' } as const;
const rows = (p: Project) => ann(p).values?.[FIELD] as { _id: string }[];

function withRows(): Project {
  return withItems(colsProject(), [
    { _id: 'R1', name: 'One', qty: 3 },
    { _id: 'R2', name: 'Two' },
  ]);
}

describe('column actions — one undo entry each', () => {
  it('addColumn writes the list whole and is one entry', () => {
    const { store, actions } = setup(withRows());
    expect(actions.addColumn(HOLDER, FIELD).ok).toBe(true);
    const list = ann(current(store)).columns?.[FIELD] ?? [];
    expect(list.map((c) => c.name)).toEqual(['name', 'qty', 'Column 3']);
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(ann(current(store)).columns).toBeUndefined();
  });

  it('rename, retype, move and remove are one entry each; a fixed column refuses', () => {
    const { store, actions } = setup(withRows());
    actions.addColumn(HOLDER, FIELD);
    const id = (ann(current(store)).columns?.[FIELD] ?? [])[2]!.id;
    expect(actions.renameColumn(HOLDER, FIELD, id, 'Notes').ok).toBe(true);
    expect(actions.retypeColumn(HOLDER, FIELD, id, 'boolean').ok).toBe(true);
    expect(actions.moveColumn(HOLDER, FIELD, id, 0).ok).toBe(true);
    expect(actions.removeColumn(HOLDER, FIELD, id).ok).toBe(true);
    expect(undoDepth(store)).toBe(5);
    expect(actions.renameColumn(HOLDER, FIELD, 'name', 'X').ok).toBe(false);
    expect(actions.removeColumn(HOLDER, FIELD, 'name').ok).toBe(false);
    expect(undoDepth(store)).toBe(5);
  });

  it('setColumnCell edits a custom column cell and refuses a value that does not fit', () => {
    const { store, actions } = setup(withRows());
    expect(actions.setColumnCell('A1', FIELD, 'R2', 'qty', 7).ok).toBe(true);
    expect(rows(current(store))[1]).toMatchObject({ qty: 7 });
    expect(actions.setColumnCell('A1', FIELD, 'R2', 'qty', 'abc').ok).toBe(false);
    expect(actions.setColumnCell('A1', FIELD, 'R2', 'qty', null).ok).toBe(true);
    expect(rows(current(store))[1]).not.toHaveProperty('qty');
    expect(undoDepth(store)).toBe(2);
  });

  it('addSection inserts after the focused row (else at the end), and its title edits', () => {
    const { store, actions } = setup(withRows());
    const first = actions.addSection('A1', FIELD, 'New section', 'R1');
    expect(first.ok).toBe(true);
    const list = rows(current(store));
    expect(list.map((r) => r._id)).toEqual(['R1', 'n1', 'R2']);
    expect(list[1]).toMatchObject({ _section: 'New section' });
    actions.addSection('A1', FIELD, 'Last');
    expect(rows(current(store)).at(-1)).toMatchObject({ _section: 'Last' });
    expect(actions.setSectionTitle('A1', FIELD, 'n1', '  Renamed ').ok).toBe(true);
    expect(rows(current(store))[1]).toMatchObject({ _section: 'Renamed' });
    expect(actions.setSectionTitle('A1', FIELD, 'n1', '  ').ok).toBe(false);
    expect(undoDepth(store)).toBe(3);
  });

  it('a section row moves and removes like any row', () => {
    const { store, actions } = setup(withRows());
    actions.addSection('A1', FIELD, 'Part', 'R1');
    expect(actions.moveTableRow('A1', FIELD, 'n1', 0).ok).toBe(true);
    expect(rows(current(store)).map((r) => r._id)).toEqual(['n1', 'R1', 'R2']);
    expect(actions.removeTableRow('A1', FIELD, 'n1').ok).toBe(true);
    expect(rows(current(store)).map((r) => r._id)).toEqual(['R1', 'R2']);
  });

  it('a styled annotation that changes a column writes its own list; reset and detach', () => {
    let p = createStyle(
      colsProject(),
      { id: 'S1', type: { specId: SPEC_ID, typeId: 'chip' }, name: 'Base', values: {} },
      {},
    );
    p = {
      ...p,
      styles: (p.styles ?? []).map((s) => ({
        ...s,
        columns: { [FIELD]: [{ id: 'name', name: 'name', type: 'string' as const }] },
      })),
      annotations: p.annotations.map((a) => ({ ...a, style: 'S1' })),
    };
    const { store, actions } = setup(p);
    expect(actions.addColumn(HOLDER, FIELD).ok).toBe(true);
    expect(ann(current(store)).columns?.[FIELD]).toHaveLength(2);
    expect(current(store).styles?.[0]?.columns?.[FIELD]).toHaveLength(1);
    expect(actions.resetColumns('A1', FIELD).ok).toBe(true);
    expect(ann(current(store)).columns).toBeUndefined();
    expect(actions.detachStyle('A1').ok).toBe(true);
    expect(ann(current(store)).columns?.[FIELD]).toHaveLength(1);
    expect(undoDepth(store)).toBe(3);
  });

  it('a style holder writes Style.columns', () => {
    const p = createStyle(colsProject(), {
      id: 'S1',
      type: { specId: SPEC_ID, typeId: 'chip' },
      name: 'Base',
      values: {},
    });
    const { store, actions } = setup(p);
    expect(actions.addColumn({ styleId: 'S1' }, FIELD).ok).toBe(true);
    expect(current(store).styles?.[0]?.columns?.[FIELD]).toHaveLength(3);
  });
});
