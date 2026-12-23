import { act, cleanup, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import {
  addTableRow,
  removeTableRow,
  setTableCell,
  specFiles,
  type Project,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { hideToolWindow, isToolWindowOpen } from '../../../src/store/toolWindows';
import { propose } from '../../model/proposalFixtures';
import { cadastroProject } from '../../model/specFixtures';
import {
  openAllFields,
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
} from './reviewHarness';

// A table field of Details in a review (decisions 13, 39 and 40 of #5789).
// pt-BR kept: shared fixture data (cadastroProject) asserted by tests/model

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  hideToolWindow('table');
});
afterEach(cleanup);

/** `attributes`: R1 and R3 before; after: R1 changed, R3 removed, R2 added. */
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

async function open() {
  const { base, after } = scenario();
  const h = await openReviewHarness({
    project: base,
    proposals: [propose(base, after, { id: 'P1' })],
    files: Object.fromEntries(specFiles(base)),
  });
  expect(h.review.open('P1').ok).toBe(true);
  act(() => h.review.select({ level: 'item', id: 'MF' }));
  renderInEditor(h, <PanelWithShortcuts />);
  openAllFields();
  return h;
}

const control = () => screen.getByRole('button', { name: /^attributes: .*Open table$/i });

describe('a table field in an agent proposal', () => {
  it.each([
    ['en-US', '1 new · 1 leaves · 1 changed'],
    ['pt-BR', '1 nova · 1 sai · 1 alterada'],
  ])('has a line under the control with the counts (%s)', async (language, line) => {
    locale.value = language as 'en-US';
    await open();
    expect(screen.getByText(line)).toBeTruthy();
  });

  it('opens the table from the control, which never says Edit table', async () => {
    await open();
    expect(screen.queryByRole('button', { name: /Edit table$/ })).toBeNull();
    act(() => control().click());
    expect(isToolWindowOpen('table')).toBe(true);
    expect(screen.queryByText(t('review.panel.rowsRemoved', { count: 1 }))).toBeNull();
  });
});
