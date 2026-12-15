// @vitest-environment node
import { webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMarking,
  removeMarking,
  renameMarking,
  serialize,
  type Project,
} from '../../src/model';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import { branchNotice } from '../../src/store/banners';
import { commitSafely, type CommitOutcome } from '../../src/store/gitCommit';
import { runSwitch, type SwitchEnv } from '../../src/store/gitSwitch';
import { sampleProject } from '../model/fixtures';
import { chromeGitPolicy } from '../support/chromeGitPolicy';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from '../storage/memoryFs';

// The switch flow of stage #5063 (BR3, decisions 2, 3, 5, 7 and 15 to 18): flush, plan, choice,
// suspend, write, reopen or close, notice. The writes run on a MemoryDirectory copy of a repository made
// with git; the copy goes back to a folder and the real `git` reads what the flow left.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));
beforeEach(() => {
  branchNotice.value = null;
});

const base: Project = createMarking(
  { ...sampleProject(), markings: [], annotations: [], revision: 3 },
  {
    id: 'Hero',
    containerId: 'I1',
    rect: { x: 1, y: 1, width: 40, height: 40 },
    name: 'Hero',
  },
);
const next: Project = {
  ...createMarking(removeMarking(renameMarking(base, 'Hero', 'Hero 2'), 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: { x: 5, y: 5, width: 20, height: 20 },
    name: 'Promo',
  }),
  revision: 4,
};

/** `main` holds the project; `feature` changes it; `bare` has no project at all. */
function repository(): GitFixture {
  const f = new GitFixture();
  fixtures.push(f);
  f.commit('base', { 'a.txt': 'a\n', 'proj/mapping.json': serialize(base) });
  f.git('switch', '-q', '-c', 'feature');
  f.commit('feature', { 'proj/mapping.json': serialize(next), 'c.txt': 'c\n' });
  f.git('switch', '-q', 'main');
  f.git('switch', '-q', '-c', 'bare');
  f.commit('no project', { 'proj/mapping.json': null });
  f.git('switch', '-q', 'main');
  return f;
}

interface Harness {
  readonly fixture: GitFixture;
  readonly root: MemoryDirectory;
  readonly env: SwitchEnv;
  readonly calls: string[];
}

async function harness(
  fixture: GitFixture,
  extra: Partial<SwitchEnv> = {},
): Promise<Harness> {
  const root = await fixture.toMemory();
  const calls: string[] = [];
  const env: SwitchEnv = {
    root: chromeGitPolicy(root) as DirectoryHandleLike,
    projectPath: ['proj'],
    inflate,
    flush: async () => {
      calls.push('flush');
      return true;
    },
    suspend: async () => {
      calls.push('suspend');
      return { ok: true };
    },
    resume: () => void calls.push('resume'),
    project: () => base,
    reopen: async () => {
      calls.push('reopen');
      return { status: 'opened', project: next };
    },
    close: async () => void calls.push('close'),
    commit: async () => ({ status: 'error' }),
    progress: () => undefined,
    now: () => ({ seconds: 1_700_100_000, offsetMinutes: -180 }),
    ...extra,
  };
  return { fixture, root, env, calls };
}

const local = (name: string) => ({ kind: 'local', name }) as const;

describe('a switch with nothing uncommitted', () => {
  it('suspends, writes, reopens the project and says what changed', async () => {
    const h = await harness(repository());
    const result = await runSwitch(h.env, local('feature'), {});
    expect(result).toMatchObject({
      status: 'switched',
      branch: 'feature',
      previous: 'main',
    });
    expect(h.calls).toEqual(['flush', 'suspend', 'reopen']);
    await h.fixture.fromMemory(h.root);
    h.fixture.git('fsck', '--strict', '--no-dangling');
    expect(h.fixture.git('status', '--porcelain')).toBe('');
    expect(h.fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/feature');
    // The file is the target's blob, byte for byte: no revision bump by the session.
    expect(readFileSync(join(h.fixture.dir, 'proj/mapping.json'), 'utf8')).toBe(
      serialize(next),
    );
    expect(branchNotice.value).toMatchObject({
      kind: 'switched',
      branch: 'feature',
      previous: 'main',
      summary: { created: 1, removed: 1 },
    });
  });

  it('answers `current` for the branch already checked out and writes nothing', async () => {
    const h = await harness(repository());
    expect(await runSwitch(h.env, local('main'), {})).toEqual({ status: 'current' });
    expect(h.calls).not.toContain('suspend');
  });
});

describe('a refusal or a failure before the write', () => {
  it('a lock the terminal holds is refused before the session is touched', async () => {
    const h = await harness(repository());
    writeFileSync(join(h.fixture.dir, '.git', 'index.lock'), '');
    await h.fixture.syncInto(h.root);
    const result = await runSwitch(h.env, local('feature'), {});
    expect(result.status).toBe('refused');
    expect(h.calls).toEqual(['flush']);
    expect(branchNotice.value).toBeNull();
  });

  it('a refusal by the write resumes the session and changes nothing', async () => {
    const f = repository();
    const lock = async (root: MemoryDirectory) =>
      ((await root.getDirectoryHandle('.git')) as MemoryDirectory).put('index.lock', '');
    const h = await harness(f);
    // The terminal takes the lock after the plan, while the session suspends.
    const env: SwitchEnv = {
      ...h.env,
      suspend: async () => {
        h.calls.push('suspend');
        await lock(h.root);
        return { ok: true };
      },
    };
    const result = await runSwitch(env, local('feature'), {});
    expect(result.status).toBe('refused');
    expect(h.calls).toEqual(['flush', 'suspend', 'resume']);
    expect(branchNotice.value).toBeNull();
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });

  it('a session that cannot suspend (busy) writes nothing', async () => {
    const h = await harness(repository(), {
      suspend: async () => ({ ok: false, error: 'busy' }),
    });
    expect(await runSwitch(h.env, local('feature'), {})).toEqual({ status: 'busy' });
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });

  it('a failed flush is an error before anything else', async () => {
    const h = await harness(repository(), { flush: async () => false });
    expect(await runSwitch(h.env, local('feature'), {})).toEqual({ status: 'error' });
  });
});

describe('a target without the project (decision 5)', () => {
  it('asks first, writing nothing', async () => {
    const h = await harness(repository());
    expect(await runSwitch(h.env, local('bare'), {})).toMatchObject({
      status: 'project-missing',
    });
    expect(h.calls).not.toContain('suspend');
  });

  it('writes, closes the project and notes `project-missing`', async () => {
    const h = await harness(repository());
    const result = await runSwitch(h.env, local('bare'), { acceptMissingProject: true });
    expect(result).toMatchObject({ status: 'switched', branch: 'bare' });
    expect(h.calls).toEqual(['flush', 'suspend', 'close']);
    expect(branchNotice.value).toMatchObject({ kind: 'project-missing', branch: 'bare' });
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/bare');
    expect(h.fixture.git('status', '--porcelain')).toBe('');
  });

  it('a project that cannot be opened after the write closes (the open reports its error)', async () => {
    const h = await harness(repository(), {
      reopen: async () => ({ status: 'failed' }),
    });
    expect(await runSwitch(h.env, local('feature'), {})).toMatchObject({
      status: 'closed',
      reason: 'open-failed',
    });
    expect(branchNotice.value).toBeNull();
  });
});

describe('uncommitted changes (decision 3)', () => {
  async function edited(): Promise<Harness> {
    const f = repository();
    writeFileSync(join(f.dir, 'a.txt'), 'a edited\n');
    return harness(f);
  }

  it('asks which choice, writing nothing', async () => {
    const h = await edited();
    const result = await runSwitch(h.env, local('feature'), {});
    expect(result).toMatchObject({ status: 'changes' });
    expect(h.calls).not.toContain('suspend');
  });

  it('takes the changes along', async () => {
    const h = await edited();
    const result = await runSwitch(h.env, local('feature'), { changes: 'take-along' });
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('status', '--porcelain').trim()).toBe('M a.txt');
  });

  it('takes along only what the target does not change; otherwise asks again', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'proj/mapping.json'), serialize(base) + ' ');
    const h = await harness(f);
    const result = await runSwitch(h.env, local('feature'), { changes: 'take-along' });
    expect(result).toMatchObject({ status: 'changes' });
    expect(h.calls).not.toContain('suspend');
  });

  it('discards the changes and switches, leaving git status clean', async () => {
    const h = await edited();
    const result = await runSwitch(h.env, local('feature'), { changes: 'discard' });
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('status', '--porcelain')).toBe('');
  });

  it('Commit first: after the commit a clean plan goes on to the switch', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'a.txt'), 'a edited\n');
    const h = await harness(f);
    const commit = vi.fn(async (): Promise<CommitOutcome> => {
      f.git('add', '-A');
      f.git('commit', '-q', '-m', 'Save');
      await f.syncInto(h.root);
      return { status: 'committed', hash: 'x', branch: 'main' };
    });
    const result = await runSwitch({ ...h.env, commit }, local('feature'), {
      changes: 'commit',
      commit: { message: 'Save', author: { name: 'A', email: 'a@x.io' } },
    });
    expect(commit).toHaveBeenCalledOnce();
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('status', '--porcelain')).toBe('');
  });

  it('Commit first with the real commit write: the switch that follows is not refused', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'proj/mapping.json'), serialize({ ...base, revision: 9 }));
    const h = await harness(f);
    const commit = (request: Parameters<SwitchEnv['commit']>[0]) =>
      commitSafely(
        { root: h.root, projectPath: ['proj'], inflate, flush: async () => undefined },
        request,
      );
    const result = await runSwitch({ ...h.env, commit }, local('feature'), {
      changes: 'commit',
      commit: { message: 'Save', author: { name: 'A', email: 'a@x.io' } },
    });
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('status', '--porcelain')).toBe('');
    expect(h.fixture.git('log', '--format=%s', '-n', '1', 'main').trim()).toBe('Save');
  });

  it('Commit first: a write the session finishes while suspending is planned, not refused', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'proj/mapping.json'), serialize({ ...base, revision: 9 }));
    const h = await harness(f);
    const commit = (request: Parameters<SwitchEnv['commit']>[0]) =>
      commitSafely(
        { root: h.root, projectPath: ['proj'], inflate, flush: async () => undefined },
        request,
      );
    // `suspend()` settles the writes the session still had queued; one of them lands after the commit.
    const suspend: SwitchEnv['suspend'] = async () => {
      h.calls.push('suspend');
      const dir = await h.root.getDirectoryHandle('proj');
      const handle = await dir.getFileHandle('mapping.json');
      const stream = await handle.createWritable();
      await stream.write(serialize({ ...base, revision: 10 }));
      await stream.close();
      return { ok: true };
    };
    const result = await runSwitch({ ...h.env, commit, suspend }, local('feature'), {
      changes: 'commit',
      commit: { message: 'Save', author: { name: 'A', email: 'a@x.io' } },
    });
    // The plan reflects the commit and what the settle wrote: a new question, never "folder changed".
    expect(result.status).toBe('changes');
    expect(h.calls).toContain('resume');
  });

  it('Commit first: changes left outside what Commit commits answer `changes` again', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'a.txt'), 'a edited\n');
    writeFileSync(join(f.dir, 'proj/other.txt'), 'x\n');
    const h = await harness(f);
    const commit = vi.fn(async (): Promise<CommitOutcome> => {
      f.git('add', 'proj/other.txt');
      f.git('commit', '-q', '-m', 'Save');
      await f.syncInto(h.root);
      return { status: 'committed', hash: 'x', branch: 'main' };
    });
    const result = await runSwitch({ ...h.env, commit }, local('feature'), {
      changes: 'commit',
      commit: { message: 'Save', author: { name: 'A', email: 'a@x.io' } },
    });
    expect(result).toMatchObject({ status: 'changes' });
    expect(h.calls).not.toContain('suspend');
  });

  it('a commit that fails ends the flow with its outcome', async () => {
    const h = await edited();
    const result = await runSwitch(h.env, local('feature'), {
      changes: 'commit',
      commit: { message: '', author: { name: 'A', email: 'a@x.io' } },
    });
    expect(result).toMatchObject({ status: 'commit-failed' });
  });
});

describe('a detached HEAD (decision 7)', () => {
  function detached(): GitFixture {
    const f = repository();
    f.git('switch', '-q', '--detach', 'main');
    f.commit('loose', { 'loose.txt': 'l\n' });
    return f;
  }

  it('asks when the HEAD commit has commits no branch reaches', async () => {
    const h = await harness(detached());
    const result = await runSwitch(h.env, local('feature'), {});
    expect(result).toMatchObject({ status: 'detached' });
    expect(result.status === 'detached' && result.commits.hashes).toHaveLength(1);
    expect(h.calls).not.toContain('suspend');
  });

  it('Switch without keeping goes on', async () => {
    const h = await harness(detached());
    const result = await runSwitch(h.env, local('feature'), { detached: 'drop' });
    expect(result.status).toBe('switched');
    expect(branchNotice.value).toMatchObject({ kind: 'switched', previous: null });
  });

  it('Create branch and switch creates the branch at HEAD first', async () => {
    const f = detached();
    const loose = f.git('rev-parse', 'HEAD').trim();
    const h = await harness(f);
    const result = await runSwitch(h.env, local('feature'), {
      detached: { keepAs: 'keep-loose' },
    });
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(f.git('rev-parse', 'keep-loose').trim()).toBe(loose);
    expect(f.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/feature');
  });

  it('a commit every branch reaches asks nothing', async () => {
    const f = repository();
    f.git('switch', '-q', '--detach', 'main');
    const h = await harness(f);
    expect((await runSwitch(h.env, local('feature'), {})).status).toBe('switched');
  });
});

describe('a remote-tracking target (decision 6)', () => {
  it('refuses it as config-write: nothing is written, HEAD and .git/config stay', async () => {
    const f = repository();
    const tip = f.git('rev-parse', 'feature').trim();
    f.git('update-ref', 'refs/remotes/origin/topic', tip);
    f.git('config', 'remote.origin.url', 'https://example.test/x.git');
    f.git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
    const configBefore = readFileSync(join(f.dir, '.git', 'config'), 'utf8');
    const headBefore = f.git('symbolic-ref', 'HEAD').trim();
    const statusBefore = f.git('status', '--porcelain');
    const h = await harness(f);
    const result = await runSwitch(
      h.env,
      { kind: 'remote', remote: 'origin', name: 'topic' },
      {},
    );
    expect(result).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    });
    await h.fixture.fromMemory(h.root);
    expect(f.git('symbolic-ref', 'HEAD').trim()).toBe(headBefore);
    expect(f.git('status', '--porcelain')).toBe(statusBefore);
    expect(f.git('for-each-ref', 'refs/heads/topic').trim()).toBe('');
    expect(readFileSync(join(f.dir, '.git', 'config'), 'utf8')).toBe(configBefore);
  });

  it('a name that clashes with a local branch is invalid', async () => {
    const f = repository();
    f.git('update-ref', 'refs/remotes/origin/feature', f.git('rev-parse', 'main').trim());
    const h = await harness(f);
    const result = await runSwitch(
      h.env,
      { kind: 'remote', remote: 'origin', name: 'feature' },
      {},
    );
    expect(result.status).toBe('invalid');
  });
});

describe('review fixes (BR3)', () => {
  it('a reopen that throws after the write closes the project instead of leaving it suspended', async () => {
    const h = await harness(repository(), {
      reopen: async () => {
        throw new Error('IndexedDB blocked');
      },
    });
    const result = await runSwitch(h.env, local('feature'), {});
    expect(result).toMatchObject({ status: 'closed', reason: 'open-failed' });
    expect(h.calls).toContain('close');
    expect(h.calls).not.toContain('resume');
  });

  it('Commit first runs once: a retry after a later question does not commit again', async () => {
    const f = repository();
    f.git('switch', '-q', '--detach', 'main');
    f.commit('loose', { 'loose.txt': 'l\n' });
    writeFileSync(join(f.dir, 'a.txt'), 'a edited\n');
    const h = await harness(f);
    const commit = vi.fn(async (): Promise<CommitOutcome> => {
      f.git('add', '-A');
      f.git('commit', '-q', '-m', 'Save');
      await f.syncInto(h.root);
      return { status: 'committed', hash: 'x', branch: 'main' };
    });
    const env = { ...h.env, commit };
    const request = { message: 'Save', author: { name: 'A', email: 'a@x.io' } };
    const first = await runSwitch(env, local('feature'), {
      changes: 'commit',
      commit: request,
    });
    expect(first.status).toBe('detached');
    const again = await runSwitch(env, local('feature'), {
      changes: 'commit',
      commit: request,
      detached: 'drop',
    });
    expect(again.status).toBe('switched');
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('Commit first commits nothing for a target that is already current', async () => {
    const f = repository();
    writeFileSync(join(f.dir, 'a.txt'), 'a edited\n');
    const h = await harness(f);
    const commit = vi.fn(async (): Promise<CommitOutcome> => ({ status: 'error' }));
    const result = await runSwitch({ ...h.env, commit }, local('main'), {
      changes: 'commit',
      commit: { message: 'Save', author: { name: 'A', email: 'a@x.io' } },
    });
    expect(result).toEqual({ status: 'current' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('a keep-branch answer is ignored when HEAD is on a branch', async () => {
    const f = repository();
    const h = await harness(f);
    const result = await runSwitch(h.env, local('feature'), {
      detached: { keepAs: 'stray' },
    });
    expect(result.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(() => f.git('rev-parse', '--verify', 'refs/heads/stray')).toThrow();
  });

  it('a retry with the same keep-branch name works after a refusal', async () => {
    const f = repository();
    f.git('switch', '-q', '--detach', 'main');
    f.commit('loose', { 'loose.txt': 'l\n' });
    const loose = f.git('rev-parse', 'HEAD').trim();
    const h = await harness(f);
    const lock = async () =>
      ((await h.root.getDirectoryHandle('.git')) as MemoryDirectory).put(
        'index.lock',
        '',
      );
    let locked = true;
    const env: SwitchEnv = {
      ...h.env,
      suspend: async () => {
        if (locked) await lock();
        return { ok: true };
      },
    };
    const keep = { detached: { keepAs: 'rescue' } } as const;
    expect((await runSwitch(env, local('feature'), keep)).status).toBe('refused');
    locked = false;
    ((await h.root.getDirectoryHandle('.git')) as MemoryDirectory).files.delete(
      'index.lock',
    );
    const second = await runSwitch(env, local('feature'), keep);
    expect(second.status).toBe('switched');
    await h.fixture.fromMemory(h.root);
    expect(f.git('rev-parse', 'rescue').trim()).toBe(loose);
  });
});
