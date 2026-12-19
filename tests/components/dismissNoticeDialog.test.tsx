import { cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import type { Arrival } from '../../src/model';
import { locale } from '../../src/store/settings';
import { DismissNoticeDialog } from '../../src/ui/DismissNoticeDialog';
import { EditorContext } from '../../src/ui/EditorContext';
import { roleProject } from '../model/roleFixtures';
import { createHarness } from './harness';

// Confirmation of a notice pill's dismissal (stage #5127, LM7, decision 37).

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

function setup() {
  const base = roleProject();
  const root = base.containers[0]?.id ?? '';
  const project = {
    ...base,
    arrivals: [{ root, from: 'V', fromName: 'Data' } satisfies Arrival],
  };
  const harness = createHarness(project, false, { editing: true });
  harness.ui.pendingNotice.value = {
    key: `arrival:${root}`,
    dismiss: (actions) => actions.dismissArrival(root),
  };
  render(
    <EditorContext.Provider value={harness.context}>
      <DismissNoticeDialog />
    </EditorContext.Provider>,
  );
  return { harness, user: userEvent.setup() };
}

describe('DismissNoticeDialog', () => {
  it('renders nothing without a pending notice', () => {
    const { harness } = setup();
    cleanup();
    harness.ui.pendingNotice.value = null;
    render(
      <EditorContext.Provider value={harness.context}>
        <DismissNoticeDialog />
      </EditorContext.Provider>,
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('asks, with Cancel focused', () => {
    setup();
    expect(
      screen.getByRole('alertdialog', { name: t('notice.dismiss.title') }),
    ).toBeTruthy();
    expect(screen.getByText(t('notice.dismiss.body'))).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('"Dismiss" dismisses in one undo entry: undo brings the notice back', async () => {
    const { harness, user } = setup();
    await user.click(screen.getByRole('button', { name: t('notice.dismiss.confirm') }));
    expect(harness.project().arrivals).toEqual([]);
    expect(harness.ui.pendingNotice.value).toBeNull();
    await harness.store.undo();
    expect(harness.project().arrivals).toHaveLength(1);
  });

  it('stays open with an alert when the dismissal is refused', async () => {
    const { harness, user } = setup();
    harness.ui.pendingNotice.value = {
      key: 'x',
      dismiss: () => ({ ok: false, error: 'read-only' }),
    };
    await user.click(screen.getByRole('button', { name: t('notice.dismiss.confirm') }));
    expect(screen.getByRole('alert').textContent).toBe(t('notice.dismiss.failed'));
    expect(harness.ui.pendingNotice.value).not.toBeNull();
  });

  it('"Cancel" and Esc change nothing', async () => {
    const { harness, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(harness.project().arrivals).toHaveLength(1);
    expect(harness.ui.pendingNotice.value).toBeNull();
    cleanup();
    harness.ui.pendingNotice.value = {
      key: 'x',
      dismiss: () => ({ ok: true, value: undefined }),
    };
    render(
      <EditorContext.Provider value={harness.context}>
        <DismissNoticeDialog />
      </EditorContext.Provider>,
    );
    screen
      .getByRole('alertdialog')
      .dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(harness.project().arrivals).toHaveLength(1);
    expect(harness.ui.pendingNotice.value).toBeNull();
  });
});
