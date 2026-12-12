import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../../src/store/settings';
import { branchNotice } from '../../../src/store/banners';
import type { SwitchOutcome, SwitchTargetRef } from '../../../src/store/gitSwitch';
import { BranchNotice } from '../../../src/ui/history/BranchNotice';
import { SwitchFlow } from '../../../src/ui/history/SwitchDialogs';
import { HASHES, fakeHistory } from './historyFake';
import { changed, switchPlan } from './switchFixtures';

// The switch dialogs (stage #5063, BR4, decisions 3, 5, 7 and 10): each outcome of the switch
// opens its dialog, and each button re-runs `switchBranch` with the right choice.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
  branchNotice.value = null;
});
afterEach(cleanup);

const TARGET: SwitchTargetRef = { kind: 'local', name: 'feature' };

function setup(
  initial: SwitchOutcome,
  target: SwitchTargetRef = TARGET,
  subjectOf?: string,
) {
  const history = fakeHistory();
  if (subjectOf !== undefined) {
    (history as { repo: unknown }).repo = () => ({
      readCommit: () => Promise.resolve({ message: `${subjectOf}\n\nbody` }),
    });
  }
  history.set.branches({
    local: [
      { name: 'main', hash: HASHES[0] },
      { name: 'feature', hash: HASHES[1] },
    ],
    remotes: [],
  } as never);
  const onClose = vi.fn();
  render(
    <SwitchFlow history={history} target={target} initial={initial} onClose={onClose} />,
  );
  return { history, onClose };
}

const dialog = (kind: string) => document.querySelector(`[data-switch-dialog="${kind}"]`);
const button = (text: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;
const choice = (name: string) =>
  document.querySelector<HTMLInputElement>(`[data-switch-choice="${name}"]`)!;
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;

const changes = (patch: Parameters<typeof switchPlan>[0] = {}) =>
  ({
    status: 'changes',
    plan: switchPlan({
      uncommitted: [changed('proj/mapping.json'), changed('docs/readme.md')],
      ...patch,
    }),
  }) as SwitchOutcome;

describe('the uncommitted changes dialog', () => {
  it('opens with Commit first selected and the project files first', async () => {
    const { history } = setup(changes());
    expect(dialog('changes')).not.toBeNull();
    expect(choice('commit').checked).toBe(true);
    expect(choice('take-along').checked).toBe(false);
    expect(choice('discard').checked).toBe(false);
    expect(button('Commit…')).toBeTruthy();
    await waitFor(() => expect(history.spies.commitPlan).toHaveBeenCalled());
    await waitFor(() =>
      expect(
        document.querySelector('[data-switch-file="proj/mapping.json"]'),
      ).not.toBeNull(),
    );
    expect(document.querySelector('[data-switch-outside]')).not.toBeNull();
  });

  it('Commit… disables with the reason when the app has nothing to commit', async () => {
    const { history } = setup(changes());
    history.spies.commitPlan.mockResolvedValue({
      status: 'plan',
      plan: { files: [], refusal: null },
    });
    cleanup();
    render(
      <SwitchFlow
        history={history}
        target={TARGET}
        initial={changes()}
        onClose={() => undefined}
      />,
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        'The app commits only the project folder: commit these files in the terminal.',
      ),
    );
    expect(button('Commit…').disabled).toBe(true);
  });

  it('Commit… opens the Commit dialog', async () => {
    setup(changes());
    await waitFor(() => expect(button('Commit…').disabled).toBe(false));
    fireEvent.click(button('Commit…'));
    await waitFor(() =>
      expect(document.querySelector('[data-commit-dialog]')).not.toBeNull(),
    );
  });

  it('Take along switches with take-along', async () => {
    const { history } = setup(changes());
    history.spies.switchBranch.mockResolvedValue({
      status: 'switched',
      branch: 'feature',
      previous: 'main',
      summary: null,
    });
    fireEvent.click(choice('take-along'));
    expect(button('Switch').disabled).toBe(false);
    await act(async () => void fireEvent.click(button('Switch')));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {
      changes: 'take-along',
    });
  });

  it('Take along is disabled with the blocking path and the command', () => {
    setup(
      changes({
        blocking: [changed('proj/mapping.json')],
        choices: { takeAlong: false, discard: true },
      }),
    );
    expect(choice('take-along').disabled).toBe(true);
    expect(document.body.textContent).toContain('proj/mapping.json');
    expect(document.body.textContent).toContain('also changes in feature');
    expect(document.body.textContent).toContain('git switch --merge feature');
  });

  it('Discard is danger, says how many are lost and sends discard', async () => {
    const { history } = setup(changes());
    history.spies.switchBranch.mockResolvedValue({ status: 'current' });
    fireEvent.click(choice('discard'));
    expect(document.body.textContent).toContain(
      'The 2 changes are lost. This cannot be undone.',
    );
    const action = button('Discard and switch');
    expect(action.className).toContain('button-danger');
    await act(async () => void fireEvent.click(action));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {
      changes: 'discard',
    });
  });

  it('Discard is disabled when the plan does not allow it', () => {
    setup(changes({ choices: { takeAlong: true, discard: false } }));
    expect(choice('discard').disabled).toBe(true);
  });

  it('Cancel closes without switching', () => {
    const { history, onClose } = setup(changes());
    fireEvent.click(button('Cancel'));
    expect(onClose).toHaveBeenCalled();
    expect(history.spies.switchBranch).not.toHaveBeenCalled();
  });

  it('closes when the switch ends', async () => {
    const { history, onClose } = setup(changes());
    history.spies.switchBranch.mockResolvedValue({
      status: 'closed',
      reason: 'open-failed',
    });
    fireEvent.click(choice('discard'));
    await act(async () => void fireEvent.click(button('Discard and switch')));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows a transient failure inline and stays open', async () => {
    const { history, onClose } = setup(changes());
    history.spies.switchBranch.mockResolvedValue({ status: 'busy' });
    fireEvent.click(choice('discard'));
    await act(async () => void fireEvent.click(button('Discard and switch')));
    expect(alertText()).toMatch(/gesture or save/i);
    expect(onClose).not.toHaveBeenCalled();
    expect(button('Discard and switch').disabled).toBe(false);
  });

  it('a next question replaces the dialog and keeps the choice', async () => {
    const { history } = setup(changes());
    history.spies.switchBranch.mockResolvedValueOnce({
      status: 'project-missing',
      plan: switchPlan({ projectInTarget: false }),
    });
    history.spies.switchBranch.mockResolvedValueOnce({ status: 'current' });
    fireEvent.click(choice('discard'));
    await act(async () => void fireEvent.click(button('Discard and switch')));
    expect(dialog('project-missing')).not.toBeNull();
    await act(async () => void fireEvent.click(button('Switch and close')));
    expect(history.spies.switchBranch).toHaveBeenLastCalledWith(TARGET, {
      changes: 'discard',
      acceptMissingProject: true,
    });
  });
});

describe('the missing project dialog', () => {
  const missing = {
    status: 'project-missing',
    plan: switchPlan({ projectInTarget: false }),
  } as SwitchOutcome;

  it('says the project does not exist and confirms', async () => {
    const { history, onClose } = setup(missing);
    expect(document.body.textContent).toContain('does not exist in feature');
    history.spies.switchBranch.mockResolvedValue({
      status: 'closed',
      reason: 'open-failed',
    });
    await act(async () => void fireEvent.click(button('Switch and close')));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {
      acceptMissingProject: true,
    });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the detached commits dialog', () => {
  const detached = {
    status: 'detached',
    commits: { hashes: HASHES.map((h) => h), more: false },
    plan: switchPlan(),
  } as SwitchOutcome;

  it('lists each commit with its subject, not only the hash (finding 1.4)', async () => {
    setup(detached, TARGET, 'Detached work');
    await waitFor(() =>
      expect(
        document.querySelector(`[data-switch-commit="${HASHES[0]}"]`)?.textContent,
      ).toContain('Detached work'),
    );
  });

  it('lists the commits and validates the name', async () => {
    const { history } = setup(detached);
    expect(dialog('detached')).not.toBeNull();
    expect(document.querySelectorAll('[data-switch-commit]')).toHaveLength(3);
    const create = button('Create branch and switch');
    expect(create.disabled).toBe(true);
    const input = document.querySelector('input') as HTMLInputElement;
    fireEvent.input(input, { target: { value: 'a b' } });
    expect(document.querySelector('[data-switch-name-error]')).not.toBeNull();
    expect(create.disabled).toBe(true);
    fireEvent.input(input, { target: { value: 'main' } });
    expect(create.disabled).toBe(true);
    fireEvent.input(input, { target: { value: 'rescue' } });
    expect(document.querySelector('[data-switch-name-error]')).toBeNull();
    history.spies.switchBranch.mockResolvedValue({ status: 'current' });
    await act(async () => void fireEvent.click(create));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {
      detached: { keepAs: 'rescue' },
    });
  });

  it('Switch without keeping drops', async () => {
    const { history } = setup(detached);
    history.spies.switchBranch.mockResolvedValue({ status: 'current' });
    await act(async () => void fireEvent.click(button('Switch without keeping')));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {
      detached: 'drop',
    });
  });

  it('says there are more commits', () => {
    setup({ ...detached, commits: { hashes: ['a'.repeat(40)], more: true } } as never);
    expect(document.body.textContent).toMatch(/and more/i);
  });
});

describe('the refusal dialog', () => {
  it('shows the reason and copies the command', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const { onClose } = setup({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'symlink', path: 'a/link' },
    });
    expect(dialog('refusal')).not.toBeNull();
    expect(document.body.textContent).toContain('a/link');
    expect(document.body.textContent).toContain('git switch feature');
    await act(
      async () =>
        void fireEvent.click(document.querySelector('[data-merge-copy]') as HTMLElement),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('git switch feature'));
    fireEvent.click(button('Close'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('a failure as the first outcome', () => {
  it('shows it and retries with the empty choice', async () => {
    const { history } = setup({ status: 'permission' });
    expect(alertText()).toMatch(/permission/i);
    history.spies.switchBranch.mockResolvedValue({ status: 'current' });
    await act(async () => void fireEvent.click(button('Try again')));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(TARGET, {});
  });
});

describe('BranchNotice', () => {
  const summary = { created: 2, removed: 0, moved: 0, changed: 1, replaced: 0 };

  it('renders nothing without a notice', () => {
    const { container } = render(<BranchNotice history={null} />);
    expect(container.textContent).toBe('');
  });

  it('says where the project is now and goes back', async () => {
    branchNotice.value = {
      kind: 'switched',
      branch: 'feature',
      previous: 'main',
      summary,
    };
    const history = fakeHistory();
    history.spies.switchBranch.mockResolvedValue({
      status: 'switched',
      branch: 'main',
      previous: 'feature',
      summary: null,
    });
    render(<BranchNotice history={history} />);
    const banner = document.querySelector('[data-branch-notice="switched"]')!;
    expect(banner.textContent).toContain('Now on feature');
    expect(banner.textContent).toContain('2 created, 1 changed');
    await act(async () => void fireEvent.click(button('Back to main')));
    expect(history.spies.switchBranch).toHaveBeenCalledWith(
      { kind: 'local', name: 'main' },
      {},
    );
  });

  it('opens the dialog when Back needs a choice', async () => {
    branchNotice.value = {
      kind: 'switched',
      branch: 'feature',
      previous: 'main',
      summary,
    };
    const history = fakeHistory();
    history.spies.switchBranch.mockResolvedValue({
      status: 'changes',
      plan: switchPlan({ uncommitted: [changed('x.txt')] }),
    });
    render(<BranchNotice history={history} />);
    await act(async () => void fireEvent.click(button('Back to main')));
    expect(dialog('changes')).not.toBeNull();
  });

  it('hides Back without a previous branch or without a history', () => {
    branchNotice.value = { kind: 'switched', branch: 'feature', previous: null, summary };
    render(<BranchNotice history={fakeHistory()} />);
    expect(document.body.textContent).not.toContain('Back to');
    cleanup();
    branchNotice.value = {
      kind: 'switched',
      branch: 'feature',
      previous: 'main',
      summary,
    };
    render(<BranchNotice history={null} />);
    expect(document.body.textContent).not.toContain('Back to');
  });

  it('the project-missing notice, dismissed', () => {
    branchNotice.value = { kind: 'project-missing', branch: 'feature', project: 'Shop' };
    render(<BranchNotice history={null} />);
    expect(
      document.querySelector('[data-branch-notice="project-missing"]')?.textContent,
    ).toContain('Shop does not exist in feature; the project was closed.');
    fireEvent.click(
      document.querySelector('button[aria-label="Dismiss"]') as HTMLElement,
    );
    expect(branchNotice.value).toBeNull();
  });
});
