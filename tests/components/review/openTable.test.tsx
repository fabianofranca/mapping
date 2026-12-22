import { act, cleanup, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { addTableRow, specFiles } from '../../../src/model';
import { locale } from '../../../src/store/settings';
import { hideToolWindow, isToolWindowOpen } from '../../../src/store/toolWindows';
import { propose } from '../../model/proposalFixtures';
import { cadastroProject } from '../../model/specFixtures';
import { COMMIT_TARGET, openHistoryContext } from '../history/commitView';
import {
  openAllFields,
  openReviewHarness,
  PanelWithShortcuts,
  renderInEditor,
  type ReviewHarness,
} from './reviewHarness';

// Every review shows **Open table** instead of Edit table: the window opens read only (decision 87 of #5731).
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

const base = () => cadastroProject();
const after = () => addTableRow(base(), 'AC', 'attributes', 'R2');

function expectOpenOnly() {
  openAllFields();
  expect(screen.getAllByRole('button', { name: t('tableWindow.open') })).not.toHaveLength(
    0,
  );
  expect(screen.queryByRole('button', { name: t('tableWindow.edit') })).toBeNull();
  act(() => screen.getAllByRole('button', { name: t('tableWindow.open') })[0]!.click());
  expect(isToolWindowOpen('table')).toBe(true);
}

describe('the table button of a field in a review', () => {
  it.each([
    ['an agent proposal', 'P1'],
    ['a restore', 'restore-abc1234'],
  ])('is Open table in %s', async (_name, id) => {
    const h = await openReviewHarness({
      project: base(),
      proposals: [{ ...propose(base(), after(), { id: 'P1' }), id }],
      files: Object.fromEntries(specFiles(base())),
    });
    expect(h.review.open(id).ok).toBe(true);
    act(() => h.review.select({ level: 'item', id: 'MF' }));
    renderInEditor(h, <PanelWithShortcuts />);
    expectOpenOnly();
  });

  it('is Open table in a History view', async () => {
    const view = await openHistoryContext(
      base(),
      propose(base(), after()),
      COMMIT_TARGET,
      'P1',
      Object.fromEntries(specFiles(base())),
    );
    act(() => view.review.select({ level: 'item', id: 'MF' }));
    renderInEditor(view as unknown as ReviewHarness, <PanelWithShortcuts />);
    expectOpenOnly();
  });
});
