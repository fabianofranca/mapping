import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../../src/app/EditorPanel';
import { t } from '../../../src/i18n';
import {
  addTypedAnnotation,
  applySpecialization,
  buildMergeProposal,
  createMarking,
  createStyle,
  mergeProjects,
  parseSpecText,
  specFiles,
  type JsonValue,
  type Project,
  type Proposal,
  type TypedValues,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import {
  setFollow,
  setTableLocation,
  tableLocation,
} from '../../../src/store/tableWindow';
import { hideToolWindow, isToolWindowOpen } from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { TableWindow } from '../../../src/ui/table/TableWindow';
import { emptyProject } from '../../model/fixtures';
import { colsSpec } from '../../model/tableColumnsFixture';
import { openAllFields, showReviewPanel, type ReviewHarness } from './reviewHarness';

// Edit of a conflicting table in the Table window, as a draft (stage #5731, decisions 84 to 88).

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
  setFollow(true);
  setTableLocation(null);
  hideToolWindow('table');
});
afterEach(cleanup);

const SPEC = JSON.stringify({
  format: 'mapping-spec',
  formatVersion: 46,
  id: 'tables',
  name: 'Tables',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'all',
          name: 'All',
          fields: [
            {
              key: 'rows',
              type: 'table',
              columns: [
                { key: 'name', type: 'string' },
                {
                  key: 'meta',
                  type: 'object',
                  fields: [{ key: 'width', type: 'number' }],
                },
                {
                  key: 'parts',
                  type: 'table',
                  columns: [{ key: 'label', type: 'string' }],
                },
              ],
            },
            {
              key: 'other',
              type: 'table',
              columns: [{ key: 'name', type: 'string' }],
            },
          ],
        },
      ],
    },
  ],
});

const row = (id: string, name: string, width = 1): JsonValue => ({
  _id: id,
  name,
  meta: { width },
  parts: [{ _id: `${id}p`, label: 'x' }],
});

function seed(specText: string, typeId: string): Project {
  const parsed = parseSpecText(specText);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, { newId: () => 'LUI' });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'LUI',
    type: { specId: parsed.spec.id, typeId },
  });
}

const setFieldValue = (
  p: Project,
  id: string,
  key: string,
  value: JsonValue,
): Project => ({
  ...p,
  annotations: p.annotations.map((a) => {
    if (a.id !== id) return a;
    const values: Record<string, unknown> = { ...a.values, [key]: value };
    if (value === null) delete values[key];
    return { ...a, values: values as TypedValues };
  }),
});

interface Scenario {
  readonly project: Project;
  readonly proposal: Proposal;
}

function conflict(
  start: Project,
  key: string,
  ours: JsonValue,
  theirs: JsonValue,
): Scenario {
  const result = mergeProjects(
    start,
    setFieldValue(start, 'A1', key, ours),
    setFieldValue(start, 'A1', key, theirs),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
  };
  return { project: result.project, proposal };
}

const tableConflict = () => {
  const base = setFieldValue(seed(SPEC, 'all'), 'A1', 'other', [
    { _id: 'o1', name: 'kept' },
  ]);
  return conflict(
    setFieldValue(base, 'A1', 'rows', [row('r1', 'base')]),
    'rows',
    [row('r1', 'ours'), row('r2', 'second')],
    [row('r1', 'theirs')],
  );
};

async function show(s: Scenario) {
  const h = await showReviewPanel(
    {
      project: s.project,
      proposals: [s.proposal],
      files: Object.fromEntries(specFiles(s.project)),
    },
    { level: 'item', id: 'M1' },
  );
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  render(
    <EditorContext.Provider value={h.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  return h;
}

const editor = () => document.querySelector<HTMLElement>('[data-merge-edit]');
const editLine = () => screen.getAllByRole('radio')[2]!;
const openEdit = () => act(() => editLine().click());
const press = (name: string, root: HTMLElement) =>
  act(() => within(root).getByRole<HTMLButtonElement>('button', { name }).click());
const openTable = () => press(t('tableWindow.open'), editor()!);

const win = () => document.querySelector<HTMLElement>('.table-window')!;
const rowIds = (level = 0) =>
  [...win().querySelectorAll(`.table-pane[data-level="${level}"] [data-row-id]`)].map(
    (r) => r.getAttribute('data-row-id'),
  );
const cell = (rowId: string) =>
  win().querySelector<HTMLInputElement>(
    `[data-row-id="${rowId}"] [data-cell-value] input`,
  )!;
const commit = (input: HTMLInputElement, value: string) => {
  fireEvent.input(input, { target: { value } });
  fireEvent.change(input);
};
const rowMenu = (rowId: string, item: string) => {
  const actions = win().querySelector<HTMLButtonElement>(
    `[data-row-id="${rowId}"] .grid-row-actions button, [data-row-id="${rowId}"] button[aria-haspopup]`,
  )!;
  act(() => actions.click());
  act(() => screen.getByRole('menuitem', { name: item }).click());
};
const addRow = () => press(t('typed.addRow'), win());
const draftLine = () => win().textContent?.includes(t('review.merge.edit.tableLine'));
const decisionValue = (h: ReviewHarness) =>
  Object.values(h.review.derived.proposal.value?.decisions ?? {})[0]?.value as
    Record<string, unknown>[] | undefined;
const committedRows = (h: ReviewHarness) =>
  h.context.store.committed.value?.annotations.find((a) => a.id === 'A1')?.values?.rows;

describe('Edit of a conflicting table', () => {
  it('shows the row count and Open table, which opens the window on the draft', async () => {
    await show(tableConflict());
    // Decision 87: before Edit, the merge review already says Open table.
    openAllFields();
    expect(
      screen.getAllByRole('button', { name: t('tableWindow.open') }),
    ).not.toHaveLength(0);
    expect(screen.queryByRole('button', { name: t('tableWindow.edit') })).toBeNull();
    openEdit();
    expect(editor()!.textContent).toContain(t('typed.rowsMany', { count: 2 }));
    openTable();
    expect(isToolWindowOpen('table')).toBe(true);
    expect(tableLocation.value).toMatchObject({ annotationId: 'A1', fieldKey: 'rows' });
    await waitFor(() => expect(rowIds()).toEqual(['r1', 'r2']));
    expect(draftLine()).toBe(true);
    expect(cell('r1').value).toBe('ours');
    expect(cell('r1').readOnly || cell('r1').disabled).toBe(false);
  });

  it('a cell, a row added, moved and removed change only the draft, and Save writes the rows', async () => {
    const h = await show(tableConflict());
    const before = committedRows(h);
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['r1', 'r2']));
    commit(cell('r1'), 'mine');
    addRow();
    await waitFor(() => expect(rowIds()).toHaveLength(3));
    const added = rowIds()[2]!;
    commit(cell(added), 'third');
    rowMenu('r2', t('typed.moveRowUp'));
    await waitFor(() => expect(rowIds()).toEqual(['r2', 'r1', added]));
    rowMenu('r2', t('typed.removeRow'));
    await waitFor(() => expect(rowIds()).toEqual(['r1', added]));
    expect(editor()!.textContent).toContain(t('typed.rowsMany', { count: 2 }));
    expect(committedRows(h)).toEqual(before);
    await act(async () => press('Save', editor()!));
    await waitFor(() => expect(decisionValue(h)).toBeDefined());
    expect(decisionValue(h)!.map((r) => r.name)).toEqual(['mine', 'third']);
  });

  it('a nested table and an object cell change only the draft', async () => {
    const h = await show(tableConflict());
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toContain('r1'));
    act(() => cell('r1').focus());
    const width = win().querySelector<HTMLInputElement>('.table-aside input')!;
    commit(width, '7');
    act(() =>
      win()
        .querySelector<HTMLButtonElement>('[data-row-id="r1"] .grid-cell-sub button')!
        .click(),
    );
    await waitFor(() => expect(rowIds(1)).toEqual(['r1p']));
    commit(cell('r1p'), 'nested');
    await act(async () => press('Save', editor()!));
    await waitFor(() => expect(decisionValue(h)).toBeDefined());
    expect(decisionValue(h)![0]).toMatchObject({
      meta: { width: 7 },
      parts: [{ _id: 'r1p', label: 'nested' }],
    });
  });

  it('says in the window why an invalid value cannot be saved', async () => {
    await show(tableConflict());
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toContain('r1'));
    act(() => cell('r1').focus());
    const width = win().querySelector<HTMLInputElement>('.table-aside input')!;
    commit(width, 'abc');
    await waitFor(() =>
      expect(editor()!.querySelector('[role="alert"], .field-error')).not.toBeNull(),
    );
    const message = editor()!.querySelector('[role="alert"], .field-error')!.textContent!;
    expect(win().textContent).toContain(message);
  });

  it('Cancel drops the changes and the window goes back to read only', async () => {
    const h = await show(tableConflict());
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['r1', 'r2']));
    commit(cell('r1'), 'mine');
    press('Cancel', editor()!);
    await waitFor(() => expect(draftLine()).toBe(false));
    expect(cell('r1').readOnly || cell('r1').disabled).toBe(true);
    expect(cell('r1').value).not.toBe('mine');
    expect(decisionValue(h)).toBeUndefined();
    // Edit again starts from ours: nothing of the dropped draft is left.
    openEdit();
    await waitFor(() => expect(cell('r1').value).toBe('ours'));
  });

  it('every other table stays read only', async () => {
    await show(tableConflict());
    openEdit();
    openTable();
    await waitFor(() => expect(draftLine()).toBe(true));
    act(() => screen.getByRole('tab', { name: /other/i }).click());
    await waitFor(() => expect(rowIds()).toEqual(['o1']));
    expect(draftLine()).toBe(false);
    expect(cell('o1').readOnly || cell('o1').disabled).toBe(true);
  });

  it('counts the rows of a sectioned table apart from its sections', async () => {
    const start = seed(JSON.stringify(colsSpec()), 'chip');
    await show(
      conflict(
        start,
        'items',
        [
          { _id: 'x1', _section: 'Top' },
          { _id: 'r1', name: 'ours' },
        ],
        [{ _id: 'r1', name: 'theirs' }],
      ),
    );
    openEdit();
    expect(editor()!.textContent).toContain('1 row · 1 section');
  });

  it('the column actions are off, and sections stay editable', async () => {
    const start = seed(JSON.stringify(colsSpec()), 'chip');
    await show(
      conflict(
        start,
        'items',
        [{ _id: 'r1', name: 'ours' }],
        [{ _id: 'r1', name: 'theirs' }],
      ),
    );
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['r1']));
    expect(
      within(win()).queryByRole('button', { name: t('typed.addColumn') }),
    ).toBeNull();
    expect(win().querySelector('.grid-head button[aria-haspopup]')).toBeNull();
    expect(
      within(win()).getByRole('button', { name: t('typed.addSection') }),
    ).toBeTruthy();
  });

  // Returns the merge scenario of a linked table that follows its style, `[]` being how that is stored.
  const linkedConflict = (ours: JsonValue) => {
    const spec = JSON.stringify(
      colsSpec((s) => {
        s.layers[0].annotationTypes[0].fields[1].appearance = true;
      }),
    );
    let start = seed(spec, 'chip');
    start = createStyle(start, {
      id: 'S1',
      name: 'Std',
      type: { specId: 'cols', typeId: 'chip' },
      values: { plain: [{ _id: 's1', text: 'styled' }] },
    });
    start = {
      ...start,
      annotations: start.annotations.map((a) =>
        a.id === 'A1' ? { ...a, style: 'S1' } : a,
      ),
    };
    start = setFieldValue(start, 'A1', 'plain', [{ _id: 'b1', text: 'base' }]);
    return conflict(start, 'plain', ours, [{ _id: 't1', text: 'theirs' }]);
  };

  it('a stored empty list that follows its style is edited over the style’s rows', async () => {
    await show(linkedConflict([]));
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['s1']));
    expect(cell('s1').readOnly || cell('s1').disabled).toBe(false);
  });

  it('removing the last row of a style-linked draft does not bring the style back', async () => {
    await show(linkedConflict([{ _id: 'r1', text: 'ours' }]));
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['r1']));
    rowMenu('r1', t('typed.removeRow'));
    await waitFor(() => expect(rowIds()).toEqual([]));
    expect(
      within(win()).getByRole('button', { name: t('typed.addRow') }),
    ).not.toHaveProperty('disabled', true);
  });

  it('Ctrl+Z in the draft window undoes the draft, not the project', async () => {
    const h = await show(tableConflict());
    const undo = vi.spyOn(h.context.store, 'undo');
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['r1', 'r2']));
    rowMenu('r2', t('typed.removeRow'));
    await waitFor(() => expect(rowIds()).toEqual(['r1']));
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', ctrlKey: true });
    await waitFor(() => expect(rowIds()).toEqual(['r1', 'r2']));
    expect(undo).not.toHaveBeenCalled();
    fireEvent.keyDown(win(), { key: 'y', code: 'KeyY', ctrlKey: true });
    await waitFor(() => expect(rowIds()).toEqual(['r1']));
  });

  it('the top-row 1 and 2 of another layout stay in the draft', async () => {
    const h = await show(tableConflict());
    openEdit();
    openTable();
    await waitFor(() => expect(draftLine()).toBe(true));
    fireEvent.keyDown(win(), { key: '&', code: 'Digit1' });
    expect(h.review.drafts.value.size).toBe(1);
  });

  it('a draft whose conflict is gone leaves the window read only', async () => {
    // A second conflict (`other`) keeps the proposal open after the first is applied.
    const start = setFieldValue(
      setFieldValue(seed(SPEC, 'all'), 'A1', 'rows', [row('r1', 'base')]),
      'A1',
      'other',
      [{ _id: 'o1', name: 'base' }],
    );
    const both = (rows: string, other: string) =>
      setFieldValue(
        setFieldValue(start, 'A1', 'rows', [row('r1', rows)]),
        'A1',
        'other',
        [{ _id: 'o1', name: other }],
      );
    const result = mergeProjects(start, both('ours', 'ours'), both('theirs', 'theirs'));
    if ('refused' in result) throw new Error('merge refused');
    const h = await show({
      project: result.project,
      proposal: {
        ...buildMergeProposal(result, {
          id: 'P1',
          createdAt: '2026-11-29T12:00:00.000Z',
        }),
        baseRevision: 3,
      },
    });
    openEdit();
    openTable();
    await waitFor(() => expect(draftLine()).toBe(true));
    // A bulk choice keeps the draft (decision 81); applying it leaves nothing to decide on the field.
    const id = [...h.review.drafts.value.keys()][0]!;
    await act(async () => {
      await h.review.decideMany([{ level: 'change', id }], 'accepted');
      await h.review.apply();
    });
    expect(h.review.drafts.value.size).toBe(1);
    expect(h.review.derived.proposal.value?.status).toBe('open');
    await waitFor(() => expect(draftLine()).toBe(false));
  });

  it('a table that follows its style is edited over the style’s rows', async () => {
    // A table is copied by default: `appearance: true` links it, so an empty one follows the style.
    const spec = JSON.stringify(
      colsSpec((s) => {
        s.layers[0].annotationTypes[0].fields[1].appearance = true;
      }),
    );
    let start = seed(spec, 'chip');
    start = createStyle(start, {
      id: 'S1',
      name: 'Std',
      type: { specId: 'cols', typeId: 'chip' },
      values: { plain: [{ _id: 's1', text: 'styled' }] },
    });
    start = {
      ...start,
      annotations: start.annotations.map((a) =>
        a.id === 'A1' ? { ...a, style: 'S1' } : a,
      ),
    };
    await show(conflict(start, 'plain', null, [{ _id: 't1', text: 'theirs' }]));
    openEdit();
    openTable();
    await waitFor(() => expect(rowIds()).toEqual(['s1']));
    expect(cell('s1').readOnly || cell('s1').disabled).toBe(false);
  });
});
