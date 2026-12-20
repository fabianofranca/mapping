import { signal } from '@preact/signals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact';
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
    await waitFor(() => expect(view.restoredProposal.value).toBe('restore-aaaaaaa'));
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
    view.restoredProposal.value = 'restore-aaaaaaa';
    render(<RestoredReview hidden />);
    cleanup();
    current = viewEditor;
    render(<RestoredReview />);
    cleanup();
    expect(openReviewIn).not.toHaveBeenCalled();
    expect(view.restoredProposal.value).toBe('restore-aaaaaaa');
    current = editor;
    render(<RestoredReview />);
    await waitFor(() => expect(openReviewIn).toHaveBeenCalledTimes(1));
    expect(view.restoredProposal.value).toBeNull();
  });
});
