import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PROPOSAL_MERGE_FORMAT_VERSION,
  buildMergeProposal,
  mergeProjects,
  renameMarking,
  type Proposal,
} from '../../../src/model';
import { locale } from '../../../src/store/settings';
import type { MergeInProgressState } from '../../../src/store/gitHistory';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import { decided } from '../../model/proposalFixtures';
import { richScenario } from '../../store/proposalHarness';
import { DEFAULT_PLAN, fakeHistory } from '../history/historyFake';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// "Apply and commit…" (stage #4763, GW5, decision 30): in the review of the merge proposal that the
// repository's MERGE_MSG names, while that merge is in progress, it replaces "Apply accepted". Any
// other review stays as it was.

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
  mocks.history = null;
});
afterEach(cleanup);

const files = { 'proposals/P1/images/nova.webp': 'WEBP' };
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

const MERGE: MergeInProgressState = {
  mergeHead: 'd'.repeat(40),
  branchLabel: 'feature/x',
  subject: "Merge branch 'feature/x' into main",
  ownMerge: true,
  proposalId: 'P1',
};

function connect(merge: MergeInProgressState | null) {
  const history = fakeHistory();
  history.set.mergeInProgress(merge);
  history.spies.commitPlan.mockResolvedValue({
    status: 'plan',
    plan: {
      ...DEFAULT_PLAN.plan,
      merge: {
        parents: ['a'.repeat(40), 'd'.repeat(40)],
        message: "Merge branch 'feature/x' into main\n",
        own: true,
        proposalId: 'P1',
        resolved: null,
        fastForward: false,
      },
    },
  });
  mocks.history = history;
  return history;
}

async function open(decision: 'accepted' | 'rejected' | null, asMerge = false) {
  const { base, proposal: ordinary } = richScenario();
  const proposal: Proposal = asMerge
    ? {
        ...ordinary,
        formatVersion: PROPOSAL_MERGE_FORMAT_VERSION as Proposal['formatVersion'],
        merge: { kept: [] },
      }
    : ordinary;
  const start =
    decision === null
      ? proposal
      : decided(proposal, base, { level: 'proposal', id: null }, decision);
  const h = await openReviewHarness({ proposals: [start], files });
  h.review.open('P1');
  renderInEditor(h, <ReviewBar onExit={() => {}} />);
  return h;
}

const applyCommit = () =>
  document.querySelector<HTMLButtonElement>('[data-review-apply-commit]');
const plainApply = () =>
  screen.queryByRole('button', { name: /^Apply (accepted|choices)/ });

describe('Conclude merge… leaves no proposal behind (stage #5229, RV9, D32/D33)', () => {
  it('applies, then writes the line and removes the folder, then opens the commit dialog', async () => {
    const history = connect(MERGE);
    const statusAtConclude: unknown[] = [];
    const h = await open('accepted');
    history.spies.concludeMerge.mockImplementation(() => {
      statusAtConclude.push(h.review.derived.proposal.value?.status);
      return Promise.resolve({ status: 'concluded' });
    });
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
    expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', true);
    expect(statusAtConclude).toEqual(['applied']);
  });

  it('a rejected-everything review concludes the same way', async () => {
    const history = connect(MERGE);
    await open('rejected');
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
    expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', true);
  });

  it('does not open the commit dialog when the folder could not be removed', async () => {
    const history = connect(MERGE);
    history.spies.concludeMerge.mockResolvedValue({ status: 'error' });
    await open('accepted');
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await waitFor(() => expect(history.spies.concludeMerge).toHaveBeenCalled());
    await flush();
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('a merge from the terminal: the folder goes once the review applies, with no line', async () => {
    const history = connect({ ...MERGE, ownMerge: false, proposalId: null });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', false),
    );
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('the apply shortcut concludes too (the conclusion follows the end of the review, not the button)', async () => {
    const history = connect(MERGE);
    const h = await open('accepted');
    await act(async () => {
      await h.review.apply();
    });
    await waitFor(() =>
      expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', true),
    );
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
  });

  it('a merge proposal with no merge in progress (rebase, cherry-pick): an uncommitted folder is concluded with no line (decision 13)', async () => {
    const history = connect(null);
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', false),
    );
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('a committed folder is kept: with no merge in progress it is asked once and not retried (decision 13)', async () => {
    const history = connect(null);
    history.spies.concludeMerge.mockResolvedValue({ status: 'kept' });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() => expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1));
    await flush();
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('during a terminal merge, a committed merge proposal removes nothing and is not retried (the #5290 case)', async () => {
    const history = connect({ ...MERGE, ownMerge: false, proposalId: null });
    history.spies.concludeMerge.mockResolvedValue({ status: 'kept' });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', false),
    );
    await flush();
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('the app’s own merge with a kept folder still opens the commit dialog', async () => {
    const history = connect(MERGE);
    history.spies.concludeMerge.mockResolvedValue({ status: 'kept' });
    await open('accepted');
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
    expect(history.spies.concludeMerge).toHaveBeenCalledWith('P1', true);
  });

  it('concludes nothing while the History is not ready (the connect notice is B2’s)', async () => {
    const history = connect(null);
    history.set.connection({ status: 'no-folder' });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await flush();
    expect(history.spies.concludeMerge).not.toHaveBeenCalled();
  });
});

describe('Apply and commit…', () => {
  it('a review with no merge in progress keeps the plain Apply', async () => {
    connect(null);
    await open('accepted');
    expect(applyCommit()).toBeNull();
    expect(plainApply()).not.toBeNull();
  });

  it('a project without History keeps the plain Apply', async () => {
    mocks.history = null;
    await open('accepted');
    expect(applyCommit()).toBeNull();
    expect(plainApply()).not.toBeNull();
  });

  it('a merge that names another proposal keeps the plain Apply', async () => {
    connect({ ...MERGE, proposalId: 'other' });
    await open('accepted');
    expect(applyCommit()).toBeNull();
    expect(plainApply()).not.toBeNull();
  });

  it('a merge from the terminal (no proposal) keeps the plain Apply', async () => {
    connect({ ...MERGE, ownMerge: false, proposalId: null });
    await open('accepted');
    expect(applyCommit()).toBeNull();
  });

  it('replaces the plain Apply for the merge proposal, disabled while a conflict is undecided', async () => {
    connect(MERGE);
    await open(null);
    const button = applyCommit() as HTMLButtonElement;
    expect(button.textContent).toContain('Conclude merge…');
    expect(button.disabled).toBe(true);
    expect(button.title).toContain('Decide every conflict first');
    expect(plainApply()).toBeNull();
  });

  it('once decided it applies, then opens the commit dialog', async () => {
    const history = connect(MERGE);
    const h = await open('accepted');
    const button = applyCommit() as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
    expect(history.spies.commitPlan).toHaveBeenCalled();
    expect(history.spies.commit).not.toHaveBeenCalled();
  });

  it('with every conflict kept as ours it concludes the review, then opens the commit dialog', async () => {
    connect(MERGE);
    const h = await open('rejected');
    const button = applyCommit() as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('rejected'));
    await waitFor(() =>
      expect(document.querySelector('[data-commit-merge]')).not.toBeNull(),
    );
  });

  it('does not open the commit dialog when nothing was applied', async () => {
    connect(MERGE);
    const h = await open('accepted');
    vi.spyOn(h.review, 'apply').mockResolvedValue(null);
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await flush();
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('a merge proposal the app never saw a merge for (rebase, cherry-pick) keeps the plain Apply enabled', async () => {
    connect(null);
    await open('accepted', true);
    expect((plainApply() as HTMLButtonElement).disabled).toBe(false);
  });

  it('G3: with the merge already concluded Apply is disabled and the notice says why', async () => {
    connect(MERGE).set.mergeInProgress(null);
    await open('accepted', true);
    const button = plainApply() as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain('already concluded');
  });

  it('G3: the same proposal with its merge in progress still applies', async () => {
    connect(MERGE);
    await open('accepted', true);
    expect(applyCommit()?.disabled).toBe(false);
  });

  it('pt-BR label', async () => {
    locale.value = 'pt-BR';
    connect(MERGE);
    await open('accepted');
    expect(applyCommit()?.textContent).toContain('Concluir mesclagem…');
  });

  it("shows Discard merge in the bar only for the app's own merge", async () => {
    connect(MERGE);
    await open(null, true);
    expect(document.querySelector('[data-merge-discard]')).not.toBeNull();
    cleanup();
    connect({ ...MERGE, ownMerge: false, proposalId: null });
    await open(null, true);
    expect(document.querySelector('[data-merge-discard]')).toBeNull();
    expect(document.querySelector('[data-merge-terminal-help]')).not.toBeNull();
  });
});

describe('an ended review while the repository cannot be read (stage #5290, B2, decisions 3 and 16)', () => {
  it('cause of 1.2: with the History in permission, Apply concludes nothing and waits in the list', async () => {
    const history = connect(null);
    history.set.connection({ status: 'permission' });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await flush();
    // The cause: nothing concluded (the History is not `ready`, so no merge is read)...
    expect(history.spies.concludeMerge).not.toHaveBeenCalled();
    // ...and the fix: the ended review is kept for when the repository connects.
    expect(history.spies.addPendingConclusion).toHaveBeenCalledWith('P1', false);
    expect(history.pendingConclusions.value).toEqual([{ id: 'P1', own: false }]);
  });

  it('with no folder connected the review waits in the list the same way', async () => {
    const history = connect(null);
    history.set.connection({ status: 'no-folder' });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.addPendingConclusion).toHaveBeenCalledWith('P1', false),
    );
    expect(history.spies.concludeMerge).not.toHaveBeenCalled();
  });

  it('a ready History concludes at once and adds nothing to the list', async () => {
    const history = connect({ ...MERGE, ownMerge: false, proposalId: null });
    const h = await open('accepted', true);
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() => expect(history.spies.concludeMerge).toHaveBeenCalled());
    expect(history.spies.addPendingConclusion).not.toHaveBeenCalled();
  });
});

describe('an ended restore review concludes like a merge, with no line (stage #5290, E1, decisions 7, 13 and 15)', () => {
  const RID = 'restore-abc1234';

  async function openRestore() {
    const { base, proposal } = richScenario(RID);
    const decidedProposal = decided(
      proposal,
      base,
      { level: 'proposal', id: null },
      'accepted',
    );
    const h = await openReviewHarness({
      proposals: [decidedProposal],
      files: { [`proposals/${RID}/images/nova.webp`]: 'WEBP' },
    });
    h.review.open(RID);
    renderInEditor(h, <ReviewBar onExit={() => {}} />);
    return h;
  }

  it('removes the folder when the review ends, asking for no resolved line and no commit dialog', async () => {
    const history = connect(null);
    const h = await openRestore();
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.concludeMerge).toHaveBeenCalledWith(RID, false),
    );
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-commit-merge]')).toBeNull();
  });

  it('a committed folder is kept: asked once and not retried', async () => {
    const history = connect(null);
    history.spies.concludeMerge.mockResolvedValue({ status: 'kept' });
    const h = await openRestore();
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() => expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1));
    await flush();
    expect(history.spies.concludeMerge).toHaveBeenCalledTimes(1);
  });

  it('with the History not ready it goes to the pending list', async () => {
    const history = connect(null);
    history.set.connection({ status: 'permission' });
    const h = await openRestore();
    fireEvent.click(plainApply() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
    await waitFor(() =>
      expect(history.spies.addPendingConclusion).toHaveBeenCalledWith(RID, false),
    );
    expect(history.spies.concludeMerge).not.toHaveBeenCalled();
  });
});

describe('Conclude merge… with an unsaved draft (stage #5731, decision 82)', () => {
  async function openWithDraft() {
    connect(MERGE);
    const base = sampleProject();
    const result = mergeProjects(
      base,
      renameMarking(base, 'M1', 'Ours M1'),
      renameMarking(base, 'M1', 'Theirs M1'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await openReviewHarness({
      project: result.project,
      proposals: [proposal],
      files,
    });
    h.review.open('P1');
    renderInEditor(h, <ReviewBar onExit={() => {}} />);
    const id = [...h.review.derived.conflictIds.value][0] as string;
    await act(async () => {
      await h.review.decide({ level: 'change', id }, 'accepted');
    });
    act(() => h.review.openDraft(id));
    act(() => h.review.select({ level: 'proposal', id: null }));
    return { h, id };
  }

  it('the button goes to the draft, says so and concludes nothing', async () => {
    const { h, id } = await openWithDraft();
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await flush();
    expect(h.review.selected.value).toEqual({ level: 'change', id });
    expect(h.review.markRequest.value?.changeId).toBe(id);
    expect(h.ui.toast.value).toBe('Save or cancel your edit first');
    expect(h.review.derived.proposal.value?.status).toBe('open');
    expect(h.review.drafts.value.has(id)).toBe(true);
  });

  it('once the draft is gone it concludes', async () => {
    const { h, id } = await openWithDraft();
    act(() => h.review.dropDraft(id));
    fireEvent.click(applyCommit() as HTMLButtonElement);
    await waitFor(() => expect(h.review.derived.proposal.value?.status).toBe('applied'));
  });
});
