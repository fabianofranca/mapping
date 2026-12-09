import { cleanup, fireEvent, render, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../src/app/EditorPanel';
import { t } from '../../src/i18n';
import { findTableRow, tableRows, type Project, type TableRow } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import {
  revealTableRow,
  rowLocation,
  setFollow,
  setTableLocation,
  setTableView,
  tableLocation,
} from '../../src/store/tableWindow';
import { showToolWindow } from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { TableWindow } from '../../src/ui/table/TableWindow';
import { nestedWorld } from '../model/nestedFixtures';
import { annotationOf, createHarness, type Harness } from './harness';

// Editing every level in the Table window (NT7, decisions 6 and 25 of #4119): a nested level binds
// the level-1 actions, each gesture is one undo entry and the location follows undo and redo.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Marina Alves', 'marina@example.com');
  setFollow(false);
  setTableView('two');
  setTableLocation(null);
  showToolWindow('table');
});
afterEach(cleanup);

const OPTIONS_OF_V1 = {
  annotationId: 'P',
  fieldKey: 'variations',
  steps: [{ rowId: 'V1', column: 'options' }],
  rowId: null,
} as const;

function setup(readOnly = false) {
  const harness: Harness = createHarness(nestedWorld(), readOnly);
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  setTableLocation({ ...OPTIONS_OF_V1, steps: [...OPTIONS_OF_V1.steps] });
  render(
    <EditorContext.Provider value={harness.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  harness.ui.selection.value = { kind: 'marking', id: 'M1' };
  return { harness, user: userEvent.setup() };
}

const tree = (p: Project) => annotationOf(p, 'P').values?.variations;
const optionsOfV1 = (h: Harness): TableRow[] =>
  tableRows(findTableRow(tree(h.project()), null, 'V1')?.row.options);
const pane = (level: number) =>
  document.querySelector<HTMLElement>(`[data-level="${level}"]`)!;

describe('TableWindow nested level', () => {
  it('draws level 2 with editable cells, not as a read-only level', async () => {
    setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    expect(pane(1).querySelector('.table-readonly')).toBeNull();
    expect(within(pane(1)).getAllByRole('textbox').length).toBeGreaterThan(0);
  });

  it('edits a cell of a nested row in one undo entry; undo and redo restore it', async () => {
    const { harness, user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const input = within(pane(1)).getAllByRole('textbox')[0] as HTMLInputElement;
    expect(input.value).toBe('Black');
    await user.clear(input);
    await user.type(input, 'Red');
    fireEvent.blur(input);
    await waitFor(() => expect(optionsOfV1(harness)[0]?.value).toBe('Red'));
    expect(harness.store.undo()).toBe(true);
    expect(optionsOfV1(harness)[0]?.value).toBe('Black');
    expect(harness.store.redo()).toBe(true);
    expect(optionsOfV1(harness)[0]?.value).toBe('Red');
  });

  it('adds a row to the nested table in one undo entry', async () => {
    const { harness, user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const before = optionsOfV1(harness).map((r) => r._id);
    await user.click(within(pane(1)).getByRole('button', { name: t('typed.addRow') }));
    const after = optionsOfV1(harness).map((r) => r._id);
    expect(after).toHaveLength(before.length + 1);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(harness.store.undo()).toBe(true);
    expect(optionsOfV1(harness).map((r) => r._id)).toEqual(before);
  });

  it('removes a nested row (with its sub-rows) in one undo entry', async () => {
    const { harness, user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const menu = within(pane(1)).getAllByRole('button', {
      name: t('typed.rowActions', { row: 'Black' }),
    })[0]!;
    await user.click(menu);
    await user.click(
      await within(document.body).findByRole('menuitem', { name: /remove/i }),
    );
    await waitFor(() => expect(optionsOfV1(harness).map((r) => r._id)).toEqual(['O2']));
    expect(findTableRow(tree(harness.project()), null, 'X1')).toBeNull();
    expect(harness.store.undo()).toBe(true);
    expect(optionsOfV1(harness).map((r) => r._id)).toEqual(['O1', 'O2']);
    expect(findTableRow(tree(harness.project()), null, 'X1')).not.toBeNull();
  });

  it('moves a nested row within its own table by keyboard, one undo entry', async () => {
    const { harness } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const row = pane(1).querySelector<HTMLElement>('[data-row-id="O1"]')!;
    fireEvent.keyDown(row, { key: 'ArrowDown', altKey: true, shiftKey: true });
    expect(optionsOfV1(harness).map((r) => r._id)).toEqual(['O2', 'O1']);
    expect(harness.store.undo()).toBe(true);
    expect(optionsOfV1(harness).map((r) => r._id)).toEqual(['O1', 'O2']);
  });

  it('undoing the add of the row the location points to clamps the location', async () => {
    const { harness, user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    await user.click(within(pane(1)).getByRole('button', { name: t('typed.addRow') }));
    const added = optionsOfV1(harness)[2]!._id;
    setTableLocation({ ...OPTIONS_OF_V1, steps: [...OPTIONS_OF_V1.steps], rowId: added });
    harness.store.undo();
    await waitFor(() => expect(tableLocation.value?.rowId).toBeNull());
    expect(tableLocation.value?.steps).toEqual(OPTIONS_OF_V1.steps);
  });

  it('read-only keeps the nested cells and the add button disabled', async () => {
    setup(true);
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const input = within(pane(1)).getAllByRole('textbox')[0] as HTMLInputElement;
    expect(input.readOnly || input.disabled).toBe(true);
    expect(
      within(pane(1)).getByRole('button', { name: t('typed.addRow') }),
    ).toHaveProperty('disabled', true);
  });

  it('shows the "N rows ›" cell of a sub-table of level 2 and opens level 3', async () => {
    const { user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const open = within(pane(1)).getAllByRole('button', { name: /›|row/ });
    expect(open.length).toBeGreaterThan(0);
    const row = pane(1).querySelector('[data-row-id="O1"]')!;
    await user.click(within(row as HTMLElement).getByRole('button', { name: /1 row/ }));
    await waitFor(() => expect(tableLocation.value?.steps).toHaveLength(2));
    expect(tableLocation.value?.steps[1]).toEqual({ rowId: 'O1', column: 'extras' });
  });

  it('a pending-item link to a level-3 cell opens the window at that cell, with the focus on it', async () => {
    const { harness } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const project = harness.project();
    revealTableRow(harness.ui, project, rowLocation(project, 'P', 'variations', 'X1'), {
      column: 'note',
    });
    await waitFor(() =>
      expect(tableLocation.value?.steps).toEqual([
        { rowId: 'V1', column: 'options' },
        { rowId: 'O1', column: 'extras' },
      ]),
    );
    await waitFor(() => expect(pane(2)).not.toBeNull());
    const input = pane(2).querySelector<HTMLInputElement>('[data-row-id="X1"] input')!;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(tableLocation.value?.rowId).toBe('X1');
  });

  it('the "All in columns" view shows for a field with a nested column and draws every level', async () => {
    const { user } = setup();
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const group = document.querySelector<HTMLElement>(
      `[role="group"][aria-label="${t('tableWindow.view')}"], [role="radiogroup"][aria-label="${t('tableWindow.view')}"]`,
    );
    expect(group).not.toBeNull();
    await user.click(
      within(group!).getByRole('button', { name: t('tableWindow.viewColumns') }),
    );
    await waitFor(() =>
      expect(document.querySelector('.table-panes-columns')).not.toBeNull(),
    );
    // Level 1 (the variations) and level 2 (the options) are both drawn, each with its own add button.
    expect(document.querySelectorAll('[data-level]')).toHaveLength(2);
    expect(within(pane(0)).getByRole('button', { name: t('typed.addRow') })).toBeTruthy();
    expect(within(pane(1)).getByRole('button', { name: t('typed.addRow') })).toBeTruthy();
  });
});
