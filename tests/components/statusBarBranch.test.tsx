import { cleanup, fireEvent, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { StatusBar } from '../../src/ui/StatusBar';
import { sampleProject } from '../model/fixtures';
import { createHarness } from './harness';
import { HASHES, fakeHistory } from './history/historyFake';

// The status bar's branch item (stage #5063, BR4, decisions 1 and 18): the current branch, the
// same picker as the strip's, and "Switching to <branch>…" while a switch runs.

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  mocks.history = null;
});
afterEach(cleanup);

const item = () => document.querySelector<HTMLElement>('[data-status-branch]');

function bar() {
  const harness = createHarness(sampleProject());
  render(
    <EditorContext.Provider value={harness.context}>
      <StatusBar />
    </EditorContext.Provider>,
  );
}

describe('the status bar branch item', () => {
  it('is absent without a History (not a folder project)', () => {
    bar();
    expect(item()).toBeNull();
  });

  it('is absent while the repository is not connected', () => {
    mocks.history = fakeHistory({ connection: { status: 'no-repo' } });
    bar();
    expect(item()).toBeNull();
  });

  it('shows the current branch', () => {
    mocks.history = fakeHistory();
    bar();
    expect(item()?.getAttribute('data-status-branch')).toBe('main');
    expect(item()?.textContent).toContain('main');
  });

  it('says where a detached HEAD is', () => {
    const history = fakeHistory();
    history.set.branch({ ref: null, name: null, hash: HASHES[1] });
    mocks.history = history;
    bar();
    expect(item()?.getAttribute('data-status-branch')).toBe('detached');
    expect(item()?.textContent).toContain('Detached at bbbbbbb');
  });

  it('gives way to the build item in a narrow bar: it shrinks with an ellipsis (finding V.2)', () => {
    const history = fakeHistory();
    history.set.branch({ ref: null, name: null, hash: HASHES[1] });
    mocks.history = history;
    bar();
    expect(item()?.classList.contains('status-item-s')).toBe(true);
    expect(item()?.querySelector('.status-item-text')).not.toBeNull();
  });

  it('opens the same picker on a click', () => {
    mocks.history = fakeHistory();
    bar();
    expect(document.querySelector('[data-branch-picker]')).toBeNull();
    fireEvent.click(item()!);
    expect(document.querySelector('[data-branch-picker]')).toBeTruthy();
  });

  it('reads "Switching to <branch>…" while a switch runs', () => {
    const history = fakeHistory();
    history.set.switching({ branch: 'old', done: 1, total: 4 });
    mocks.history = history;
    bar();
    expect(item()?.textContent).toContain('Switching to old…');
  });

  it('reads in pt-BR', () => {
    locale.value = 'pt-BR';
    const history = fakeHistory();
    history.set.switching({ branch: 'old', done: 1, total: 4 });
    mocks.history = history;
    bar();
    expect(item()?.textContent).toContain(t('status.switching', { branch: 'old' }));
  });
});
