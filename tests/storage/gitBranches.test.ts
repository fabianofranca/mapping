import { webcrypto } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  branchNameError,
  checkedOutElsewhere,
  listBranches,
  type BranchNameError,
} from '../../src/storage/git/branches';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import { GitFixture } from '../support/gitFixture';

beforeAll(() => vi.stubGlobal('crypto', webcrypto));
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

async function open(prepare: (fixture: GitFixture) => void): Promise<GitRepo> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', { 'a.txt': 'one\n' });
  fixture.commit('second', { 'a.txt': 'two\n' });
  prepare(fixture);
  const opened = await openGitRepo(await fixture.toMemory(), { inflate });
  if (opened.status !== 'ok') throw new Error(`not ok: ${opened.status}`);
  return opened.repo;
}

describe('listBranches', () => {
  it('lists local branches, then remote-tracking ones by remote, without <remote>/HEAD', async () => {
    const repo = await open((f) => {
      f.git('branch', 'feature/a', 'HEAD~1');
      f.git('branch', 'zeta');
      const head = f.git('rev-parse', 'HEAD').trim();
      const older = f.git('rev-parse', 'HEAD~1').trim();
      f.git('update-ref', 'refs/remotes/origin/main', head);
      f.git('update-ref', 'refs/remotes/origin/dev', older);
      f.git('update-ref', 'refs/remotes/upstream/main', older);
      f.git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      f.git('tag', 'v1');
    });
    const list = await listBranches(repo);
    expect(list.local.map((b) => b.name)).toEqual(['feature/a', 'main', 'zeta']);
    expect(list.remotes.map((r) => r.remote)).toEqual(['origin', 'upstream']);
    expect(list.remotes[0]?.branches.map((b) => b.name)).toEqual(['dev', 'main']);
    expect(list.remotes[0]?.branches[1]?.ref).toBe('refs/remotes/origin/main');
    const main = list.local.find((b) => b.name === 'main');
    expect(main?.hash).toHaveLength(40);
  });

  it('lists a branch that lives only in packed-refs, and a loose ref wins over a packed one', async () => {
    const repo = await open((f) => {
      f.git('branch', 'packed', 'HEAD~1');
      f.git('branch', 'moved', 'HEAD~1');
      f.git('pack-refs', '--all', '--prune');
      f.git('update-ref', 'refs/heads/moved', 'HEAD');
    });
    const list = await listBranches(repo);
    const byName = new Map(list.local.map((b) => [b.name, b.hash]));
    expect([...byName.keys()].sort()).toEqual(['main', 'moved', 'packed']);
    expect(byName.get('packed')).toBe(await repo.resolveRef('refs/heads/packed'));
    expect(byName.get('moved')).toBe(await repo.resolveRef('refs/heads/main'));
  });
});

describe('branchNameError: one rule each', () => {
  const none: readonly string[] = [];
  const cases: ReadonlyArray<[string, string, BranchNameError['rule']]> = [
    ['empty', '', 'empty'],
    ['space', 'a b', 'space'],
    ['tab', 'a\tb', 'control'],
    ['DEL', 'a\u007fb', 'control'],
    ['tilde', 'a~b', 'forbidden-char'],
    ['caret', 'a^b', 'forbidden-char'],
    ['colon', 'a:b', 'forbidden-char'],
    ['question mark', 'a?b', 'forbidden-char'],
    ['asterisk', 'a*b', 'forbidden-char'],
    ['bracket', 'a[b', 'forbidden-char'],
    ['backslash', 'a\\b', 'forbidden-char'],
    ['double dot', 'a..b', 'double-dot'],
    ['at-brace', 'a@{b', 'at-brace'],
    ['double slash', 'a//b', 'double-slash'],
    ['at alone', '@', 'at-alone'],
    ['component starting with a dot', 'a/.b', 'component-dot'],
    ['leading dot', '.hidden', 'component-dot'],
    ['component ending with .lock', 'a/b.lock', 'component-lock'],
    ['leading dash', '-x', 'leading-dash'],
    ['leading slash', '/x', 'leading-slash'],
    ['trailing slash', 'x/', 'trailing-slash'],
    ['trailing dot', 'x.', 'trailing-dot'],
    ['HEAD', 'HEAD', 'head'],
  ];
  it.each(cases)('%s', (_label, name, rule) => {
    expect(branchNameError(name, none)?.rule).toBe(rule);
  });

  it('accepts ordinary names, with slashes, dots, dashes and non-ASCII', () => {
    for (const name of [
      'main',
      'feature/login',
      'fix/a-b_c.1',
      'release/1.2.3',
      '日本/new',
      'a@b',
    ]) {
      expect(branchNameError(name, none)).toBeNull();
    }
  });

  it('refuses an existing branch', () => {
    expect(branchNameError('main', ['main', 'dev'])).toEqual({
      rule: 'exists',
      name: 'main',
    });
  });

  it('refuses a folder-to-file clash both ways, naming the other branch', () => {
    expect(branchNameError('feature/x', ['feature'])).toEqual({
      rule: 'clash',
      name: 'feature/x',
      other: 'feature',
    });
    expect(branchNameError('feature', ['feature/x', 'other'])).toEqual({
      rule: 'clash',
      name: 'feature',
      other: 'feature/x',
    });
  });

  it('does not call a sibling prefix a clash', () => {
    expect(branchNameError('feature-b', ['feature'])).toBeNull();
    expect(branchNameError('feature/b', ['feature/a'])).toBeNull();
  });
});

describe('checkedOutElsewhere', () => {
  async function gitDirOf(prepare: (fixture: GitFixture) => void) {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    fixture.commit('first', { 'a.txt': 'one\n' });
    prepare(fixture);
    return { fixture, git: await (await fixture.toMemory()).getDirectoryHandle('.git') };
  }

  /** What `git worktree list --porcelain` names, except the main worktree's. */
  function gitLinked(fixture: GitFixture): string[] {
    const blocks = fixture.git('worktree', 'list', '--porcelain').trim().split('\n\n');
    return blocks
      .slice(1)
      .flatMap((block) => block.split('\n'))
      .filter((line) => line.startsWith('branch '))
      .map((line) => line.slice('branch '.length))
      .sort();
  }

  it('is empty when there is no linked worktree', async () => {
    const { git } = await gitDirOf(() => undefined);
    expect([...(await checkedOutElsewhere(git))]).toEqual([]);
  });

  it('names the branches of the linked worktrees, not the main one', async () => {
    const { fixture, git } = await gitDirOf((f) => {
      f.git('branch', 'one');
      f.git('branch', 'two/deep');
      f.git('branch', 'free');
      const base = mkdtempSync(join(tmpdir(), 'mapping-wt-'));
      f.git('worktree', 'add', '-q', join(base, 'one'), 'one');
      f.git('worktree', 'add', '-q', join(base, 'two'), 'two/deep');
    });
    const found = [...(await checkedOutElsewhere(git))].sort();
    expect(found).toEqual(gitLinked(fixture));
    expect(found).toEqual(['refs/heads/one', 'refs/heads/two/deep']);
  });

  it('skips a detached linked worktree', async () => {
    const { fixture, git } = await gitDirOf((f) => {
      const base = mkdtempSync(join(tmpdir(), 'mapping-wt-'));
      f.git('worktree', 'add', '-q', '--detach', join(base, 'd'));
    });
    expect(gitLinked(fixture)).toEqual([]);
    expect([...(await checkedOutElsewhere(git))]).toEqual([]);
  });
});
