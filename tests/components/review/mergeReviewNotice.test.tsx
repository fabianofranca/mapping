import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Project,
  type Proposal,
} from '../../../src/model';
import { t } from '../../../src/i18n';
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
  };
  return { project: result.project, proposal };
}

/** A History with a merge in progress: the notice keeps the conflict count. */
function inProgress(): void {
  const history = fakeHistory();
  history.set.mergeInProgress(MERGE);
  mocks.history = history;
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
    inProgress();
    await mount();
    expect(notice()?.textContent).toContain('Merge with 2 conflicts to review');
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
  });

  it('Review opens the merge review', async () => {
    inProgress();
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
    inProgress();
    await mount();
    expect(notice()?.textContent).toContain(t('review.mergeNotice.text', { count: 2 }));
    expect(
      screen.getByRole('button', { name: t('review.mergeNotice.review') }),
    ).toBeTruthy();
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

  it('shows with the History window open when no merge is in progress, saying so with Review and Discard', async () => {
    mocks.history = fakeHistory();
    act(() => showToolWindow('history'));
    await mount();
    expect(notice()?.textContent).toContain('This merge is no longer in progress.');
    expect(notice()?.textContent).not.toContain('conflicts to review');
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  it('says it is no longer in progress with no History at all', async () => {
    await mount();
    expect(notice()?.textContent).toContain('This merge is no longer in progress.');
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  it.each(['idle', 'connecting', 'permission', 'no-folder'] as const)(
    "keeps today's text, with Review only, while the History is %s",
    async (status) => {
      mocks.history = fakeHistory({ connection: { status } });
      await mount();
      expect(notice()?.textContent).toContain('Merge with 2 conflicts to review');
      expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    },
  );

  it('has no Discard while a merge is in progress', async () => {
    inProgress();
    await mount();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
  });

  it('pt-BR text with no merge in progress', async () => {
    locale.value = 'pt-BR';
    await mount();
    expect(notice()?.textContent).toContain(t('review.mergeNotice.ended'));
    expect(
      screen.getByRole('button', { name: t('review.mergeNotice.discard') }),
    ).toBeTruthy();
  });

  it('Discard asks first; Cancel keeps the folder', async () => {
    const h = await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('Discard this merge proposal?');
    expect(dialog.textContent).toContain('Its folder is removed from the project.');
    expect(h.session.proposals.get('P1')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(h.session.proposals.get('P1')).not.toBeNull();
    expect(notice()).not.toBeNull();
  });

  it('confirming Discard removes the proposal and its folder, and the notice goes', async () => {
    const h = await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await act(async () => {
      fireEvent.click(
        document.querySelector('[data-merge-review-discard-confirm]') as HTMLElement,
      );
      await h.session.proposals.settled();
    });
    expect(h.session.proposals.get('P1')).toBeNull();
    expect(h.root.dirs.get('proposals')?.dirs.has('P1') ?? false).toBe(false);
    expect(notice()).toBeNull();
  });
});
