import { cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import type { HistorySource, HistoryTarget } from '../../../src/store/gitHistory';
import { locale } from '../../../src/store/settings';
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
