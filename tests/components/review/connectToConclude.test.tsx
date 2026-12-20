import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import type { HistoryConnection } from '../../../src/store/gitHistory';
import { ConnectToConcludeNotice } from '../../../src/ui/review/ConnectToConcludeNotice';
import { fakeHistory } from '../history/historyFake';
import { openReviewHarness } from './reviewHarness';
import { EditorContext } from '../../../src/ui/EditorContext';

// The notice over the canvas for the reviews that ended while the repository could not be read (stage
// #5290, B2, decision 16): the right button per connection state, and gone once the list is empty.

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

async function mount(status: HistoryConnection['status'], pending = true) {
  const history = fakeHistory({ connection: { status } as HistoryConnection });
  if (pending) history.addPendingConclusion('P1', false);
  mocks.history = history;
  const h = await openReviewHarness({});
  render(
    <EditorContext.Provider value={h.context}>
      <ConnectToConcludeNotice />
    </EditorContext.Provider>,
  );
  return history;
}

const notice = () => document.querySelector('[data-connect-to-conclude]');

describe('the connect-to-conclude notice', () => {
  it('permission: asks to allow reading the repository', async () => {
    const history = await mount('permission');
    expect(notice()?.textContent).toContain('The repository folder is needed');
    fireEvent.click(screen.getByRole('button', { name: 'Allow reading the repository' }));
    expect(history.spies.allow).toHaveBeenCalledTimes(1);
    expect(history.spies.pick).not.toHaveBeenCalled();
  });

  it.each(['no-folder', 'not-inside', 'no-repo'] as const)(
    '%s: asks to connect the repository',
    async (status) => {
      const history = await mount(status);
      fireEvent.click(screen.getByRole('button', { name: 'Connect repository…' }));
      expect(history.spies.pick).toHaveBeenCalledTimes(1);
      expect(history.spies.allow).not.toHaveBeenCalled();
    },
  );

  it.each(['idle', 'connecting'] as const)(
    '%s: waits, with no button',
    async (status) => {
      await mount(status);
      expect(notice()).not.toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
    },
  );

  it('is absent when ready, with an empty list or with no History', async () => {
    await mount('ready');
    expect(notice()).toBeNull();
    cleanup();
    await mount('permission', false);
    expect(notice()).toBeNull();
    cleanup();
    mocks.history = null;
    const h = await openReviewHarness({});
    render(
      <EditorContext.Provider value={h.context}>
        <ConnectToConcludeNotice />
      </EditorContext.Provider>,
    );
    expect(notice()).toBeNull();
  });

  it('goes away once the repository is ready', async () => {
    const history = await mount('permission');
    expect(notice()).not.toBeNull();
    act(() => history.set.connection({ status: 'ready' }));
    expect(notice()).toBeNull();
  });

  it('pt-BR', async () => {
    locale.value = 'pt-BR';
    await mount('permission');
    expect(notice()?.textContent).toContain(t('review.connectToConclude.text'));
    expect(
      screen.getByRole('button', { name: t('review.connectToConclude.allow') }),
    ).toBeTruthy();
  });
});
