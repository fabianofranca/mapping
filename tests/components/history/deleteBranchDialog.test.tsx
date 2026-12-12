import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeletePlan } from '../../../src/storage/git/branchDelete';
import { branchNotice } from '../../../src/store/banners';
import type { DeleteOutcome } from '../../../src/store/gitHistory';
import { locale } from '../../../src/store/settings';
import { BranchNotice } from '../../../src/ui/history/BranchNotice';
import { DeleteFlow } from '../../../src/ui/history/DeleteBranchDialog';
import { fakeHistory } from './historyFake';

// The delete dialogs and the deleted notice (stage #5063, BR5, decisions 8 to 10, 24 and 25).

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  branchNotice.value = null;
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
});
afterEach(cleanup);

const TIP = 'f'.repeat(40);
const plan = (over: Partial<DeletePlan> = {}): DeletePlan => ({
  name: 'old',
  ref: 'refs/heads/old',
  tip: TIP,
  unreached: { commits: [], capped: false, cut: false },
  remote: null,
  ...over,
});
const danger = (count: number, extra: Partial<DeletePlan['unreached']> = {}) =>
  plan({
    unreached: {
      commits: Array.from({ length: count }, (_, i) => String(i).padStart(40, 'a')),
      capped: false,
      cut: false,
      ...extra,
    },
  });
const outcome = (p: DeletePlan): DeleteOutcome => ({ status: 'plan', plan: p });

const body = () => document.querySelector<HTMLElement>('[data-delete-branch-dialog]')!;
const buttonNamed = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name,
  )!;

function mount(initial: DeleteOutcome, h = fakeHistory(), onClose = vi.fn()) {
  render(<DeleteFlow history={h} name="old" initial={initial} onClose={onClose} />);
  return { h, onClose };
}

describe('the plain confirmation', () => {
  it('says other branches reach every commit, focuses Cancel and deletes from the click', async () => {
    const h = fakeHistory();
    h.spies.deleteBranch.mockResolvedValue({
      status: 'deleted',
      branch: 'old',
      tip: TIP,
    });
    const { onClose } = mount(outcome(plan()), h);
    expect(body().dataset.deleteBranchDialog).toBe('plain');
    expect(body().dataset.deleteUnreached).toBe('0');
    expect(document.body.textContent).toContain('also on another branch');
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(document.querySelector('[data-delete-anyway]')).toBeNull();
    fireEvent.click(buttonNamed('Delete'));
    expect(h.spies.deleteBranch).toHaveBeenCalledWith('old', false, TIP);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('shows git push origin --delete, or the remote the branch tracks', () => {
    mount(outcome(plan()));
    expect(document.body.textContent).toContain('git push origin --delete old');
    cleanup();
    mount(outcome(plan({ remote: 'upstream' })));
    expect(document.body.textContent).toContain('git push upstream --delete old');
  });

  it('Cancel closes without deleting', () => {
    const { h, onClose } = mount(outcome(plan()));
    fireEvent.click(buttonNamed('Cancel'));
    expect(onClose).toHaveBeenCalled();
    expect(h.spies.deleteBranch).not.toHaveBeenCalled();
  });
});

describe('the danger notice', () => {
  it('lists the first 10 commits, "and N more", the tip hash and enables Delete only with Delete anyway', async () => {
    const h = fakeHistory();
    h.spies.deleteBranch.mockResolvedValue({
      status: 'deleted',
      branch: 'old',
      tip: TIP,
    });
    const { onClose } = mount(outcome(danger(13)), h);
    expect(body().dataset.deleteBranchDialog).toBe('danger');
    expect(body().dataset.deleteUnreached).toBe('13');
    expect(document.querySelectorAll('[data-delete-commit]')).toHaveLength(10);
    expect(document.body.textContent).toContain('and 3 more');
    expect(document.querySelector('[data-delete-tip]')?.textContent).toBe(TIP);
    expect(buttonNamed('Delete').disabled).toBe(true);
    fireEvent.click(buttonNamed('Delete'));
    expect(h.spies.deleteBranch).not.toHaveBeenCalled();
    fireEvent.click(document.querySelector('[data-delete-anyway]')!);
    expect(buttonNamed('Delete').disabled).toBe(false);
    fireEvent.click(buttonNamed('Delete'));
    expect(h.spies.deleteBranch).toHaveBeenCalledWith('old', true, TIP);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('a cut or capped history says there may be more, and a cut alone is already the danger path', () => {
    mount(outcome(danger(0, { cut: true })));
    expect(body().dataset.deleteBranchDialog).toBe('danger');
    expect(document.body.textContent).toContain('possibly more');
  });

  it('Copy puts the tip hash on the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mount(outcome(danger(1)));
    fireEvent.click(document.querySelector('[data-delete-copy-tip]')!);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(TIP));
  });

  it('the commit subjects come from the repository when it can read them', async () => {
    const h = fakeHistory();
    const hash = 'a'.repeat(40);
    (h as { repo: unknown }).repo = () => ({
      readCommit: () => Promise.resolve({ message: 'Add the hero\n\nbody' }),
    });
    mount(
      outcome(plan({ unreached: { commits: [hash], capped: false, cut: false } })),
      h,
    );
    await waitFor(() =>
      expect(
        document.querySelector(`[data-delete-commit="${hash}"]`)?.textContent,
      ).toContain('Add the hero'),
    );
  });
});

describe('a delete that does not happen', () => {
  it('shows a refusal with the terminal command and keeps the dialog open', async () => {
    const h = fakeHistory();
    h.spies.deleteBranch.mockResolvedValue({
      status: 'refused',
      refusal: { kind: 'locked', file: 'packed-refs.lock' },
    });
    const { onClose } = mount(outcome(plan()), h);
    fireEvent.click(buttonNamed('Delete'));
    await waitFor(() =>
      expect(document.querySelector('[data-delete-failure]')).not.toBeNull(),
    );
    expect(document.body.textContent).toContain('packed-refs.lock');
    expect(document.body.textContent).toContain('git branch -D old');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a plan that refuses (the current branch) opens the refusal dialog, with no Delete', () => {
    mount({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'current-branch' },
    });
    expect(body().dataset.deleteBranchDialog).toBe('refused');
    expect(document.body.textContent).toContain('the branch you are on');
    expect(buttonNamed('Delete')).toBeUndefined();
  });
});

describe('the deleted notice', () => {
  const setNotice = () => {
    branchNotice.value = { kind: 'deleted', branch: 'old', tip: TIP, section: null };
  };

  it('says the branch was deleted with the short hash and runs Undo from the click', async () => {
    setNotice();
    const h = fakeHistory();
    h.spies.undoDelete.mockResolvedValue({ status: 'restored', branch: 'old' });
    render(<BranchNotice history={h} />);
    expect(document.querySelector('[data-branch-notice="deleted"]')?.textContent).toBe(
      'Branch old deleted (was fffffff)',
    );
    await act(() => {
      fireEvent.click(document.querySelector('[data-branch-undo]')!);
    });
    expect(h.spies.undoDelete).toHaveBeenCalledTimes(1);
  });

  it('a name taken meanwhile is said in the notice, which stays', async () => {
    setNotice();
    const h = fakeHistory();
    h.spies.undoDelete.mockResolvedValue({
      status: 'invalid',
      error: { rule: 'exists', name: 'old' },
    });
    render(<BranchNotice history={h} />);
    fireEvent.click(document.querySelector('[data-branch-undo]')!);
    await waitFor(() =>
      expect(document.querySelector('[data-branch-undo-failure]')?.textContent).toContain(
        'A branch named old exists now',
      ),
    );
    expect(branchNotice.value).not.toBeNull();
  });

  it('without a History (the start screen) there is no Undo', () => {
    setNotice();
    render(<BranchNotice history={null} />);
    expect(document.querySelector('[data-branch-undo]')).toBeNull();
  });
});
