import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  commitIndex,
  diffIndexAgainstTree,
  type CommitRequest,
} from '../../src/storage/git/commit';
import { readIndexModified } from '../../src/storage/git/gitFiles';
import { removeEntries, setEntries, makeEntry } from '../../src/storage/git/gitIndex';
import {
  inspectRepoForWrite,
  type RepoWriteState,
} from '../../src/storage/git/repoState';
import { stageProject } from '../../src/storage/git/stage';
import type { RefWriteOptions } from '../../src/storage/git/refs';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from './memoryFs';

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
const temps: string[] = [];
afterAll(() => {
  fixtures.forEach((f) => f.remove());
  temps.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

const SECONDS = 1_700_200_000;
const REF_OPTIONS: RefWriteOptions = {
  identity: { name: 'Bia Lima', email: 'bia@example.com' },
  logAllRefUpdates: null,
  now: () => ({ seconds: SECONDS, offsetMinutes: 0 }),
};
const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);

function put(
  fixture: GitFixture,
  files: Record<string, string | Uint8Array | null>,
): void {
  for (const [path, content] of Object.entries(files)) {
    const full = join(fixture.dir, path);
    if (content === null) {
      rmSync(full, { force: true });
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/** A repository with a project folder `proj/` next to a `README.md`. */
function build(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', {
    'README.md': 'readme\n',
    'proj/mapping.json': '{"v":1}\n',
    'proj/images/a.png': PNG,
    'proj/comments/c1.json': '{}\n',
  });
  return fixture;
}

interface Session {
  fixture: GitFixture;
  root: MemoryDirectory;
  state: RepoWriteState;
}

async function open(fixture: GitFixture): Promise<Session> {
  const root = await fixture.toMemory();
  const inspected = await inspectRepoForWrite(root, { inflate });
  if (inspected.status !== 'ok') throw new Error(`not ok: ${inspected.status}`);
  return { fixture, root, state: inspected.state };
}

async function stage(s: Session, write = true, projectPath: string[] = ['proj']) {
  const index = s.state.index;
  if (!index) throw new Error('no index');
  return stageProject({
    root: s.root,
    gitDir: s.state.repo.gitDir,
    projectPath,
    index,
    fileMode: s.state.config.fileMode,
    repo: s.state.repo,
    indexLastModified: await readIndexModified(s.state.repo.gitDir),
    write,
  });
}

function commitRequest(
  s: Session,
  index: CommitRequest['index'],
  message = 'Update\n',
): CommitRequest {
  return {
    state: s.state,
    index,
    message,
    author: AUTHOR,
    refOptions: REF_OPTIONS,
    options: { now: () => ({ seconds: SECONDS, offsetMinutes: 0 }) },
  };
}

async function run(s: Session, message = 'Update\n') {
  const staged = await stage(s);
  if (!staged.ok) throw new Error(JSON.stringify(staged.refusal));
  return {
    staged: staged.value,
    result: await commitIndex(commitRequest(s, staged.value.index, message)),
  };
}

const gitIn = (dir: string, args: string[], env: Record<string, string> = {}): string =>
  execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: dir,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      ...env,
    },
  });

describe('a commit made by the app', () => {
  it('has the same hash as `git add <project> && git commit` with the same author, date and message', async () => {
    const fixture = build();
    put(fixture, {
      'proj/mapping.json': '{"v":2}\n',
      'proj/images/b.png': PNG,
      'proj/comments/c1.json': null,
      'proj/specs/s.json': '{}\n',
    });
    const copy = mkdtempSync(join(tmpdir(), 'mapping-git-copy-'));
    temps.push(copy);
    cpSync(fixture.dir, copy, { recursive: true });
    const s = await open(fixture);
    const { result } = await run(s, 'Update the map\n');
    expect(result.ok).toBe(true);
    await fixture.fromMemory(s.root);
    const date = `${SECONDS} +0000`;
    gitIn(copy, ['add', 'proj']);
    gitIn(copy, ['commit', '-q', '-m', 'Update the map'], {
      GIT_AUTHOR_NAME: 'Bia Lima',
      GIT_AUTHOR_EMAIL: 'bia@example.com',
      GIT_COMMITTER_NAME: 'Bia Lima',
      GIT_COMMITTER_EMAIL: 'bia@example.com',
      GIT_AUTHOR_DATE: date,
      GIT_COMMITTER_DATE: date,
    });
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(
      gitIn(copy, ['rev-parse', 'HEAD']).trim(),
    );
  });

  it('has the tree git write-tree gives for the same index, its parent, author and message', async () => {
    const fixture = build();
    const before = fixture.git('rev-parse', 'HEAD').trim();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const s = await open(fixture);
    const { result } = await run(s, 'Change v\n\nA body line.\n');
    expect(result.ok).toBe(true);
    await fixture.fromMemory(s.root);
    const commit = fixture.git('cat-file', '-p', 'HEAD');
    expect(commit).toContain(`tree ${fixture.git('write-tree').trim()}`);
    expect(commit).toContain(`parent ${before}`);
    expect(commit).toContain(`author Bia Lima <bia@example.com> ${SECONDS} +0000`);
    expect(commit.endsWith('\nChange v\n\nA body line.\n')).toBe(true);
    expect(fixture.git('reflog', '-1', '--format=%gs')).toBe('commit: Change v\n');
  });

  it('passes git fsck --strict and leaves git status clean for the project folder', async () => {
    const fixture = build();
    put(fixture, {
      'proj/mapping.json': '{"v":3}\n',
      'proj/images/new.png': PNG,
      'proj/people/p.json': '{}\n',
    });
    const s = await open(fixture);
    expect((await run(s)).result.ok).toBe(true);
    await fixture.fromMemory(s.root);
    expect(fixture.git('fsck', '--strict', '--no-dangling')).not.toContain('error');
    expect(fixture.git('status', '--porcelain', '--', 'proj')).toBe('');
    expect(fixture.git('ls-files', '-u')).toBe('');
  });

  it('leaves a modified README.md outside the project modified and unstaged', async () => {
    const fixture = build();
    put(fixture, { 'README.md': 'changed\n', 'proj/mapping.json': '{"v":4}\n' });
    const s = await open(fixture);
    const { staged, result } = await run(s);
    expect(result.ok).toBe(true);
    expect(staged.staged.map((f) => f.path)).toEqual(['proj/mapping.json']);
    await fixture.fromMemory(s.root);
    expect(fixture.git('status', '--porcelain')).toBe(' M README.md\n');
  });

  it('stays out with a file .gitignore ignores, with temporaries and with backups/', async () => {
    const fixture = build();
    put(fixture, {
      'proj/.gitignore': 'images/skip.png\n',
      'proj/images/skip.png': PNG,
      'proj/images/keep.png': PNG,
      'proj/images/a.png.crswap': 'x',
      'proj/proposals/p1/.proposal.json.0123456789ab.tmp': 'x',
      'proj/backups/old.json': '{}\n',
      'proj/.DS_Store': 'x',
      'proj/notes.txt': 'not project content\n',
    });
    const s = await open(fixture);
    const { staged, result } = await run(s);
    expect(result.ok).toBe(true);
    expect(staged.staged.map((f) => f.path)).toEqual([
      'proj/.gitignore',
      'proj/images/keep.png',
    ]);
    await fixture.fromMemory(s.root);
    expect(fixture.git('ls-files', '--', 'proj')).not.toMatch(
      /skip|backups|DS_Store|notes|crswap|tmp/,
    );
    expect(
      fixture.git('status', '--porcelain', '-uall', '--', 'proj').split('\n').sort(),
    ).toEqual(
      [
        '',
        '?? proj/.DS_Store',
        '?? proj/backups/old.json',
        '?? proj/images/a.png.crswap',
        '?? proj/notes.txt',
        '?? proj/proposals/p1/.proposal.json.0123456789ab.tmp',
      ].sort(),
    );
  });

  it('stages a new shared.json and a .gitignore at the project root', async () => {
    const fixture = build();
    put(fixture, { 'proj/shared.json': '{}\n', 'proj/.gitignore': 'backups/\n' });
    const s = await open(fixture);
    const { staged, result } = await run(s);
    expect(result.ok).toBe(true);
    expect(staged.staged.map((f) => f.path)).toEqual([
      'proj/.gitignore',
      'proj/shared.json',
    ]);
    await fixture.fromMemory(s.root);
    expect(fixture.git('status', '--porcelain', '--', 'proj')).toBe('');
  });

  it('leaves out a new .gitignore that .git/info/exclude ignores', async () => {
    const fixture = build();
    put(fixture, {
      '.git/info/exclude': '.gitignore\n',
      'proj/.gitignore': 'backups/\n',
    });
    const s = await open(fixture);
    const staged = await stage(s, false);
    if (!staged.ok) throw new Error('refused');
    expect(staged.value.staged).toEqual([]);
  });

  it('still follows a tracked temporary-named file that changed', async () => {
    const fixture = build();
    fixture.commit('tracked temps', {
      'proj/images/b.png.crswap': 'one\n',
      'proj/specs/.x.json.0123456789ab.tmp': 'one\n',
    });
    put(fixture, {
      'proj/images/b.png.crswap': 'two\n',
      'proj/specs/.x.json.0123456789ab.tmp': 'two\n',
    });
    const s = await open(fixture);
    const staged = await stage(s, false);
    if (!staged.ok) throw new Error('refused');
    expect(staged.value.staged.map((f) => f.path)).toEqual([
      'proj/images/b.png.crswap',
      'proj/specs/.x.json.0123456789ab.tmp',
    ]);
  });

  it('stages the root files of a project at the repository root', async () => {
    const fixture = build();
    put(fixture, {
      '.gitignore': 'backups/\n',
      'shared.json': '{}\n',
      'other.txt': 'x\n',
    });
    const s = await open(fixture);
    const staged = await stage(s, false, []);
    if (!staged.ok) throw new Error('refused');
    expect(staged.value.staged.map((f) => f.path)).toEqual(['.gitignore', 'shared.json']);
  });

  it('commits what was staged in the terminal outside the project (the tree is the whole index)', async () => {
    const fixture = build();
    put(fixture, { 'README.md': 'staged outside\n', 'proj/mapping.json': '{"v":5}\n' });
    fixture.git('add', 'README.md');
    const s = await open(fixture);
    const index = s.state.index;
    if (!index) throw new Error('no index');
    const changes = await diffIndexAgainstTree(
      s.state.repo,
      index,
      (await s.state.repo.readCommit(s.state.head.hash ?? ''))?.tree ?? null,
    );
    expect(changes).toEqual([{ path: 'README.md', change: 'modified' }]);
    expect((await run(s)).result.ok).toBe(true);
    await fixture.fromMemory(s.root);
    expect(fixture.git('show', '--stat', '--format=', 'HEAD')).toMatch(/README.md/);
  });

  it('writes only the missing tree objects and reuses valid TREE folders', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":6}\n' });
    const s = await open(fixture);
    const { result } = await run(s);
    if (!result.ok) throw new Error('refused');
    // root + proj changed; proj/images and proj/comments are untouched.
    expect(result.value.treesWritten).toBe(2);
  });

  it('refuses a branch that moved between the read and the ref write, and the branch stays', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":7}\n' });
    const s = await open(fixture);
    const staged = await stage(s);
    if (!staged.ok) throw new Error('refused');
    // A commit made in the terminal after the app read HEAD.
    fixture.git('commit', '-q', '--allow-empty', '-m', 'terminal');
    const other = fixture.git('rev-parse', 'HEAD').trim();
    await fixture.syncInto(s.root);
    const result = await commitIndex(commitRequest(s, staged.value.index));
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(other);
    await fixture.fromMemory(s.root);
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(other);
  });

  it('refuses with index-changed when the terminal also changed the index', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":7}\n' });
    const s = await open(fixture);
    const staged = await stage(s);
    if (!staged.ok) throw new Error('refused');
    const other = fixture.commit('terminal', { 'other.txt': 'x\n' });
    await fixture.syncInto(s.root);
    const result = await commitIndex(commitRequest(s, staged.value.index));
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(other);
  });

  it('leaves no .lock behind on a refusal', async () => {
    const fixture = build();
    const s = await open(fixture);
    const { result } = await run(s);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'nothing-to-commit' },
    });
    const names: string[] = [];
    for await (const e of s.state.repo.gitDir.values()) names.push(e.name);
    expect(names.filter((n) => n.endsWith('.lock'))).toEqual([]);
  });

  it('refuses a detached HEAD', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '--detach');
    put(fixture, { 'proj/mapping.json': '{"v":8}\n' });
    const s = await open(fixture);
    const { result } = await run(s);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'detached-head' },
    });
  });
});

describe('staging', () => {
  it('refuses a new file above the limit, naming the path', async () => {
    const fixture = build();
    put(fixture, { 'proj/images/big.png': new Uint8Array(40) });
    const s = await open(fixture);
    const staged = await stageProject({
      root: s.root,
      gitDir: s.state.repo.gitDir,
      projectPath: ['proj'],
      index:
        s.state.index ??
        (() => {
          throw new Error('no index');
        })(),
      fileMode: true,
      repo: s.state.repo,
      indexLastModified: null,
      write: false,
      options: { maxFileBytes: 16 },
    });
    expect(staged).toEqual({
      ok: false,
      refusal: {
        kind: 'unsupported-write',
        reason: 'too-large',
        path: 'proj/images/big.png',
      },
    });
  });

  it('refuses a tracked executable (core.filemode on) and a filter attribute', async () => {
    const fixture = build();
    put(fixture, {
      'proj/mapping.json': '{"v":9}\n',
      'proj/.gitattributes': '*.png filter=lfs\n',
      'proj/images/n.png': PNG,
    });
    const s = await open(fixture);
    const staged = await stage(s, false);
    expect(staged).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'filter', path: 'proj/images/n.png' },
    });
  });

  it('a plan (write false) writes no object', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":10}\n' });
    const before = fixture.git('count-objects', '-v');
    const s = await open(fixture);
    const staged = await stage(s, false);
    expect(staged.ok && staged.value.blobsWritten).toBe(0);
    await fixture.fromMemory(s.root);
    expect(fixture.git('count-objects', '-v')).toBe(before);
  });
});

describe('batch index helpers', () => {
  it('setEntries and removeEntries equal repeated setEntry/removeEntry', async () => {
    const fixture = build();
    const s = await open(fixture);
    const index = s.state.index;
    if (!index) throw new Error('no index');
    const make = (path: string) =>
      makeEntry({ path, mode: 0o100644, hash: 'a'.repeat(40), size: 1, lastModified: 5 });
    const added = ['z/a', 'proj/new', 'A', 'proj/images/x'].map(make);
    const next = removeEntries(setEntries(index, added), ['README.md']);
    expect(next.entries.map((e) => e.path)).toEqual([
      'A',
      'proj/comments/c1.json',
      'proj/images/a.png',
      'proj/images/x',
      'proj/mapping.json',
      'proj/new',
      'z/a',
    ]);
    expect(next.cacheTree?.hash).toBeNull();
  });
});
