import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Proposal } from '../../../src/model';
import { t } from '../../../src/i18n';
import { locale } from '../../../src/store/settings';
import { EditorContext } from '../../../src/ui/EditorContext';
import {
  RestoredNotice,
  noteRestoreEnded,
  restoredNotice,
} from '../../../src/ui/history/RestoredNotice';
import { RestoreReviewNotice } from '../../../src/ui/review/RestoreReviewNotice';
import { richScenario } from '../../store/proposalHarness';
import { openReviewHarness } from '../review/reviewHarness';
import { fakeHistory } from './historyFake';

// The restored notice and the waiting restore notice (stage #5290, E2, decisions 8, 9, 20 and 21).

const mocks = vi.hoisted(() => ({ history: null as unknown }));
vi.mock('../../../src/app/historyView', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/app/historyView')>()),
  projectHistory: () => mocks.history,
}));
vi.mock('../../../src/canvas/PreviewHost', () => ({
  PreviewHost: () => <div class="preview-host-stub" />,
}));
// The commit dialog has its own tests: here it only has to open, and to report a commit.
vi.mock('../../../src/ui/history/CommitDialog', () => ({
  CommitDialog: ({
    onClose,
    onCommitted,
  }: {
    onClose: () => void;
    onCommitted?: (o: unknown) => void;
  }) => (
    <div role="dialog" data-commit-stub>
      <button
        type="button"
        data-commit-done
        onClick={() => {
          onClose();
          onCommitted?.({ status: 'committed' });
        }}
      >
        done
      </button>
    </div>
  ),
}));

const ID = 'restore-abc1234';

function restoreProposal(status: Proposal['status'] = 'open'): Proposal {
  const { proposal } = richScenario(ID);
  return { ...proposal, status };
}

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  mocks.history = fakeHistory();
  restoredNotice.value = null;
});
afterEach(() => {
  cleanup();
  restoredNotice.value = null;
});

async function mount(proposals: Proposal[] = []) {
  const { base } = richScenario();
  const h = await openReviewHarness({ project: base, proposals });
  render(
    <EditorContext.Provider value={h.context}>
      <RestoredNotice />
      <RestoreReviewNotice />
    </EditorContext.Provider>,
  );
  return h;
}

const restored = () => document.querySelector<HTMLElement>('[data-restored-notice]');
const waiting = () => document.querySelector<HTMLElement>('[data-restore-review-notice]');

describe('the restored notice', () => {
  it('a restore review that ends applied shows the notice with Commit…', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    expect(restored()?.textContent).toContain(
      'Version abc1234 restored. Its changes are not committed yet.',
    );
    expect(screen.getByRole('button', { name: 'Commit…' })).toBeTruthy();
  });

  it('a review that rejected everything shows nothing', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('rejected'), mocks.history as never));
    expect(restored()).toBeNull();
  });

  it('a merge or agent review that ends applied shows nothing', async () => {
    await mount();
    const { proposal } = richScenario('P1');
    act(() =>
      noteRestoreEnded({ ...proposal, status: 'applied' }, mocks.history as never),
    );
    expect(restored()).toBeNull();
  });

  it('Commit… opens the commit dialog; a successful commit hides the notice', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    fireEvent.click(screen.getByRole('button', { name: 'Commit…' }));
    expect(document.querySelector('[data-commit-stub]')).not.toBeNull();
    fireEvent.click(document.querySelector('[data-commit-done]') as HTMLElement);
    expect(document.querySelector('[data-commit-stub]')).toBeNull();
    expect(restored()).toBeNull();
  });

  it('closing the commit dialog without committing keeps the notice', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    fireEvent.click(screen.getByRole('button', { name: 'Commit…' }));
    expect(document.querySelector('[data-commit-stub]')).not.toBeNull();
    expect(restored()).not.toBeNull();
  });

  it('dismiss hides it', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    fireEvent.click(screen.getByRole('button', { name: t('editor.dismiss') }));
    expect(restored()).toBeNull();
    expect(restoredNotice.value).toBeNull();
  });

  it('another review opening hides it for good', async () => {
    const h = await mount([richScenario('P2').proposal]);
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    expect(restored()).not.toBeNull();
    act(() => {
      h.review.open('P2');
    });
    expect(restored()).toBeNull();
    act(() => {
      h.review.close();
    });
    expect(restored()).toBeNull();
  });

  it('is not shown for another project’s History', async () => {
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), fakeHistory() as never));
    expect(restored()).toBeNull();
  });

  it('pt-BR', async () => {
    locale.value = 'pt-BR';
    await mount();
    act(() => noteRestoreEnded(restoreProposal('applied'), mocks.history as never));
    expect(restored()?.textContent).toContain(
      t('history.restoredNotice.text', { hash: 'abc1234' }),
    );
    expect(
      screen.getByRole('button', { name: t('history.restoredNotice.commit') }),
    ).toBeTruthy();
  });
});

describe('the waiting restore notice', () => {
  it('an open restore proposal not under review shows it with Review and Discard', async () => {
    await mount([restoreProposal()]);
    expect(waiting()?.textContent).toContain('Restore of abc1234 waiting for review');
    expect(screen.getByRole('button', { name: 'Review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeTruthy();
  });

  it('Review opens its review, and the notice goes while it is open', async () => {
    const h = await mount([restoreProposal()]);
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(h.review.proposalId.value).toBe(ID);
    expect(waiting()).toBeNull();
  });

  it('is absent for a merge or agent proposal and for a closed restore', async () => {
    await mount([richScenario('P1').proposal, { ...restoreProposal('applied') }]);
    expect(waiting()).toBeNull();
  });

  it('Discard asks first; Cancel keeps the folder', async () => {
    const h = await mount([restoreProposal()]);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(h.session.proposals.get(ID)).not.toBeNull();
    expect(waiting()).not.toBeNull();
  });

  it('confirming Discard removes the proposal and its folder', async () => {
    const h = await mount([restoreProposal()]);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await act(async () => {
      fireEvent.click(
        document.querySelector('[data-restore-review-discard-confirm]') as HTMLElement,
      );
      await h.session.proposals.settled();
    });
    expect(h.session.proposals.get(ID)).toBeNull();
    expect(h.root.dirs.get('proposals')?.dirs.has(ID) ?? false).toBe(false);
    expect(waiting()).toBeNull();
  });

  it('pt-BR', async () => {
    locale.value = 'pt-BR';
    await mount([restoreProposal()]);
    expect(waiting()?.textContent).toContain(
      t('history.restoreWaiting.text', { hash: 'abc1234' }),
    );
  });
});
