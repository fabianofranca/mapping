import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact';
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openProject } from '../../../src/app/controller';
import { historyView, restoreStatus } from '../../../src/app/historyView';
import { t } from '../../../src/i18n';
import { restoreHistoryVersion } from '../../../src/store/historyRestore';
import { locale } from '../../../src/store/settings';
import { HistoryWindow } from '../../../src/ui/history/HistoryWindow';
import { EditorContext } from '../../../src/ui/EditorContext';
import { formatFullDate } from '../../../src/ui/review/format';
import { sampleProject } from '../../model/fixtures';
import { createHarness } from '../harness';
import { HASHES, entry, fakeHistory, readySummary } from './historyFake';

// The History window (stage #3219, GH4, decisions 4, 10, 11 and 14): rows, selection, keyboard,
// Uncommitted changes, "Load more" and the notices. It reads a `GitHistory`; here a fake of signals.

vi.mock('../../../src/store/historyRestore', () => ({ restoreHistoryVersion: vi.fn() }));

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const rows = () => [
  entry(HASHES[0], 'Add banner', 'Ana', 1_700_000_300),
  entry(HASHES[1], 'Rename and delete', 'Beto', 1_700_000_200),
  entry(HASHES[2], 'Old format', 'Caio', 1_700_000_100),
];

function readyHistory() {
  const history = fakeHistory();
  history.set.rows(rows());
  history.set.summaries(
    new Map([
      [HASHES[0], readySummary({ created: 1 })],
      [HASHES[1], readySummary({ changed: 1, removed: 1 })],
    ]),
  );
  return history;
}

const rowButton = (hash: string) =>
  document.querySelector<HTMLButtonElement>(
    `[data-history-key="${hash}"]`,
  ) as HTMLButtonElement;

describe('rows', () => {
  it('lists each commit with subject, author, date, short hash and summary', () => {
    render(<HistoryWindow history={readyHistory()} />);
    const first = rowButton(HASHES[0]);
    expect(first.textContent).toContain('Add banner');
    expect(first.textContent).toContain('Ana');
    expect(first.textContent).toContain(HASHES[0].slice(0, 7));
    expect(first.textContent).toContain(
      formatFullDate('2023-11-14T22:18:20.000Z', 'en-US'),
    );
    expect(first.textContent).toContain('1 created');
    expect(rowButton(HASHES[1]).textContent).toContain('1 changed, 1 removed');
  });

  // Finding 7 (CL1): the author, the date and the hash and the summary are never lost to an
  // ellipsis (the real measurement is the visual check at 1280x720 and 900x720).
  it('the meta and the summary give their full text in a tooltip and wrap instead of cutting', () => {
    render(<HistoryWindow history={readyHistory()} />);
    const button = rowButton(HASHES[1]);
    const meta = button.querySelector<HTMLElement>('.history-row-meta');
    const summary = button.querySelector<HTMLElement>('.history-row-summary');
    expect(meta?.title).toBe(meta?.textContent);
    expect(meta?.title).toContain(HASHES[1].slice(0, 7));
    expect(summary?.title).toBe('1 changed, 1 removed');
    expect(button.querySelector<HTMLElement>('.history-row-subject')?.title).toBe(
      'Rename and delete',
    );
    const css = readFileSync('src/theme/panels.css', 'utf8');
    const rule =
      /\.history-row-meta,\s*\.history-row-summary\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).not.toBe('');
    expect(rule).not.toMatch(/white-space:\s*nowrap/);
    expect(rule).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('publishes the number of listed commits in data-history-commits', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(
      document
        .querySelector('[data-history-commits]')
        ?.getAttribute('data-history-commits'),
    ).toBe('3');
  });

  it('shows "…" while a summary is not ready', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(rowButton(HASHES[2]).textContent).toContain('…');
  });

  it('shows a commit that cannot be read as such, with the reason in its tooltip, and cannot be selected', () => {
    const history = readyHistory();
    history.set.summaries(
      new Map([[HASHES[2], { status: 'unreadable', reason: 'bad-json' }]]),
    );
    render(<HistoryWindow history={history} />);
    const row = rowButton(HASHES[2]);
    expect(row.textContent).toContain(t('history.unreadable'));
    expect(row.disabled).toBe(true);
    expect(
      row.closest('[data-history-row]')?.getAttribute('title') ?? row.title,
    ).toContain('bad-json');
    fireEvent.click(row);
    expect(history.spies.select).not.toHaveBeenCalled();
  });

  it('says so when no commit changed the project', () => {
    const history = fakeHistory();
    render(<HistoryWindow history={history} />);
    expect(screen.getByText(t('history.empty'))).toBeTruthy();
  });
});

describe('selection', () => {
  it('a click selects the row alone, Ctrl+click and Cmd+click add it', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    fireEvent.click(rowButton(HASHES[0]));
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[0], false);
    fireEvent.click(rowButton(HASHES[1]), { ctrlKey: true });
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[1], true);
    fireEvent.click(rowButton(HASHES[2]), { metaKey: true });
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[2], true);
  });

  it('marks the selected rows with aria-pressed', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    expect(rowButton(HASHES[0]).getAttribute('aria-pressed')).toBe('false');
    act(() => history.set.selection({ kind: 'rows', keys: [HASHES[0], HASHES[2]] }));
    expect(rowButton(HASHES[0]).getAttribute('aria-pressed')).toBe('true');
    expect(rowButton(HASHES[1]).getAttribute('aria-pressed')).toBe('false');
    expect(rowButton(HASHES[2]).getAttribute('aria-pressed')).toBe('true');
  });

  it('"Changes in this commit" in the row menu selects the commit\'s changes', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    const row = rowButton(HASHES[1]).closest('[data-history-row]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /./, expanded: false }));
    fireEvent.click(screen.getByRole('menuitem', { name: t('history.row.changes') }));
    expect(history.spies.selectChanges).toHaveBeenCalledWith(HASHES[1]);
  });

  it('marks "Changes in this commit" as pressed on its row', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    act(() => history.set.selection({ kind: 'changes', key: HASHES[1] }));
    expect(rowButton(HASHES[1]).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('keyboard', () => {
  it('the arrows move the focus between the rows', () => {
    render(<HistoryWindow history={readyHistory()} />);
    rowButton(HASHES[0]).focus();
    fireEvent.keyDown(rowButton(HASHES[0]), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowButton(HASHES[1]));
    fireEvent.keyDown(rowButton(HASHES[1]), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowButton(HASHES[2]));
    fireEvent.keyDown(rowButton(HASHES[2]), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rowButton(HASHES[1]));
  });

  it('the arrows stop at the first and the last row', () => {
    render(<HistoryWindow history={readyHistory()} />);
    rowButton(HASHES[0]).focus();
    fireEvent.keyDown(rowButton(HASHES[0]), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rowButton(HASHES[0]));
    rowButton(HASHES[2]).focus();
    fireEvent.keyDown(rowButton(HASHES[2]), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowButton(HASHES[2]));
  });

  it('Enter selects and Ctrl/Cmd+Enter adds to the selection', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    fireEvent.keyDown(rowButton(HASHES[1]), { key: 'Enter' });
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[1], false);
    fireEvent.keyDown(rowButton(HASHES[2]), { key: 'Enter', ctrlKey: true });
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[2], true);
    fireEvent.keyDown(rowButton(HASHES[0]), { key: 'Enter', metaKey: true });
    expect(history.spies.select).toHaveBeenLastCalledWith(HASHES[0], true);
  });
});

describe('Uncommitted changes', () => {
  it('is the first row when the open project differs from HEAD, with its summary', () => {
    const history = readyHistory();
    history.set.uncommitted({
      status: 'changes',
      counts: { created: 0, removed: 0, moved: 0, changed: 1, replaced: 0 },
      total: 1,
      files: 1,
    });
    render(<HistoryWindow history={history} />);
    const list = document.querySelectorAll('[data-history-key]');
    expect(list[0]?.getAttribute('data-history-key')).toBe('working');
    expect(list[0]?.textContent).toContain(t('history.uncommitted'));
    expect(list[0]?.textContent).toContain('1 changed');
    // It is not a commit: the commits counter stays at 3.
    expect(
      document
        .querySelector('[data-history-commits]')
        ?.getAttribute('data-history-commits'),
    ).toBe('3');
    fireEvent.click(list[0] as Element);
    expect(history.spies.select).toHaveBeenLastCalledWith('working', false);
  });

  it('does not show when there is nothing uncommitted', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(document.querySelector('[data-history-key="working"]')).toBeNull();
  });

  const CHANGES = {
    status: 'changes',
    counts: { created: 0, removed: 0, moved: 0, changed: 0, replaced: 0 },
    total: 0,
  } as const;

  it('says how many files when only files changed (decision 18)', () => {
    const history = readyHistory();
    history.set.uncommitted({ ...CHANGES, files: 1 });
    const { unmount } = render(<HistoryWindow history={history} />);
    expect(document.querySelector('[data-history-key="working"]')?.textContent).toContain(
      '1 file',
    );
    unmount();
    history.set.uncommitted({ ...CHANGES, files: 3 });
    render(<HistoryWindow history={history} />);
    expect(document.querySelector('[data-history-key="working"]')?.textContent).toContain(
      '3 files',
    );
  });

  it('has the Commit… button where the app can write, and opens the dialog', async () => {
    const history = readyHistory();
    history.set.uncommitted({ ...CHANGES, files: 1 });
    render(<HistoryWindow history={history} />);
    const button = document.querySelector('[data-commit-open]') as HTMLButtonElement;
    expect(button.textContent).toBe(t('history.commit.action'));
    expect(document.querySelector('[data-commit-dialog]')).toBeNull();
    fireEvent.click(button);
    await act(() => Promise.resolve());
    expect(document.querySelector('[data-commit-dialog]')).not.toBeNull();
    expect(history.spies.commitPlan).toHaveBeenCalledTimes(1);
  });

  it('has no Commit… button where the app cannot write', () => {
    const history = readyHistory();
    history.set.uncommitted({ ...CHANGES, files: 1 });
    history.set.canWrite(false);
    render(<HistoryWindow history={history} />);
    expect(document.querySelector('[data-commit-open]')).toBeNull();
  });
});

describe('paging and the shallow notice', () => {
  it('"Load more" shows while the walk is not done and loads the next page', () => {
    const history = readyHistory();
    history.set.done(false);
    render(<HistoryWindow history={history} />);
    fireEvent.click(screen.getByRole('button', { name: t('history.loadMore') }));
    expect(history.spies.loadMore).toHaveBeenCalledTimes(1);
  });

  it('has no "Load more" when every commit was walked', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(screen.queryByRole('button', { name: t('history.loadMore') })).toBeNull();
  });

  it('ends the list with the shallow-clone notice', () => {
    const history = readyHistory();
    history.set.shallow(true);
    render(<HistoryWindow history={history} />);
    expect(screen.getByText(t('history.shallow'))).toBeTruthy();
  });
});

describe('the connection notices (decisions 1, 2 and 14)', () => {
  it('looks for the repository when it opens idle', () => {
    const history = fakeHistory({ connection: { status: 'idle' } });
    render(<HistoryWindow history={history} />);
    expect(history.spies.connect).toHaveBeenCalledTimes(1);
  });

  it('with no repository, says so and offers Connect repository…', () => {
    const history = fakeHistory({ connection: { status: 'no-folder' } });
    render(<HistoryWindow history={history} />);
    expect(screen.getByText(t('history.noFolder'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('history.connect') }));
    expect(history.spies.pick).toHaveBeenCalledTimes(1);
  });

  it('needing the permission again offers Allow reading the repository', () => {
    const history = fakeHistory({ connection: { status: 'permission' } });
    render(<HistoryWindow history={history} />);
    fireEvent.click(screen.getByRole('button', { name: t('history.allow') }));
    expect(history.spies.allow).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ status: 'no-repo' }, 'history.noRepo'],
    [{ status: 'not-inside' }, 'history.notInside'],
    [{ status: 'unsupported', reason: 'worktree' }, 'history.unsupported.worktree'],
    [{ status: 'unsupported', reason: 'alternates' }, 'history.unsupported.alternates'],
    [{ status: 'unsupported', reason: 'sha256' }, 'history.unsupported.sha256'],
    [{ status: 'unsupported', reason: 'index-v1' }, 'history.unsupported.index-v1'],
    [{ status: 'error' }, 'history.error'],
  ] as const)(
    '%j shows its notice and lets the person connect another folder',
    (state, key) => {
      const history = fakeHistory({ connection: state as never });
      render(<HistoryWindow history={history} />);
      expect(screen.getByText(t(key))).toBeTruthy();
      expect(screen.getByRole('button', { name: t('history.connect') })).toBeTruthy();
    },
  );

  it('shows the rows only when the connection is ready', () => {
    const history = readyHistory();
    act(() => history.set.connection({ status: 'connecting' }));
    render(<HistoryWindow history={history} />);
    expect(document.querySelector('[data-history-key]')).toBeNull();
    expect(screen.getByText(t('history.connecting'))).toBeTruthy();
  });
});

// Restoring from a row (stage #3229, GR3, decision 8): the row menu's "Restore this version".
describe('the row menu restore', () => {
  const repo = {};
  const base = (readOnly = false) =>
    ({
      session: {
        store: { readOnly: signal(readOnly), reviewing: signal(false) },
        who: { effective: signal(null) },
      },
    }) as never;

  function restorable(options: { readOnly?: boolean; unreadable?: boolean } = {}) {
    const history = readyHistory();
    history.repo = () => repo as never;
    if (options.unreadable) {
      history.set.summaries(
        new Map([[HASHES[0], { status: 'unreadable', reason: 'nope' }]]),
      );
    }
    openProject.value = base(options.readOnly);
    return history;
  }
  const menu = (hash: string) =>
    screen.getByRole('button', {
      name: t('history.row.menu', { name: hash.slice(0, 7) }),
    });

  afterEach(() => {
    openProject.value = null;
    historyView.value = null;
    restoreStatus.value = { status: 'idle' };
    vi.mocked(restoreHistoryVersion).mockReset();
  });

  it('"Restore this version" restores that commit, with its full hash and subject', () => {
    vi.mocked(restoreHistoryVersion).mockResolvedValue({
      ok: false,
      error: 'nothing-to-restore',
    });
    render(<HistoryWindow history={restorable()} />);
    fireEvent.click(menu(HASHES[0]));
    fireEvent.click(screen.getByRole('menuitem', { name: t('history.restore.action') }));
    expect(restoreHistoryVersion).toHaveBeenCalledWith(
      openProject.value?.session,
      repo,
      expect.objectContaining({ hash: HASHES[0], subject: 'Add banner' }),
      null,
    );
  });

  it('is off on a read-only project, with the reason as a tooltip', () => {
    render(<HistoryWindow history={restorable({ readOnly: true })} />);
    fireEvent.click(menu(HASHES[0]));
    const item = screen.getByRole('menuitem', { name: t('history.restore.action') });
    expect(
      item.hasAttribute('disabled') || item.getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    expect(item.getAttribute('title')).toBe(t('history.restore.tip.readOnly'));
  });

  it('is off while a restore runs', () => {
    restoreStatus.value = { status: 'running' };
    render(<HistoryWindow history={restorable()} />);
    fireEvent.click(menu(HASHES[0]));
    const item = screen.getByRole('menuitem', { name: t('history.restore.action') });
    expect(item.getAttribute('title')).toBe(t('history.restore.tip.running'));
  });

  it('is not in the menu of an unreadable row, and Uncommitted changes has no menu', () => {
    const history = restorable({ unreadable: true });
    history.set.uncommitted({
      status: 'changes',
      counts: {} as never,
      total: 1,
      files: 1,
    });
    render(<HistoryWindow history={history} />);
    expect((menu(HASHES[0]) as HTMLButtonElement).disabled).toBe(true);
    expect(
      screen.queryByRole('menuitem', { name: t('history.restore.action') }),
    ).toBeNull();
    const working = document.querySelector('[data-history-key="working"]');
    expect(working?.closest('li')?.querySelector('[aria-haspopup]')).toBeNull();
  });

  it('says how it went in the window when no History view is open, and leaves it to the bar otherwise', () => {
    restoreStatus.value = { status: 'same' };
    render(<HistoryWindow history={restorable()} />);
    const line = screen.getByRole('status');
    expect(line.textContent).toBe(t('history.restore.status.same'));
    expect(line.getAttribute('data-history-restore')).toBe('same');
    cleanup();
    historyView.value = {} as never;
    render(<HistoryWindow history={restorable()} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('refreshing (stage #3742, decisions 4 to 6)', () => {
  it('mounting a ready window calls refresh(), and an idle one connects instead', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    expect(history.spies.refresh).toHaveBeenCalledTimes(1);
    expect(history.spies.connect).not.toHaveBeenCalled();
    cleanup();
    const idle = fakeHistory({ connection: { status: 'idle' } });
    render(<HistoryWindow history={idle} />);
    expect(idle.spies.connect).toHaveBeenCalledTimes(1);
    expect(idle.spies.refresh).not.toHaveBeenCalled();
  });

  it('a focus event refreshes while mounted, and not after unmount', () => {
    const history = readyHistory();
    const view = render(<HistoryWindow history={history} />);
    history.spies.refresh.mockClear();
    window.dispatchEvent(new Event('focus'));
    expect(history.spies.refresh).toHaveBeenCalledTimes(1);
    act(() => view.unmount());
    window.dispatchEvent(new Event('focus'));
    expect(history.spies.refresh).toHaveBeenCalledTimes(1);
  });

  it('a visible document refreshes, a hidden one does not, and only while ready', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    history.spies.refresh.mockClear();
    const state = vi.spyOn(document, 'visibilityState', 'get');
    state.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(history.spies.refresh).not.toHaveBeenCalled();
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(history.spies.refresh).toHaveBeenCalledTimes(1);
    act(() => history.set.connection({ status: 'error' }));
    window.dispatchEvent(new Event('focus'));
    expect(history.spies.refresh).toHaveBeenCalledTimes(1);
    state.mockRestore();
  });

  it('Try again in the error state forces a refresh, before Connect repository…', () => {
    const history = fakeHistory({ connection: { status: 'error' } });
    render(<HistoryWindow history={history} />);
    const retry = screen.getByRole('button', { name: t('history.retry') });
    const connect = screen.getByRole('button', { name: t('history.connect') });
    expect(
      retry.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(retry);
    expect(history.spies.refresh).toHaveBeenCalledWith({ force: true });
  });

  it('the other notices have no Try again', () => {
    const history = fakeHistory({ connection: { status: 'no-repo' } });
    render(<HistoryWindow history={history} />);
    expect(screen.queryByRole('button', { name: t('history.retry') })).toBeNull();
  });
});

describe('the focus never falls on body (stage #3742, CL1, F2)', () => {
  it('goes to Try again when the error notice replaces the rows while body has it', async () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    rowButton(HASHES[0]).focus();
    // Refresh (outside this window) had the focus and left the DOM: it is on body.
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    act(() => history.set.connection({ status: 'error' }));
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: t('history.retry') }),
    );
  });

  it('leaves a focus the user put elsewhere alone', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    outside.focus();
    act(() => history.set.connection({ status: 'error' }));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('goes to the first row when the rows return after Try again', () => {
    const history = fakeHistory({ connection: { status: 'error' } });
    history.set.rows(rows());
    render(<HistoryWindow history={history} />);
    const retry = screen.getByRole('button', { name: t('history.retry') });
    expect(document.activeElement).toBe(retry);
    // Try again is clicked, the notice goes away with the focus (body), and the rows return.
    act(() => history.set.connection({ status: 'connecting' }));
    expect(document.activeElement).toBe(document.body);
    act(() => history.set.connection({ status: 'ready' }));
    expect(document.activeElement).toBe(rowButton(HASHES[0]));
  });

  it('goes to the window itself when the rows return with none to focus', () => {
    const history = fakeHistory({ connection: { status: 'error' } });
    render(<HistoryWindow history={history} />);
    act(() => history.set.connection({ status: 'ready' }));
    expect(document.activeElement).toBe(document.querySelector('.history-window'));
  });
});

describe('the branch strip (stage #4763, GW2)', () => {
  const button = () =>
    document.querySelector<HTMLButtonElement>('[data-history-refresh]');
  const strip = () => document.querySelector<HTMLElement>('[data-history-branch]');
  const byText = (text: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes(text),
    );

  it('shows the branch name and the full head hash', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(strip()?.getAttribute('data-history-branch')).toBe('main');
    expect(strip()?.getAttribute('data-history-head')).toBe(HASHES[0]);
    expect(strip()?.textContent).toContain('main');
    expect(strip()?.textContent).toContain(HASHES[0].slice(0, 7));
  });

  it('says Detached at <hash> when HEAD is detached', () => {
    const history = readyHistory();
    history.set.branch({ ref: null, name: null, hash: HASHES[1] });
    render(<HistoryWindow history={history} />);
    expect(strip()?.getAttribute('data-history-branch')).toBe('detached');
    expect(strip()?.getAttribute('data-history-head')).toBe(HASHES[1]);
    expect(strip()?.textContent).toContain(`Detached at ${HASHES[1].slice(0, 7)}`);
  });

  it('is absent while the repository is not ready', () => {
    render(<HistoryWindow history={fakeHistory({ connection: { status: 'error' } })} />);
    expect(strip()).toBeNull();
  });

  it('Refresh forces a refresh and is disabled while one runs', () => {
    const history = readyHistory();
    render(<HistoryWindow history={history} />);
    fireEvent.click(button() as HTMLButtonElement);
    expect(history.spies.refresh).toHaveBeenCalledWith({ force: true });
    act(() => history.set.refreshing(true));
    expect(button()?.disabled).toBe(true);
    act(() => history.set.refreshing(false));
    expect(button()?.disabled).toBe(false);
    act(() => history.set.connection({ status: 'error' }));
    expect(button()).toBeNull();
  });

  it('New branch… shows only with write access and opens the dialog', () => {
    const history = readyHistory();
    history.set.canWrite(false);
    render(<HistoryWindow history={history} />);
    expect(byText('New branch')).toBeUndefined();
    expect(byText('Merge branch')).toBeUndefined();
    act(() => history.set.canWrite(true));
    fireEvent.click(byText('New branch') as HTMLButtonElement);
    expect(document.querySelector('[data-new-branch]')).toBeTruthy();
  });

  it('Merge branch… is enabled where the app can write', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(byText('Merge branch')?.disabled).toBe(false);
  });
});

describe('rows › people faces (stage #4146, PE6)', () => {
  const names = () =>
    Array.from(document.querySelectorAll('.history-row-meta')).map((n) => n.textContent);

  it('without a profile the commit name and its initials stay', () => {
    render(<HistoryWindow history={readyHistory()} />);
    expect(names()[0]).toContain('Ana');
    expect(within(rowButton(HASHES[0]!)).getByText('A')).toBeTruthy();
  });

  it('a profile matched by the commit email (case ignored) shows its name and initials; no match keeps the commit name', async () => {
    const harness = createHarness(sampleProject());
    const created = await harness.context.session.people.create({
      name: 'Ana Souza',
      email: 'A@Example.com',
    });
    if (!created.ok) throw new Error('profile not created');
    const history = readyHistory();
    history.set.rows([
      entry(HASHES[0], 'Add banner', 'Ana', 1_700_000_300),
      {
        ...entry(HASHES[1], 'Other', 'Beto', 1_700_000_200),
        commit: {
          ...entry(HASHES[1], 'Other', 'Beto', 1_700_000_200).commit,
          author: {
            name: 'Beto',
            email: 'beto@example.com',
            timestamp: 1_700_000_200,
            timezone: '+0000',
          },
        },
      },
    ]);
    render(
      <EditorContext.Provider value={harness.context}>
        <HistoryWindow history={history} />
      </EditorContext.Provider>,
    );
    expect(names()[0]).toContain('Ana Souza');
    expect(within(rowButton(HASHES[0]!)).getByText('AS')).toBeTruthy();
    expect(names()[1]).toContain('Beto');
    expect(within(rowButton(HASHES[1]!)).getByText('B')).toBeTruthy();
    expect(document.querySelectorAll('[data-history-row]')).toHaveLength(2);
  });
});
