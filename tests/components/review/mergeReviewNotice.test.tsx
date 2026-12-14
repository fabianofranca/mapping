import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_FORMAT_VERSION,
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Project,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import type { MergeInProgressState } from '../../../src/store/gitHistory';
import {
  hideToolWindow,
  setHistoryAvailable,
  showToolWindow,
} from '../../../src/store/toolWindows';
import { EditorContext } from '../../../src/ui/EditorContext';
import { MergeReviewNotice } from '../../../src/ui/review/MergeReviewNotice';
import { sampleProject } from '../../model/fixtures';
import { richScenario } from '../../store/proposalHarness';
import { fakeHistory } from '../history/historyFake';
import { openReviewHarness } from './reviewHarness';

// The notice of a merge waiting for review (stage #5229, RV6, D37): "Merge with N conflicts to review"
// with Review, unless the History window is already saying so with its own merge notice.

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));

vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  mocks.history = null;
  setHistoryAvailable(true);
  hideToolWindow('history');
});
afterEach(() => {
  cleanup();
  hideToolWindow('history');
  setHistoryAvailable(false);
});

const MERGE: MergeInProgressState = {
  mergeHead: 'd'.repeat(40),
  branchLabel: 'feature/x',
  subject: "Merge branch 'feature/x' into main",
  ownMerge: true,
  proposalId: 'P1',
};

/** Ours and theirs rename M1 and M4 differently: two conflicts. */
function mergeScenario(): { project: Project; proposal: Proposal } {
  const base = sampleProject();
  const result = mergeProjects(
    base,
    renameMarking(renameMarking(base, 'M1', 'Ours M1'), 'M4', 'Ours M4'),
    renameMarking(renameMarking(base, 'M1', 'Theirs M1'), 'M4', 'Theirs M4'),
  );
  if ('refused' in result) throw new Error('merge refused');
  const proposal = {
    ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
    baseRevision: 3,
    formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
  };
  return { project: result.project, proposal };
}

async function mount(proposals?: Proposal[], project?: Project) {
  const made = mergeScenario();
  const h = await openReviewHarness({
    project: project ?? made.project,
    proposals: proposals ?? [made.proposal],
  });
  render(
    <EditorContext.Provider value={h.context}>
      <MergeReviewNotice />
    </EditorContext.Provider>,
  );
  return h;
}

const notice = () => document.querySelector<HTMLElement>('[data-merge-review-notice]');

describe('the merge review notice', () => {
  it('an open merge proposal says how many conflicts wait, with Review', async () => {
    await mount();
    expect(notice()?.textContent).toContain('Merge with 2 conflicts to review');
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
  });

  it('Review opens the merge review', async () => {
    const h = await mount();
    expect(h.review.proposalId.value).toBeNull();
    fireEvent.click(document.querySelector('[data-merge-review-open]') as HTMLElement);
    expect(h.review.proposalId.value).toBe('P1');
  });

  it('is gone while that review is open', async () => {
    const h = await mount();
    act(() => {
      h.review.open('P1');
    });
    expect(notice()).toBeNull();
  });

  it('pt-BR', async () => {
    locale.value = 'pt-BR';
    await mount();
    expect(notice()?.textContent).toContain('Merge com 2 conflitos para revisar');
    expect(screen.getByRole('button', { name: 'Revisar' })).toBeTruthy();
  });

  it('is absent for an agent proposal', async () => {
    const { base, proposal } = richScenario();
    await mount([proposal], base);
    expect(notice()).toBeNull();
  });

  it('is absent when the proposal is no longer open', async () => {
    const { proposal } = mergeScenario();
    await mount([{ ...proposal, status: 'applied' }]);
    expect(notice()).toBeNull();
  });

  it('stays when a merge is in progress but the History window is closed', async () => {
    const history = fakeHistory();
    history.set.mergeInProgress(MERGE);
    mocks.history = history;
    await mount();
    expect(notice()).not.toBeNull();
  });

  it('hides while the History window shows its own merge notice', async () => {
    const history = fakeHistory();
    history.set.mergeInProgress(MERGE);
    mocks.history = history;
    act(() => showToolWindow('history'));
    await mount();
    expect(notice()).toBeNull();
  });

  it('shows with the History window open when no merge is in progress', async () => {
    mocks.history = fakeHistory();
    act(() => showToolWindow('history'));
    await mount();
    expect(notice()).not.toBeNull();
  });
});
