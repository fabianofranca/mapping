import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BranchRowInfo } from '../../../src/store/gitHistory';
import { locale } from '../../../src/store/settings';
import { BranchPickerHost } from '../../../src/ui/history/BranchPicker';
import { HASHES, fakeHistory, type FakeHistory } from './historyFake';

// The branch picker (stage #5063, BR4, decisions 1, 10, 19 and 25): the sections, the lazy row
// info, the ⋯ menu with its reasons, and the click that switches.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const H = (c: string) => c.repeat(40);

function info(over: Partial<BranchRowInfo> = {}): BranchRowInfo {
  return {
    ahead: 2,
    aheadCapped: false,
    behind: 1,
    behindCapped: false,
    merged: false,
    ...over,
  };
}

function history(): FakeHistory {
  const h = fakeHistory();
  h.set.branches({
    local: [
      { name: 'feature/a', ref: 'refs/heads/feature/a', hash: H('a') },
      { name: 'main', ref: 'refs/heads/main', hash: HASHES[0] },
      { name: 'old', ref: 'refs/heads/old', hash: H('c') },
    ],
    remotes: [
      {
        remote: 'origin',
        branches: [
          { name: 'feature/a', ref: 'refs/remotes/origin/feature/a', hash: H('a') },
          { name: 'fix', ref: 'refs/remotes/origin/fix', hash: H('d') },
        ],
      },
    ],
  });
  return h;
}

function mount(h: FakeHistory, onClose = vi.fn()) {
  const anchor = { current: document.createElement('button') };
  document.body.append(anchor.current);
  const view = render(
    <BranchPickerHost history={h} open onClose={onClose} anchorRef={anchor} />,
  );
  return { ...view, onClose };
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-branch-row]')];
const row = (ref: string) =>
  document.querySelector<HTMLElement>(`[data-branch-row="${ref}"]`)!;
const menuOf = (ref: string) =>
  row(ref).querySelector<HTMLButtonElement>('.action-menu button')!;
const items = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]'),
];
const itemNamed = (name: string) => items().find((i) => i.textContent?.includes(name))!;

describe('the branch picker', () => {
  it('lists Local (current first, marked) and one section per remote', () => {
    mount(history());
    expect(document.querySelector('[data-branch-picker]')).toBeTruthy();
    expect(rows().map((r) => r.dataset.branchRow)).toEqual([
      'refs/heads/main',
      'refs/heads/feature/a',
      'refs/heads/old',
      'refs/remotes/origin/feature/a',
      'refs/remotes/origin/fix',
    ]);
    expect(row('refs/heads/main').hasAttribute('data-branch-current')).toBe(true);
    expect(row('refs/heads/old').hasAttribute('data-branch-current')).toBe(false);
    const text = document.querySelector('[data-branch-picker]')!.textContent!;
    expect(text).toContain('Local');
    expect(text).toContain('Remote · origin');
    expect(text).toContain('As of the last fetch');
  });

  it('filters by name', () => {
    mount(history());
    const field = document.querySelector<HTMLInputElement>('[data-branch-filter]')!;
    fireEvent.input(field, { target: { value: 'fix' } });
    expect(rows().map((r) => r.dataset.branchRow)).toEqual(['refs/remotes/origin/fix']);
    fireEvent.input(field, { target: { value: 'zzz' } });
    expect(document.querySelector('[data-branch-picker]')!.textContent).toContain(
      'No branch matches.',
    );
  });

  it('fills ahead, behind and merged lazily, never on the current row', async () => {
    const h = history();
    h.spies.branchRowInfo.mockImplementation((b: { ref: string }) =>
      Promise.resolve(
        b.ref === 'refs/heads/old'
          ? info({ ahead: 0, behind: 3, merged: true })
          : b.ref === 'refs/heads/feature/a'
            ? info({ ahead: 1000, aheadCapped: true })
            : null,
      ),
    );
    mount(h);
    expect(row('refs/heads/old').hasAttribute('data-branch-merged')).toBe(false);
    await waitFor(() => expect(row('refs/heads/old').dataset.branchMerged).toBe('true'));
    expect(row('refs/heads/old').dataset.branchBehind).toBe('3');
    expect(row('refs/heads/feature/a').textContent).toContain('↑1000+');
    expect(row('refs/heads/feature/a').dataset.branchMerged).toBe('false');
    expect(row('refs/heads/main').hasAttribute('data-branch-ahead')).toBe(false);
    expect(
      h.spies.branchRowInfo.mock.calls.some((c) => c[0].ref === 'refs/heads/main'),
    ).toBe(false);
    // A null answer shows nothing.
    expect(row('refs/remotes/origin/fix').hasAttribute('data-branch-ahead')).toBe(false);
  });

  it('asks for one row at a time', async () => {
    const h = history();
    let running = 0;
    let most = 0;
    h.spies.branchRowInfo.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
      return info();
    });
    mount(h);
    await waitFor(() => expect(h.spies.branchRowInfo).toHaveBeenCalledTimes(4));
    expect(most).toBe(1);
  });
});

describe('the row menu', () => {
  it('disables Switch with its reason on the current branch and on a remote with a local twin', () => {
    mount(history());
    fireEvent.click(menuOf('refs/heads/main'));
    expect(itemNamed('Switch to this branch').disabled).toBe(true);
    expect(itemNamed('Switch to this branch').title).toBe('You are on this branch');
    expect(items().some((i) => i.textContent?.includes('Merge into'))).toBe(false);
    cleanup();
    mount(history());
    fireEvent.click(menuOf('refs/remotes/origin/feature/a'));
    expect(itemNamed('Switch to this branch').title).toBe(
      'The local branch feature/a exists: switch to it',
    );
  });

  it('disables Switch, New branch from here and Merge into while a merge is in progress', () => {
    const h = history();
    h.set.mergeInProgress({ proposalId: 'p', branchLabel: 'x' } as never);
    mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    for (const name of ['Switch to this branch', 'New branch from here', 'Merge into']) {
      expect(itemNamed(name).disabled).toBe(true);
      expect(itemNamed(name).title).toBe('Finish or discard the merge first.');
    }
    expect(itemNamed('Copy name').disabled).toBe(false);
  });

  it('hides the write items when the app cannot write, keeping Copy name', () => {
    const h = history();
    h.set.canWrite(false);
    mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    expect(items().map((i) => i.textContent)).toEqual(['Copy name']);
  });

  it('copies the short name, origin/x for a remote row', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mount(history());
    fireEvent.click(menuOf('refs/remotes/origin/fix'));
    fireEvent.click(itemNamed('Copy name'));
    expect(writeText).toHaveBeenCalledWith('origin/fix');
  });

  it('opens the menu with ArrowRight and Shift+F10 from the row', () => {
    mount(history());
    const main =
      row('refs/heads/old').querySelector<HTMLElement>('[data-branch-switch]')!;
    main.focus();
    fireEvent.keyDown(main, { key: 'ArrowRight' });
    expect(items().length).toBeGreaterThan(0);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(items().length).toBe(0);
    fireEvent.keyDown(main, { key: 'F10', shiftKey: true });
    expect(items().length).toBeGreaterThan(0);
  });
});

describe('switching', () => {
  it('switches a local row from the click, with nothing awaited before', () => {
    const h = history();
    const { onClose } = mount(h);
    fireEvent.click(row('refs/heads/old').querySelector('[data-branch-switch]')!);
    expect(h.spies.switchBranch).toHaveBeenCalledTimes(1);
    expect(h.spies.switchBranch).toHaveBeenCalledWith({ kind: 'local', name: 'old' }, {});
    expect(onClose).toHaveBeenCalled();
  });

  it('puts focus on the branch button before the flow starts, so its dialog returns there (finding V.3)', () => {
    const h = history();
    const anchor = { current: document.createElement('button') };
    document.body.append(anchor.current);
    render(<BranchPickerHost history={h} open onClose={vi.fn()} anchorRef={anchor} />);
    fireEvent.click(row('refs/heads/old').querySelector('[data-branch-switch]')!);
    expect(document.activeElement).toBe(anchor.current);
  });

  it('switches a remote row with its remote', () => {
    const h = history();
    mount(h);
    fireEvent.click(
      row('refs/remotes/origin/fix').querySelector('[data-branch-switch]')!,
    );
    expect(h.spies.switchBranch).toHaveBeenCalledWith(
      { kind: 'remote', remote: 'origin', name: 'fix' },
      {},
    );
  });

  it('does nothing on the current row or a remote row that has a local twin', () => {
    const h = history();
    mount(h);
    fireEvent.click(row('refs/heads/main').querySelector('[data-branch-switch]')!);
    fireEvent.click(
      row('refs/remotes/origin/feature/a').querySelector('[data-branch-switch]')!,
    );
    expect(h.spies.switchBranch).not.toHaveBeenCalled();
  });

  it('Switch of the menu runs it from the click too', () => {
    const h = history();
    mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    fireEvent.click(itemNamed('Switch to this branch'));
    expect(h.spies.switchBranch).toHaveBeenCalledWith({ kind: 'local', name: 'old' }, {});
  });

  it('mounts the dialog when the outcome needs the person', async () => {
    const h = history();
    h.spies.switchBranch.mockResolvedValue({ status: 'error' });
    mount(h);
    fireEvent.click(row('refs/heads/old').querySelector('[data-branch-switch]')!);
    await waitFor(() => expect(document.querySelector('dialog')).toBeTruthy());
  });

  it('mounts nothing when the switch is over', async () => {
    const h = history();
    h.spies.switchBranch.mockResolvedValue({ status: 'current' });
    mount(h);
    fireEvent.click(row('refs/heads/old').querySelector('[data-branch-switch]')!);
    await act(async () => {
      await Promise.resolve();
    });
    expect(document.querySelector('dialog')).toBeNull();
  });
});

describe('the other row actions', () => {
  it('New branch from here opens the dialog from that branch and closes the picker', () => {
    const h = history();
    const { onClose } = mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    fireEvent.click(itemNamed('New branch from here'));
    expect(onClose).toHaveBeenCalled();
    expect(document.querySelector('dialog')?.textContent).toContain("old's tip");
  });

  it('Merge into opens the merge dialog with the row picked', async () => {
    const h = history();
    mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    fireEvent.click(itemNamed('Merge into main'));
    await waitFor(() =>
      expect(
        h.spies.mergeRowInfo.mock.calls.length + h.spies.planMerge.mock.calls.length,
      ).toBeGreaterThan(0),
    );
    expect(h.spies.planMerge.mock.calls[0]?.[0]).toMatchObject({
      ref: 'refs/heads/old',
      remote: null,
    });
  });
});

describe('the keyboard', () => {
  it('ArrowDown and ArrowUp move between the filter and the rows; Escape closes', () => {
    const { onClose } = mount(history());
    const field = document.querySelector<HTMLInputElement>('[data-branch-filter]')!;
    field.focus();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    const first = rows()[0]!.querySelector<HTMLElement>('[data-branch-switch]')!;
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows()[1]!.querySelector('[data-branch-switch]'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('Delete branch… (stage #5063, BR5, decisions 8 and 10)', () => {
  it('is on local rows only, disabled with its reason on the current branch', () => {
    mount(history());
    fireEvent.click(menuOf('refs/heads/main'));
    expect(itemNamed('Delete branch').disabled).toBe(true);
    expect(itemNamed('Delete branch').title).toBe(
      'Switch to another branch before deleting this one.',
    );
    cleanup();
    mount(history());
    fireEvent.click(menuOf('refs/remotes/origin/fix'));
    expect(items().some((i) => i.textContent?.includes('Delete branch'))).toBe(false);
  });

  it('is disabled while a merge is in progress', () => {
    const h = history();
    h.set.mergeInProgress({ proposalId: 'p', branchLabel: 'x' } as never);
    mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    expect(itemNamed('Delete branch').disabled).toBe(true);
    expect(itemNamed('Delete branch').title).toBe('Finish or discard the merge first.');
  });

  it('plans from the click and opens the confirmation for the answer', async () => {
    const h = history();
    h.spies.planDelete.mockResolvedValue({
      status: 'plan',
      plan: {
        name: 'old',
        ref: 'refs/heads/old',
        tip: H('c'),
        unreached: { commits: [], capped: false, cut: false },
        remote: null,
      },
    });
    const { onClose } = mount(h);
    fireEvent.click(menuOf('refs/heads/old'));
    fireEvent.click(itemNamed('Delete branch'));
    expect(h.spies.planDelete).toHaveBeenCalledWith('old');
    expect(onClose).toHaveBeenCalled();
    await waitFor(() =>
      expect(
        document.querySelector('[data-delete-branch-dialog="plain"]'),
      ).not.toBeNull(),
    );
  });
});
