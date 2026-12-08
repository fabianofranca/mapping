import { cleanup, render, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../src/app/EditorPanel';
import { buildReference, focusedPropertyTarget } from '../../src/app/itemClipboard';
import { t } from '../../src/i18n';
import { findTableRow, setFieldValue, type Project } from '../../src/model';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { locale } from '../../src/store/settings';
import { setFollow, setTableLocation, setTableView } from '../../src/store/tableWindow';
import { showToolWindow } from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { TableWindow } from '../../src/ui/table/TableWindow';
import { nestedWorld } from '../model/nestedFixtures';
import { annotationOf, createHarness, type Harness } from './harness';

const written = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('../../src/utils/clipboard', () => ({
  writeClipboardText: (text: string) => {
    written.texts.push(text);
    return Promise.resolve(true);
  },
  writeClipboardPng: () => Promise.resolve(true),
}));

// A nested level's row menu, broken-references confirmation, pending items, received references and copy of the
// reference (NT7, decision 25 of #4119): the same actions as level 1, over a row of the field's tree.

beforeEach(() => {
  localStorage.clear();
  written.texts.length = 0;
  locale.value = 'en-US';
  clearIdentity();
  setIdentity('Marina Alves', 'marina@example.com');
  setFollow(false);
  setTableView('two');
  showToolWindow('table');
});
afterEach(cleanup);

type Step = { rowId: string; column: string };
const OPTIONS_OF_V1: Step[] = [{ rowId: 'V1', column: 'options' }];

/** `nestedWorld()` where the chooser `C` points to the option `O1` (a row of `V1`'s sub-table). */
function pointedWorld(): Project {
  return setFieldValue(nestedWorld(), 'C', 'pick', {
    annotationId: 'P',
    key: 'variations',
    rowId: 'O1',
  });
}

function setup(steps: Step[], project: Project = pointedWorld()) {
  const harness: Harness = createHarness(project);
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  setTableLocation({ annotationId: 'P', fieldKey: 'variations', steps, rowId: null });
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

const pane = (level: number) =>
  document.querySelector<HTMLElement>(`[data-level="${level}"]`)!;
const tree = (h: Harness) => annotationOf(h.project(), 'P').values?.variations;
const has = (h: Harness, id: string) => findTableRow(tree(h), null, id) !== null;

describe('a nested level of the Table window', () => {
  it('Copy reference of a nested row gives its nested address', async () => {
    const { harness, user } = setup(OPTIONS_OF_V1);
    await waitFor(() => expect(pane(1)).not.toBeNull());
    await user.click(
      within(pane(1)).getByRole('button', {
        name: t('typed.rowActions', { row: 'Black' }),
      }),
    );
    await user.click(
      await within(document.body).findByRole('menuitem', { name: t('copy.reference') }),
    );
    await waitFor(() => expect(written.texts).toHaveLength(1));
    // `…/a/<code>/f/variations/r/<code>/f/options/r/<code>`: a `/r/` segment per level.
    expect(written.texts[0]).toMatch(
      /^mapping:\/\/projeto\/a\/[0-9a-z]+\/f\/variations\/r\/[0-9a-z]+\/f\/options\/r\/[0-9a-z]+$/,
    );
    expect(
      buildReference(harness.project(), 'projeto', {
        kind: 'row',
        annotationId: 'P',
        key: 'variations',
        rowId: 'O1',
      })?.text,
    ).toBe(written.texts[0]);
  });

  it('Ctrl+C targets the nested row in focus: the field key and the row id', async () => {
    setup(OPTIONS_OF_V1);
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const input = pane(1).querySelector<HTMLInputElement>('[data-row-id="O2"] input')!;
    input.focus();
    expect(focusedPropertyTarget()).toEqual({
      kind: 'row',
      annotationId: 'P',
      key: 'variations',
      rowId: 'O2',
    });
  });

  it('removing a nested row that a reference points to asks first, and undo brings it back', async () => {
    const { harness, user } = setup(OPTIONS_OF_V1);
    await waitFor(() => expect(pane(1)).not.toBeNull());
    await user.click(
      within(pane(1)).getByRole('button', {
        name: t('typed.rowActions', { row: 'Black' }),
      }),
    );
    await user.click(
      await within(document.body).findByRole('menuitem', { name: t('typed.removeRow') }),
    );
    const dialog = await within(document.body).findByRole('alertdialog');
    expect(within(dialog).getByText(t('ref.deleteTitle'))).toBeTruthy();
    expect(has(harness, 'O1')).toBe(true);
    await user.click(
      within(dialog).getByRole('button', { name: t('common.delete') }),
    );
    await waitFor(() => expect(has(harness, 'O1')).toBe(false));
    expect(has(harness, 'X1')).toBe(false);
    expect(harness.store.undo()).toBe(true);
    expect(has(harness, 'O1')).toBe(true);
    expect(has(harness, 'X1')).toBe(true);
  });

  it('the confirmation of removing an outer row counts the references to its sub-rows', async () => {
    const { user } = setup(OPTIONS_OF_V1);
    await waitFor(() => expect(pane(0)).not.toBeNull());
    await user.click(
      within(pane(0)).getByRole('button', {
        name: t('typed.rowActions', { row: 'Color' }),
      }),
    );
    await user.click(
      await within(document.body).findByRole('menuitem', { name: t('typed.removeRow') }),
    );
    const dialog = await within(document.body).findByRole('alertdialog');
    expect(
      within(dialog).getByText(t('ref.deleteRow', { name: 'Color', count: 1 })),
    ).toBeTruthy();
  });

  it('a nested row shows the references it receives', async () => {
    setup(OPTIONS_OF_V1);
    await waitFor(() => expect(pane(1)).not.toBeNull());
    const row = pane(1).querySelector('[data-row-id="O1"]')!;
    expect(row.querySelector('.grid-row-note')).not.toBeNull();
    expect(pane(1).querySelector('[data-row-id="O2"] .grid-row-note')).toBeNull();
  });

  it('a required nested cell left empty is a pending item on that cell', async () => {
    setup([{ rowId: 'V2', column: 'options' }], nestedWorld());
    await waitFor(() => expect(pane(1)).not.toBeNull());
    // O3 has no `value` (required): its cell is marked as incomplete.
    expect(
      pane(1).querySelector('[data-row-id="O3"] [aria-invalid="true"]'),
    ).not.toBeNull();
    expect(pane(1).querySelector('[data-row-id="O3"] .grid-row-note')).toBeNull();
  });

  it('level 3 is bound too: the extras of an option take edits', async () => {
    const { harness, user } = setup([
      { rowId: 'V1', column: 'options' },
      { rowId: 'O1', column: 'extras' },
    ]);
    await waitFor(() => expect(pane(2)).not.toBeNull());
    expect(pane(2).querySelector('.table-readonly')).toBeNull();
    await user.click(within(pane(2)).getByRole('button', { name: t('typed.addRow') }));
    const extras = findTableRow(tree(harness), null, 'O1')?.row.extras;
    expect(Array.isArray(extras) ? extras.length : 0).toBe(2);
    expect(harness.store.undo()).toBe(true);
    const back = findTableRow(tree(harness), null, 'O1')?.row.extras;
    expect(Array.isArray(back) ? back.length : 0).toBe(1);
  });
});
