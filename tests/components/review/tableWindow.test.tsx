import { act, cleanup, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../../src/app/EditorPanel';
import { t } from '../../../src/i18n';
import {
  addTableRow,
  specFiles,
  removeTableRow,
  setTableCell,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { setFollow, setTableLocation } from '../../../src/store/tableWindow';
import { showToolWindow } from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { TableWindow } from '../../../src/ui/table/TableWindow';
import { propose } from '../../model/proposalFixtures';
import { cadastroProject } from '../../model/specFixtures';
import { openReviewHarness, type ReviewHarness } from './reviewHarness';

// The review in the Table window (TW5, decision 16 of #4118): the window follows the reviewed item,
// read-only, with the "New" badge, the removed rows struck with "Removed" and the changed cells (RV4, D24).
// pt-BR kept: shared fixture data (cadastroProject) asserted by tests/model

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setFollow(true);
  setTableLocation(null);
  showToolWindow('table');
});
afterEach(cleanup);

/** AC (`attributes`): R1 and R3 before; after: R1's example changed, R3 removed, R2 added. */
function scenario(): { base: Project; after: Project } {
  let base = cadastroProject();
  base = addTableRow(base, 'AC', 'attributes', 'R3');
  base = setTableCell(base, 'AC', 'attributes', 'R3', 'name', 'phone');
  let after = setTableCell(base, 'AC', 'attributes', 'R1', 'example', 'bia@exemplo.com');
  after = removeTableRow(after, 'AC', 'attributes', 'R3');
  after = addTableRow(after, 'AC', 'attributes', 'R2');
  after = setTableCell(after, 'AC', 'attributes', 'R2', 'name', 'age');
  return { base, after };
}

async function open(view?: 'before' | 'after') {
  const { base, after } = scenario();
  const h: ReviewHarness = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id: 'P1' })],
    files: Object.fromEntries(specFiles(base)),
  });
  expect(h.review.open('P1').ok).toBe(true);
  if (view) act(() => h.review.setView(view));
  act(() => h.review.select({ level: 'item', id: 'MF' }));
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  render(
    <EditorContext.Provider value={h.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  await waitFor(() =>
    expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull(),
  );
  return h;
}

const rowIds = () =>
  [...document.querySelectorAll('[data-row-id]')].map((r) =>
    r.getAttribute('data-row-id'),
  );

describe('the Table window in a review', () => {
  it('shows the reviewed item’s table, read-only', async () => {
    await open();
    expect(rowIds()).toContain('R1');
    expect(
      screen.getByRole('button', { name: t('typed.addRow') }).hasAttribute('disabled'),
    ).toBe(true);
    expect(
      [...document.querySelectorAll<HTMLInputElement>('.table-window input')].every(
        (i) => i.disabled || i.readOnly,
      ),
    ).toBe(true);
  });

  it('marks the added row "New" and draws the removed one struck with "Removed" (D24)', async () => {
    await open();
    expect(rowIds()).toContain('R2');
    const badge = document.querySelector('[data-row-id="R2"] .grid-row-added');
    expect(badge?.textContent).toBe('New');
    expect(document.querySelector('[data-row-id="R1"] .grid-row-added')).toBeNull();
    const removed = document.querySelector<HTMLElement>('[data-removed-row="R3"]');
    expect(removed).not.toBeNull();
    expect(removed?.querySelector('del')?.textContent).toBe('phone');
    expect(removed?.querySelector('.change-badge')?.textContent).toBe('Removed');
    // The removed row is not a live one: no `data-row-id`, no editor.
    expect(rowIds()).not.toContain('R3');
  });

  it('a changed cell is marked; a click shows its previous value, a second one hides it (D24)', async () => {
    await open();
    const cell = document.querySelector<HTMLElement>('[data-row-id="R1"] .is-changed');
    expect(cell).not.toBeNull();
    expect(document.querySelector('.table-window .field-change-before')).toBeNull();
    act(() => cell!.click());
    const before = document.querySelector('.table-window .field-change-before');
    expect(before?.querySelector('del')?.textContent).toBe('ana@exemplo.com');
    act(() => cell!.click());
    expect(document.querySelector('.table-window .field-change-before')).toBeNull();
    // An unchanged cell of the same row has no mark.
    expect(document.querySelectorAll('[data-row-id="R1"] .is-changed').length).toBe(1);
  });

  it('Before and After show each view’s rows', async () => {
    const h = await open('before');
    expect(rowIds()).toContain('R3');
    expect(rowIds()).not.toContain('R2');
    act(() => h.review.setView('after'));
    await waitFor(() => expect(rowIds()).toContain('R2'));
    expect(rowIds()).not.toContain('R3');
  });

  it('without a review the window is the usual one', async () => {
    const h = await openReviewHarness({
      project: cadastroProject(),
      files: Object.fromEntries(specFiles(cadastroProject())),
    });
    h.ui.selection.value = { kind: 'marking', id: 'MF' };
    const panel = {
      busy: false,
      onGoToAnnotation: vi.fn(),
    } as unknown as EditorPanelProps;
    render(
      <EditorContext.Provider value={h.context}>
        <div class="editor-center">
          <TableWindow panel={panel} />
        </div>
      </EditorContext.Provider>,
    );
    await waitFor(() =>
      expect(document.querySelector('[data-row-id="R1"]')).not.toBeNull(),
    );
    expect(document.querySelector('.grid-row-added')).toBeNull();
    expect(document.querySelector('.table-field-note')).toBeNull();
    expect(
      screen.getByRole('button', { name: t('typed.addRow') }).hasAttribute('disabled'),
    ).toBe(false);
  });
});
