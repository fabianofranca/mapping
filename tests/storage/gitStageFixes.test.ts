import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { commitIndex } from '../../src/storage/git/commit';
import { readIndexModified } from '../../src/storage/git/gitFiles';
import { inspectRepoForWrite } from '../../src/storage/git/repoState';
import { stageProject } from '../../src/storage/git/stage';
import { GitFixture } from '../support/gitFixture';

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
const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };
const NOW = { seconds: SECONDS, offsetMinutes: 0 };

type Files = Record<string, string | Uint8Array | null>;

function put(dir: string, files: Files): void {
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    if (content === null) {
      rmSync(full, { force: true });
      continue;
    }
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function build(files: Files = {}): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', {
    'README.md': 'readme\n',
    'proj/mapping.json': '{"v":1}\n',
    ...files,
  });
  return fixture;
}

function gitEnv(dir: string, extra: Record<string, string> = {}) {
  return {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 'Bia Lima',
    GIT_AUTHOR_EMAIL: 'bia@example.com',
    GIT_COMMITTER_NAME: 'Bia Lima',
    GIT_COMMITTER_EMAIL: 'bia@example.com',
    ...extra,
  };
}

const gitIn = (dir: string, args: string[], extra: Record<string, string> = {}): string =>
  execFileSync('git', args, { cwd: dir, encoding: 'utf8', env: gitEnv(dir, extra) });

function copyOf(fixture: GitFixture): string {
  const copy = mkdtempSync(join(tmpdir(), 'mapping-git-copy-'));
  temps.push(copy);
  cpSync(fixture.dir, copy, { recursive: true });
  return copy;
}

/** The app's commit (stage, then commit) on the fixture; the fixture then holds what it wrote. */
async function appCommit(fixture: GitFixture) {
  const root = await fixture.toMemory();
  const inspected = await inspectRepoForWrite(root, { inflate });
  if (inspected.status !== 'ok') throw new Error(`not ok: ${inspected.status}`);
  const { state } = inspected;
  if (!state.index) throw new Error('no index');
  const staged = await stageProject({
    root,
    gitDir: state.repo.gitDir,
    projectPath: ['proj'],
    index: state.index,
    fileMode: state.config.fileMode,
    eol: state.config,
    repo: state.repo,
    indexLastModified: await readIndexModified(state.repo.gitDir),
    write: true,
  });
  if (!staged.ok) return { staged, committed: null };
  const committed = await commitIndex({
    state,
    index: staged.value.index,
    message: 'Update\n',
    author: AUTHOR,
    refOptions: {
      identity: AUTHOR,
      logAllRefUpdates: null,
      now: () => NOW,
    },
    options: { now: () => NOW },
  });
  await fixture.fromMemory(root);
  return { staged, committed };
}

const STAGED = ['ls-files', '-s', '--', 'proj'];

describe('P1: intent-to-add entries', () => {
  it('stay intent-to-add and out of the commit tree when they are outside the project', async () => {
    const fixture = build();
    put(fixture.dir, { 'other.txt': 'outside\n', 'proj/mapping.json': '{"v":2}\n' });
    fixture.git('add', '-N', 'other.txt');
    const { committed } = await appCommit(fixture);
    expect(committed?.ok).toBe(true);
    expect(fixture.git('fsck', '--strict', '--no-dangling')).not.toContain('error');
    expect(fixture.git('ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(
      'other.txt',
    );
    expect(fixture.git('status', '--porcelain')).toBe(' A other.txt\n');
    expect(fixture.git('ls-files', '-s', 'other.txt')).toContain(
      'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
    );
  });

  it('inside the project are staged with the file content, as git add does', async () => {
    const fixture = build();
    put(fixture.dir, { 'proj/images/new.txt': 'inside\n' });
    fixture.git('add', '-N', 'proj/images/new.txt');
    const copy = copyOf(fixture);
    const { committed } = await appCommit(fixture);
    expect(committed?.ok).toBe(true);
    gitIn(copy, ['add', 'proj']);
    expect(fixture.git(...STAGED)).toBe(gitIn(copy, STAGED));
    expect(fixture.git('ls-tree', '-r', '--name-only', 'HEAD')).toContain(
      'proj/images/new.txt',
    );
    expect(fixture.git('fsck', '--strict', '--no-dangling')).not.toContain('error');
  });
});

describe('P1: an empty intent-to-add file inside the project', () => {
  it('is staged as a real entry, as git add does', async () => {
    const fixture = build();
    put(fixture.dir, { 'proj/images/empty.txt': '' });
    fixture.git('add', '-N', 'proj/images/empty.txt');
    const copy = copyOf(fixture);
    const { staged, committed } = await appCommit(fixture);
    expect(committed?.ok).toBe(true);
    expect(staged.ok && staged.value.staged.map((f) => f.path)).toContain(
      'proj/images/empty.txt',
    );
    gitIn(copy, ['add', 'proj']);
    expect(fixture.git(...STAGED)).toBe(gitIn(copy, STAGED));
    expect(fixture.git('status', '--porcelain', '--', 'proj')).toBe('');
  });
});

/** The app's staging of the project against `git add proj` on a copy: same index entries. */
async function sameAsGitAdd(fixture: GitFixture): Promise<void> {
  const copy = copyOf(fixture);
  gitIn(copy, ['add', 'proj']);
  const { staged, committed } = await appCommit(fixture);
  if (!staged.ok) throw new Error(JSON.stringify(staged.refusal));
  expect(committed?.ok === true || committed?.refusal.kind).toBeTruthy();
  expect(fixture.git(...STAGED)).toBe(gitIn(copy, STAGED));
  expect(fixture.git('fsck', '--strict', '--no-dangling')).not.toContain('error');
}

describe('P2: line endings when staging', () => {
  const CRLF = 'one\r\ntwo\r\n';

  it('core.autocrlf=true: a new CRLF text file is staged as LF', async () => {
    const fixture = build();
    fixture.git('config', 'core.autocrlf', 'true');
    put(fixture.dir, { 'proj/comments/c.json': CRLF });
    await sameAsGitAdd(fixture);
  });

  it('a text file that ends with the DOS EOF byte (0x1a) is still text, as in git', async () => {
    const fixture = build();
    fixture.git('config', 'core.autocrlf', 'true');
    put(fixture.dir, { 'proj/comments/c.json': 'a\r\nb\r\n\x1a' });
    await sameAsGitAdd(fixture);
  });

  it('core.autocrlf=input: a new CRLF text file is staged as LF', async () => {
    const fixture = build();
    fixture.git('config', 'core.autocrlf', 'input');
    put(fixture.dir, { 'proj/comments/c.json': CRLF });
    await sameAsGitAdd(fixture);
  });

  it('* text=auto: a new CRLF file is LF, a binary with a NUL and a lone CR are not touched', async () => {
    const fixture = build({ '.gitattributes': '* text=auto\n' });
    put(fixture.dir, {
      'proj/comments/c.json': CRLF,
      'proj/images/bin.png': new Uint8Array([1, 0, 13, 10, 2]),
      'proj/images/lone.txt': 'a\rb\r\n',
    });
    await sameAsGitAdd(fixture);
  });

  it('*.json text eol=crlf: a CRLF file is LF in the blob, and is not "modified" when unchanged', async () => {
    const fixture = build({ '.gitattributes': '*.json text eol=crlf\n' });
    put(fixture.dir, {
      'proj/comments/c.json': CRLF,
      'proj/mapping.json': '{"v":1}\r\n',
    });
    await sameAsGitAdd(fixture);
    const { staged } = await appCommit(fixture);
    // Nothing is left to stage after the commit.
    expect(staged.ok && staged.value.staged).toEqual([]);
    expect(fixture.git('status', '--porcelain', '--', 'proj')).toBe('');
  });

  it('-text keeps the CRLF bytes even with core.autocrlf=true', async () => {
    const fixture = build({ '.gitattributes': '*.json -text\n' });
    fixture.git('config', 'core.autocrlf', 'true');
    put(fixture.dir, { 'proj/comments/c.json': CRLF });
    await sameAsGitAdd(fixture);
  });

  it('a tracked file that has CRLF in the index is not converted under text=auto', async () => {
    const fixture = build({ 'proj/comments/c.json': CRLF });
    put(fixture.dir, { '.gitattributes': '* text=auto\n' });
    put(fixture.dir, { 'proj/comments/c.json': 'one\r\ntwo\r\nthree\r\n' });
    await sameAsGitAdd(fixture);
  });

  it('refuses what it cannot honor exactly: core.safecrlf=true on a file it would convert', async () => {
    const fixture = build();
    fixture.git('config', 'core.autocrlf', 'true');
    fixture.git('config', 'core.safecrlf', 'true');
    put(fixture.dir, { 'proj/comments/c.json': CRLF });
    const { staged } = await appCommit(fixture);
    expect(staged.ok).toBe(false);
    if (!staged.ok) {
      expect(staged.refusal).toMatchObject({
        kind: 'unsupported-write',
        reason: 'line-endings',
        path: 'proj/comments/c.json',
      });
    }
  });

  it('refuses the ident attribute, which rewrites $Id$ when staging', async () => {
    const fixture = build({ '.gitattributes': '*.json ident\n' });
    put(fixture.dir, { 'proj/comments/c.json': '$Id: x $\n' });
    const { staged } = await appCommit(fixture);
    expect(staged.ok).toBe(false);
  });
});

describe('P3: junk only a global ignore file excludes', () => {
  async function withGlobalExcludes(files: Files, tracked: Files = {}) {
    const fixture = build(tracked);
    put(fixture.dir, files);
    const copy = copyOf(fixture);
    const excludes = join(copy, '..', `${copy.split('/').pop()}-excludes`);
    writeFileSync(excludes, '.DS_Store\nThumbs.db\n');
    temps.push(excludes);
    const config = join(copy, '..', `${copy.split('/').pop()}-gitconfig`);
    writeFileSync(config, `[core]\n\texcludesFile = ${excludes}\n`);
    temps.push(config);
    gitIn(copy, ['add', 'proj'], { GIT_CONFIG_GLOBAL: config });
    return { fixture, copy };
  }

  it('is not staged: the tree equals `git add` with core.excludesFile', async () => {
    const { fixture, copy } = await withGlobalExcludes({
      'proj/images/.DS_Store': 'junk',
      'proj/images/Thumbs.db': 'junk',
      'proj/images/._pic.png': 'junk',
      'proj/images/real.txt': 'keep\n',
      'proj/comments/.DS_Store': 'junk',
    });
    expect(gitIn(copy, STAGED)).not.toContain('.DS_Store');
    const { staged } = await appCommit(fixture);
    if (!staged.ok) throw new Error('refused');
    // `git add` stages the AppleDouble file (no global rule names it); the app skips it too.
    const withoutApple = (text: string) => text.replace(/.*\._pic\.png\n/, '');
    expect(withoutApple(fixture.git(...STAGED))).toBe(withoutApple(gitIn(copy, STAGED)));
    expect(fixture.git('ls-files')).not.toContain('._pic.png');
    expect(fixture.git('ls-files')).not.toContain('.DS_Store');
    expect(fixture.git('ls-files')).not.toContain('Thumbs.db');
    expect(fixture.git('ls-files')).toContain('proj/images/real.txt');
  });

  it('a tracked .DS_Store is kept and follows its changes', async () => {
    const fixture = build({ 'proj/images/.DS_Store': 'v1' });
    put(fixture.dir, { 'proj/images/.DS_Store': 'v2 changed' });
    const { staged } = await appCommit(fixture);
    expect(staged.ok && staged.value.staged.map((f) => f.path)).toEqual([
      'proj/images/.DS_Store',
    ]);
    expect(fixture.git('show', 'HEAD:proj/images/.DS_Store')).toBe('v2 changed');
  });
});
