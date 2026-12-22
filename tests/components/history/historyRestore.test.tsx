import { signal } from '@preact/signals';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';

// The flow of "Restore this version" (stage #3229, GR3, decisions 8 and 9): from the History bar's
// button, through the restore (mocked at the store boundary), to the review that opens on the new
// proposal through `RestoredReview`, once and only in the project's own editor.

const openReviewIn = vi.fn(() => true);
const restoreHistoryVersion = vi.fn();
const editor = { open: {} };
const viewEditor = { open: { history: {} } };
let current: unknown = editor;

const FULL = 'a'.repeat(40);
const side = {
  id: 'aaaaaaa',
  tree: 't',
  author: 'Ana',
  at: '2026-01-01T00:00:00.000Z',
};

async function setup(options: { readOnly?: boolean; reviewing?: boolean } = {}) {
  vi.resetModules();
  openReviewIn.mockClear();
  current = editor;
  restoreHistoryVersion.mockReset();
  vi.doMock('../../../src/store/historyRestore', () => ({ restoreHistoryVersion }));
  vi.doMock('../../../src/ui/review/useReviewCommands', () => ({ openReviewIn }));
  vi.doMock('../../../src/ui/EditorContext', () => ({ useEditor: () => current }));
  const view = await import('../../../src/app/historyView');
  const { HistoryBarView } = await import('../../../src/ui/history/HistoryBar');
  const { RestoredReview } = await import('../../../src/ui/history/RestoredReview');
  const base = {
    kind: 'folder',
    session: {
      store: {
        readOnly: signal(options.readOnly ?? false),
        reviewing: signal(options.reviewing ?? false),
      },
      who: { effective: signal(null) },
    },
  } as never;
  // The controller registered itself on import; this base is the open project here.
  view.registerSwitchHooks({
    reopen: async () => ({ status: 'failed', error: 'not-found' }),
    close: async () => undefined,
    current: () => base,
  });
  const repo = {
    readHead: async () => ({ hash: FULL }),
    readCommit: async () => ({ message: 'Old format\n' }),
  } as never;
  const Bar = () => (
    <HistoryBarView
      target={{ kind: 'snapshot', source: side }}
      subjectOf={() => 'Old format'}
      lfsMissing={0}
      restore={{
        status: view.restoreStatus.value,
        blockedBy: view.restoreBlockedBy(base),
        onRestore: () => void view.restoreSideFromHistory(base, repo, side, []),
      }}
      onBack={vi.fn()}
    />
  );
  return { view, Bar, RestoredReview };
}

/** Runs the pending effects: Preact defers them past a short sleep. */
const flushEffects = () => act(async () => {});

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

describe('Restore this version, from the button to the review', () => {
  it('writes the proposal, and the project editor opens its review once', async () => {
    const { view, Bar, RestoredReview } = await setup();
    restoreHistoryVersion.mockResolvedValue({ ok: true, proposalId: 'restore-aaaaaaa' });
    render(<Bar />);
    fireEvent.click(screen.getByRole('button', { name: t('history.restore.action') }));
    await waitFor(() =>
      expect(view.restoredProposal.value).toEqual({ id: 'restore-aaaaaaa' }),
    );
    expect(restoreHistoryVersion).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ hash: FULL, subject: 'Old format' }),
      null,
    );
    // Not consumed while the History view is up (the project's editor is hidden, without it).
    expect(openReviewIn).not.toHaveBeenCalled();

    render(<RestoredReview />);
    await waitFor(() =>
      expect(openReviewIn).toHaveBeenCalledWith(editor, 'restore-aaaaaaa'),
    );
    expect(view.restoredProposal.value).toBeNull();
    cleanup();
    render(<RestoredReview />);
    expect(openReviewIn).toHaveBeenCalledTimes(1);
  });

  it('opens no review when the version is the same as the project', async () => {
    const { view, Bar, RestoredReview } = await setup();
    restoreHistoryVersion.mockResolvedValue({ ok: false, error: 'nothing-to-restore' });
    render(
      <>
        <Bar />
        <RestoredReview />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: t('history.restore.action') }));
    await waitFor(() => expect(view.restoreStatus.value.status).toBe('same'));
    expect(openReviewIn).not.toHaveBeenCalled();
    expect(view.restoredProposal.value).toBeNull();
  });

  it('refuses on a read-only project: the button is off and nothing is written', async () => {
    const { Bar } = await setup({ readOnly: true });
    render(<Bar />);
    const button = screen.getByRole('button', {
      name: t('history.restore.action'),
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(restoreHistoryVersion).not.toHaveBeenCalled();
  });

  it('refuses during a review: the button is off with the tooltip and nothing is written', async () => {
    const { Bar } = await setup({ reviewing: true });
    render(<Bar />);
    const button = screen.getByRole('button', {
      name: t('history.restore.action'),
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(document.body.innerHTML).toContain(t('history.restore.tip.reviewing'));
    fireEvent.click(button);
    expect(restoreHistoryVersion).not.toHaveBeenCalled();
  });

  it('opens no review in a hidden editor, nor in a History view; the shown project editor takes it', async () => {
    const { view, RestoredReview } = await setup();
    view.restoredProposal.value = { id: 'restore-aaaaaaa' };
    render(<RestoredReview hidden />);
    cleanup();
    current = viewEditor;
    render(<RestoredReview />);
    cleanup();
    expect(openReviewIn).not.toHaveBeenCalled();
    expect(view.restoredProposal.value).toEqual({ id: 'restore-aaaaaaa' });
    current = editor;
    render(<RestoredReview />);
    await waitFor(() => expect(openReviewIn).toHaveBeenCalledTimes(1));
    expect(view.restoredProposal.value).toBeNull();
  });
});

describe('Review first waits for the merged project (#5294)', () => {
  const preMerge = { revision: 4 };
  const merged = { revision: 5 };
  const proposal = { id: 'merge-incoming-review' };
  const incomingReviewProposal = vi.fn<(...args: unknown[]) => typeof proposal>(
    () => proposal,
  );

  async function setupMerge() {
    incomingReviewProposal.mockClear();
    const committed = signal<{ revision: number }>(preMerge);
    const mergeInProgress = signal<{ branchLabel: string } | null>({
      branchLabel: 'feature/x',
    });
    vi.doMock('../../../src/store/mergeIncoming', () => ({
      INCOMING_REVIEW_ID: 'merge-incoming-review',
      incomingReviewProposal,
    }));
    vi.doMock('../../../src/ui/history/useMergeInProgress', () => ({
      useProjectHistory: () => ({ mergeInProgress }),
    }));
    const { view, RestoredReview } = await setup();
    const own = { open: {}, store: { committed } };
    current = own;
    view.openMergeReview(null, 'merge-incoming-review', merged.revision);
    return { view, RestoredReview, committed, mergeInProgress, own };
  }

  afterEach(() => {
    vi.doUnmock('../../../src/store/mergeIncoming');
    vi.doUnmock('../../../src/ui/history/useMergeInProgress');
  });

  it('opens nothing over the pre-merge project, then once over the merged one', async () => {
    const { view, RestoredReview, committed, own } = await setupMerge();
    render(<RestoredReview />);
    await flushEffects();
    expect(openReviewIn).not.toHaveBeenCalled();
    expect(view.restoredProposal.value).not.toBeNull();

    committed.value = merged;
    await waitFor(() => expect(openReviewIn).toHaveBeenCalledTimes(1));
    expect(incomingReviewProposal).toHaveBeenCalledWith(merged, expect.anything());
    expect(openReviewIn).toHaveBeenCalledWith(
      own,
      'merge-incoming-review',
      undefined,
      proposal,
    );
    expect(view.restoredProposal.value).toBeNull();
    committed.value = { revision: 6 };
    await flushEffects();
    expect(openReviewIn).toHaveBeenCalledTimes(1);
  });

  it('drops the hand-off of a merge that ended meanwhile', async () => {
    const { view, RestoredReview, committed, mergeInProgress } = await setupMerge();
    render(<RestoredReview />);
    mergeInProgress.value = null;
    await waitFor(() => expect(view.restoredProposal.value).toBeNull());
    committed.value = merged;
    await flushEffects();
    expect(openReviewIn).not.toHaveBeenCalled();
  });

  it('drops a waiting hand-off when the project editor unmounts', async () => {
    const { view, RestoredReview } = await setupMerge();
    const shown = render(<RestoredReview />);
    await flushEffects();
    shown.rerender(<></>);
    await flushEffects();
    expect(view.restoredProposal.value).toBeNull();
  });
});

// Stage #5731, decisions 1, 4, 35 and 36: the restore review takes the window layout of a merge.
describe('the review of a restored version', () => {
  const RID = 'restore-abc1234';

  async function setupReview() {
    vi.resetModules();
    vi.doUnmock('../../../src/ui/review/useReviewCommands');
    vi.doUnmock('../../../src/ui/EditorContext');
    vi.doUnmock('../../../src/store/historyRestore');
    const windows = await import('../../../src/store/toolWindows');
    const { openReviewHarness } = await import('../review/reviewHarness');
    const { richScenario } = await import('../../store/proposalHarness');
    const { openReviewIn: open } =
      await import('../../../src/ui/review/useReviewCommands');
    const { useReviewSync } = await import('../../../src/app/useReviewSync');
    const { EditorPanel } = await import('../../../src/app/EditorPanel');
    const { EditorContext } = await import('../../../src/ui/EditorContext');
    const { ProposalsWindow, ProposalsHeaderActions } =
      await import('../../../src/ui/review/ProposalsWindow');
    const made = richScenario(RID);
    const h = await openReviewHarness({
      project: made.project,
      proposals: [made.proposal, { ...made.proposal, id: 'P2', title: 'By an agent' }],
    });
    const { useShowProblem } = await import('../../../src/ui/review/useReview');
    function Problem() {
      const show = useShowProblem();
      return <button onClick={show}>show problem</button>;
    }
    windows.setHistoryAvailable(true);
    windows.showToolWindow('history');
    function Sync() {
      useReviewSync();
      return null;
    }
    render(
      <EditorContext.Provider value={h.context}>
        <Sync />
        <EditorPanel
          busy={false}
          dialogs={{} as never}
          onReplace={() => undefined}
          onGoToAnnotation={() => undefined}
        />
        <ProposalsHeaderActions />
        <ProposalsWindow onHelp={() => undefined} />
        <Problem />
      </EditorContext.Provider>,
    );
    return { h, windows, open, title: made.proposal.title };
  }

  it('opens Details and Changes, closes the bottom, and leaving brings it back', async () => {
    const { h, windows, open } = await setupReview();
    act(() => {
      expect(open(h.context, RID)).toBe(true);
    });
    expect(windows.openWindowsOf('left')).toEqual(['changes']);
    expect(windows.openWindowsOf('right')).toContain('details');
    expect(windows.openWindowsOf('bottom')).toEqual([]);
    act(() => {
      h.review.close();
    });
    expect(windows.openWindowsOf('bottom')).toEqual(['history']);
    expect(windows.openWindowsOf('left')).not.toContain('changes');
  });

  it('Proposals never lists the restore nor its tree, and keeps the folder check', async () => {
    const { h, open, title } = await setupReview();
    act(() => {
      open(h.context, RID);
    });
    expect(screen.queryByText(title)).toBeNull();
    expect(screen.queryByRole('tree')).toBeNull();
    expect(
      screen.getAllByRole('button', { name: t('proposals.scan') }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: t('review.nextPending') })).toBeNull();
    // The agent proposal stays listed, with its Review off (decision 36).
    expect(screen.getByText('By an agent')).toBeTruthy();
    expect(document.body.textContent).toContain(t('proposals.finishReviewFirst'));
  });

  it('Go to the problem opens Changes', async () => {
    const { h, windows, open } = await setupReview();
    act(() => {
      open(h.context, RID);
    });
    const first = h.review.derived.proposal.peek()?.changes[0]?.id ?? '';
    vi.spyOn(h.review.derived.invalid, 'peek').mockReturnValue({
      changeIds: new Set([first]),
      related: new Set<string>(),
    });
    act(() => windows.hideToolWindow('changes'));
    fireEvent.click(screen.getByRole('button', { name: 'show problem' }));
    expect(windows.openWindowsOf('left')).toEqual(['changes']);
    expect(windows.openWindowsOf('bottom')).toEqual([]);
  });
});
