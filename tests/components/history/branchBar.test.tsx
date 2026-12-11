import { cleanup, fireEvent, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { locale } from '../../../src/store/settings';
import { HistoryBranchBar } from '../../../src/ui/history/HistoryBranchBar';
import { fakeHistory } from './historyFake';

// The strip's branch button and progress line (stage #5063, BR4, decisions 1 and 18).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const button = () => document.querySelector<HTMLButtonElement>('[data-branch-button]')!;

describe('the strip’s branch button', () => {
  it('names the branch and opens the picker', () => {
    const h = fakeHistory();
    render(<HistoryBranchBar history={h} />);
    expect(button().textContent).toContain('main');
    expect(button().getAttribute('aria-haspopup')).toBe('dialog');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-branch-picker]')).toBeNull();
    fireEvent.click(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-branch-picker]')).toBeTruthy();
    fireEvent.click(button());
    expect(document.querySelector('[data-branch-picker]')).toBeNull();
  });

  it('keeps data-history-branch and data-history-head on the bar', () => {
    const h = fakeHistory();
    render(<HistoryBranchBar history={h} />);
    const bar = document.querySelector('.history-branch-bar')!;
    expect(bar.getAttribute('data-history-branch')).toBe('main');
    expect(bar.getAttribute('data-history-head')).toContain('a');
  });

  it('shows the progress line and disables the write buttons while switching', () => {
    const h = fakeHistory();
    h.set.switching({ branch: 'old', done: 3, total: 10 });
    render(<HistoryBranchBar history={h} />);
    expect(document.querySelector('[data-switch-progress]')?.textContent).toBe(
      'Switching to old… 3 of 10 files',
    );
    for (const b of document.querySelectorAll<HTMLButtonElement>(
      '.history-branch-actions button:not([data-history-refresh])',
    ))
      expect(b.disabled).toBe(true);
  });

  it('has no progress line when nothing is switching', () => {
    render(<HistoryBranchBar history={fakeHistory()} />);
    expect(document.querySelector('[data-switch-progress]')).toBeNull();
  });
});
