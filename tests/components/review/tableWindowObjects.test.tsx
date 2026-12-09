import { act, cleanup, render, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorPanelProps } from '../../../src/app/EditorPanel';
import { t } from '../../../src/i18n';
import {
  addTableRow,
  removeTableRow,
  setTableCells,
  specFiles,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { setFollow, setTableLocation } from '../../../src/store/tableWindow';
import { showToolWindow } from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { TableWindow } from '../../../src/ui/table/TableWindow';
import { objectProject } from '../../model/objectFixtures';
import { propose } from '../../model/proposalFixtures';
import { openReviewHarness } from './reviewHarness';

// The review in the Table window over a table inside an object (stage #4557, OB7): the level's step column is a dotted
// path (`price.tiers`), so its added and removed rows read through the object.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  setFollow(true);
  showToolWindow('table');
});
afterEach(cleanup);

function scenario(): { base: Project; after: Project } {
  let base = objectProject();
  base = addTableRow(base, 'L', 'items', 'R1');
  base = setTableCells(base, 'L', 'items', 'R1', { 'price.amount': 3 });
  const tiers = { rowId: 'R1', column: 'price.tiers' };
  for (const id of ['T1', 'T2']) {
    base = addTableRow(base, 'L', 'items', id, tiers);
    base = setTableCells(base, 'L', 'items', id, { from: 1 });
  }
  let after = removeTableRow(base, 'L', 'items', 'T2');
  after = addTableRow(after, 'L', 'items', 'T3', tiers);
  after = setTableCells(after, 'L', 'items', 'T3', { from: 5 });
  return { base, after };
}

describe('the review over a table inside an object', () => {
  it('marks an added row and notes the removed ones at the dotted level', async () => {
    const { base, after } = scenario();
    const h = await openReviewHarness({
      project: base,
      proposals: [propose(base, after, { id: 'P1' })],
      files: Object.fromEntries(specFiles(base)),
    });
    expect(h.review.open('P1').ok).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'M3' }));
    setTableLocation({
      annotationId: 'L',
      fieldKey: 'items',
      steps: [{ rowId: 'R1', column: 'price.tiers' }],
      rowId: null,
    });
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
      expect(document.querySelector('[data-level="1"]')).not.toBeNull(),
    );
    const level = document.querySelector<HTMLElement>('[data-level="1"]')!;
    expect(
      level
        .querySelector('[data-row-id="T3"] .grid-row-added')
        ?.getAttribute('aria-label'),
    ).toBe(t('review.panel.rowAdded'));
    expect(
      within(level).getByText(t('review.panel.rowsRemoved', { count: 1 })),
    ).toBeTruthy();
  });
});
