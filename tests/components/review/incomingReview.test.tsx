import { act, cleanup, fireEvent, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../../src/store/settings';
import type { MergeInProgressState } from '../../../src/store/gitHistory';
import {
  INCOMING_REVIEW_ID,
  incomingReviewProposal,
} from '../../../src/store/mergeIncoming';
import { ReviewBar } from '../../../src/ui/review/ReviewBar';
import { sampleProject } from '../../model/fixtures';
import { DEFAULT_PLAN, fakeHistory } from '../history/historyFake';
import { openReviewHarness, renderInEditor } from './reviewHarness';

// The in-memory review of a merge with no conflict (stage #5229, RV8, D9, D31): it opens from memory,
// never reaches `proposals/`, and its bar has Conclude merge… and Discard merge.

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

const OWN: MergeInProgressState = {
  mergeHead: 'd'.repeat(40),
  branchLabel: 'feature/x',
  subject: "Merge branch 'feature/x' into main",
  ownMerge: true,
  proposalId: null,
};

function connect() {
  const history = fakeHistory();
  history.set.mergeInProgress(OWN);
  history.spies.commitPlan.mockResolvedValue({
    status: 'plan',
    plan: {
      ...DEFAULT_PLAN.plan,
      merge: {
        parents: ['a'.repeat(40), 'd'.repeat(40)],
        message: "Merge branch 'feature/x' into main\n",
        own: true,
        proposalId: null,
        resolved: null,
        fastForward: false,
      },
    },
  });
  mocks.history = history;
  return history;
}

async function open(onExit: () => void = () => undefined) {
  const h = await openReviewHarness({ project: sampleProject() });
  const proposal = incomingReviewProposal(sampleProject(), {
    title: 'Merge of feature/x: what comes in',
    createdAt: '2026-12-01T10:00:00.000Z',
  });
  act(() => {
    expect(h.review.openInMemory(proposal).ok).toBe(true);
  });
  renderInEditor(h, <ReviewBar onExit={onExit} />);
  return h;
}

const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe('the review in memory', () => {
  it('opens on All, decides nothing and is never in proposals/', async () => {
    connect();
    const h = await open();
    expect(h.review.proposalId.value).toBe(INCOMING_REVIEW_ID);
    expect(h.review.mergeFilter.value).toBe('all');
    expect(h.review.decidable.value).toBe(false);
    expect(h.session.proposals.get(INCOMING_REVIEW_ID)).toBeNull();
    expect(h.session.proposals.list.value).toEqual([]);
    expect((await h.session.proposals.collect()).proposals.size).toBe(0);
  });

  it('closing drops it and goes back to the conflicts filter', async () => {
    connect();
    const h = await open();
    act(() => {
      h.review.close();
    });
    expect(h.review.proposalId.value).toBeNull();
    expect(h.review.derived.proposal.value).toBeNull();
    expect(h.review.mergeFilter.value).toBe('conflicts');
    expect(h.review.open(INCOMING_REVIEW_ID).ok).toBe(false);
  });
});

describe('its bar', () => {
  it('has Conclude merge… (primary) and Discard merge, and no decision control', async () => {
    connect();
    await open();
    const conclude = q('[data-merge-conclude]');
    expect(conclude?.textContent).toContain('Conclude merge…');
    expect(conclude?.classList.contains('button-primary')).toBe(true);
    expect(q('[data-merge-discard]')?.textContent).toBe('Discard merge');
    expect(q('[data-merge-all]')).toBeNull();
    expect(q('[data-review-apply-commit]')).toBeNull();
  });

  it('Conclude merge… opens the commit dialog', async () => {
    connect();
    await open();
    fireEvent.click(q('[data-merge-conclude]') as HTMLElement);
    await waitFor(() => expect(q('[data-commit-merge]')).not.toBeNull());
  });

  it('Discard merge asks, then aborts the merge as today', async () => {
    const history = connect();
    await open();
    fireEvent.click(q('[data-merge-discard]') as HTMLElement);
    fireEvent.click(q('[data-merge-discard-confirm]') as HTMLElement);
    await flush();
    expect(history.spies.discardMerge).toHaveBeenCalledTimes(1);
  });

  it('closes by itself once the merge is over', async () => {
    const history = connect();
    const onExit = vi.fn();
    await open(onExit);
    expect(onExit).not.toHaveBeenCalled();
    act(() => history.set.mergeInProgress(null));
    await waitFor(() => expect(onExit).toHaveBeenCalledTimes(1));
  });

  it('pt-BR: Concluir mesclagem… and Descartar mesclagem', async () => {
    locale.value = 'pt-BR';
    connect();
    await open();
    expect(q('[data-merge-conclude]')?.textContent).toContain('Concluir');
    expect(q('[data-merge-discard]')?.textContent).toMatch(/Descartar/);
  });
});
