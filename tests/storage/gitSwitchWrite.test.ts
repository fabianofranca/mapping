// @vitest-environment node
import {
  chmodSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { webcrypto } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import { readIndexChecksum } from '../../src/storage/git/gitFiles';
import { readHeadFresh, type RefWriteOptions } from '../../src/storage/git/refs';
import { planSwitch, type SwitchPlan } from '../../src/storage/git/switchPlan';
import {
  writeSwitch,
  type SwitchMode,
  type SwitchWriteRequest,
  type SwitchWriteStep,
} from '../../src/storage/git/switchWrite';
import { chromeGitPolicy } from '../support/chromeGitPolicy';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from './memoryFs';

// The switch write (stage #5063, BR2, decisions 14, 20 and 21): the app's code writes into a
// MemoryDirectory copy of a repository made with git, the copy goes back to a folder, and the real
// `git` reads what the app wrote. Every write runs on the Chrome-restricted handle of GWF3.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const cleanups: string[] = [];
const fixtures: GitFixture[] = [];
afterAll(() => {
  fixtures.forEach((f) => f.remove());
  cleanups.forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const OPTIONS: RefWriteOptions = {
  identity: { name: 'Ana Souza', email: 'ana@example.com' },
  logAllRefUpdates: null,
  now: () => ({ seconds: 1_700_100_000, offsetMinutes: -180 }),
};
const PROJECT = ['proj'];
const STEPS: SwitchWriteStep[] = ['worktree', 'index', 'branch', 'config', 'head'];

/** `main` with the project; `feature` changes b.txt and the project, adds c.txt, deletes d.txt. */
function twoBranches(f: GitFixture): { main: string; feature: string } {
  const main = f.commit('base', {
    'a.txt': 'a\n',
    'b.txt': 'b\n',
    'd.txt': 'd\n',
    'sub/e.txt': 'e\n',
    'proj/mapping.json': '{"v":1}\n',
  });
  f.git('switch', '-q', '-c', 'feature');
  const feature = f.commit('feature', {
    'b.txt': 'b feature\n',
    'c.txt': 'c\n',
    'd.txt': null,
    'sub/e.txt': null,
    'proj/mapping.json': '{"v":2}\n',
  });
  f.git('switch', '-q', 'main');
  return { main, feature };
}

interface Setup {
  fixture: GitFixture;
  root: MemoryDirectory;
  plan: SwitchPlan;
  head: { ref: string | null; hash: string | null };
  checksum: string | null;
  target: SwitchWriteRequest['target'];
}

async function setup(
  fixture: GitFixture,
  options: { branch?: string; remote?: string | null; prepare?: () => void } = {},
): Promise<Setup> {
  fixtures.push(fixture);
  const branch = options.branch ?? 'feature';
  const remote = options.remote ?? null;
  options.prepare?.();
  const root = await fixture.toMemory();
  const git = (await root.getDirectoryHandle('.git')) as DirectoryHandleLike;
  const rev =
    remote === null ? `refs/heads/${branch}` : `refs/remotes/${remote}/${branch}`;
  const commit = fixture.git('rev-parse', rev).trim();
  const planned = await planSwitch({
    root,
    target: { branch, commit },
    project: PROJECT,
    inflate,
  });
  if (!planned.ok) throw new Error(`refused: ${JSON.stringify(planned.refusal)}`);
  return {
    fixture,
    root,
    plan: planned.plan,
    head: await readHeadFresh(git),
    checksum: await readIndexChecksum(git),
    target: { branch, commit, remote },
  };
}

function request(
  s: Setup,
  mode: SwitchMode,
  extra: Partial<SwitchWriteRequest> = {},
  root: DirectoryHandleLike = chromeGitPolicy(s.root),
): SwitchWriteRequest {
  return {
    root,
    plan: s.plan,
    mode,
    target: s.target,
    head: s.head,
    indexChecksum: s.checksum,
    options: OPTIONS,
    inflate,
    ...extra,
  };
}

async function onDisk(s: Setup): Promise<void> {
  await s.fixture.fromMemory(s.root);
}

/** The repository a `git switch` leaves, for comparing `git status`. */
function copyOf(f: GitFixture): GitFixture {
  const dir = mkdtempSync(join(tmpdir(), 'mapping-switchcopy-'));
  cleanups.push(dir);
  cpSync(f.dir, dir, { recursive: true });
  return new GitFixture({ existingDir: dir });
}

async function put(root: MemoryDirectory, path: string, text: string): Promise<void> {
  const parts = path.split('/');
  const name = parts.pop() as string;
  let dir: DirectoryHandleLike = root;
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true });
  const writable = await (
    await dir.getFileHandle(name, { create: true })
  ).createWritable();
  await writable.write(new Blob([text]));
  await writable.close();
}

describe('writeSwitch with nothing uncommitted', () => {
  it('leaves what git switch leaves: status, HEAD, reflog, fsck and every file byte for byte', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const written = await writeSwitch(request(s, 'clean'));
    expect(written.ok).toBe(true);
    await onDisk(s);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('status', '--porcelain')).toBe('');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/feature');
    expect(fixture.git('reflog', '-1').trim()).toMatch(
      /^[0-9a-f]+ HEAD@\{0\}: checkout: moving from main to feature$/,
    );
    for (const path of ['b.txt', 'c.txt', 'a.txt', 'proj/mapping.json']) {
      expect(readFileSync(join(fixture.dir, path), 'utf8')).toBe(
        fixture.git('show', `feature:${path}`),
      );
    }
    expect(() => readFileSync(join(fixture.dir, 'd.txt'))).toThrow();
    expect(() => readFileSync(join(fixture.dir, 'sub/e.txt'))).toThrow();
    expect(() => readFileSync(join(fixture.dir, 'sub'))).toThrow();
  });

  it('keeps the other branches, an untracked file and never leaves a .lock behind', async () => {
    const fixture = new GitFixture();
    const { main } = twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'untracked.txt'), 'mine\n');
    const s = await setup(fixture);
    expect((await writeSwitch(request(s, 'clean'))).ok).toBe(true);
    await onDisk(s);
    expect(fixture.git('rev-parse', 'main').trim()).toBe(main);
    expect(fixture.git('status', '--porcelain').trim()).toBe('?? untracked.txt');
    expect(fixture.git('ls-files', '--others', '--exclude-standard', '.git').trim()).toBe(
      '',
    );
    expect(() => readFileSync(join(fixture.dir, '.git', 'index.lock'))).toThrow();
    expect(() => readFileSync(join(fixture.dir, '.git', 'HEAD.lock'))).toThrow();
  });

  it('writes the lock-free way on a Chrome-restricted handle: only the allowed locks are created', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const creates: string[] = [];
    const root = chromeGitPolicy(s.root, creates);
    expect((await writeSwitch(request(s, 'clean', {}, root))).ok).toBe(true);
    expect(creates.filter((n) => n.endsWith('.lock')).sort()).toEqual([
      'HEAD.lock',
      'index.lock',
    ]);
  });
});

describe('writeSwitch taking uncommitted changes along', () => {
  it('leaves the same git status as git switch on a copy', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'a.txt'), 'a edited\n');
    fixture.git('add', 'a.txt');
    writeFileSync(join(fixture.dir, 'sub-new.txt'), 'new\n');
    const copy = copyOf(fixture);
    copy.git('switch', '-q', 'feature');
    const s = await setup(fixture);
    expect(s.plan.choices.takeAlong).toBe(true);
    expect((await writeSwitch(request(s, 'take-along'))).ok).toBe(true);
    await onDisk(s);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('status', '--porcelain')).toBe(copy.git('status', '--porcelain'));
    expect(fixture.git('diff', '--cached', '--name-status')).toBe(
      copy.git('diff', '--cached', '--name-status'),
    );
    expect(readFileSync(join(fixture.dir, 'a.txt'), 'utf8')).toBe('a edited\n');
  });

  it('refuses a path the target also changes, writing nothing', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'b.txt'), 'b mine\n');
    const s = await setup(fixture);
    const before = fixture.git('status', '--porcelain');
    const result = await writeSwitch(request(s, 'take-along'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'in-the-way', path: 'b.txt' },
    });
    await onDisk(s);
    expect(fixture.git('status', '--porcelain')).toBe(before);
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });
});

describe('writeSwitch discarding', () => {
  it('drops every tracked change (staged, edited and deleted) and keeps untracked files', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'a.txt'), 'a edited\n');
    fixture.git('add', 'a.txt');
    writeFileSync(join(fixture.dir, 'b.txt'), 'b mine\n');
    writeFileSync(join(fixture.dir, 'staged-new.txt'), 'new\n');
    fixture.git('add', 'staged-new.txt');
    writeFileSync(join(fixture.dir, 'untracked.txt'), 'u\n');
    rmSync(join(fixture.dir, 'sub/e.txt'));
    const s = await setup(fixture);
    expect(s.plan.choices.discard).toBe(true);
    expect((await writeSwitch(request(s, 'discard'))).ok).toBe(true);
    await onDisk(s);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('status', '--porcelain').trim()).toBe('?? untracked.txt');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/feature');
    expect(readFileSync(join(fixture.dir, 'a.txt'), 'utf8')).toBe('a\n');
    expect(readFileSync(join(fixture.dir, 'b.txt'), 'utf8')).toBe('b feature\n');
    expect(() => readFileSync(join(fixture.dir, 'staged-new.txt'))).toThrow();
    expect(readFileSync(join(fixture.dir, 'untracked.txt'), 'utf8')).toBe('u\n');
  });
});

describe('writeSwitch to a remote-only branch', () => {
  function remoteOnly(): GitFixture {
    const fixture = new GitFixture();
    twoBranches(fixture);
    return fixture;
  }
  const asRemote = (f: GitFixture) => () => {
    f.git(
      'update-ref',
      'refs/remotes/origin/feature',
      f.git('rev-parse', 'feature').trim(),
    );
    f.git('branch', '-q', '-D', 'feature');
    f.git('config', 'remote.origin.url', 'https://example.com/x.git');
    f.git('config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  };

  it('creates the local branch at the remote tip, tracking it, as git switch does', async () => {
    const fixture = remoteOnly();
    const s = await setup(fixture, { remote: 'origin', prepare: asRemote(fixture) });
    const remoteTip = s.target.commit;
    expect((await writeSwitch(request(s, 'clean'))).ok).toBe(true);
    await onDisk(s);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('rev-parse', 'feature').trim()).toBe(remoteTip);
    expect(fixture.git('config', 'branch.feature.remote').trim()).toBe('origin');
    expect(fixture.git('config', 'branch.feature.merge').trim()).toBe(
      'refs/heads/feature',
    );
    expect(fixture.git('reflog', 'feature', '-1').trim()).toMatch(
      /feature@\{0\}: branch: Created from origin\/feature$/,
    );
    expect(fixture.git('status', '-sb').split('\n')[0]).toBe(
      '## feature...origin/feature',
    );
    expect(fixture.git('status', '--porcelain')).toBe('');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/feature');
    expect(readFileSync(join(fixture.dir, '.git', 'config'), 'utf8')).toContain(
      '[branch "feature"]\n\tremote = origin\n\tmerge = refs/heads/feature\n',
    );
  });

  it('refuses a refspec that does not map the branch, writing nothing', async () => {
    const fixture = remoteOnly();
    const s = await setup(fixture, {
      remote: 'origin',
      prepare: () => {
        asRemote(fixture)();
        fixture.git(
          'config',
          'remote.origin.fetch',
          '+refs/heads/main:refs/remotes/origin/main',
        );
      },
    });
    const result = await writeSwitch(request(s, 'clean'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'tracking-refspec' },
    });
    await onDisk(s);
    expect(fixture.git('status', '--porcelain')).toBe('');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });

  it('refuses a config.lock, never removing it', async () => {
    const fixture = remoteOnly();
    const s = await setup(fixture, { remote: 'origin', prepare: asRemote(fixture) });
    await put(s.root, '.git/config.lock', '');
    const result = await writeSwitch(request(s, 'clean'));
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'config.lock' },
    });
    await onDisk(s);
    expect(readFileSync(join(fixture.dir, '.git', 'config.lock'), 'utf8')).toBe('');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });
});

describe('writeSwitch rechecks under the lock', () => {
  it('refuses a working file edited after the plan (index-changed) and writes nothing', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    await put(s.root, 'b.txt', 'edited after the plan\n');
    expect(await writeSwitch(request(s, 'clean'))).toEqual({
      ok: false,
      refusal: { kind: 'index-changed' },
    });
    await onDisk(s);
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
    expect(readFileSync(join(fixture.dir, 'b.txt'), 'utf8')).toBe(
      'edited after the plan\n',
    );
    expect(() => readFileSync(join(fixture.dir, 'c.txt'))).toThrow();
  });

  it('refuses an index that changed (index-changed)', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const result = await writeSwitch(
      request(s, 'clean', { indexChecksum: 'a'.repeat(40) }),
    );
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
  });

  it('refuses a HEAD that moved (ref-moved)', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const result = await writeSwitch(
      request(s, 'clean', { head: { ref: 'refs/heads/main', hash: 'b'.repeat(40) } }),
    );
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
  });

  it('refuses a file or folder that appeared where the target adds one', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    await put(s.root, 'c.txt', 'appeared\n');
    const result = await writeSwitch(request(s, 'clean'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'in-the-way', path: 'c.txt' },
    });
    await onDisk(s);
    expect(readFileSync(join(fixture.dir, 'c.txt'), 'utf8')).toBe('appeared\n');
  });

  it('refuses HEAD.lock, leaving it alone', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    await put(s.root, '.git/HEAD.lock', '');
    expect(await writeSwitch(request(s, 'clean'))).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'HEAD.lock' },
    });
    await onDisk(s);
    expect(readFileSync(join(fixture.dir, '.git', 'HEAD.lock'), 'utf8')).toBe('');
    expect(readFileSync(join(fixture.dir, 'b.txt'), 'utf8')).toBe('b\n');
  });

  it('refuses index.lock, leaving it alone', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    await put(s.root, '.git/index.lock', '');
    const result = await writeSwitch(request(s, 'clean'));
    expect(result).toMatchObject({ ok: false, refusal: { reason: 'index-lock' } });
  });
});

describe('writeSwitch review findings', () => {
  it('refuses a target branch that moved after the plan (ref-moved) and writes nothing', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const git = (await s.root.getDirectoryHandle('.git')) as DirectoryHandleLike;
    const refs = await (await git.getDirectoryHandle('refs')).getDirectoryHandle('heads');
    const writable = await (await refs.getFileHandle('feature')).createWritable();
    await writable.write(new Blob([`${'c'.repeat(40)}\n`]));
    await writable.close();
    expect(await writeSwitch(request(s, 'clean'))).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/feature' },
    });
    await onDisk(s);
    expect(readFileSync(join(fixture.dir, 'b.txt'), 'utf8')).toBe('b\n');
    expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
  });

  it('refuses a file that appeared where the target needs a folder (in-the-way, typed)', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    fixture.git('switch', '-q', 'feature');
    fixture.commit('feature deeper', { 'docs/guide/a.md': 'g\n' });
    fixture.git('switch', '-q', 'main');
    const s = await setup(fixture);
    await put(s.root, 'docs', 'now a file\n');
    const result = await writeSwitch(request(s, 'clean'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'in-the-way', path: 'docs' },
    });
  });

  it('gives the person’s edits back when a removal fails half way through a discard', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'sub/e.txt'), 'e mine\n');
    const statusBefore = fixture.git('status', '--porcelain');
    const s = await setup(fixture);
    const base = chromeGitPolicy(s.root);
    const root = new Proxy(base, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (prop === 'removeEntry') {
          return async (name: string, options?: { recursive?: boolean }) => {
            if (name === 'sub') throw new Error('boom');
            return target.removeEntry(name, options);
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    await expect(writeSwitch(request(s, 'discard', {}, root))).rejects.toThrow('boom');
    await onDisk(s);
    expect(readFileSync(join(fixture.dir, 'sub/e.txt'), 'utf8')).toBe('e mine\n');
    expect(fixture.git('status', '--porcelain')).toBe(statusBefore);
  });

  it('refuses a discard of an executable file, which it would put back without its mode', async () => {
    const fixture = new GitFixture();
    fixture.commit('script', { 'run.sh': 'echo one\n' });
    chmodSync(join(fixture.dir, 'run.sh'), 0o755);
    fixture.git('add', 'run.sh');
    fixture.git('commit', '-q', '-m', 'script mode');
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'run.sh'), 'echo mine\n');
    const s = await setup(fixture);
    expect(s.plan.uncommitted.map((u) => u.path)).toContain('run.sh');
    const result = await writeSwitch(request(s, 'discard'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'executable', path: 'run.sh' },
    });
    expect(readFileSync(join(fixture.dir, 'run.sh'), 'utf8')).toBe('echo mine\n');
  });

  it('refuses a discard of a path HEAD tracks as something other than a file', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const plan = {
      ...s.plan,
      uncommitted: [{ path: 'sub', staged: null, worktree: 'deleted' as const }],
    };
    const result = await writeSwitch(request({ ...s, plan }, 'discard'));
    expect(result).toMatchObject({
      ok: false,
      refusal: { reason: 'submodule', path: 'sub' },
    });
  });
});

describe('writeSwitch rolls back an I/O error and survives a crash', () => {
  const stepsFor = (remote: boolean): SwitchWriteStep[] =>
    remote ? STEPS : STEPS.filter((step) => step !== 'branch' && step !== 'config');

  for (const remote of [false, true]) {
    for (const step of stepsFor(remote)) {
      it(`an error after "${step}"${remote ? ' (remote-only)' : ''} restores HEAD, the index and the files`, async () => {
        const fixture = new GitFixture();
        twoBranches(fixture);
        writeFileSync(join(fixture.dir, 'a.txt'), 'a edited\n');
        writeFileSync(join(fixture.dir, 'untracked.txt'), 'u\n');
        if (remote) {
          fixture.git(
            'update-ref',
            'refs/remotes/origin/feature',
            fixture.git('rev-parse', 'feature').trim(),
          );
          fixture.git('branch', '-q', '-D', 'feature');
          fixture.git(
            'config',
            'remote.origin.fetch',
            '+refs/heads/*:refs/remotes/origin/*',
          );
        }
        const configBefore = readFileSync(join(fixture.dir, '.git', 'config'), 'utf8');
        const logBefore = readFileSync(join(fixture.dir, '.git', 'logs', 'HEAD'), 'utf8');
        const statusBefore = fixture.git('status', '--porcelain');
        const s = await setup(fixture, { remote: remote ? 'origin' : null });
        await expect(
          writeSwitch(
            request(s, 'take-along', {
              injectFailure: (name) => {
                if (name === step) throw new Error('boom');
              },
            }),
          ),
        ).rejects.toThrow('boom');
        await onDisk(s);
        fixture.git('fsck', '--strict', '--no-dangling');
        expect(fixture.git('symbolic-ref', 'HEAD').trim()).toBe('refs/heads/main');
        expect(fixture.git('status', '--porcelain')).toBe(statusBefore);
        expect(readFileSync(join(fixture.dir, '.git', 'config'), 'utf8')).toBe(
          configBefore,
        );
        expect(readFileSync(join(fixture.dir, '.git', 'logs', 'HEAD'), 'utf8')).toBe(
          logBefore,
        );
        expect(() => readFileSync(join(fixture.dir, '.git', 'index.lock'))).toThrow();
        expect(() => readFileSync(join(fixture.dir, '.git', 'HEAD.lock'))).toThrow();
        if (remote) {
          expect(() =>
            fixture.git('rev-parse', '--verify', '-q', 'refs/heads/feature'),
          ).toThrow();
        }
        expect(readFileSync(join(fixture.dir, 'untracked.txt'), 'utf8')).toBe('u\n');
      });
    }
  }

  it('an error while discarding gives the person’s changes back', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    writeFileSync(join(fixture.dir, 'a.txt'), 'a edited\n');
    fixture.git('add', 'a.txt');
    writeFileSync(join(fixture.dir, 'b.txt'), 'b mine\n');
    const statusBefore = fixture.git('status', '--porcelain');
    const s = await setup(fixture);
    await expect(
      writeSwitch(
        request(s, 'discard', {
          injectFailure: (name) => {
            if (name === 'index') throw new Error('boom');
          },
        }),
      ),
    ).rejects.toThrow('boom');
    await onDisk(s);
    expect(fixture.git('status', '--porcelain')).toBe(statusBefore);
    expect(readFileSync(join(fixture.dir, 'b.txt'), 'utf8')).toBe('b mine\n');
    expect(readFileSync(join(fixture.dir, 'a.txt'), 'utf8')).toBe('a edited\n');
  });

  for (const step of STEPS.filter((name) => name !== 'branch' && name !== 'config')) {
    it(`a crash after "${step}" leaves a state git status reads`, async () => {
      const fixture = new GitFixture();
      twoBranches(fixture);
      const s = await setup(fixture);
      await expect(
        writeSwitch(
          request(s, 'clean', {
            afterStep: (name) => {
              if (name === step) throw new Error('crash');
            },
          }),
        ),
      ).rejects.toThrow('crash');
      await onDisk(s);
      fixture.git('fsck', '--strict', '--no-dangling');
      expect(() => fixture.git('status', '--porcelain')).not.toThrow();
      const head = fixture.git('symbolic-ref', 'HEAD').trim();
      expect(head).toBe(step === 'head' ? 'refs/heads/feature' : 'refs/heads/main');
    });
  }
});

describe('writeSwitch progress', () => {
  it('reports each path once, up to the total', async () => {
    const fixture = new GitFixture();
    twoBranches(fixture);
    const s = await setup(fixture);
    const seen: Array<[number, number]> = [];
    await writeSwitch(request(s, 'clean', { onProgress: (d, t) => seen.push([d, t]) }));
    const total = s.plan.paths.length;
    expect(seen.length).toBe(total);
    expect(seen.at(-1)).toEqual([total, total]);
  });
});
