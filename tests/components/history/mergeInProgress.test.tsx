import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMergeReview } from '../../../src/app/historyView';
import { openProject } from '../../../src/app/controller';
import { signal } from '@preact/signals';
import { locale } from '../../../src/store/settings';
import { carriedToast } from '../../../src/store/ui';
import type { MergeInProgressState } from '../../../src/store/gitHistory';
import type { MergePlan } from '../../../src/store/gitMerge';
import { EditorContext } from '../../../src/ui/EditorContext';
import { StatusBar } from '../../../src/ui/StatusBar';
import { CommitDialog } from '../../../src/ui/history/CommitDialog';
import { HistoryBranchBar } from '../../../src/ui/history/HistoryBranchBar';
import { HistoryWindow } from '../../../src/ui/history/HistoryWindow';
import { sampleProject } from '../../model/fixtures';
import { createHarness } from '../harness';
import { DEFAULT_PLAN, HASHES, fakeHistory } from './historyFake';

// The merge in progress and the merge commit (stage #4763, GW5, decisions 25 to 32): Prepare merge,
// the notice with Commit merge… and Discard merge, the strip's badge, the merge variant of the
// Commit dialog and the status bar item. The review's Apply and commit… has its own test file.

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  openMergeReview: vi.fn(),
  projectHistory: () => mocks.history,
}));

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  mocks.history = null;
  vi.mocked(openMergeReview).mockClear();
  openProject.value = null;
});
afterEach(() => {
  cleanup();
  openProject.value = null;
});

/** An open project whose proposals list holds exactly `ids` (D1, decision 18 of #5290). */
function openWithProposals(ids: readonly string[]): void {
  openProject.value = {
    session: {
      store: { readOnly: signal(false), reviewing: signal(false) },
      who: { effective: signal(null) },
      proposals: { list: signal(ids.map((id) => ({ id }))) },
    },
  } as unknown as NonNullable<typeof openProject.value>;
}

const HASH_X = 'd'.repeat(40);
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const q = (selector: string) => document.querySelector<HTMLElement>(selector);
const text = () => document.body.textContent ?? '';

const OWN: MergeInProgressState = {
  mergeHead: HASH_X,
  branchLabel: 'feature/x',
  subject: "Merge branch 'feature/x' into main",
  ownMerge: true,
  proposalId: 'merge-1',
};
const TERMINAL: MergeInProgressState = { ...OWN, ownMerge: false, proposalId: null };

const CAND = {
  name: 'feature/x',
  ref: 'refs/heads/feature/x',
  hash: HASH_X,
  remote: null,
};

function readyPlan(over: Partial<MergePlan> = {}): MergePlan {
  return {
    status: 'ready',
    candidate: CAND,
    base: { hash: 'abc1234'.padEnd(40, '0'), subject: 'Base' },
    direct: 1,
    conflicts: 0,
    outside: 0,
    kept: 0,
    fastForward: false,
    ...over,
  } as MergePlan;
}

function mergePlan(over: Record<string, unknown> = {}) {
  return {
    status: 'plan',
    plan: {
      ...DEFAULT_PLAN.plan,
      merge: {
        parents: [HASHES[0], HASH_X],
        message: "Merge branch 'feature/x' into main\n",
        own: true,
        proposalId: 'merge-1',
        resolved: { total: 3, theirs: 2, ours: 1 },
        fastForward: false,
        ...over,
      },
    },
  };
}

/** The strip with the Merge branch dialog open on `feature/x`, its plan ready. */
async function openMerge(plan: MergePlan = readyPlan()) {
  const history = fakeHistory();
  history.set.branches({
    local: [
      { name: 'main', ref: 'refs/heads/main', hash: HASHES[0] },
      { name: 'feature/x', ref: CAND.ref, hash: HASH_X },
    ],
    remotes: [],
  } as never);
  history.spies.mergeRowInfo.mockResolvedValue({
    ahead: 1,
    capped: false,
    merged: false,
    touchesProject: true,
    author: 'Beto',
    at: new Date().toISOString(),
    subject: 'Work',
  });
  history.spies.planMerge.mockResolvedValue(plan);
  history.spies.commitPlan.mockResolvedValue(mergePlan());
  render(<HistoryBranchBar history={history} />);
  fireEvent.click(q('[data-history-merge]') as HTMLElement);
  await flush();
  fireEvent.click(q('[data-merge-branch="feature/x"]') as HTMLElement);
  await waitFor(() => expect(q('[data-merge-preview]')).not.toBeNull());
  return history;
}
const prepare = () => q('[data-merge-prepare]') as HTMLButtonElement;

describe('Prepare merge', () => {
  it('starts the merge for the chosen branch from the click', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockResolvedValue({ status: 'error' });
    expect(prepare().disabled).toBe(false);
    fireEvent.click(prepare());
    await flush();
    expect(history.spies.prepareMerge).toHaveBeenCalledWith(CAND);
    expect(q('[data-merge-prepare-failure]')?.textContent).toContain(
      'Could not prepare the merge',
    );
  });

  it('a merge with no conflict goes to the commit dialog', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockResolvedValue({
      status: 'prepared',
      conflicts: 0,
      proposalId: null,
      noConflict: true,
      fastForward: false,
    });
    fireEvent.click(prepare());
    await waitFor(() => expect(q('[data-commit-merge]')).not.toBeNull());
    expect(q('[data-merge-preview]')).toBeNull();
    expect(openMergeReview).not.toHaveBeenCalled();
  });

  it('a merge with conflicts closes the dialog and opens its proposal in the review', async () => {
    const history = await openMerge(readyPlan({ conflicts: 2 }));
    history.spies.prepareMerge.mockResolvedValue({
      status: 'prepared',
      conflicts: 2,
      proposalId: 'merge-1',
      noConflict: false,
      fastForward: false,
    });
    fireEvent.click(prepare());
    await flush();
    expect(openMergeReview).toHaveBeenCalledWith(null, 'merge-1');
    expect(q('[data-merge-preview]')).toBeNull();
    expect(q('[data-commit-merge]')).toBeNull();
  });

  it('says the permission was not granted', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockResolvedValue({ status: 'permission' });
    fireEvent.click(prepare());
    await flush();
    expect(q('[data-merge-prepare-failure]')?.textContent).toContain(
      'Write permission was not granted',
    );
    expect(prepare().disabled).toBe(false);
  });

  it('shows a refusal of the writer', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockResolvedValue({
      status: 'refused',
      refusal: { kind: 'ref-moved' },
    });
    fireEvent.click(prepare());
    await flush();
    expect(q('[data-merge-prepare-failure]')).not.toBeNull();
  });

  it('replaces the preview when the recomputed plan is no longer ready', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockResolvedValue({
      status: 'plan',
      plan: { status: 'refused', candidate: CAND, refusal: { kind: 'detached-head' } },
    });
    fireEvent.click(prepare());
    await flush();
    expect(q('[data-merge-preview]')?.dataset.mergeStatus).toBe('refused');
    expect(prepare().disabled).toBe(true);
  });

  it('an unfinished merge says it is in progress and offers Discard and Close', async () => {
    const history = await openMerge();
    history.spies.prepareMerge.mockImplementation(() => {
      history.set.mergeInProgress(OWN);
      return Promise.resolve({
        status: 'incomplete',
        step: 'proposal',
        proposalId: 'merge-1',
        error: 'x',
      });
    });
    fireEvent.click(prepare());
    await flush();
    const box = q('[data-merge-incomplete]') as HTMLElement;
    expect(box.textContent).toContain('The merge is in progress');
    expect(box.textContent).toContain('writing the merge proposal');
    expect(box.querySelector('[data-merge-discard]')).not.toBeNull();
    expect(text()).toContain('Close');
    expect(prepare().disabled).toBe(true);
  });

  it('keeps the footer note about discarding and the fast-forward note', async () => {
    await openMerge(readyPlan({ fastForward: true }));
    expect(text()).toContain('You can discard the merge until you commit.');
    expect(text()).toContain('this would be a fast-forward');
    expect(text()).not.toContain('next version');
  });
});

describe('the notice', () => {
  const notice = () => q('[data-merge-notice]');

  it('is absent without a merge in progress', () => {
    const history = fakeHistory();
    render(<HistoryWindow history={history} />);
    expect(notice()).toBeNull();
  });

  it('an app merge names the branch and has Commit merge… and Discard merge', () => {
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    expect(notice()?.dataset.mergeNotice).toBe('own');
    expect(notice()?.textContent).toContain(
      'The merge of feature/x is not committed yet',
    );
    expect(q('[data-merge-commit]')?.textContent).toContain('Commit merge…');
    expect(q('[data-merge-discard]')?.textContent).toContain('Discard merge');
  });

  it('Review merge opens the merge proposal review (stage #5229, RV6, D37)', () => {
    openWithProposals(['merge-1']);
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    const review = q('[data-merge-review]');
    expect(review?.textContent).toContain('Review merge');
    fireEvent.click(review as HTMLElement);
    expect(openMergeReview).toHaveBeenCalledWith(openProject.value, 'merge-1');
  });

  it('hides Review merge once the proposal is not in the list (folder gone, D18 of #5290)', () => {
    openWithProposals(['other']);
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    expect(q('[data-merge-review]')).toBeNull();
    expect(q('[data-merge-commit]')).not.toBeNull();
    expect(q('[data-merge-discard]')).not.toBeNull();
  });

  it('a merge without a proposal has no Review merge', () => {
    const history = fakeHistory();
    history.set.mergeInProgress({ ...OWN, proposalId: null });
    render(<HistoryWindow history={history} />);
    expect(q('[data-merge-review]')).toBeNull();
    expect(q('[data-merge-commit]')).not.toBeNull();
  });

  it('pt-BR: Revisar merge', () => {
    openWithProposals(['merge-1']);
    locale.value = 'pt-BR';
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    expect(q('[data-merge-review]')?.textContent).toContain('Revisar merge');
  });

  it('Commit merge… opens the merge commit dialog', async () => {
    const history = fakeHistory();
    history.spies.commitPlan.mockResolvedValue(mergePlan());
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    fireEvent.click(q('[data-merge-commit]') as HTMLElement);
    await waitFor(() => expect(q('[data-commit-merge]')).not.toBeNull());
  });

  it('a terminal merge has no Discard and says git status then git merge --abort', () => {
    const history = fakeHistory();
    history.set.mergeInProgress(TERMINAL);
    render(<HistoryWindow history={history} />);
    expect(notice()?.dataset.mergeNotice).toBe('terminal');
    expect(q('[data-merge-discard]')).toBeNull();
    expect(q('[data-merge-commit]')).not.toBeNull();
    expect(notice()?.textContent).toContain('git status');
    expect(notice()?.textContent).toContain('git merge --abort');
  });

  it('Discard asks first, then discards', async () => {
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    fireEvent.click(q('[data-merge-discard]') as HTMLElement);
    expect(text()).toContain('Edits made since the merge started are lost.');
    expect(history.spies.discardMerge).not.toHaveBeenCalled();
    fireEvent.click(q('[data-merge-discard-confirm]') as HTMLElement);
    await flush();
    expect(history.spies.discardMerge).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain('Edits made since');
  });

  it('a discarded merge queues the "Merge discarded" toast for the reopened editor', async () => {
    carriedToast.value = null;
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    fireEvent.click(q('[data-merge-discard]') as HTMLElement);
    fireEvent.click(q('[data-merge-discard-confirm]') as HTMLElement);
    await flush();
    // Discard reopens the project: the toast goes to the editor that opens, not to the one that closes.
    expect(carriedToast.value).toBe('Merge discarded');
  });

  it('cancelling the confirmation discards nothing', () => {
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    fireEvent.click(q('[data-merge-discard]') as HTMLElement);
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Cancel',
    ) as HTMLElement;
    fireEvent.click(cancel);
    expect(history.spies.discardMerge).not.toHaveBeenCalled();
    expect(text()).not.toContain('Edits made since');
  });

  it.each([
    [{ status: 'permission' }, 'Write permission was not granted'],
    [{ status: 'error' }, 'Could not discard the merge'],
    [{ status: 'busy' }, 'Finish the edit in progress, then discard the merge again.'],
    [{ status: 'incomplete', step: 'project', error: 'x' }, 'saving the merged project'],
  ])('a failed Discard (%j) says why', async (outcome, expected) => {
    const history = fakeHistory();
    history.spies.discardMerge.mockResolvedValue(outcome);
    history.set.mergeInProgress(OWN);
    render(<HistoryWindow history={history} />);
    fireEvent.click(q('[data-merge-discard]') as HTMLElement);
    fireEvent.click(q('[data-merge-discard-confirm]') as HTMLElement);
    await flush();
    expect(q('[data-merge-discard-failure]')?.textContent).toContain(expected);
  });
});

describe('the strip', () => {
  it('has no badge and enabled actions without a merge', () => {
    const history = fakeHistory();
    render(<HistoryBranchBar history={history} />);
    expect(q('[data-merge-in-progress]')).toBeNull();
    expect(q('[data-merge-badge]')).toBeNull();
    expect((q('[data-history-merge]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the badge and disables New branch… and Merge branch… during a merge', () => {
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    render(<HistoryBranchBar history={history} />);
    expect(q('[data-merge-in-progress]')).not.toBeNull();
    expect(q('[data-merge-badge]')?.textContent).toContain('merge in progress');
    expect((q('[data-history-merge]') as HTMLButtonElement).disabled).toBe(true);
    const buttons = Array.from(document.querySelectorAll('button'));
    const created = buttons.find((b) => b.textContent?.includes('New branch…'));
    expect((created as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('the merge commit dialog', () => {
  async function open(plan: unknown = mergePlan(), outcome?: unknown) {
    const history = fakeHistory();
    history.spies.commitPlan.mockResolvedValue(plan);
    if (outcome) history.spies.commit.mockResolvedValue(outcome);
    const onClose = vi.fn();
    const harness = createHarness(sampleProject());
    render(
      <EditorContext.Provider value={harness.context}>
        <CommitDialog history={history} onClose={onClose} />
      </EditorContext.Provider>,
    );
    await waitFor(() => expect(document.querySelector('textarea')).not.toBeNull());
    return { history, onClose, harness };
  }
  const message = () => document.querySelector('textarea') as HTMLTextAreaElement;

  it('shows both parents, the message and the resolved line', async () => {
    await open();
    expect(q('[data-commit-merge]')).not.toBeNull();
    expect(document.querySelectorAll('[data-commit-parent]')).toHaveLength(2);
    expect(q('[data-commit-parent]')?.textContent).toContain(HASHES[0].slice(0, 7));
    expect(text()).toContain(`theirs ${HASH_X.slice(0, 7)}`);
    expect(message().value).toBe(
      "Merge branch 'feature/x' into main\n\n3 conflicts resolved in Mapping (2 theirs, 1 ours)",
    );
    expect(text()).toContain('Commit merge');
  });

  it('uses the singular for one conflict and no line without a proposal', async () => {
    await open(mergePlan({ resolved: { total: 1, theirs: 0, ours: 1 } }));
    expect(message().value).toContain(
      '1 conflict resolved in Mapping (0 theirs, 1 ours)',
    );
    cleanup();
    await open(mergePlan({ resolved: null }));
    expect(message().value).toBe("Merge branch 'feature/x' into main");
  });

  it('writes the pt-BR line', async () => {
    locale.value = 'pt-BR';
    await open();
    expect(message().value).toContain(
      '3 conflitos resolvidos no Mapping (2 deles, 1 nossos)',
    );
  });

  it('notes the fast-forward the terminal would do', async () => {
    await open(mergePlan({ fastForward: true }));
    expect(q('[data-commit-fast-forward]')?.textContent).toContain(
      'In the terminal this would be a fast-forward; the app creates a merge commit',
    );
  });

  it('Not now closes and leaves the merge', async () => {
    const { history, onClose } = await open();
    const notNow = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Not now',
    ) as HTMLElement;
    fireEvent.click(notNow);
    expect(onClose).toHaveBeenCalled();
    expect(history.spies.commit).not.toHaveBeenCalled();
  });

  it('commits and toasts the merge commit', async () => {
    const { history, onClose, harness } = await open(mergePlan(), {
      status: 'committed',
      hash: HASHES[1],
      branch: 'main',
      merge: true,
    });
    fireEvent.click(
      Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.type === 'submit',
      ) as HTMLElement,
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(history.spies.commit).toHaveBeenCalled();
    expect(harness.context.ui.toast.value).toBe(
      `Merge committed ${HASHES[1].slice(0, 7)}`,
    );
  });

  it('enables Commit merge when the merge changes no file (tree equals HEAD’s)', async () => {
    const plan = mergePlan();
    await open({ status: 'plan', plan: { ...plan.plan, files: [] } });
    const submit = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button'),
    ).find((b) => b.type === 'submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });

  it('says which file is still in conflict', async () => {
    await open(undefined);
    cleanup();
    await open({
      status: 'plan',
      plan: {
        ...mergePlan().plan,
        refusal: { kind: 'unsupported-write', reason: 'unmerged', path: 'README.md' },
      },
    });
    expect(q('[data-commit-refusal]')?.textContent).toContain(
      'README.md is still in conflict: git add it in the terminal',
    );
  });

  it('says to apply the merge proposal first', async () => {
    await open({
      status: 'plan',
      plan: {
        ...mergePlan().plan,
        refusal: { kind: 'unsupported-write', reason: 'merge-proposal-open' },
      },
    });
    expect(q('[data-commit-refusal]')?.textContent).toContain(
      'Apply the merge proposal first',
    );
  });
});

describe('the status bar', () => {
  function bar() {
    const harness = createHarness(sampleProject());
    render(
      <EditorContext.Provider value={harness.context}>
        <StatusBar />
      </EditorContext.Provider>,
    );
  }

  it('has no item without a merge', () => {
    mocks.history = fakeHistory();
    bar();
    expect(q('[data-status-merge]')).toBeNull();
  });

  it('shows "Merge in progress" while a merge is in progress', () => {
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    mocks.history = history;
    bar();
    expect(q('[data-status-merge]')?.textContent).toContain('Merge in progress');
  });

  it('shows it in pt-BR', () => {
    locale.value = 'pt-BR';
    const history = fakeHistory();
    history.set.mergeInProgress(OWN);
    mocks.history = history;
    bar();
    expect(q('[data-status-merge]')?.textContent).toContain('Merge em andamento');
  });
});
