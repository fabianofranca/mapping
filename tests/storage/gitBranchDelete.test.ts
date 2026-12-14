// @vitest-environment node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import {
  deleteBranchWrite,
  planDelete,
  restoreBranch,
  type DeletePlan,
} from '../../src/storage/git/branchDelete';
import type { RefWriteOptions } from '../../src/storage/git/refs';
import { chromeGitPolicy } from '../support/chromeGitPolicy';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from './memoryFs';

// Delete branch (stage #5063, BR5, decisions 8 to 10, 21 to 23 and 26): the app's code writes into a
// MemoryDirectory copy of a repository made with git, the copy goes back to a folder, and the real
// `git` reads what the app wrote. Every write runs on the Chrome-restricted handle of GWF3.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const OPTIONS: RefWriteOptions = {
  identity: { name: 'Ana Souza', email: 'ana@example.com' },
  logAllRefUpdates: null,
  now: () => ({ seconds: 1_700_100_000, offsetMinutes: -180 }),
};

/** `main` with two commits; the branches the test asks for are made by `prepare`. */
async function setup(
  prepare: (f: GitFixture) => void,
): Promise<{ fixture: GitFixture; root: MemoryDirectory }> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', { 'a.txt': 'one\n' });
  fixture.commit('second', { 'a.txt': 'two\n' });
  prepare(fixture);
  return { fixture, root: await fixture.toMemory() };
}

async function planOf(
  root: DirectoryHandleLike,
  name: string,
  options: { inflate?: typeof inflate } = { inflate },
): Promise<DeletePlan> {
  const planned = await planDelete(root, name, options);
  if (planned.status !== 'plan') throw new Error(`no plan: ${JSON.stringify(planned)}`);
  return planned.plan;
}

async function remove(
  s: { root: MemoryDirectory },
  plan: DeletePlan,
  root: DirectoryHandleLike = chromeGitPolicy(s.root),
) {
  return deleteBranchWrite({ root, plan, options: OPTIONS, inflate });
}

const onDisk = (s: { fixture: GitFixture; root: MemoryDirectory }) =>
  s.fixture.fromMemory(s.root);

const tryGit = (f: GitFixture, ...args: string[]): boolean => {
  try {
    f.git(...args);
    return true;
  } catch {
    return false;
  }
};

describe('deleting a branch equals git branch -D', () => {
  it.each([
    ['a loose branch', (f: GitFixture) => f.git('branch', 'x', 'HEAD~1')],
    [
      'a packed branch',
      (f: GitFixture) => {
        f.git('branch', 'x', 'HEAD~1');
        f.git('branch', 'keep', 'HEAD');
        f.git('pack-refs', '--all', '--prune');
      },
    ],
    [
      'a branch in both (a packed line under a newer loose ref)',
      (f: GitFixture) => {
        f.git('branch', 'x', 'HEAD~1');
        f.git('pack-refs', '--all');
        f.git('update-ref', 'refs/heads/x', 'HEAD');
      },
    ],
  ])(
    '%s: the ref and the reflog are gone, the config is not touched, nothing else',
    async (_n, prepare) => {
      const s = await setup((f) => {
        prepare(f);
        f.git('config', 'branch.keep.remote', 'origin');
      });
      const before = readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8');
      const packedBefore = existsSync(join(s.fixture.dir, '.git', 'packed-refs'))
        ? readFileSync(join(s.fixture.dir, '.git', 'packed-refs'), 'utf8')
        : '';
      const plan = await planOf(chromeGitPolicy(s.root), 'x');
      const done = await remove(s, plan);
      expect(done.ok).toBe(true);
      await onDisk(s);
      const { fixture } = s;
      expect(fixture.git('for-each-ref', 'refs/heads/x').trim()).toBe('');
      expect(tryGit(fixture, 'reflog', 'exists', 'refs/heads/x')).toBe(false);
      fixture.git('fsck', '--strict', '--no-dangling');
      expect(fixture.git('status', '--porcelain').trim()).toBe('');
      // The other lines of packed-refs, byte for byte; the other config sections stay.
      const packedAfter = existsSync(join(fixture.dir, '.git', 'packed-refs'))
        ? readFileSync(join(fixture.dir, '.git', 'packed-refs'), 'utf8')
        : '';
      const keepLines = (text: string) =>
        text.split('\n').filter((line) => !line.endsWith(' refs/heads/x'));
      expect(packedAfter.split('\n')).toEqual(keepLines(packedBefore));
      expect(fixture.git('config', '--get', 'branch.keep.remote').trim()).toBe('origin');
      const after = readFileSync(join(fixture.dir, '.git', 'config'), 'utf8');
      expect(after).toBe(before);
    },
  );

  it('removes the empty folders a nested name leaves, in refs and in logs, and keeps refs/heads', async () => {
    const s = await setup((f) => f.git('branch', 'feature/deep/x', 'HEAD~1'));
    const plan = await planOf(chromeGitPolicy(s.root), 'feature/deep/x');
    expect((await remove(s, plan)).ok).toBe(true);
    await onDisk(s);
    for (const dir of ['refs/heads/feature', 'logs/refs/heads/feature']) {
      expect(existsSync(join(s.fixture.dir, '.git', dir))).toBe(false);
    }
    expect(existsSync(join(s.fixture.dir, '.git', 'refs/heads'))).toBe(true);
    expect(existsSync(join(s.fixture.dir, '.git', 'logs/refs/heads'))).toBe(true);
    s.fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('keeps a sibling under the same folder', async () => {
    const s = await setup((f) => {
      f.git('branch', 'feature/a', 'HEAD~1');
      f.git('branch', 'feature/b', 'HEAD');
    });
    const plan = await planOf(chromeGitPolicy(s.root), 'feature/a');
    expect((await remove(s, plan)).ok).toBe(true);
    await onDisk(s);
    expect(
      s.fixture.git('for-each-ref', '--format=%(refname)', 'refs/heads/feature'),
    ).toBe('refs/heads/feature/b\n');
  });

  it('writes the lock-free way on a Chrome-restricted handle (only the allowed locks, none left behind)', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const creates: string[] = [];
    const configCalls: string[] = [];
    const plan = await planOf(chromeGitPolicy(s.root, [], false, configCalls), 'x');
    const guarded = chromeGitPolicy(s.root, creates, false, configCalls);
    expect((await remove(s, plan, guarded)).ok).toBe(true);
    expect(creates.every((n) => !n.endsWith('.lock') || n === 'index.lock')).toBe(true);
    // No code path writes, creates or locks `.git/config` (E1, decision 25).
    expect(configCalls).toEqual([]);
    await onDisk(s);
    for (const lock of ['index.lock', 'packed-refs.lock', 'config.lock']) {
      expect(existsSync(join(s.fixture.dir, '.git', lock))).toBe(false);
    }
    expect(existsSync(join(s.fixture.dir, '.git', 'refs/heads/x.lock'))).toBe(false);
  });

  it('refuses a branch with a [branch] section as config-write, writing nothing (E1, decision 24)', async () => {
    const s = await setup((f) => {
      f.git('branch', 'x');
      f.git('config', 'branch.x.description', 'kept');
    });
    const configBefore = readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8');
    const calls: string[] = [];
    const root = chromeGitPolicy(s.root, [], false, calls);
    expect(await planDelete(root, 'x', { inflate })).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    });
    await onDisk(s);
    expect(calls).toEqual([]);
    expect(s.fixture.git('for-each-ref', 'refs/heads/x').trim()).not.toBe('');
    expect(readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8')).toBe(
      configBefore,
    );
  });

  it('refuses, writing nothing, when .git/config is not valid UTF-8 (the section search would not be exact)', async () => {
    const s = await setup((f) => {
      f.git('branch', 'x', 'HEAD~1');
      const config = join(f.dir, '.git', 'config');
      writeFileSync(
        config,
        Buffer.concat([readFileSync(config), Buffer.from('# Jos\xe9\n', 'latin1')]),
      );
    });
    const planned = await planDelete(chromeGitPolicy(s.root), 'x', { inflate });
    expect(planned).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'non-utf8-config' },
    });
    await onDisk(s);
    expect(s.fixture.git('rev-parse', '--verify', 'x').trim()).toHaveLength(40);
    expect(readFileSync(join(s.fixture.dir, '.git', 'config')).includes(0xe9)).toBe(true);
  });

  it('never touches a remote-tracking branch', async () => {
    const s = await setup((f) => {
      f.git('branch', 'x', 'HEAD~1');
      f.git('update-ref', 'refs/remotes/origin/x', 'HEAD~1');
    });
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    expect((await remove(s, plan)).ok).toBe(true);
    await onDisk(s);
    expect(s.fixture.git('rev-parse', 'origin/x').trim()).toBe(plan.tip);
  });
});

describe('the plan', () => {
  it('"merged" equals git rev-list <name> --not <every other branch and remote-tracking ref> being empty', async () => {
    const s = await setup((f) => {
      f.git('branch', 'merged', 'HEAD~1'); // reached by main
      f.git('switch', '-q', '-c', 'alone');
      f.commit('only alone', { 'b.txt': 'b\n' });
      f.git('switch', '-q', 'main');
      f.git('switch', '-q', '-c', 'remote-only');
      f.commit('only remote', { 'c.txt': 'c\n' });
      f.git('update-ref', 'refs/remotes/origin/r', 'refs/heads/remote-only');
      f.git('switch', '-q', 'main');
      f.git('branch', '-D', 'remote-only'); // its commit stays reachable from origin/r
    });
    const root = chromeGitPolicy(s.root);
    const merged = await planOf(root, 'merged');
    expect(merged.unreached.commits).toEqual([]);
    const alone = await planOf(root, 'alone');
    const expected = s.fixture
      .git('rev-list', 'alone', '--not', 'main', 'merged', 'origin/r')
      .trim()
      .split('\n');
    expect(alone.unreached.commits).toEqual(expected);
    expect(alone.unreached.commits).toHaveLength(1);
    // Another branch at the same tip reaches it too.
    s.fixture.git('branch', 'twin', 'alone');
    const twinRoot = await s.fixture.toMemory();
    const twin = await planOf(chromeGitPolicy(twinRoot), 'twin');
    expect(twin.unreached.commits).toEqual([]);
  });

  it('a remote-tracking branch alone makes the commits reachable', async () => {
    const s = await setup((f) => {
      f.git('switch', '-q', '-c', 'pushed');
      f.commit('pushed commit', { 'b.txt': 'b\n' });
      f.git('update-ref', 'refs/remotes/origin/pushed', 'refs/heads/pushed');
      f.git('switch', '-q', 'main');
    });
    expect((await planOf(chromeGitPolicy(s.root), 'pushed')).unreached.commits).toEqual(
      [],
    );
  });

  it('has no tracked remote to name: a branch with one has a section, which is refused', async () => {
    const s = await setup((f) => {
      f.git('branch', 'x', 'HEAD~1');
      f.git('config', 'branch.t.remote', 'upstream');
      f.git('branch', 't', 'HEAD~1');
    });
    expect((await planOf(chromeGitPolicy(s.root), 'x')).remote).toBeNull();
    expect(await planDelete(chromeGitPolicy(s.root), 't', { inflate })).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    });
  });

  it('refuses the current branch', async () => {
    const s = await setup(() => undefined);
    const planned = await planDelete(chromeGitPolicy(s.root), 'main', { inflate });
    expect(planned).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'current-branch' },
    });
  });

  it('refuses a branch checked out in a linked worktree', async () => {
    const s = await setup((f) => {
      f.git('branch', 'wt', 'HEAD~1');
      f.git('worktree', 'add', '-q', join(f.dir, '..', `wt-${Date.now()}`), 'wt');
    });
    const planned = await planDelete(chromeGitPolicy(s.root), 'wt', { inflate });
    expect(planned).toMatchObject({
      status: 'refused',
      refusal: { reason: 'checked-out-elsewhere' },
    });
  });

  it('refuses a merge in progress', async () => {
    const s = await setup((f) => {
      f.git('branch', 'x', 'HEAD~1');
      writeFileSync(
        join(f.dir, '.git', 'MERGE_HEAD'),
        `${f.git('rev-parse', 'x').trim()}\n`,
      );
    });
    expect(await planDelete(chromeGitPolicy(s.root), 'x', { inflate })).toMatchObject({
      status: 'refused',
      refusal: { reason: 'merge-in-progress' },
    });
  });

  it.each(['index.lock', 'packed-refs.lock', 'refs/heads/x.lock'])(
    'refuses %s and writes nothing',
    async (lock) => {
      const s = await setup((f) => {
        f.git('branch', 'x', 'HEAD~1');
        f.git('pack-refs', '--all');
        writeFileSync(join(f.dir, '.git', lock), '');
      });
      const planned = await planDelete(chromeGitPolicy(s.root), 'x', { inflate });
      expect(planned.status).toBe('refused');
      if (planned.status !== 'refused') return;
      expect(JSON.stringify(planned.refusal)).toMatch(
        lock === 'index.lock'
          ? /index-lock/
          : new RegExp(lock.replace('refs/heads/', '')),
      );
      await onDisk(s);
      expect(s.fixture.git('rev-parse', 'x').trim()).toHaveLength(40);
    },
  );

  it('a missing branch is "missing"', async () => {
    const s = await setup(() => undefined);
    expect(await planDelete(chromeGitPolicy(s.root), 'nope', { inflate })).toEqual({
      status: 'missing',
    });
  });
});

describe('the write rechecks under the locks', () => {
  it.each(['packed-refs.lock', 'refs/heads/x.lock', 'index.lock'])(
    'a %s that appears after the plan refuses and writes nothing',
    async (lock) => {
      const s = await setup((f) => {
        f.git('branch', 'x', 'HEAD~1');
        f.git('pack-refs', '--all');
      });
      const plan = await planOf(chromeGitPolicy(s.root), 'x');
      writeFileSync(join(s.fixture.dir, '.git', lock), '');
      await s.fixture.syncInto(s.root);
      const configBefore = readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8');
      const done = await remove(s, plan);
      expect(done.ok).toBe(false);
      if (!done.ok && lock !== 'index.lock') expect(done.refusal.kind).toBe('locked');
      await onDisk(s);
      expect(s.fixture.git('rev-parse', 'x').trim()).toBe(plan.tip);
      expect(readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8')).toBe(
        configBefore,
      );
    },
  );

  it('a [branch] section that appears after the plan refuses as config-write, nothing removed', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    s.fixture.git('config', 'branch.x.description', 'late');
    await s.fixture.syncInto(s.root);
    expect(await remove(s, plan)).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    });
    await onDisk(s);
    expect(s.fixture.git('rev-parse', 'x').trim()).toBe(plan.tip);
  });

  it('the branch moved after the plan: ref-moved, nothing removed', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    s.fixture.git('update-ref', 'refs/heads/x', 'HEAD');
    await s.fixture.syncInto(s.root);
    expect(await remove(s, plan)).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/x' },
    });
    await onDisk(s);
    expect(s.fixture.git('rev-parse', 'x').trim()).toBe(
      s.fixture.git('rev-parse', 'HEAD').trim(),
    );
    expect(tryGit(s.fixture, 'reflog', 'exists', 'refs/heads/x')).toBe(true);
  });

  it('HEAD moved onto the branch after the plan: refuses', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    s.fixture.git('switch', '-q', 'x');
    await s.fixture.syncInto(s.root);
    expect(await remove(s, plan)).toMatchObject({ ok: false });
    await onDisk(s);
    expect(s.fixture.git('rev-parse', 'x').trim()).toBe(plan.tip);
  });
});

describe('Undo', () => {
  it('brings the branch back at the old tip with a created reflog line, the config untouched', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const configBefore = readFileSync(join(s.fixture.dir, '.git', 'config'), 'utf8');
    const configCalls: string[] = [];
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    const done = await remove(s, plan);
    if (!done.ok) throw new Error('delete refused');
    expect(done.value).toEqual({ name: 'x', tip: plan.tip });
    const back = await restoreBranch({
      root: chromeGitPolicy(s.root, [], false, configCalls),
      deleted: done.value,
      options: OPTIONS,
      inflate,
    });
    expect(back.ok).toBe(true);
    expect(configCalls).toEqual([]);
    await onDisk(s);
    const { fixture } = s;
    expect(fixture.git('rev-parse', 'x').trim()).toBe(plan.tip);
    expect(readFileSync(join(fixture.dir, '.git', 'config'), 'utf8')).toBe(configBefore);
    expect(fixture.git('reflog', 'show', 'x').trim()).toContain(
      `branch: Created from ${plan.tip}`,
    );
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('a name taken meanwhile refuses and writes nothing', async () => {
    const s = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const plan = await planOf(chromeGitPolicy(s.root), 'x');
    const done = await remove(s, plan);
    if (!done.ok) throw new Error('delete refused');
    await onDisk(s);
    s.fixture.git('branch', 'x', 'HEAD');
    await s.fixture.syncInto(s.root);
    const back = await restoreBranch({
      root: chromeGitPolicy(s.root),
      deleted: done.value,
      options: OPTIONS,
      inflate,
    });
    expect(back).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/x' },
    });
    await onDisk(s);
    expect(s.fixture.git('rev-parse', 'x').trim()).toBe(
      s.fixture.git('rev-parse', 'HEAD').trim(),
    );
  });
});
