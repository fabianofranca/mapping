import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  discardMergeWrite,
  finishMergeDiscard,
  mergeMessage,
  parseMergeMessage,
  parseMergeResolved,
  prepareMergeWrite,
  withMergeResolved,
  writeMergeResolved,
  type MergeWritePlan,
  type MergeWriteStep,
} from '../../src/storage/git/mergeWrite';
import { findMergeBase } from '../../src/storage/git/mergeBase';
import { mergeTrees } from '../../src/storage/git/treeMerge';
import { inspectRepoForWrite } from '../../src/storage/git/repoState';
import { readIndexChecksum } from '../../src/storage/git/gitFiles';
import type { GitRepo } from '../../src/storage/git/repo';
import { GitFixture } from '../support/gitFixture';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import type { MemoryDirectory } from './memoryFs';
import { chromeGitPolicy } from '../support/chromeGitPolicy';

// Prepare merge and Discard merge, the git side (stage #4763, GW5, decisions 25, 26, 31 and 33):
// the app's code writes into a MemoryDirectory copy of a repository made with git, the copy goes
// back to a folder, and the real `git` reads what the app wrote.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const MAPPING = 'proj/mapping.json';
const BASE_JSON = '{"v":0}\n';
const OURS_JSON = '{"v":1}\n';
const THEIRS_JSON = '{"v":2}\n';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const BRANCH = { name: 'theirs', remote: null };

type Files = Record<string, string | Uint8Array | null>;

interface Built {
  fixture: GitFixture;
  root: MemoryDirectory;
  repo: GitRepo;
  plan: MergeWritePlan;
  checksum: string | null;
  oursHash: string;
  theirsHash: string;
  baseHash: string;
}

interface Options {
  /** What ours commits on top of the base (the project's `mapping.json` included when it is there). */
  ours?: Files;
  theirs?: Files;
  /** `true`: the plan carries a project and a proposal (the merge has conflicts). */
  proposal?: boolean;
  /** Files staged (not committed) on `main` before the repository is read. */
  staged?: Record<string, string>;
  /** Edit the plan before it is used. */
  adjust?: (plan: MergeWritePlan) => MergeWritePlan;
}

const BASE_FILES: Files = {
  README: 'readme\n',
  [MAPPING]: BASE_JSON,
  'proj/images/a.png': PNG,
  'other/a.txt': 'a\n',
  'other/gone/x.txt': 'x\n',
};

/** `main`: base then ours; `theirs`: base then theirs; the working tree ends on `main`. */
async function build(options: Options = {}): Promise<Built> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  const baseHash = fixture.commit('base', BASE_FILES);
  fixture.git('checkout', '-q', '-b', 'theirs');
  const theirsHash = fixture.commit('theirs', options.theirs ?? {});
  fixture.git('checkout', '-q', 'main');
  const oursHash = fixture.commit('ours', options.ours ?? {});
  for (const [name, text] of Object.entries(options.staged ?? {})) {
    mkdirSync(join(fixture.dir, name, '..'), { recursive: true });
    writeFileSync(join(fixture.dir, name), text);
    fixture.git('add', name);
  }
  const root = await fixture.toMemory();
  const inspected = await inspectRepoForWrite(root, { inflate });
  if (inspected.status !== 'ok') throw new Error(`not ok: ${inspected.status}`);
  const repo = inspected.state.repo;
  const plan = await planOf(repo, baseHash, oursHash, theirsHash, options);
  return {
    fixture,
    root,
    repo,
    plan,
    checksum: await readIndexChecksum(repo.gitDir),
    oursHash,
    theirsHash,
    baseHash,
  };
}

async function planOf(
  repo: GitRepo,
  baseHash: string,
  oursHash: string,
  theirsHash: string,
  options: Options,
): Promise<MergeWritePlan> {
  const base = await findMergeBase(repo, oursHash, theirsHash);
  if (base.kind !== 'base' || base.hash !== baseHash) throw new Error('no base');
  const trees = await Promise.all(
    [baseHash, oursHash, theirsHash].map(async (h) => (await repo.readCommit(h))?.tree),
  );
  const merged = await mergeTrees(
    repo,
    trees[0] as string,
    trees[1] as string,
    trees[2] as string,
  );
  const mappingChanged =
    merged.taken.some((t) => t.path === MAPPING) ||
    merged.conflicts.some((c) => c.path === MAPPING);
  const plan: MergeWritePlan = {
    headHash: oursHash,
    theirsHash,
    baseHash,
    project: mappingChanged ? {} : null,
    proposal: options.proposal ? { id: 'merge-20261203-120000-abcd' } : null,
    taken: merged.taken.filter((t) => t.path !== MAPPING || !options.proposal),
    mappingPath: MAPPING,
  };
  return options.adjust ? options.adjust(plan) : plan;
}

const run = (fixture: GitFixture, ...args: string[]) => fixture.git(...args);

function tryGit(fixture: GitFixture, ...args: string[]) {
  const result = spawnSync('git', args, {
    cwd: fixture.dir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: fixture.dir,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Ana',
      GIT_AUTHOR_EMAIL: 'ana@example.com',
      GIT_COMMITTER_NAME: 'Ana',
      GIT_COMMITTER_EMAIL: 'ana@example.com',
    },
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

async function prepare(b: Built, afterStep?: (step: MergeWriteStep) => void) {
  return prepareMergeWrite({
    root: b.root,
    plan: b.plan,
    branch: BRANCH,
    expectedIndexChecksum: b.checksum,
    inflate,
    ...(afterStep ? { afterStep } : {}),
  });
}

async function discard(b: Built, afterStep?: (step: MergeWriteStep) => void) {
  return discardMergeWrite({
    root: b.root,
    taken: b.plan.taken,
    mappingPath: MAPPING,
    inflate,
    ...(afterStep ? { afterStep } : {}),
  });
}

const gitFile = (fixture: GitFixture, name: string) =>
  readFileSync(join(fixture.dir, '.git', name), 'utf8');

async function expectCleanRepo(b: Built): Promise<void> {
  await b.fixture.fromMemory(b.root);
  b.fixture.git('fsck', '--strict', '--no-dangling');
  expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
  expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursHash);
}

// A merge with a conflict in the project's `mapping.json`, files theirs adds, changes and removes.
const CONFLICT: Options = {
  ours: { [MAPPING]: OURS_JSON, 'ours-only.txt': 'o\n' },
  theirs: {
    [MAPPING]: THEIRS_JSON,
    'other/a.txt': 'a changed\n',
    'proj/images/new.png': PNG,
    'other/gone/x.txt': null,
  },
  proposal: true,
};

// A merge with no conflict: theirs alone changes the project's `mapping.json` and other files.
const CLEAN: Options = {
  ours: { 'ours-only.txt': 'o\n', README: 'readme ours\n' },
  theirs: {
    [MAPPING]: THEIRS_JSON,
    'other/a.txt': 'a changed\n',
    'new/deep/b.txt': 'b\n',
  },
};

describe('MERGE_MSG', () => {
  it('writes git’s first line for a local branch and for a remote-tracking one', () => {
    expect(mergeMessage({ name: 'feature/x', remote: null }, 'main', null)).toBe(
      "Merge branch 'feature/x' into main\n\n# Mapping merge: app\n",
    );
    expect(mergeMessage({ name: 'dev', remote: 'origin' }, 'main', null)).toBe(
      "Merge remote-tracking branch 'origin/dev' into main\n\n# Mapping merge: app\n",
    );
  });

  it('adds the proposal comment line, and parseMergeMessage reads both back', () => {
    const text = mergeMessage({ name: 'a', remote: null }, 'main', 'merge-1-abcd');
    expect(text).toBe(
      "Merge branch 'a' into main\n\n# Mapping merge: app\n# Mapping merge proposal: merge-1-abcd\n",
    );
    expect(parseMergeMessage(text)).toEqual({
      subject: "Merge branch 'a' into main",
      proposalId: 'merge-1-abcd',
      own: true,
    });
  });

  it('marks the app’s own merge even with no proposal, which a terminal merge never has', () => {
    const text = mergeMessage({ name: 'a', remote: null }, 'main', null);
    expect(parseMergeMessage(text)).toEqual({
      subject: "Merge branch 'a' into main",
      proposalId: null,
      own: true,
    });
  });

  it('reads a merge made in the terminal: a subject and no proposal', () => {
    expect(parseMergeMessage("Merge branch 'x'\n\n# Conflicts:\n#\tfile\n")).toEqual({
      subject: "Merge branch 'x'",
      proposalId: null,
      own: false,
    });
    expect(parseMergeMessage('')).toEqual({ subject: '', proposalId: null, own: false });
  });
});

describe('prepareMergeWrite with a conflict in the project', () => {
  it('leaves what git leaves: unmerged mapping.json at stages 1, 2 and 3, MERGE_HEAD, MERGE_MODE', async () => {
    const b = await build(CONFLICT);
    const result = await prepare(b);
    expect(result.ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    b.fixture.git('fsck', '--strict', '--no-dangling');
    const unmerged = b.fixture.git('ls-files', '-u').trim().split('\n');
    expect(unmerged.map((l) => l.split(/\s+/).slice(2).join(' '))).toEqual([
      `1 ${MAPPING}`,
      `2 ${MAPPING}`,
      `3 ${MAPPING}`,
    ]);
    expect(unmerged[0]).toContain(
      b.fixture.git('rev-parse', `${b.baseHash}:${MAPPING}`).trim(),
    );
    expect(unmerged[1]).toContain(
      b.fixture.git('rev-parse', `${b.oursHash}:${MAPPING}`).trim(),
    );
    expect(unmerged[2]).toContain(
      b.fixture.git('rev-parse', `${b.theirsHash}:${MAPPING}`).trim(),
    );
    expect(b.fixture.git('status')).toContain('You have unmerged paths');
    expect(gitFile(b.fixture, 'MERGE_HEAD').trim()).toBe(b.theirsHash);
    expect(gitFile(b.fixture, 'MERGE_MODE')).toBe('no-ff');
    expect(gitFile(b.fixture, 'ORIG_HEAD').trim()).toBe(b.oursHash);
    expect(parseMergeMessage(gitFile(b.fixture, 'MERGE_MSG'))).toEqual({
      subject: "Merge branch 'theirs' into main",
      proposalId: 'merge-20261203-120000-abcd',
      own: true,
    });
    expect(existsSync(join(b.fixture.dir, '.git', 'index.lock'))).toBe(false);
  });

  it('writes theirs’ files and removes theirs’ deletions with the folders left empty, but not mapping.json', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    const at = (p: string) => join(b.fixture.dir, p);
    expect(readFileSync(at('other/a.txt'), 'utf8')).toBe('a changed\n');
    expect(existsSync(at('proj/images/new.png'))).toBe(true);
    expect(existsSync(at('other/gone/x.txt'))).toBe(false);
    expect(existsSync(at('other/gone'))).toBe(false);
    expect(readFileSync(at(MAPPING), 'utf8')).toBe(OURS_JSON);
    // Theirs' paths are staged as git stages them: the diff to HEAD is what the merge brings.
    const staged = b.fixture.git('diff', '--cached', '--name-status').trim().split('\n');
    expect(staged.filter((l) => !l.includes('mapping.json')).sort()).toEqual(
      ['D\tother/gone/x.txt', 'M\tother/a.txt', 'A\tproj/images/new.png'].sort(),
    );
  });

  it('git merge --abort brings HEAD back cleanly', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    // The browser knows no inode or ctime, so git sees the files the app wrote as stat-dirty until
    // it refreshes the index (any `git status`); `merge --abort` itself does not refresh first.
    expect(b.fixture.git('status', '--porcelain=v2')).toContain('proj/mapping.json');
    const aborted = tryGit(b.fixture, 'merge', '--abort');
    expect(aborted.status, aborted.out).toBe(0);
    expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(b.fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursHash);
    expect(readFileSync(join(b.fixture.dir, MAPPING), 'utf8')).toBe(OURS_JSON);
    expect(existsSync(join(b.fixture.dir, 'other/gone/x.txt'))).toBe(true);
    b.fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('the terminal finishes it: resolve mapping.json as the session would, git add, git commit', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    const { fixture } = b;
    const resolved = '{"v":3}\n';
    writeFileSync(join(fixture.dir, MAPPING), resolved);
    fixture.git('add', MAPPING);
    expect(fixture.git('ls-files', '-u')).toBe('');
    const commit = tryGit(fixture, 'commit', '-q', '--no-edit');
    expect(commit.status, commit.out).toBe(0);
    expect(
      fixture.git('rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').slice(1),
    ).toEqual([b.oursHash, b.theirsHash]);
    expect(fixture.git('show', `HEAD:${MAPPING}`)).toBe(resolved);
    expect(fixture.git('show', 'HEAD:other/a.txt')).toBe('a changed\n');
    expect(fixture.git('status', '--porcelain=v2')).toBe('');
    fixture.git('fsck', '--strict', '--no-dangling');
  });
});

describe('prepareMergeWrite with no conflict', () => {
  it('stages theirs’ paths, leaves mapping.json for the session, and git commit --no-edit makes the merge commit', async () => {
    const b = await build(CLEAN);
    const result = await prepare(b);
    expect(result).toMatchObject({ ok: true });
    await b.fixture.fromMemory(b.root);
    const { fixture } = b;
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(readFileSync(join(fixture.dir, 'new/deep/b.txt'), 'utf8')).toBe('b\n');
    expect(parseMergeMessage(gitFile(fixture, 'MERGE_MSG')).proposalId).toBeNull();
    // The session writes the merged project and stages it (decision 25, step 4).
    writeFileSync(join(fixture.dir, MAPPING), THEIRS_JSON);
    fixture.git('add', MAPPING);
    const commit = tryGit(fixture, 'commit', '-q', '--no-edit');
    expect(commit.status, commit.out).toBe(0);
    expect(fixture.git('log', '-1', '--format=%s')).toBe(
      "Merge branch 'theirs' into main\n",
    );
    expect(
      fixture.git('rev-list', '--parents', '-n1', 'HEAD').trim().split(' ').slice(1),
    ).toEqual([b.oursHash, b.theirsHash]);
    expect(fixture.git('show', `HEAD:${MAPPING}`)).toBe(THEIRS_JSON);
    expect(fixture.git('show', 'HEAD:README')).toBe('readme ours\n');
    expect(fixture.git('status', '--porcelain=v2')).toBe('');
    expect(existsSync(join(fixture.dir, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('git merge --abort right after the app wrote the merge can say the entries are not up to date; git status first fixes it', async () => {
    const b = await build(CLEAN);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    // The browser cannot write ctime/inode into the index stat, so git sees the entries as changed.
    const direct = tryGit(b.fixture, 'merge', '--abort');
    expect(direct.status, direct.out).not.toBe(0);
    expect(direct.out).toMatch(/not uptodate|Could not reset index/);
    const refreshed = tryGit(b.fixture, 'status', '--short');
    expect(refreshed.status, refreshed.out).toBe(0);
    const aborted = tryGit(b.fixture, 'merge', '--abort');
    expect(aborted.status, aborted.out).toBe(0);
  });

  it('git merge --abort works before the session has written anything', async () => {
    const b = await build(CLEAN);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    b.fixture.git('status', '--short');
    const aborted = tryGit(b.fixture, 'merge', '--abort');
    expect(aborted.status, aborted.out).toBe(0);
    expect(b.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(existsSync(join(b.fixture.dir, 'new'))).toBe(false);
  });

  it('a merge that changes nothing in the project writes no mapping.json stage', async () => {
    const b = await build({
      ours: { 'ours-only.txt': 'o\n' },
      theirs: { 'other/a.txt': 'a changed\n' },
    });
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    expect(b.fixture.git('ls-files', '-u')).toBe('');
    expect(b.fixture.git('status')).not.toContain('unmerged');
    const commit = tryGit(b.fixture, 'commit', '-q', '--no-edit');
    expect(commit.status, commit.out).toBe(0);
    expect(b.fixture.git('show', 'HEAD:other/a.txt')).toBe('a changed\n');
  });
});

const PREPARE_STEPS: MergeWriteStep[] = [
  'worktree',
  'orig-head',
  'merge-msg',
  'merge-mode',
  'index',
  'merge-head',
];

describe('an interrupted Prepare', () => {
  it.each(PREPARE_STEPS)(
    'after %s leaves a state git status reads and git undoes',
    async (stop) => {
      const b = await build(CONFLICT);
      const result = prepare(b, (step) => {
        if (step === stop) throw new Error('interrupted');
      });
      await expect(result).rejects.toThrow('interrupted');
      await b.fixture.fromMemory(b.root);
      const { fixture } = b;
      expect(existsSync(join(fixture.dir, '.git', 'index.lock'))).toBe(false);
      const status = tryGit(fixture, 'status');
      expect(status.status, status.out).toBe(0);
      if (existsSync(join(fixture.dir, '.git', 'MERGE_HEAD'))) {
        const aborted = tryGit(fixture, 'merge', '--abort');
        expect(aborted.status, aborted.out).toBe(0);
      } else {
        // No merge yet: plain changes, which `reset --hard` takes back.
        const reset = tryGit(fixture, 'reset', '--hard', '-q');
        expect(reset.status, reset.out).toBe(0);
        // The files theirs added stay as untracked ones until they are cleaned.
        expect(tryGit(fixture, 'clean', '-fdq').status).toBe(0);
      }
      expect(fixture.git('status', '--porcelain=v2')).toBe('');
      expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(b.oursHash);
      expect(existsSync(join(fixture.dir, 'other/gone/x.txt'))).toBe(true);
      fixture.git('fsck', '--strict', '--no-dangling');
    },
  );

  it('an interruption after the index but before MERGE_HEAD is a staged change, not a merge', async () => {
    const b = await build(CLEAN);
    await expect(
      prepare(b, (step) => {
        if (step === 'index') throw new Error('interrupted');
      }),
    ).rejects.toThrow('interrupted');
    await b.fixture.fromMemory(b.root);
    expect(existsSync(join(b.fixture.dir, '.git', 'MERGE_HEAD'))).toBe(false);
    expect(b.fixture.git('status', '--short')).toContain('new/deep/b.txt');
  });
});

/**
 * A folder handle whose `getFileHandle` fails like a Chrome `SecurityError` for the names `fails`
 * picks (GWF, F1: "Could not prepare the merge" with `getFileHandle` raising a `SecurityError`).
 */
function failing(
  dir: DirectoryHandleLike,
  fails: (name: string, create: boolean) => boolean,
): DirectoryHandleLike {
  return new Proxy(dir, {
    get(target, prop) {
      if (prop === 'getFileHandle') {
        return (name: string, options?: { create?: boolean }) => {
          if (fails(name, options?.create === true)) {
            return Promise.reject(
              new DOMException(
                'An attempt was made to break through the security policy of the user agent.',
                'SecurityError',
              ),
            );
          }
          return target.getFileHandle(name, options);
        };
      }
      if (prop === 'getDirectoryHandle') {
        return async (name: string, options?: { create?: boolean }) =>
          failing(await target.getDirectoryHandle(name, options), fails);
      }
      const value = Reflect.get(target, prop, target) as unknown;
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(target)
        : value;
    },
  });
}

const MERGE_FILES = ['ORIG_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'MERGE_HEAD'];

describe('a Prepare that fails on a write (GWF, F1)', () => {
  it.each(MERGE_FILES)(
    'a SecurityError writing %s leaves the working tree, the index and .git as they were',
    async (name) => {
      const b = await build(CLEAN);
      const staged = (): string => b.fixture.git('ls-files', '-s');
      await b.fixture.fromMemory(b.root);
      const indexBefore = staged();
      const result = prepareMergeWrite({
        root: failing(b.root, (file, create) => create && file === name),
        plan: b.plan,
        branch: BRANCH,
        expectedIndexChecksum: b.checksum,
        inflate,
      });
      await expect(result).rejects.toMatchObject({ name: 'SecurityError' });
      await expectCleanRepo(b);
      expect(staged()).toBe(indexBefore);
      for (const file of [...MERGE_FILES, 'index.lock']) {
        expect(existsSync(join(b.fixture.dir, '.git', file))).toBe(false);
      }
      expect(existsSync(join(b.fixture.dir, 'new/deep/b.txt'))).toBe(false);
      expect(readFileSync(join(b.fixture.dir, 'other/a.txt'), 'utf8')).toBe('a\n');
      // The refusal-free retry works: nothing the failed attempt left is in its way.
      expect((await prepare(b)).ok).toBe(true);
    },
  );

  it('a failure in a merge with a conflict also leaves the index as it was', async () => {
    const b = await build(CONFLICT);
    await b.fixture.fromMemory(b.root);
    const indexBefore = b.fixture.git('ls-files', '-s');
    const result = prepareMergeWrite({
      root: failing(b.root, (file, create) => create && file === 'MERGE_HEAD'),
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: b.checksum,
      inflate,
    });
    await expect(result).rejects.toMatchObject({ name: 'SecurityError' });
    await expectCleanRepo(b);
    expect(b.fixture.git('ls-files', '-s')).toBe(indexBefore);
    expect(b.fixture.git('ls-files', '-u')).toBe('');
    expect(existsSync(join(b.fixture.dir, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('puts back an ORIG_HEAD and a MERGE_MSG that were there before', async () => {
    const b = await build(CLEAN);
    b.root.put('.git/ORIG_HEAD', `${b.baseHash}\n`);
    b.root.put('.git/MERGE_MSG', 'old message\n');
    const result = prepareMergeWrite({
      root: failing(b.root, (file, create) => create && file === 'MERGE_MODE'),
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: b.checksum,
      inflate,
    });
    await expect(result).rejects.toMatchObject({ name: 'SecurityError' });
    await b.fixture.fromMemory(b.root);
    expect(gitFile(b.fixture, 'ORIG_HEAD')).toBe(`${b.baseHash}\n`);
    expect(gitFile(b.fixture, 'MERGE_MSG')).toBe('old message\n');
    expect(existsSync(join(b.fixture.dir, '.git', 'MERGE_MODE'))).toBe(false);
  });
});

describe('prepareMergeWrite refusals', () => {
  it('refuses ref-moved when HEAD is no longer where the plan read it, and writes nothing', async () => {
    const b = await build(CLEAN);
    const stale = { ...b.plan, headHash: b.theirsHash };
    const result = await prepareMergeWrite({
      root: b.root,
      plan: stale,
      branch: BRANCH,
      expectedIndexChecksum: b.checksum,
      inflate,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
    await expectCleanRepo(b);
    expect(existsSync(join(b.fixture.dir, '.git', 'MERGE_HEAD'))).toBe(false);
  });

  it('refuses index-changed when the index is not the one the plan read', async () => {
    const b = await build(CLEAN);
    const result = await prepareMergeWrite({
      root: b.root,
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: 'f'.repeat(40),
      inflate,
    });
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
    await expectCleanRepo(b);
  });

  it('refuses index-changed when a file the merge replaces was edited since the plan', async () => {
    const b = await build(CLEAN);
    b.root.put('other/a.txt', 'edited meanwhile\n');
    const result = await prepare(b);
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
    expect(await b.root.read('other/a.txt')).toBe('edited meanwhile\n');
    expect(await b.root.read('.git/MERGE_HEAD')).toBeNull();
  });

  it('refuses index-changed when an untracked file sits where theirs adds one', async () => {
    const b = await build(CLEAN);
    b.root.put('new/deep/b.txt', 'mine\n');
    const result = await prepare(b);
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
    expect(await b.root.read('new/deep/b.txt')).toBe('mine\n');
  });

  it('refuses index-lock when index.lock exists, and does not delete it', async () => {
    const b = await build(CLEAN);
    b.root.put('.git/index.lock', 'x');
    const result = await prepare(b);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'index-lock' },
    });
    expect(await b.root.read('.git/index.lock')).toBe('x');
  });

  it.each(['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'ORIG_HEAD'])(
    'refuses locked, before writing anything, when %s.lock exists',
    async (name) => {
      const b = await build(CLEAN);
      b.root.put(`.git/${name}.lock`, 'x');
      const result = await prepare(b);
      expect(result).toEqual({
        ok: false,
        refusal: { kind: 'locked', file: `${name}.lock` },
      });
      expect(await b.root.read('other/a.txt')).toBe('a\n');
      expect(await b.root.read('.git/MERGE_HEAD')).toBeNull();
    },
  );

  it('refuses merge-in-progress when MERGE_HEAD is already there', async () => {
    const b = await build(CLEAN);
    expect((await prepare(b)).ok).toBe(true);
    const again = await prepareMergeWrite({
      root: b.root,
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: await readIndexChecksum(b.repo.gitDir),
      inflate,
    });
    expect(again).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'merge-in-progress' },
    });
  });

  it('refuses a path that would leave the repository, or enter .git', async () => {
    const b = await build(CLEAN);
    const evil = (path: string): MergeWritePlan => ({
      ...b.plan,
      taken: [
        { path, change: 'add', hash: b.plan.taken[0]?.hash ?? null, mode: '100644' },
      ],
    });
    for (const path of [
      '../x',
      'a/../b',
      '.git/hooks/post-merge',
      'a//b',
      '.GIT/config',
    ]) {
      const result = await prepareMergeWrite({
        root: b.root,
        plan: evil(path),
        branch: BRANCH,
        expectedIndexChecksum: b.checksum,
        inflate,
      });
      expect(result).toEqual({
        ok: false,
        refusal: { kind: 'unsupported-write', reason: 'unsafe-path', path },
      });
    }
  });

  it('refuses an executable file, a symbolic link and a submodule theirs brings', async () => {
    const b = await build(CLEAN);
    for (const [mode, reason] of [
      ['100755', 'executable'],
      ['120000', 'symlink'],
      ['160000', 'submodule'],
    ] as const) {
      const taken = [
        { path: 'new/run.sh', change: 'add' as const, hash: 'a'.repeat(40), mode },
      ];
      const result = await prepareMergeWrite({
        root: b.root,
        plan: { ...b.plan, taken },
        branch: BRANCH,
        expectedIndexChecksum: b.checksum,
        inflate,
      });
      expect(result).toEqual({
        ok: false,
        refusal: { kind: 'unsupported-write', reason, path: 'new/run.sh' },
      });
    }
  });

  it('refuses a file with a filter attribute (Git LFS)', async () => {
    const b = await build(CLEAN);
    b.root.put('.gitattributes', 'new/** filter=lfs diff=lfs merge=lfs -text\n');
    const result = await prepare(b);
    expect(result).toMatchObject({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'filter' },
    });
  });

  it('refuses a detached HEAD', async () => {
    const b = await build(CLEAN);
    b.root.put('.git/HEAD', `${b.oursHash}\n`);
    const result = await prepare(b);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'detached-head' },
    });
  });
});

describe('discardMergeWrite', () => {
  it('after a conflicting Prepare, brings the working tree and the index back to HEAD', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    expect(await discard(b)).toEqual({ ok: true, value: undefined });
    await expectCleanRepo(b);
    const { fixture } = b;
    expect(fixture.git('ls-files', '-u')).toBe('');
    for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE']) {
      expect(existsSync(join(fixture.dir, '.git', name))).toBe(false);
    }
    expect(gitFile(fixture, 'ORIG_HEAD').trim()).toBe(b.oursHash);
    expect(readFileSync(join(fixture.dir, 'other/a.txt'), 'utf8')).toBe('a\n');
    expect(existsSync(join(fixture.dir, 'proj/images/new.png'))).toBe(false);
    expect(existsSync(join(fixture.dir, 'other/gone/x.txt'))).toBe(true);
    expect(fixture.git('status')).not.toContain('merge');
    expect(await readIndexChecksum(b.repo.gitDir)).not.toBeNull();
  });

  it('discards an edit made to a file the merge brought: HEAD’s content is back', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    b.root.put('other/a.txt', 'edited after the merge started\n');
    expect((await discard(b)).ok).toBe(true);
    await expectCleanRepo(b);
  });

  it('with no conflict, writes mapping.json from HEAD’s blob byte for byte (decision 18)', async () => {
    const b = await build(CLEAN);
    expect((await prepare(b)).ok).toBe(true);
    // The session adopted theirs' project, and its revision counts the write: Discard puts HEAD's back.
    b.root.put(MAPPING, THEIRS_JSON);
    expect((await discard(b)).ok).toBe(true);
    expect(await b.root.read(MAPPING)).toBe(BASE_JSON);
    await expectCleanRepo(b);
    expect(b.fixture.git('ls-files', '-s', MAPPING).trim().split(/\s+/)[2]).toBe('0');
    expect(b.fixture.git('status', '--porcelain')).toBe('');
    expect(b.fixture.git('diff', 'HEAD', '--', MAPPING)).toBe('');
    expect(existsSync(join(b.fixture.dir, 'new'))).toBe(false);
  });

  it('after a conflict, mapping.json is HEAD’s blob too, and status and diff are empty', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    b.root.put(MAPPING, '{"v":9,"edited":"by the session"}\n');
    expect((await discard(b)).ok).toBe(true);
    expect(await b.root.read(MAPPING)).toBe(OURS_JSON);
    await expectCleanRepo(b);
    expect(b.fixture.git('status', '--porcelain')).toBe('');
    expect(b.fixture.git('diff', 'HEAD', '--', MAPPING)).toBe('');
  });

  it('leaves an unrelated file staged before Prepare, in the index and the working tree', async () => {
    const b = await build({
      ...CONFLICT,
      staged: { 'notes/other.txt': 'staged work\n' },
    });
    const staged = b.fixture.git('ls-files', '-s', 'notes/other.txt');
    expect((await prepare(b)).ok).toBe(true);
    expect(await discard(b)).toEqual({ ok: true, value: undefined });
    await b.fixture.fromMemory(b.root);
    expect(readFileSync(join(b.fixture.dir, 'notes/other.txt'), 'utf8')).toBe(
      'staged work\n',
    );
    expect(b.fixture.git('ls-files', '-s', 'notes/other.txt')).toBe(staged);
    expect(b.fixture.git('status', '--porcelain=v2')).toContain('notes/other.txt');
  });

  it('does not undo a path staged in the terminal during the merge, outside what it touched', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    writeFileSync(join(b.fixture.dir, 'README'), 'staged during merge\n');
    b.fixture.git('add', 'README');
    const copy = await b.fixture.toMemory();
    const result = await discardMergeWrite({
      root: copy,
      taken: b.plan.taken,
      mappingPath: MAPPING,
      inflate,
    });
    expect(result.ok).toBe(true);
    await b.fixture.fromMemory(copy);
    expect(b.fixture.git('status', '--porcelain=v2')).toContain('README');
  });

  it('refuses no-merge when there is no merge in progress', async () => {
    const b = await build(CLEAN);
    expect(await discard(b)).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'no-merge' },
    });
  });

  it('refuses locked when MERGE_HEAD.lock exists, before changing the tree', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    b.root.put('.git/MERGE_HEAD.lock', 'x');
    expect(await discard(b)).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'MERGE_HEAD.lock' },
    });
    expect(await b.root.read('other/a.txt')).toBe('a changed\n');
  });

  it.each(['index', 'worktree', 'merge-mode', 'merge-msg', 'merge-head'] as const)(
    'interrupted after %s: git reads the state, and Discard run again finishes it',
    async (stop) => {
      const b = await build(CONFLICT);
      expect((await prepare(b)).ok).toBe(true);
      await expect(
        discard(b, (step) => {
          if (step === stop) throw new Error('interrupted');
        }),
      ).rejects.toThrow('interrupted');
      await b.fixture.fromMemory(b.root);
      const status = tryGit(b.fixture, 'status');
      expect(status.status, status.out).toBe(0);
      b.fixture.git('fsck', '--strict', '--no-dangling');
      expect(existsSync(join(b.fixture.dir, '.git', 'index.lock'))).toBe(false);
      const again = await discard(b);
      if (stop === 'merge-head') {
        expect(again).toMatchObject({ ok: false, refusal: { reason: 'no-merge' } });
      } else {
        expect(again).toEqual({ ok: true, value: undefined });
      }
      await expectCleanRepo(b);
    },
  );
});

describe('a Prepare that went through the terminal afterwards', () => {
  it('git merge --abort after Discard says there is no merge, and nothing is lost', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    expect((await discard(b)).ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    const aborted = tryGit(b.fixture, 'merge', '--abort');
    expect(aborted.status).not.toBe(0);
    expect(run(b.fixture, 'status', '--porcelain=v2')).toBe('');
  });
});

describe("Chrome's policy on new files with an extension directly in .git (GWF3, H1)", () => {
  const LOCKS = [
    'MERGE_HEAD.lock',
    'MERGE_MSG.lock',
    'MERGE_MODE.lock',
    'ORIG_HEAD.lock',
  ];

  it.each([
    ['with a conflict', CONFLICT],
    ['with no conflict', CLEAN],
  ] as const)('Prepare %s works and git reads the result', async (_label, options) => {
    const b = await build(options);
    const creates: string[] = [];
    const result = await prepareMergeWrite({
      root: chromeGitPolicy(b.root, creates),
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: b.checksum,
      inflate,
    });
    expect(result.ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    b.fixture.git('fsck', '--strict', '--no-dangling');
    expect(gitFile(b.fixture, 'MERGE_HEAD')).toBe(`${b.theirsHash}\n`);
    expect(gitFile(b.fixture, 'ORIG_HEAD')).toBe(`${b.oursHash}\n`);
    expect(gitFile(b.fixture, 'MERGE_MODE')).toBe('no-ff');
    expect(gitFile(b.fixture, 'MERGE_MSG')).toContain("Merge branch 'theirs'");
    expect(b.fixture.git('status', '--porcelain')).not.toBe('');
    for (const lock of LOCKS) {
      expect(existsSync(join(b.fixture.dir, '.git', lock))).toBe(false);
      expect(creates).not.toContain(lock);
    }
    expect(existsSync(join(b.fixture.dir, '.git', 'index.lock'))).toBe(false);
  });

  it('Discard and finishMergeDiscard work on the restricted handle', async () => {
    const b = await build(CONFLICT);
    const root = chromeGitPolicy(b.root);
    const args = { root, taken: b.plan.taken, mappingPath: MAPPING, inflate };
    expect((await prepare(b)).ok).toBe(true);
    expect(await discardMergeWrite(args)).toEqual({ ok: true, value: undefined });
    await expectCleanRepo(b);
    const again = await prepareMergeWrite({
      root,
      plan: b.plan,
      branch: BRANCH,
      expectedIndexChecksum: await readIndexChecksum(
        (await b.root.getDirectoryHandle('.git')) as never,
      ),
      inflate,
    });
    expect(again.ok).toBe(true);
    const finished = await finishMergeDiscard({ root, inflate });
    expect(finished.ok).toBe(true);
    await b.fixture.fromMemory(b.root);
    for (const file of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE']) {
      expect(existsSync(join(b.fixture.dir, '.git', file))).toBe(false);
    }
  });
});

describe('the # Mapping merge resolved: line (stage #5229, D32)', () => {
  const counts = { total: 3, theirs: 1, ours: 1, edited: 1 };

  it('writes and parses the line, and a retry replaces it', () => {
    const text = mergeMessage({ name: 'a', remote: null }, 'main', 'merge-1-abcd');
    const once = withMergeResolved(text, counts);
    expect(once).toBe(
      `${text}# Mapping merge resolved: 3 (1 theirs, 1 ours, 1 edited)\n`,
    );
    expect(parseMergeResolved(once)).toEqual(counts);
    const twice = withMergeResolved(once, { total: 2, theirs: 2, ours: 0, edited: 0 });
    expect(twice.match(/Mapping merge resolved/g)).toHaveLength(1);
    expect(parseMergeResolved(twice)).toEqual({
      total: 2,
      theirs: 2,
      ours: 0,
      edited: 0,
    });
    expect(parseMergeResolved(text)).toBeNull();
    expect(parseMergeMessage(once).proposalId).toBe('merge-1-abcd');
  });

  it('writeMergeResolved puts the line in MERGE_MSG of a merge in progress', async () => {
    const b = await build(CONFLICT);
    expect((await prepare(b)).ok).toBe(true);
    const root = chromeGitPolicy(b.root);
    expect(await writeMergeResolved({ root, resolved: counts, inflate })).toEqual({
      ok: true,
      value: undefined,
    });
    await b.fixture.fromMemory(b.root);
    const text = gitFile(b.fixture, 'MERGE_MSG');
    expect(parseMergeResolved(text)).toEqual(counts);
    expect(text).toContain("Merge branch 'theirs'");
    expect(existsSync(join(b.fixture.dir, '.git', 'MERGE_MSG.lock'))).toBe(false);
  });

  it('refuses no-merge when none is in progress', async () => {
    const b = await build(CONFLICT);
    const result = await writeMergeResolved({
      root: chromeGitPolicy(b.root),
      resolved: counts,
      inflate,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'no-merge' },
    });
  });
});
