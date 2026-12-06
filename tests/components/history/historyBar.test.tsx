import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import type { HistorySource, HistoryTarget } from '../../../src/store/gitHistory';
import { locale } from '../../../src/store/settings';
import type { BarRestore } from '../../../src/ui/history/HistoryBar';
import { HistoryBarView } from '../../../src/ui/history/HistoryBar';

// The History bar (stage #3219, GH4, decision 9): "Viewing …" or "Comparing … → …", the LFS notice
// and "Back to the project". It sits where the review bar sits.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const side = (id: string, tree: string | null = 't'): HistorySource => ({
  id,
  tree,
  author: 'Ana',
  at: '2026-01-01T00:00:00.000Z',
});

const subjects: Record<string, string> = { aaaaaaa: 'Old format', bbbbbbb: 'Add banner' };
const subjectOf = (id: string) => subjects[id] ?? null;

function bar(target: HistoryTarget, lfsMissing = 0, onBack = vi.fn()) {
  render(
    <HistoryBarView
      target={target}
      subjectOf={subjectOf}
      lfsMissing={lfsMissing}
      onBack={onBack}
    />,
  );
  return onBack;
}

describe('the History bar', () => {
  it('says which commit it is viewing, with its subject', () => {
    bar({ kind: 'snapshot', source: side('aaaaaaa') });
    expect(screen.getByText('Viewing aaaaaaa · Old format')).toBeTruthy();
  });

  it('drops the separator when the commit is not among the loaded rows', () => {
    bar({ kind: 'snapshot', source: side('ccccccc') });
    expect(screen.getByText('Viewing ccccccc')).toBeTruthy();
  });

  it('names the working copy by its label, with no subject', () => {
    bar({ kind: 'snapshot', source: { ...side('working', null) } });
    expect(screen.getByText('Viewing Uncommitted changes')).toBeTruthy();
  });

  it('says which two commits it is comparing', () => {
    bar({ kind: 'compare', before: side('aaaaaaa'), after: side('bbbbbbb') });
    expect(screen.getByText('Comparing aaaaaaa → bbbbbbb')).toBeTruthy();
  });

  it('names Uncommitted changes as the second side', () => {
    bar({ kind: 'compare', before: side('aaaaaaa'), after: side('working', null) });
    expect(
      screen.getByText(`Comparing aaaaaaa → ${t('history.uncommitted')}`),
    ).toBeTruthy();
  });

  it("names a root commit's empty side", () => {
    bar({ kind: 'compare', before: 'empty', after: side('bbbbbbb') });
    expect(screen.getByText(`Comparing ${t('history.root')} → bbbbbbb`)).toBeTruthy();
  });

  it('"Back to the project" is the way out', () => {
    const onBack = bar({ kind: 'snapshot', source: side('aaaaaaa') });
    fireEvent.click(screen.getByRole('button', { name: t('history.bar.back') }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('says how many images are in Git LFS and not in this clone', () => {
    bar({ kind: 'snapshot', source: side('aaaaaaa') }, 1);
    expect(screen.getByText(t('history.bar.lfsOne'))).toBeTruthy();
    cleanup();
    bar({ kind: 'snapshot', source: side('aaaaaaa') }, 3);
    expect(screen.getByText(t('history.bar.lfsMany', { count: 3 }))).toBeTruthy();
  });

  it('has no LFS notice when nothing is missing', () => {
    bar({ kind: 'snapshot', source: side('aaaaaaa') }, 0);
    expect(document.body.textContent).not.toContain('Git LFS');
  });
});

// "Restore this version" (stage #3229, GR3, decision 8): the bar's button and its status line.
describe('the History bar restore', () => {
  const restoreOf = (patch: Partial<BarRestore> = {}): BarRestore => ({
    status: { status: 'idle' },
    blockedBy: null,
    onRestore: vi.fn(),
    ...patch,
  });
  function withRestore(target: HistoryTarget, restore?: BarRestore) {
    render(
      <HistoryBarView
        target={target}
        subjectOf={subjectOf}
        lfsMissing={0}
        restore={restore}
        onBack={vi.fn()}
      />,
    );
  }
  const snapshot: HistoryTarget = { kind: 'snapshot', source: side('aaaaaaa') };

  it('a snapshot offers "Restore this version"', () => {
    const restore = restoreOf();
    withRestore(snapshot, restore);
    fireEvent.click(screen.getByRole('button', { name: t('history.restore.action') }));
    expect(restore.onRestore).toHaveBeenCalledTimes(1);
  });

  it('a comparison offers "Restore <Before>", and Uncommitted changes as After restores HEAD', () => {
    withRestore(
      { kind: 'compare', before: side('aaaaaaa'), after: side('working', null) },
      restoreOf(),
    );
    expect(
      screen.getByRole('button', {
        name: t('history.restore.actionHash', { hash: 'aaaaaaa' }),
      }),
    ).toBeTruthy();
  });

  it('has no restore button without a restore (Uncommitted changes, an empty Before)', () => {
    withRestore({ kind: 'snapshot', source: side('working', null) });
    expect(document.body.textContent).not.toContain(t('history.restore.action'));
    expect(document.querySelector('[data-history-restore]')).toBeNull();
  });

  it('is disabled while a restore runs, with the reason as a tooltip', () => {
    withRestore(
      snapshot,
      restoreOf({ status: { status: 'running' }, blockedBy: 'running' }),
    );
    const button = screen.getByRole('button', {
      name: t('history.restore.action'),
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(t('history.restore.tip.running'));
    expect(screen.getByRole('status').textContent).toBe(
      t('history.restore.status.running'),
    );
    expect(
      document.querySelector('[data-history-bar]')?.getAttribute('data-history-restore'),
    ).toBe('running');
  });

  it('is disabled on a read-only project, with the reason as a tooltip', () => {
    withRestore(snapshot, restoreOf({ blockedBy: 'read-only' }));
    const button = screen.getByRole('button', {
      name: t('history.restore.action'),
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toBe(t('history.restore.tip.readOnly'));
  });

  it('says "the same as the project" as a status, with no dialog', () => {
    withRestore(snapshot, restoreOf({ status: { status: 'same' } }));
    expect(screen.getByRole('status').textContent).toBe(t('history.restore.status.same'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      document.querySelector('[data-history-bar]')?.getAttribute('data-history-restore'),
    ).toBe('same');
  });

  it.each([
    ['read-only', t('history.restore.error.read-only')],
    ['save-failed', t('history.restore.error.save-failed')],
    ['write-failed', t('history.restore.error.write-failed')],
    ['exists', t('history.restore.error.exists')],
    ['not-found', t('history.restore.error.not-found')],
    ['unexpected', t('history.restore.error.unexpected')],
    ['unreadable', t('history.unreadable')],
  ] as const)('says each error with its own text: %s', (error, text) => {
    withRestore(snapshot, restoreOf({ status: { status: 'failed', error } }));
    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(
      document.querySelector('[data-history-bar]')?.getAttribute('data-history-restore'),
    ).toBe('failed');
  });

  it('says nothing while idle', () => {
    withRestore(snapshot, restoreOf());
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('the Before line of the commit view (HC2, decision 11)', () => {
  const commit: HistoryTarget = {
    kind: 'snapshot',
    source: side('bbbbbbb'),
    parent: side('aaaaaaa'),
  };

  function withBefore(onShowCommit?: () => void, restore?: BarRestore) {
    render(
      <HistoryBarView
        target={commit}
        subjectOf={subjectOf}
        lfsMissing={0}
        restore={restore}
        {...(onShowCommit === undefined ? {} : { before: { onShowCommit } })}
        onBack={vi.fn()}
      />,
    );
  }

  it('says the version before this commit, with Show this commit that sets After', () => {
    const onShowCommit = vi.fn();
    withBefore(onShowCommit);
    expect(screen.getByText(t('history.bar.before'))).toBeTruthy();
    expect(t('history.bar.before')).toBe('Showing the version before this commit');
    expect(t('history.bar.showCommit')).toBe('Show this commit');
    fireEvent.click(screen.getByRole('button', { name: t('history.bar.showCommit') }));
    expect(onShowCommit).toHaveBeenCalledTimes(1);
  });

  it('has no such line while the commit view is on After', () => {
    withBefore();
    expect(screen.queryByText(t('history.bar.before'))).toBeNull();
    expect(
      screen.queryByRole('button', { name: t('history.bar.showCommit') }),
    ).toBeNull();
  });

  it('the bar text and Restore this version are unchanged', () => {
    const restore: BarRestore = {
      status: { status: 'idle' },
      blockedBy: null,
      onRestore: vi.fn(),
    };
    withBefore(vi.fn(), restore);
    expect(screen.getByText('Viewing bbbbbbb · Add banner')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('history.restore.action') }));
    expect(restore.onRestore).toHaveBeenCalledTimes(1);
  });

  it('has both strings in pt-BR, different from en-US', () => {
    locale.value = 'en-US';
    const english = [t('history.bar.before'), t('history.bar.showCommit')];
    locale.value = 'pt-BR';
    const portuguese = [t('history.bar.before'), t('history.bar.showCommit')];
    expect(portuguese[0]).not.toBe(english[0]);
    expect(portuguese[1]).not.toBe(english[1]);
    expect(portuguese.every((text) => text.length > 0)).toBe(true);
  });
});
