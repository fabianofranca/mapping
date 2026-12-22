import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { locale } from '../../../src/store/settings';
import type {
  MergeCandidate,
  MergePlan,
  MergeReadyPlan,
  MergeRowInfo,
  MergeTerminalPlan,
} from '../../../src/store/gitMerge';
import { HistoryBranchBar } from '../../../src/ui/history/HistoryBranchBar';
import { MergeBranchDialog } from '../../../src/ui/history/MergeBranchDialog';
import {
  MergeInTerminalDialog,
  shellWord,
} from '../../../src/ui/history/MergeInTerminalDialog';
import { HASHES, fakeHistory } from './historyFake';

// Merge branch… (stage #4763, GW4, decisions 23 and 24): the branch list with its row info, the
// preview of the plan, the refusals, and the terminal steps. Nothing is written by these dialogs.

beforeEach(() => {
  localStorage.clear();
  locale.value = 'en-US';
});
afterEach(cleanup);

const HASH_X = 'd'.repeat(40);
const HASH_Y = 'e'.repeat(40);
const HASH_Z = 'f'.repeat(40);

function info(over: Partial<MergeRowInfo> = {}): MergeRowInfo {
  return {
    ahead: 3,
    capped: false,
    merged: false,
    touchesProject: false,
    author: 'Beto',
    at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    subject: 'Work',
    ...over,
  };
}

function ready(candidate: MergeCandidate, over: Partial<MergeReadyPlan> = {}): MergePlan {
  return {
    status: 'ready',
    candidate,
    base: { hash: 'abc1234'.padEnd(40, '0'), subject: 'Base commit' },
    direct: 4,
    conflicts: 2,
    outside: 1,
    kept: 0,
    fastForward: false,
    ...over,
  };
}

function terminal(
  candidate: MergeCandidate,
  over: Partial<MergeTerminalPlan> = {},
): MergeTerminalPlan {
  return {
    status: 'terminal',
    candidate,
    reasons: [{ kind: 'no-base' }],
    projectFolder: 'proj',
    driverSet: false,
    ...over,
  };
}

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

async function setup(
  infos: Record<string, MergeRowInfo | null> = {},
  initial?: MergeCandidate,
  plan?: MergePlan,
) {
  const history = fakeHistory();
  history.set.branches({
    local: [
      { name: 'main', ref: 'refs/heads/main', hash: HASHES[0] },
      { name: 'feature/x', ref: 'refs/heads/feature/x', hash: HASH_X },
      { name: 'old', ref: 'refs/heads/old', hash: HASH_Y },
    ],
    remotes: [
      {
        remote: 'origin',
        branches: [{ name: 'main', ref: 'refs/remotes/origin/main', hash: HASH_Z }],
      },
    ],
  } as never);
  history.spies.mergeRowInfo.mockImplementation((c: MergeCandidate) =>
    Promise.resolve(c.hash in infos ? infos[c.hash] : info()),
  );
  if (plan) history.spies.planMerge.mockResolvedValue(plan);
  const onClose = vi.fn();
  const onPrepared = vi.fn();
  render(
    <MergeBranchDialog
      history={history}
      onPrepared={onPrepared}
      onClose={onClose}
      {...(initial ? { initial } : {})}
    />,
  );
  await waitFor(() => expect(history.spies.mergeRowInfo).toHaveBeenCalledTimes(3));
  await flush();
  return { history, onClose, onPrepared };
}

const row = (name: string) =>
  document.querySelector<HTMLElement>(`[data-merge-branch="${name}"]`) as HTMLElement;
const preview = () => document.querySelector<HTMLElement>('[data-merge-preview]');
const prepare = () =>
  document.querySelector<HTMLButtonElement>('[data-merge-prepare]') as HTMLButtonElement;
const text = () => document.body.textContent ?? '';

async function pick(
  history: ReturnType<typeof fakeHistory>,
  name: string,
  plan: MergePlan,
) {
  history.spies.planMerge.mockResolvedValue(plan);
  fireEvent.click(row(name));
  await waitFor(() => expect(preview()).not.toBeNull());
}

const CAND = (name: string, remote: string | null = null): MergeCandidate => ({
  name,
  ref: remote ? `refs/remotes/${remote}/${name}` : `refs/heads/${name}`,
  hash: remote ? HASH_Z : HASH_X,
  remote,
});

describe('the branch list', () => {
  it('lists local and remote rows with their data attributes once loaded', async () => {
    await setup({ [HASH_X]: info({ ahead: 5, touchesProject: true }) });
    expect(row('main')).toBeNull(); // the current branch is not a candidate (F3)
    expect(row('feature/x').dataset.mergeAhead).toBe('5');
    expect(row('feature/x').dataset.mergeMerged).toBe('false');
    expect(row('origin/main')).not.toBeNull();
    expect(text()).toContain('Local');
    expect(text()).toContain('Remote · origin');
    expect(text()).toContain('5 commits ahead');
    expect(text()).toContain('touches the project');
    expect(text()).toContain('Merge a branch into main');
  });

  it('asks for the rows one at a time, in order', async () => {
    const history = fakeHistory();
    history.set.branches({
      local: [
        { name: 'a', ref: 'refs/heads/a', hash: HASH_X },
        { name: 'b', ref: 'refs/heads/b', hash: HASH_Y },
      ],
      remotes: [],
    } as never);
    let release: (v: MergeRowInfo) => void = () => undefined;
    history.spies.mergeRowInfo.mockImplementationOnce(
      () => new Promise<MergeRowInfo>((r) => (release = r)),
    );
    history.spies.mergeRowInfo.mockImplementation(() => Promise.resolve(info()));
    render(
      <MergeBranchDialog
        history={history}
        onPrepared={() => undefined}
        onClose={() => undefined}
      />,
    );
    await flush();
    expect(history.spies.mergeRowInfo).toHaveBeenCalledTimes(1);
    release(info());
    await waitFor(() => expect(history.spies.mergeRowInfo).toHaveBeenCalledTimes(2));
  });

  it('the filter narrows the rows by name, ignoring case, and drops empty sections', async () => {
    await setup();
    const filter = document.querySelector('input') as HTMLInputElement;
    fireEvent.input(filter, { target: { value: 'FEATURE' } });
    expect(row('feature/x')).not.toBeNull();
    expect(document.querySelector('[data-merge-branch="main"]')).toBeNull();
    expect(text()).not.toContain('Remote · origin');
  });

  it('a merged row says so, is disabled and cannot be selected', async () => {
    const { history } = await setup({ [HASH_Y]: info({ merged: true }) });
    expect(row('old').dataset.mergeMerged).toBe('true');
    expect(row('old').getAttribute('aria-disabled')).toBe('true');
    expect(text()).toContain('already merged');
    fireEvent.click(row('old'));
    expect(history.spies.planMerge).not.toHaveBeenCalled();
  });

  it('a capped count shows 1000+', async () => {
    await setup({ [HASH_X]: info({ ahead: 1000, capped: true }) });
    expect(row('feature/x').dataset.mergeAhead).toBe('1000');
    expect(row('feature/x').hasAttribute('data-merge-capped')).toBe(true);
    expect(text()).toContain('1000+ commits ahead');
  });

  it('a single commit is singular and a null info leaves a disabled row', async () => {
    await setup({ [HASH_X]: info({ ahead: 1 }), [HASH_Y]: null });
    expect(row('feature/x').textContent).toContain('1 commit ahead');
    expect(row('old').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the preview', () => {
  it('a ready plan shows the numbers and the next step', async () => {
    const { history } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x')));
    const p = preview() as HTMLElement;
    expect(p.dataset.mergeStatus).toBe('ready');
    expect(p.dataset.mergeDirect).toBe('4');
    expect(p.dataset.mergeConflicts).toBe('2');
    expect(p.dataset.mergeOutside).toBe('1');
    expect(p.textContent).toContain('4 changes come in directly');
    expect(p.textContent).toContain('2 conflicts in the project: you decide each one');
    expect(p.textContent).toContain('1 file outside the project comes in the commit');
    expect(p.textContent).toContain('Next step: review the 2 conflicts');
    expect(p.textContent).toContain('Base commit');
    expect(p.textContent).not.toContain('fast-forward');
    expect(p.textContent).not.toContain('stay as ours');
  });

  it('no conflicts says so and offers the review before the commit; fast-forward and kept are noted', async () => {
    const { history } = await setup();
    await pick(
      history,
      'feature/x',
      ready(CAND('feature/x'), { conflicts: 0, fastForward: true, kept: 3 }),
    );
    const p = preview() as HTMLElement;
    expect(p.textContent).toContain(
      'No conflicts: review what comes in first, or merge right away',
    );
    expect(p.textContent).toContain(
      'In the terminal this would be a fast-forward; the app creates a merge commit',
    );
    expect(p.textContent).toContain('3 items stay as ours');
  });

  it('the discard note shows only once a plan says the merge can start', async () => {
    const { history } = await setup();
    expect(text()).not.toContain('You can discard the merge until you commit.');
    await pick(history, 'feature/x', terminal(CAND('feature/x')));
    expect(text()).not.toContain('You can discard the merge until you commit.');
    await pick(history, 'feature/x', ready(CAND('feature/x')));
    expect(text()).toContain('You can discard the merge until you commit.');
  });

  it('Prepare merge is enabled for a ready plan and disabled without a plan', async () => {
    const { history } = await setup();
    expect(prepare().disabled).toBe(true);
    await pick(history, 'feature/x', ready(CAND('feature/x')));
    expect(prepare().disabled).toBe(false);
  });

  it('ignores a stale answer when another row was picked meanwhile', async () => {
    const { history } = await setup();
    let first: (p: MergePlan) => void = () => undefined;
    history.spies.planMerge.mockImplementationOnce(
      () => new Promise<MergePlan>((r) => (first = r)),
    );
    fireEvent.click(row('feature/x'));
    expect(text()).toContain('Checking the merge…');
    history.spies.planMerge.mockResolvedValueOnce(
      ready(CAND('main', 'origin'), { direct: 9 }),
    );
    fireEvent.click(row('origin/main'));
    await waitFor(() => expect(preview()?.dataset.mergeDirect).toBe('9'));
    await act(async () => first(ready(CAND('feature/x'), { direct: 1 })));
    expect(preview()?.dataset.mergeDirect).toBe('9');
  });

  it('an error offers Try again, which plans again', async () => {
    const { history } = await setup();
    await pick(history, 'feature/x', { status: 'error', candidate: CAND('feature/x') });
    expect(preview()?.dataset.mergeStatus).toBe('error');
    expect(text()).toContain('The merge could not be planned. Try again.');
    history.spies.planMerge.mockResolvedValue(ready(CAND('feature/x')));
    const retry = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Try again',
    ) as HTMLButtonElement;
    fireEvent.click(retry);
    await waitFor(() => expect(preview()?.dataset.mergeStatus).toBe('ready'));
  });
});

describe('refusals', () => {
  const refuse = async (refusal: object) => {
    const { history } = await setup();
    await pick(history, 'feature/x', {
      status: 'refused',
      candidate: CAND('feature/x'),
      refusal,
    } as MergePlan);
    expect(preview()?.dataset.mergeStatus).toBe('refused');
    return history;
  };

  it('detached HEAD says to switch to a branch in the terminal', async () => {
    await refuse({ kind: 'detached-head' });
    expect(text()).toContain(
      'HEAD is detached. Switch to a branch in the terminal first',
    );
    expect(prepare().disabled).toBe(true);
  });

  it('a merge in progress', async () => {
    await refuse({ kind: 'merge-in-progress' });
    expect(text()).toContain('A merge is already in progress');
  });

  it('dirty paths in the project point to Commit…', async () => {
    await refuse({ kind: 'dirty', paths: ['proj/mapping.json'], project: true });
    expect(text()).toContain('proj/mapping.json');
    expect(text()).toContain('Commit them first: Uncommitted changes › Commit…');
  });

  it('dirty paths outside the project say commit or stash, and the list is capped', async () => {
    const paths = Array.from({ length: 13 }, (_, i) => `f${i}.txt`);
    await refuse({ kind: 'dirty', paths, project: false });
    expect(text()).toContain('Commit or stash them first');
    expect(text()).toContain('f9.txt');
    expect(text()).not.toContain('f10.txt');
    expect(text()).toContain('and 3 more');
  });

  it('untracked paths say to move or remove them', async () => {
    await refuse({ kind: 'untracked', paths: ['notes.txt'] });
    expect(text()).toContain('notes.txt');
    expect(text()).toContain('Move or remove them first');
  });

  it.each([
    [{ kind: 'locked', file: '.git/index.lock' }, '.git/index.lock'],
    [{ kind: 'ref-moved' }, 'branch moved'],
    [{ kind: 'index-changed' }, 'index changed'],
    [{ kind: 'unsupported-write', reason: 'rebase' }, 'rebase'],
  ])('a repository refusal %j explains itself', async (inner, mention) => {
    await refuse({ kind: 'repo', refusal: inner } as never);
    expect(text()).toContain(mention);
  });
});

describe('Prepare merge on a terminal plan', () => {
  async function openTerminal(over: Partial<MergeTerminalPlan>, name = 'feature/x') {
    const { history } = await setup();
    const cand = name === 'origin/main' ? CAND('main', 'origin') : CAND(name);
    await pick(history, name, terminal(cand, over));
    expect(preview()?.dataset.mergeStatus).toBe('terminal');
    expect(text()).toContain('This merge has to be done in the terminal');
    expect(prepare().disabled).toBe(false);
    fireEvent.click(prepare());
    return document.querySelector<HTMLElement>('[data-merge-terminal]') as HTMLElement;
  }
  const blocks = (root: HTMLElement) =>
    Array.from(root.querySelectorAll('pre')).map((p) => p.textContent);

  it('opens the terminal dialog with the reasons and the steps', async () => {
    const root = await openTerminal({});
    expect(root).not.toBeNull();
    expect(text()).toContain('Merge feature/x in the terminal');
    expect(text()).toContain(
      'The branches have no common ancestor (unrelated histories).',
    );
    expect(blocks(root)).toEqual(['git merge feature/x', 'git add proj', 'git commit']);
    expect(text()).toContain('git leaves conflict markers in mapping.json');
    expect(text()).toContain('docs/MCP.md');
  });

  it('with the driver set step 3 says the proposal opens in the review', async () => {
    const root = await openTerminal({ driverSet: true });
    expect(root.textContent).toContain(
      'The merge proposal for mapping.json opens in the review.',
    );
  });

  it('a remote branch is merged as <remote>/<name>', async () => {
    const root = await openTerminal({}, 'origin/main');
    expect(blocks(root)[0]).toBe('git merge origin/main');
  });

  it('a project at the repository root stays "."; outside conflicts are added once', async () => {
    const root = await openTerminal({
      projectFolder: '.',
      reasons: [
        { kind: 'conflict', path: 'docs/a b.md', inside: false, conflict: 'content' },
        { kind: 'conflict', path: 'docs/a b.md', inside: false, conflict: 'mode' },
        { kind: 'conflict', path: 'src/in.ts', inside: true, conflict: 'add-add' },
        { kind: 'conflict', path: 'x.txt', inside: false, conflict: 'file-folder' },
      ],
    });
    expect(blocks(root)[1]).toBe("git add . 'docs/a b.md' x.txt");
    expect(root.textContent).toContain('both changed it');
    expect(root.textContent).toContain('the modes differ');
    expect(root.textContent).toContain('outside the project');
    expect(root.textContent).toContain('in the project');
  });

  it('a branch name with odd characters is single-quoted', () => {
    render(
      <MergeInTerminalDialog plan={terminal(CAND('we ird'))} onClose={() => undefined} />,
    );
    expect(document.querySelector('pre')?.textContent).toBe("git merge 'we ird'");
  });

  it('describes every reason kind', () => {
    render(
      <MergeInTerminalDialog
        plan={terminal(CAND('x'), {
          reasons: [
            { kind: 'criss-cross' },
            { kind: 'shallow' },
            { kind: 'different-projects' },
            { kind: 'unreadable-project', side: 'theirs' },
            { kind: 'conflict', path: 'p', inside: true, conflict: 'modify-delete' },
          ],
        })}
        onClose={() => undefined}
      />,
    );
    const body = text();
    expect(body).toContain('more than one best common ancestor');
    expect(body).toContain('The history is shallow');
    expect(body).toContain('different project ids');
    expect(body).toContain('cannot be read');
    expect(body).toContain('one changed it, the other deleted it');
  });

  it('Copy writes the command to the clipboard', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    render(
      <MergeInTerminalDialog plan={terminal(CAND('x'))} onClose={() => undefined} />,
    );
    const copies = document.querySelectorAll<HTMLButtonElement>('[data-merge-copy]');
    expect(copies.length).toBe(3);
    await act(async () => {
      fireEvent.click(copies[0] as HTMLButtonElement);
    });
    expect(writeText).toHaveBeenCalledWith('git merge x');
  });

  it('Close calls onClose', () => {
    const onClose = vi.fn();
    render(<MergeInTerminalDialog plan={terminal(CAND('x'))} onClose={onClose} />);
    const close = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent === 'Close',
    ) as HTMLButtonElement;
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('the branch bar', () => {
  it('Merge branch… opens the dialog where the app can write', async () => {
    const history = fakeHistory();
    render(<HistoryBranchBar history={history} />);
    const merge = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Merge branch…'),
    ) as HTMLButtonElement;
    expect(merge.disabled).toBe(false);
    fireEvent.click(merge);
    await flush();
    expect(text()).toContain('Merge a branch into main');
  });
});

describe('shellWord', () => {
  it('keeps a plain word, quotes the odd ones and a word that starts with a dash', () => {
    expect(shellWord('docs/a.md')).toBe('docs/a.md');
    expect(shellWord('my file.txt')).toBe("'my file.txt'");
    expect(shellWord("it's")).toBe("'it'\\''s'");
    expect(shellWord('-notes.txt')).toBe("'-notes.txt'");
  });
});

describe('an initial row (Merge into <current>…, decision 19)', () => {
  it('plans that row on open, with no click, and shows its preview', async () => {
    const candidate = CAND('feature/x');
    const { history } = await setup({}, candidate, ready(candidate));
    await waitFor(() => expect(preview()).not.toBeNull());
    expect(history.spies.planMerge).toHaveBeenCalledTimes(1);
    expect(history.spies.planMerge).toHaveBeenCalledWith(
      expect.objectContaining({ ref: 'refs/heads/feature/x' }),
    );
  });

  it('plans nothing when no row is given or the ref is not a candidate', async () => {
    const { history } = await setup();
    expect(history.spies.planMerge).not.toHaveBeenCalled();
    cleanup();
    const other = await setup({}, CAND('ghost'));
    expect(other.history.spies.planMerge).not.toHaveBeenCalled();
  });
});

// Stage #5229, RV8 (D9, D31): a merge with no conflict no longer goes straight to the commit.
describe('a merge with no conflict (D9)', () => {
  const reviewFirst = () =>
    document.querySelector<HTMLButtonElement>('[data-merge-review-first]');

  it('offers Review first (primary) and Merge directly, and no Prepare merge', async () => {
    const { history } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x'), { conflicts: 0 }));
    expect(reviewFirst()?.textContent).toBe('Review first');
    expect(reviewFirst()?.classList.contains('button-primary')).toBe(true);
    expect(prepare().textContent).toBe('Merge directly');
    expect(prepare().classList.contains('button-primary')).toBe(false);
    expect(text()).not.toContain('Prepare merge');
  });

  it('with conflicts there is only Prepare merge', async () => {
    const { history } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x'), { conflicts: 2 }));
    expect(reviewFirst()).toBeNull();
    expect(prepare().textContent).toBe('Prepare merge');
  });

  it('both are off until a plan is ready', async () => {
    await setup();
    expect(reviewFirst()).toBeNull();
    expect(prepare().disabled).toBe(true);
  });

  it('Review first prepares the merge asking to stop before the commit', async () => {
    const { history, onPrepared } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x'), { conflicts: 0 }));
    history.spies.prepareMerge.mockResolvedValue({
      status: 'prepared',
      conflicts: 0,
      proposalId: null,
      noConflict: true,
      fastForward: false,
      review: true,
      revision: 8,
    });
    fireEvent.click(reviewFirst() as HTMLElement);
    await flush();
    expect(history.spies.prepareMerge).toHaveBeenCalledWith(CAND('feature/x'), {
      review: true,
    });
    expect(onPrepared).toHaveBeenCalledWith(true, null, true, 8);
  });

  it('Merge directly prepares as before and goes to the commit', async () => {
    const { history, onPrepared } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x'), { conflicts: 0 }));
    history.spies.prepareMerge.mockResolvedValue({
      status: 'prepared',
      conflicts: 0,
      proposalId: null,
      noConflict: true,
      fastForward: false,
      review: false,
    });
    fireEvent.click(prepare());
    await flush();
    expect(history.spies.prepareMerge).toHaveBeenCalledWith(CAND('feature/x'));
    expect(onPrepared).toHaveBeenCalledWith(true, null, false, undefined);
  });

  it('pt-BR: Revisar antes and Mesclar direto', async () => {
    locale.value = 'pt-BR';
    const { history } = await setup();
    await pick(history, 'feature/x', ready(CAND('feature/x'), { conflicts: 0 }));
    expect(reviewFirst()?.textContent).toBe('Revisar antes');
    expect(prepare().textContent).toBe('Mesclar direto');
  });
});
