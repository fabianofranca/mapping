import { act, cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../../src/app/EditorPanel';
import { t } from '../../../src/i18n';
import {
  addTableRow,
  removeTableRow,
  setTableCell,
  specFiles,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { setFollow, setTableLocation } from '../../../src/store/tableWindow';
import { showToolWindow } from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { TableWindow } from '../../../src/ui/table/TableWindow';
import { nestedWorld } from '../../model/nestedFixtures';
import { propose } from '../../model/proposalFixtures';
import { openReviewHarness, type ReviewHarness } from './reviewHarness';

// The review in the Table window over nested rows (NT7, decision 27 of #4119): an added nested row carries the
// "New row" badge and each sub-table shows its own removed-rows note.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setFollow(true);
  showToolWindow('table');
});
afterEach(cleanup);

/**
 * `P` (`variations`): `V1` holds the options `O1` and `O2`; `O1` holds the extra `X1`. After: `O2` is removed and
 * `O4` added to `V1`; `X1` is removed from `O1` and `X2` added.
 */
function scenario(): { base: Project; after: Project } {
  const base = nestedWorld();
  const v1 = { rowId: 'V1', column: 'options' };
  const o1 = { rowId: 'O1', column: 'extras' };
  let after = removeTableRow(base, 'P', 'variations', 'O2');
  after = addTableRow(after, 'P', 'variations', 'O4', v1);
  after = setTableCell(after, 'P', 'variations', 'O4', 'value', 'Blue');
  after = removeTableRow(after, 'P', 'variations', 'X1');
  after = addTableRow(after, 'P', 'variations', 'X2', o1);
  after = setTableCell(after, 'P', 'variations', 'X2', 'note', 'gift');
  return { base, after };
}

async function open(steps: { rowId: string; column: string }[]) {
  const { base, after } = scenario();
  const h: ReviewHarness = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id: 'P1' })],
    files: Object.fromEntries(specFiles(base)),
  });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: 'M1' }));
  setTableLocation({ annotationId: 'P', fieldKey: 'variations', steps, rowId: null });
  const panel = { busy: false, onGoToAnnotation: vi.fn() } as unknown as EditorPanelProps;
  render(
    <EditorContext.Provider value={h.context}>
      <div class="editor-center">
        <TableWindow panel={panel} />
      </div>
    </EditorContext.Provider>,
  );
  await waitFor(() => expect(document.querySelector('[data-level="1"]')).not.toBeNull());
  return h;
}

const pane = (level: number) =>
  document.querySelector<HTMLElement>(`[data-level="${level}"]`)!;

describe('the Table window over nested rows in a review', () => {
  it('marks an added option and notes the removed ones in the options sub-table only', async () => {
    await open([{ rowId: 'V1', column: 'options' }]);
    const badge = pane(1).querySelector('[data-row-id="O4"] .grid-row-added');
    expect(badge?.getAttribute('aria-label')).toBe(t('review.panel.rowAdded'));
    expect(pane(1).querySelector('[data-row-id="O1"] .grid-row-added')).toBeNull();
    expect(
      within(pane(1)).getByText(t('review.panel.rowsRemoved', { count: 1 })),
    ).toBeTruthy();
    // The variations' own table has no new or removed row.
    expect(pane(0).querySelector('.grid-row-added')).toBeNull();
    expect(
      within(pane(0)).queryByText(t('review.panel.rowsRemoved', { count: 1 })),
    ).toBeNull();
    // The window is read-only in a review.
    expect(
      within(pane(1))
        .getByRole('button', { name: t('typed.addRow') })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('marks an added row three levels down and counts what left that sub-table', async () => {
    await open([
      { rowId: 'V1', column: 'options' },
      { rowId: 'O1', column: 'extras' },
    ]);
    expect(
      pane(2)
        .querySelector('[data-row-id="X2"] .grid-row-added')
        ?.getAttribute('aria-label'),
    ).toBe(t('review.panel.rowAdded'));
    expect(
      within(pane(2)).getByText(t('review.panel.rowsRemoved', { count: 1 })),
    ).toBeTruthy();
    // Two panes are drawn (options and extras), each with the note of its own sub-table.
    expect(screen.getAllByText(t('review.panel.rowsRemoved', { count: 1 }))).toHaveLength(
      2,
    );
    expect(
      within(pane(1)).getByText(t('review.panel.rowsRemoved', { count: 1 })),
    ).toBeTruthy();
  });
});
