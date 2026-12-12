import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { replaceFile, updateRef } from '../../src/storage/git/gitFiles';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import {
  createBranch,
  deleteRef,
  moveBranch,
  readHeadFresh,
  readRefFresh,
  reflogLine,
  switchHead,
  type RefWriteOptions,
} from '../../src/storage/git/refs';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from './memoryFs';

// jsdom has neither `crypto.subtle` nor `CompressionStream`; the writer is the same code as the app's.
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

interface Setup {
  fixture: GitFixture;
  root: MemoryDirectory;
  repo: GitRepo;
  first: string;
  second: string;
}

async function setup(prepare?: (fixture: GitFixture) => void): Promise<Setup> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const first = fixture.commit('first', { 'a.txt': 'one\n' });
  const second = fixture.commit('second', { 'a.txt': 'two\n' });
  prepare?.(fixture);
  const root = await fixture.toMemory();
  const opened = await openGitRepo(root, { inflate });
  if (opened.status !== 'ok') throw new Error(`not ok: ${opened.status}`);
  return { fixture, root, repo: opened.repo, first, second };
}

const status = (fixture: GitFixture): string => fixture.git('status', '--porcelain=v2');

describe('reflogLine', () => {
  it('formats git’s line: hashes, name, <email>, seconds, ±hhmm, tab, message', () => {
    const zero = '0'.repeat(40);
    const line = reflogLine(zero, 'a'.repeat(40), OPTIONS, 'branch: Created from HEAD');
    expect(line).toBe(
      `${zero} ${'a'.repeat(40)} Ana Souza <ana@example.com> 1700100000 -0300\tbranch: Created from HEAD\n`,
    );
  });

  it('strips <, >, newlines and tabs from the name and email, as git does', () => {
    const line = reflogLine(
      '0'.repeat(40),
      'c'.repeat(40),
      {
        ...OPTIONS,
        identity: { name: ' Ana <Souza>\n\t', email: 'a<n>a@\rexample.com ' },
      },
      'm',
    );
    expect(line).toBe(
      `${'0'.repeat(40)} ${'c'.repeat(40)} Ana Souza <ana@example.com> 1700100000 -0300\tm\n`,
    );
  });

  it('writes a positive offset with its sign', () => {
    const line = reflogLine(
      '0'.repeat(40),
      'b'.repeat(40),
      {
        ...OPTIONS,
        now: () => ({ seconds: 5, offsetMinutes: 330 }),
      },
      'm',
    );
    expect(line).toContain(' 5 +0530\t');
  });
});

describe('createBranch against real git', () => {
  it('creates a branch git lists at the right commit, and fsck passes', async () => {
    const { fixture, root, repo, first } = await setup();
    const head = await repo.readHead();
    const result = await createBranch(repo.gitDir, {
      name: 'feature/x',
      hash: first,
      start: first,
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({ ok: true, value: undefined });
    expect(head.ref).toBe('refs/heads/main');
    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('branch', '-v')).toMatch(
      new RegExp(`feature/x\\s+${first.slice(0, 7)} first`),
    );
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });

  it('with the switch, HEAD names the new branch and git status is as before', async () => {
    const { fixture, root, repo, second } = await setup();
    await fixture.fromMemory(root);
    const before = status(fixture);
    const head = await repo.readHead();
    const result = await createBranch(repo.gitDir, {
      name: 'topic',
      hash: second,
      start: 'HEAD',
      switchFrom: head,
      options: OPTIONS,
    });
    expect(result.ok).toBe(true);
    await fixture.fromMemory(root);
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/topic');
    expect(status(fixture)).toBe(before);
    expect(fixture.git('branch', '--show-current').trim()).toBe('topic');
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('attaches a detached HEAD to the new branch', async () => {
    const { fixture, root, repo, first } = await setup((f) =>
      f.git('checkout', '-q', '--detach', 'HEAD~1'),
    );
    const head = await repo.readHead();
    expect(head.ref).toBeNull();
    const result = await createBranch(repo.gitDir, {
      name: 'rescue',
      hash: first,
      start: 'HEAD',
      switchFrom: head,
      options: OPTIONS,
    });
    expect(result.ok).toBe(true);
    await fixture.fromMemory(root);
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/rescue');
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(first);
    expect(fixture.git('reflog', 'show', 'HEAD', '-n1', '--format=%gs')).toBe(
      `checkout: moving from ${first} to rescue\n`,
    );
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('leaves git’s own reflog messages', async () => {
    const { fixture, root, repo, second } = await setup();
    const head = await repo.readHead();
    await createBranch(repo.gitDir, {
      name: 'topic',
      hash: second,
      start: 'HEAD',
      switchFrom: head,
      options: OPTIONS,
    });
    await fixture.fromMemory(root);
    expect(fixture.git('reflog', 'show', 'topic', '--format=%gs')).toBe(
      'branch: Created from HEAD\n',
    );
    expect(fixture.git('reflog', 'show', 'HEAD', '-n1', '--format=%gs')).toBe(
      'checkout: moving from main to topic\n',
    );
    expect(fixture.git('reflog', 'show', 'topic', '--format=%gn <%ge>')).toBe(
      'Ana Souza <ana@example.com>\n',
    );
  });

  it('a branch made without the switch writes only its own reflog', async () => {
    const { fixture, root, repo, first } = await setup();
    const before = fixture.git('reflog', 'show', 'HEAD');
    await createBranch(repo.gitDir, {
      name: 'old',
      hash: first,
      start: first,
      switchFrom: null,
      options: OPTIONS,
    });
    await fixture.fromMemory(root);
    expect(fixture.git('reflog', 'show', 'HEAD')).toBe(before);
    expect(fixture.git('reflog', 'show', 'old', '--format=%gs')).toBe(
      `branch: Created from ${first}\n`,
    );
  });

  it('writes no reflog when core.logAllRefUpdates is false and no log exists', async () => {
    const { fixture, root, repo, first } = await setup();
    await createBranch(repo.gitDir, {
      name: 'quiet',
      hash: first,
      start: 'HEAD',
      switchFrom: null,
      options: { ...OPTIONS, logAllRefUpdates: false },
    });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'quiet').trim()).toBe(first);
    expect(fixture.git('reflog', 'show', 'quiet')).toBe('');
  });

  it('refuses ref-moved when the branch appeared between the read and the write', async () => {
    const { fixture, root, repo, first, second } = await setup();
    // Another process (git in a terminal) makes `race` after the app looked and before it writes.
    fixture.git('branch', 'race', second);
    await fixture.syncInto(root);
    const result = await createBranch(repo.gitDir, {
      name: 'race',
      hash: first,
      start: 'HEAD',
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/race' },
    });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'race').trim()).toBe(second);
  });

  it('refuses ref-moved, and creates nothing, when HEAD moved before the switch', async () => {
    const { fixture, root, repo, first } = await setup();
    const head = await repo.readHead();
    fixture.git('switch', '-q', '-c', 'elsewhere');
    await fixture.syncInto(root);
    const result = await createBranch(repo.gitDir, {
      name: 'late',
      hash: first,
      start: 'HEAD',
      switchFrom: head,
      options: OPTIONS,
    });
    expect(result).toEqual({ ok: false, refusal: { kind: 'ref-moved', ref: 'HEAD' } });
    await fixture.fromMemory(root);
    expect(fixture.git('branch', '--list', 'late')).toBe('');
  });

  it('refuses a name that exists only in packed-refs', async () => {
    const { fixture, root, repo, first, second } = await setup((f) => {
      f.git('branch', 'packed', 'HEAD~1');
      f.git('pack-refs', '--all', '--prune');
    });
    const result = await createBranch(repo.gitDir, {
      name: 'packed',
      hash: second,
      start: 'HEAD',
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/packed' },
    });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'packed').trim()).toBe(first);
  });

  it('with the switch, a HEAD.lock refuses locked and the branch is not created', async () => {
    const { fixture, root, repo, first } = await setup();
    const head = await repo.readHead();
    await repo.gitDir.getFileHandle('HEAD.lock', { create: true });
    const result = await createBranch(repo.gitDir, {
      name: 'late',
      hash: first,
      start: 'HEAD',
      switchFrom: head,
      options: OPTIONS,
    });
    expect(result).toEqual({ ok: false, refusal: { kind: 'locked', file: 'HEAD.lock' } });
    expect(await readRefFresh(repo.gitDir, 'refs/heads/late')).toBeNull();
    await repo.gitDir.removeEntry('HEAD.lock');
    await fixture.fromMemory(root);
    expect(fixture.git('branch', '--list', 'late')).toBe('');
  });

  it('creates a branch over the empty folder git leaves after deleting feature/x', async () => {
    const { fixture, root, repo, first } = await setup((f) => {
      f.git('branch', 'feature/x');
      f.git('branch', '-D', 'feature/x');
    });
    const heads = await (
      await repo.gitDir.getDirectoryHandle('refs')
    ).getDirectoryHandle('heads');
    // The copy may drop empty folders: leave one behind either way, as git does.
    await heads.getDirectoryHandle('feature', { create: true });
    const result = await createBranch(repo.gitDir, {
      name: 'feature',
      hash: first,
      start: 'HEAD',
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({ ok: true, value: undefined });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'feature').trim()).toBe(first);
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('refuses ref-moved when a folder with the name holds a branch', async () => {
    const { root, repo, first } = await setup((f) => f.git('branch', 'feature/x'));
    expect(root).toBeDefined();
    const result = await createBranch(repo.gitDir, {
      name: 'feature',
      hash: first,
      start: 'HEAD',
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/feature' },
    });
  });

  it('refuses locked and creates nothing when the ref’s lock exists', async () => {
    const { root, repo, first } = await setup();
    const heads = await (
      await repo.gitDir.getDirectoryHandle('refs')
    ).getDirectoryHandle('heads');
    await heads.getFileHandle('busy.lock', { create: true });
    const result = await createBranch(repo.gitDir, {
      name: 'busy',
      hash: first,
      start: 'HEAD',
      switchFrom: null,
      options: OPTIONS,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'refs/heads/busy.lock' },
    });
    expect(await readRefFresh(repo.gitDir, 'refs/heads/busy')).toBeNull();
    expect(root).toBeDefined();
  });
});

describe('reading and updating refs in packed-refs', () => {
  it('reads a packed ref fresh, and updateRef moves it with a loose ref that wins', async () => {
    const { fixture, root, repo, first, second } = await setup((f) => {
      f.git('branch', 'packed', 'HEAD~1');
      f.git('pack-refs', '--all', '--prune');
    });
    expect(await readRefFresh(repo.gitDir, 'refs/heads/packed')).toBe(first);
    const moved = await updateRef(repo.gitDir, 'refs/heads/packed', first, second, () =>
      readRefFresh(repo.gitDir, 'refs/heads/packed'),
    );
    expect(moved.ok).toBe(true);
    expect(await readRefFresh(repo.gitDir, 'refs/heads/packed')).toBe(second);
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'packed').trim()).toBe(second);
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('readHeadFresh gives the branch and its commit, or the detached commit', async () => {
    const { fixture, root, repo, second } = await setup();
    expect(await readHeadFresh(repo.gitDir)).toEqual({
      ref: 'refs/heads/main',
      hash: second,
    });
    fixture.git('checkout', '-q', '--detach', 'HEAD~1');
    await fixture.syncInto(root);
    expect((await readHeadFresh(repo.gitDir)).ref).toBeNull();
  });
});

describe('a reflog write that fails', () => {
  /** The reflog folder of the new branch refuses every write; nothing else does. */
  async function brokenLogs(repo: GitRepo): Promise<void> {
    const logs = await repo.gitDir.getDirectoryHandle('logs', { create: true });
    const refs = await logs.getDirectoryHandle('refs', { create: true });
    const heads = (await refs.getDirectoryHandle('heads', {
      create: true,
    })) as MemoryDirectory;
    heads.failWrites = new Error('disk full');
  }

  it('leaves no half-made branch: the ref is rolled back, and git sees no branch', async () => {
    const { fixture, root, repo, first } = await setup();
    await brokenLogs(repo);
    await expect(
      createBranch(repo.gitDir, {
        name: 'half',
        hash: first,
        start: 'HEAD',
        switchFrom: null,
        options: OPTIONS,
      }),
    ).rejects.toThrow('disk full');
    expect(await readRefFresh(repo.gitDir, 'refs/heads/half')).toBeNull();
    const heads = await (
      await repo.gitDir.getDirectoryHandle('refs')
    ).getDirectoryHandle('heads');
    await expect(heads.getFileHandle('half')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await expect(heads.getFileHandle('half.lock')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await fixture.fromMemory(root);
    expect(fixture.git('branch', '--list', 'half')).toBe('');
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('does not move HEAD either when the branch could not be made', async () => {
    const { repo, first } = await setup();
    await brokenLogs(repo);
    const head = await repo.readHead();
    await expect(
      createBranch(repo.gitDir, {
        name: 'half',
        hash: first,
        start: 'HEAD',
        switchFrom: head,
        options: OPTIONS,
      }),
    ).rejects.toThrow('disk full');
    expect(await readHeadFresh(repo.gitDir)).toEqual(head);
  });
});

describe('moveBranch and HEAD.lock', () => {
  it('moves the branch HEAD is on under HEAD.lock, which is gone afterwards, with both reflogs', async () => {
    const { fixture, root, repo, first, second } = await setup();
    const result = await moveBranch(
      repo.gitDir,
      'refs/heads/main',
      second,
      first,
      'reset: moving to first',
      OPTIONS,
    );
    expect(result).toEqual({ ok: true, value: undefined });
    await expect(repo.gitDir.getFileHandle('HEAD.lock')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'main').trim()).toBe(first);
    expect(fixture.git('reflog', 'HEAD', '-1', '--format=%gs').trim()).toBe(
      'reset: moving to first',
    );
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('refuses locked, and moves nothing, when HEAD.lock exists and HEAD is on the branch', async () => {
    const { fixture, root, repo, first, second } = await setup();
    await repo.gitDir.getFileHandle('HEAD.lock', { create: true });
    const result = await moveBranch(
      repo.gitDir,
      'refs/heads/main',
      second,
      first,
      'reset: moving to first',
      OPTIONS,
    );
    expect(result).toEqual({ ok: false, refusal: { kind: 'locked', file: 'HEAD.lock' } });
    await repo.gitDir.removeEntry('HEAD.lock');
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'main').trim()).toBe(second);
  });

  it('reads HEAD only under HEAD.lock: a checkout between the first read and the lock still gets its logs/HEAD line', async () => {
    const { fixture, root, repo, first, second } = await setup((f) => {
      f.git('branch', 'other');
      f.git('checkout', '-q', 'other');
    });
    // A terminal `git checkout main` lands after the app's first look at HEAD (HEAD was on `other`)
    // or, when the app takes HEAD.lock first, as the lock appears.
    let switched = false;
    const switchHead = async (): Promise<void> => {
      if (switched) return;
      switched = true;
      await replaceFile(
        repo.gitDir,
        'HEAD',
        new TextEncoder().encode('ref: refs/heads/main\n'),
      );
    };
    const real = repo.gitDir;
    const hooked: DirectoryHandleLike = {
      kind: 'directory',
      name: real.name,
      getDirectoryHandle: (n, o) => real.getDirectoryHandle(n, o),
      removeEntry: (n, o) => real.removeEntry(n, o),
      values: () => real.values(),
      getFileHandle: async (n, o) => {
        if (n === 'HEAD.lock' && o?.create) await switchHead();
        const handle = await real.getFileHandle(n, o);
        if (n !== 'HEAD' || o?.create) return handle;
        return {
          ...handle,
          kind: 'file',
          name: handle.name,
          getFile: async () => {
            const file = await handle.getFile();
            const text = await file.text();
            await switchHead();
            return new File([text], 'HEAD');
          },
        } as typeof handle;
      },
    };
    const result = await moveBranch(
      hooked,
      'refs/heads/main',
      second,
      first,
      'reset: moving to first',
      OPTIONS,
    );
    expect(result).toEqual({ ok: true, value: undefined });
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'main').trim()).toBe(first);
    expect(fixture.git('reflog', 'HEAD', '-1', '--format=%gs').trim()).toBe(
      'reset: moving to first',
    );
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('takes HEAD.lock also for a branch HEAD is not on (it reads HEAD under the lock), and logs only the branch', async () => {
    const { fixture, root, repo, first, second } = await setup((f) =>
      f.git('branch', 'other'),
    );
    const result = await moveBranch(
      repo.gitDir,
      'refs/heads/other',
      second,
      first,
      'branch: Reset',
      OPTIONS,
    );
    expect(result).toEqual({ ok: true, value: undefined });
    expect(await readRefFresh(repo.gitDir, 'refs/heads/other')).toBe(first);
    await fixture.fromMemory(root);
    expect(fixture.git('reflog', 'HEAD', '-1', '--format=%gs').trim()).not.toBe(
      'branch: Reset',
    );
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('refuses locked when HEAD.lock exists, even for a branch HEAD is not on', async () => {
    const { repo, first, second } = await setup((f) => f.git('branch', 'other'));
    await repo.gitDir.getFileHandle('HEAD.lock', { create: true });
    const result = await moveBranch(
      repo.gitDir,
      'refs/heads/other',
      second,
      first,
      'branch: Reset',
      OPTIONS,
    );
    expect(result).toEqual({ ok: false, refusal: { kind: 'locked', file: 'HEAD.lock' } });
    expect(await readRefFresh(repo.gitDir, 'refs/heads/other')).toBe(second);
  });
});

describe('switchHead against real git', () => {
  it('points HEAD at the branch with git’s checkout line in logs/HEAD, leaving the branch’s reflog alone', async () => {
    const { fixture, root, repo, first } = await setup((f) => {
      f.git('branch', 'other', 'HEAD~1');
    });
    const from = await repo.readHead();
    const result = await switchHead(repo.gitDir, {
      name: 'other',
      hash: first,
      from,
      options: OPTIONS,
    });
    expect(result).toEqual({ ok: true, value: undefined });
    await fixture.fromMemory(root);
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/other');
    expect(fixture.git('reflog', '-1').trim()).toMatch(
      /HEAD@\{0\}: checkout: moving from main to other$/,
    );
    expect(await readHeadFresh(repo.gitDir)).toEqual({
      ref: 'refs/heads/other',
      hash: first,
    });
    expect(() => fixture.git('reflog', 'show', 'other')).not.toThrow();
  });

  it('names the commit when leaving a detached HEAD', async () => {
    const { fixture, root, repo, first, second } = await setup((f) => {
      f.git('checkout', '-q', '--detach', 'HEAD');
      f.git('branch', 'other', 'HEAD~1');
    });
    const from = await repo.readHead();
    expect(from.ref).toBeNull();
    await switchHead(repo.gitDir, { name: 'other', hash: first, from, options: OPTIONS });
    await fixture.fromMemory(root);
    expect(fixture.git('reflog', '-1', '--format=%gs').trim()).toBe(
      `checkout: moving from ${second} to other`,
    );
  });

  it('refuses ref-moved when HEAD is not what the app read, and locked for HEAD.lock', async () => {
    const { root, repo, first, second } = await setup((f) => {
      f.git('branch', 'other', 'HEAD~1');
    });
    const moved = await switchHead(repo.gitDir, {
      name: 'other',
      hash: first,
      from: { ref: 'refs/heads/main', hash: first },
      options: OPTIONS,
    });
    expect(moved).toEqual({ ok: false, refusal: { kind: 'ref-moved', ref: 'HEAD' } });
    await replaceFile(repo.gitDir, 'HEAD.lock', new Uint8Array());
    const locked = await switchHead(repo.gitDir, {
      name: 'other',
      hash: first,
      from: { ref: 'refs/heads/main', hash: second },
      options: OPTIONS,
    });
    expect(locked).toEqual({ ok: false, refusal: { kind: 'locked', file: 'HEAD.lock' } });
    expect(root).toBeDefined();
    expect(await readHeadFresh(repo.gitDir)).toEqual({
      ref: 'refs/heads/main',
      hash: second,
    });
  });
});

describe('deleteRef', () => {
  it('removes a loose ref, its reflog and the folders it leaves empty, never refs/heads', async () => {
    const { fixture, root, first } = await setup((f) =>
      f.git('branch', 'a/b/c', 'HEAD~1'),
    );
    const git = (await root.getDirectoryHandle('.git')) as DirectoryHandleLike;
    expect(await deleteRef(git, 'refs/heads/a/b/c', first)).toEqual({
      ok: true,
      value: undefined,
    });
    await fixture.fromMemory(root);
    expect(fixture.git('for-each-ref', 'refs/heads/a').trim()).toBe('');
    expect(existsSync(join(fixture.dir, '.git', 'refs/heads/a'))).toBe(false);
    expect(existsSync(join(fixture.dir, '.git', 'logs/refs/heads/a'))).toBe(false);
    expect(existsSync(join(fixture.dir, '.git', 'refs/heads'))).toBe(true);
    fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('removes only its own line (and peel line) from packed-refs, every other byte kept', async () => {
    const { fixture, root, first } = await setup((f) => {
      f.git('branch', 'gone', 'HEAD~1');
      f.git('branch', 'stay', 'HEAD');
      f.git('tag', '-a', '-m', 'v', 'v1', 'HEAD~1');
      f.git('pack-refs', '--all', '--prune');
    });
    const before = readFileSync(join(fixture.dir, '.git', 'packed-refs'), 'utf8');
    const git = (await root.getDirectoryHandle('.git')) as DirectoryHandleLike;
    expect((await deleteRef(git, 'refs/heads/gone', first)).ok).toBe(true);
    await fixture.fromMemory(root);
    const after = readFileSync(join(fixture.dir, '.git', 'packed-refs'), 'utf8');
    expect(after).toBe(
      before
        .split('\n')
        .filter((line) => !line.endsWith(' refs/heads/gone'))
        .join('\n'),
    );
    expect(fixture.git('rev-parse', 'v1^{}').trim()).toBe(first);
  });

  it('refuses ref-moved when the ref is not the expected one, and locked on its own lock', async () => {
    const { root, second } = await setup((f) => f.git('branch', 'x', 'HEAD~1'));
    const git = (await root.getDirectoryHandle('.git')) as DirectoryHandleLike;
    expect(await deleteRef(git, 'refs/heads/x', second)).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/x' },
    });
    const heads = (await git.getDirectoryHandle('refs')).getDirectoryHandle(
      'heads',
    ) as unknown as Promise<DirectoryHandleLike>;
    await (
      await (await heads).getFileHandle('x.lock', { create: true })
    ).createWritable();
    expect(await deleteRef(git, 'refs/heads/x', second)).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'refs/heads/x.lock' },
    });
  });
});
