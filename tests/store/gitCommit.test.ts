import { spawnSync } from 'node:child_process';
import { webcrypto } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Proposal } from '../../src/model';
import {
  commitSafely,
  concludeMerge,
  planCommit,
  runCommit,
  type CommitEnv,
  type CommitPlanResult,
} from '../../src/store/gitCommit';
import { GIT_AUTHOR_KEY } from '../../src/store/gitIdentity';
import { clearIdentity, setIdentity } from '../../src/store/identity';
import { writeSetting } from '../../src/utils/safeStorage';
import { GitFixture } from '../support/gitFixture';

// The commit flow (stage #4763, GW3, decisions 15 to 17) against a real repository: the plan the
// dialog shows, the author prefill and the outcomes of the commit, with the refusals of decision 16.

beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  localStorage.clear();
  clearIdentity();
});

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

const AUTHOR = { name: 'Bia Lima', email: 'bia@example.com' };

function build(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', {
    'README.md': 'readme\n',
    'proj/mapping.json': '{"v":1}\n',
    'proj/comments/c1.json': '{}\n',
  });
  return fixture;
}

function put(fixture: GitFixture, files: Record<string, string | null>): void {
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

async function envFor(
  fixture: GitFixture,
  flush: () => Promise<unknown> = () => Promise.resolve(),
): Promise<CommitEnv> {
  return {
    root: await fixture.toMemory(),
    projectPath: ['proj'],
    inflate,
    flush,
  };
}

function planOf(result: CommitPlanResult) {
  if (result.status !== 'plan') throw new Error('no plan');
  return result.plan;
}

describe('planCommit', () => {
  it('lists the changed files of the project and the ones staged outside, flagged', async () => {
    const fixture = build();
    put(fixture, {
      'proj/mapping.json': '{"v":2}\n',
      'proj/images/a.png': 'png',
      'proj/comments/c1.json': null,
      'README.md': 'changed outside\n',
    });
    fixture.git('add', 'README.md');
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.branch).toBe('main');
    expect(plan.refusal).toBeNull();
    expect(plan.files).toEqual([
      { path: 'README.md', change: 'modified', outside: true },
      { path: 'proj/comments/c1.json', change: 'deleted', outside: false },
      { path: 'proj/images/a.png', change: 'added', outside: false },
      { path: 'proj/mapping.json', change: 'modified', outside: false },
    ]);
  });

  it('leaves a file outside the project that is not staged out of the plan', async () => {
    const fixture = build();
    put(fixture, { 'README.md': 'not staged\n', 'proj/mapping.json': '{"v":2}\n' });
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.files.map((f) => f.path)).toEqual(['proj/mapping.json']);
  });

  it('lists a new .gitignore and shared.json of the project, not a temporary', async () => {
    const fixture = build();
    put(fixture, {
      'proj/.gitignore': 'backups/\n',
      'proj/shared.json': '{}\n',
      'proj/comments/.c2.json.0123456789ab.tmp': 'x',
    });
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.files).toEqual([
      { path: 'proj/.gitignore', change: 'added', outside: false },
      { path: 'proj/shared.json', change: 'added', outside: false },
    ]);
  });

  it('writes nothing: no object, no index change', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const before = fixture.git('count-objects', '-v');
    const head = fixture.git('rev-parse', 'HEAD');
    await planCommit(await envFor(fixture));
    expect(fixture.git('count-objects', '-v')).toBe(before);
    expect(fixture.git('rev-parse', 'HEAD')).toBe(head);
    expect(fixture.git('status', '--porcelain')).toContain(' M proj/mapping.json');
  });

  it('flushes the open project first', async () => {
    const fixture = build();
    const flush = vi.fn(() => Promise.resolve());
    await planCommit(await envFor(fixture, flush));
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('refuses with nothing-to-commit and no files when the project equals HEAD', async () => {
    const fixture = build();
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.files).toEqual([]);
    expect(plan.refusal).toEqual({
      kind: 'unsupported-write',
      reason: 'nothing-to-commit',
    });
  });

  it('refuses on a detached HEAD, with the reason', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '--detach', 'HEAD');
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.refusal).toEqual({ kind: 'unsupported-write', reason: 'detached-head' });
    expect(plan.files).toEqual([]);
  });

  it('refuses an index with conflict stages', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '-b', 'other');
    put(fixture, { 'proj/mapping.json': '{"v":"other"}\n' });
    fixture.git('commit', '-qam', 'other');
    fixture.git('checkout', '-q', 'main');
    put(fixture, { 'proj/mapping.json': '{"v":"main"}\n' });
    fixture.git('commit', '-qam', 'main');
    expect(() => fixture.git('merge', '-q', 'other')).toThrow();
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.refusal).not.toBeNull();
  });

  it('reports the gpgsign setting', async () => {
    const fixture = build();
    fixture.git('config', 'commit.gpgsign', 'true');
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.gpgSign).toBe(true);
  });

  it('is an error, not a throw, when the repository cannot be read', async () => {
    const fixture = build();
    const env = await envFor(fixture);
    const result = await planCommit({
      ...env,
      flush: () => Promise.reject(new Error('disk')),
    });
    expect(result).toEqual({ status: 'error' });
  });
});

describe('the author prefill (decision 17)', () => {
  it('is the repository config first, then the last author, then the device identity', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    setIdentity('Dev', 'dev@x.y');
    writeSetting(GIT_AUTHOR_KEY, JSON.stringify({ name: 'Last', email: 'last@x.y' }));
    fixture.git('config', 'user.name', 'Conf');
    fixture.git('config', 'user.email', 'conf@x.y');
    expect(planOf(await planCommit(await envFor(fixture))).author).toEqual({
      name: 'Conf',
      email: 'conf@x.y',
      source: 'config',
    });
    fixture.git('config', '--unset', 'user.name');
    expect(planOf(await planCommit(await envFor(fixture))).author).toEqual({
      name: 'Last',
      email: 'last@x.y',
      source: 'last',
    });
    localStorage.clear();
    expect(planOf(await planCommit(await envFor(fixture))).author).toEqual({
      name: 'Dev',
      email: 'dev@x.y',
      source: 'profile',
    });
    clearIdentity();
    expect(planOf(await planCommit(await envFor(fixture))).author.source).toBe('none');
  });
});

describe('runCommit and commitSafely', () => {
  it('commits, moves the branch and remembers the author', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const env = await envFor(fixture);
    const outcome = await commitSafely(env, { message: 'Update\n', author: AUTHOR });
    if (outcome.status !== 'committed') throw new Error(outcome.status);
    expect(outcome.branch).toBe('main');
    await fixture.fromMemory(env.root as never);
    expect(fixture.git('rev-parse', 'HEAD').trim()).toBe(outcome.hash);
    expect(JSON.parse(localStorage.getItem(GIT_AUTHOR_KEY) ?? 'null')).toEqual(AUTHOR);
  });

  it('refuses ref-moved when HEAD moved after the dialog read it (F2)', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const planned = planOf(await planCommit(await envFor(fixture))).head;
    expect(planned).toBe(fixture.git('rev-parse', 'HEAD').trim());
    fixture.git('commit', '-q', '--allow-empty', '-m', 'Shell commit');
    const before = fixture.git('rev-list', '--count', 'HEAD').trim();
    const env = await envFor(fixture);
    const outcome = await commitSafely(env, {
      message: 'Update\n',
      author: AUTHOR,
      expectedHead: planned,
    });
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
    await fixture.fromMemory(env.root as never);
    expect(fixture.git('rev-list', '--count', 'HEAD').trim()).toBe(before);
  });

  it('flushes before it checks the repository', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const flush = vi.fn(() => Promise.resolve());
    await runCommit(await envFor(fixture, flush), { message: 'x', author: AUTHOR });
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('is invalid, before anything is written, with an empty message or a bad author', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const flush = vi.fn(() => Promise.resolve());
    const env = await envFor(fixture, flush);
    expect(await commitSafely(env, { message: '  \n', author: AUTHOR })).toEqual({
      status: 'invalid',
      field: 'message',
    });
    expect(
      await commitSafely(env, { message: 'x', author: { ...AUTHOR, name: '' } }),
    ).toEqual({ status: 'invalid', field: 'name' });
    expect(
      await commitSafely(env, { message: 'x', author: { ...AUTHOR, email: 'a<b' } }),
    ).toEqual({ status: 'invalid', field: 'email' });
    expect(flush).not.toHaveBeenCalled();
  });

  it('refuses a detached HEAD without writing an object', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '--detach', 'HEAD');
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const before = fixture.git('count-objects', '-v');
    const outcome = await commitSafely(await envFor(fixture), {
      message: 'x',
      author: AUTHOR,
    });
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'detached-head' },
    });
    expect(fixture.git('count-objects', '-v')).toBe(before);
  });

  it('refuses when there is nothing to commit', async () => {
    const fixture = build();
    const outcome = await commitSafely(await envFor(fixture), {
      message: 'x',
      author: AUTHOR,
    });
    expect(outcome).toMatchObject({
      status: 'refused',
      refusal: { reason: 'nothing-to-commit' },
    });
  });

  it('turns a failure into the error outcome', async () => {
    const fixture = build();
    const env = await envFor(fixture);
    const outcome = await commitSafely(
      { ...env, flush: () => Promise.reject(new Error('disk')) },
      { message: 'x', author: AUTHOR },
    );
    expect(outcome).toEqual({ status: 'error' });
  });
});

describe('a failed save and the message (code-review fixes)', () => {
  it('does not plan or commit when the flush reports a failed save', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const env = {
      ...(await envFor(fixture)),
      flush: () => Promise.resolve({ ok: false, error: new Error('conflict') }),
    };
    expect(await planCommit(env)).toEqual({ status: 'error' });
    const head = fixture.git('rev-parse', 'HEAD');
    expect(await commitSafely(env, { message: 'x', author: AUTHOR })).toEqual({
      status: 'error',
    });
    expect(fixture.git('rev-parse', 'HEAD')).toBe(head);
  });

  it('stores the message the way git cleans it: no blank edges, no trailing spaces', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const env = await envFor(fixture);
    const outcome = await commitSafely(env, {
      message: '\n  \nFix layers  \r\n\nBody line \n\n',
      author: AUTHOR,
    });
    if (outcome.status !== 'committed') throw new Error(outcome.status);
    await fixture.fromMemory(env.root as never);
    expect(fixture.git('log', '-1', '--format=%s').trim()).toBe('Fix layers');
    expect(fixture.git('log', '-1', '--format=%B')).toBe('Fix layers\n\nBody line\n\n');
  });

  it('is an error, not a mass add, when the HEAD tree cannot be read', async () => {
    const fixture = build();
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const env = await envFor(fixture);
    const broken = {
      ...env,
      inflate: async (bytes: Uint8Array) => {
        throw new Error(`cannot inflate ${bytes.length}`);
      },
    };
    const result = await planCommit(broken);
    expect(result.status === 'error' || result.plan.refusal !== null).toBe(true);
  });
});

describe('a repository with commits and no .git/index', () => {
  it('refuses, in the plan and in the commit: an empty index would delete the other files', async () => {
    const fixture = build();
    rmSync(join(fixture.dir, '.git', 'index'));
    put(fixture, { 'proj/mapping.json': '{"v":2}\n' });
    const refusal = { kind: 'unsupported-write', reason: 'missing-index' };
    expect(planOf(await planCommit(await envFor(fixture))).refusal).toEqual(refusal);
    const head = fixture.git('rev-parse', 'HEAD');
    const outcome = await commitSafely(await envFor(fixture), {
      message: 'x',
      author: AUTHOR,
    });
    expect(outcome).toEqual({ status: 'refused', refusal });
    expect(fixture.git('rev-parse', 'HEAD')).toBe(head);
  });
});

describe('an index path that is not UTF-8 (GW1 defect, decision 16)', () => {
  function withBadPath(): GitFixture {
    const fixture = build();
    const name = Buffer.concat([
      Buffer.from(`${fixture.dir}/proj/`),
      Buffer.from([0x62, 0xff, 0x2e, 0x74, 0x78, 0x74]),
    ]);
    writeFileSync(name, 'x');
    fixture.git('add', '-A');
    // The folder copy cannot hold a name that is not UTF-8; the index still has the path.
    rmSync(name);
    return fixture;
  }

  it('is a typed refusal in the plan, not a crash', async () => {
    const fixture = withBadPath();
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.refusal).toEqual({ kind: 'unsupported-write', reason: 'non-utf8-path' });
  });

  it('is a typed refusal in the commit', async () => {
    const fixture = withBadPath();
    const outcome = await commitSafely(await envFor(fixture), {
      message: 'x',
      author: AUTHOR,
    });
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'non-utf8-path' },
    });
  });
});

// ------------------------------------------------------------------ the merge commit (GW5, decision 29)

interface MergeCase {
  readonly fixture: GitFixture;
  readonly mainSha: string;
  readonly otherSha: string;
}

/** `main` and `other` both changed the repository; `conflicts` makes both change `files`. */
function mergeable(conflicting: readonly string[] = []): MergeCase {
  const fixture = build();
  fixture.git('checkout', '-q', '-b', 'other');
  const otherFiles: Record<string, string> = {
    'proj/comments/c2.json': '{"c":2}\n',
    ...Object.fromEntries(conflicting.map((f) => [f, 'other\n'])),
  };
  put(fixture, otherFiles);
  fixture.git('add', '-A');
  const otherSha = fixture.commit('other');
  fixture.git('checkout', '-q', 'main');
  put(fixture, {
    'ours-only.txt': 'o\n',
    ...Object.fromEntries(conflicting.map((f) => [f, 'main\n'])),
  });
  fixture.commit('main change');
  return { fixture, mainSha: fixture.git('rev-parse', 'HEAD').trim(), otherSha };
}

const merging = (c: MergeCase): void => {
  try {
    c.fixture.git('merge', '-q', '--no-ff', '--no-commit', 'other');
  } catch {
    // A conflict leaves the merge in progress all the same.
  }
};

const MARKED = '# Mapping merge: app\n';
const gitPath = (f: GitFixture, name: string) => join(f.dir, '.git', name);

describe('planCommit during a merge', () => {
  it('is the merge commit: two parents, the message without comment lines, a plain commit allowed', async () => {
    const c = mergeable();
    merging(c);
    const plan = planOf(await planCommit(await envFor(c.fixture)));
    expect(plan.refusal).toBeNull();
    expect(plan.merge).toMatchObject({
      parents: [c.mainSha, c.fixture.git('rev-parse', 'other').trim()],
      message: "Merge branch 'other'",
      own: false,
      proposalId: null,
      resolved: null,
      fastForward: false,
    });
    expect(plan.files.map((f) => f.path)).toContain('proj/comments/c2.json');
  });

  it('reports the proposal decisions as "N conflicts resolved (a theirs, b ours)"', async () => {
    const c = mergeable();
    merging(c);
    writeFileSync(
      gitPath(c.fixture, 'MERGE_MSG'),
      `Merge branch 'other' into main\n\n${MARKED}# Mapping merge proposal: merge-1-abcd\n`,
    );
    const proposal = {
      id: 'merge-1-abcd',
      status: 'applied',
      changes: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
      decisions: {
        c1: { state: 'accepted' },
        c2: { state: 'rejected' },
        c3: { state: 'accepted' },
      },
    } as unknown as Proposal;
    const env = { ...(await envFor(c.fixture)), proposal: () => proposal };
    const plan = planOf(await planCommit(env));
    expect(plan.refusal).toBeNull();
    expect(plan.merge).toMatchObject({
      own: true,
      proposalId: 'merge-1-abcd',
      resolved: { total: 3, theirs: 2, ours: 1, edited: 0 },
    });
  });

  it('is a merge commit even when the tree equals HEAD’s (git merge -s ours)', async () => {
    const c = mergeable();
    c.fixture.git('merge', '-q', '--no-ff', '--no-commit', '-s', 'ours', 'other');
    const plan = planOf(await planCommit(await envFor(c.fixture)));
    expect(plan.files).toEqual([]);
    expect(plan.refusal).toBeNull();
    expect(plan.merge).not.toBeNull();
  });

  it('flags a tip that descends from HEAD: git would fast-forward', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '-b', 'other');
    fixture.commit('ahead', { 'proj/comments/c2.json': '{"c":2}\n' });
    fixture.git('checkout', '-q', 'main');
    fixture.git('merge', '-q', '--no-ff', '--no-commit', 'other');
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.merge?.fastForward).toBe(true);
  });
});

describe('the merge commit refuses (decision 29)', () => {
  it('names another file that is still in conflict', async () => {
    const c = mergeable(['README.md']);
    merging(c);
    const refusal = { kind: 'unsupported-write', reason: 'unmerged', path: 'README.md' };
    expect(planOf(await planCommit(await envFor(c.fixture))).refusal).toEqual(refusal);
    const outcome = await commitSafely(await envFor(c.fixture), {
      message: 'm',
      author: AUTHOR,
    });
    expect(outcome).toEqual({ status: 'refused', refusal });
    expect(existsSync(gitPath(c.fixture, 'MERGE_HEAD'))).toBe(true);
  });

  it('names the project’s mapping.json for a merge made in the terminal', async () => {
    const c = mergeable(['proj/mapping.json']);
    merging(c);
    const plan = planOf(await planCommit(await envFor(c.fixture)));
    expect(plan.refusal).toEqual({
      kind: 'unsupported-write',
      reason: 'unmerged',
      path: 'proj/mapping.json',
    });
  });

  it('refuses while the merge proposal is open, and commits once it is concluded (the proposal is gone)', async () => {
    const c = mergeable(['proj/mapping.json']);
    merging(c);
    const msg = `Merge branch 'other' into main\n\n${MARKED}# Mapping merge proposal: merge-1-abcd\n`;
    writeFileSync(gitPath(c.fixture, 'MERGE_MSG'), msg);
    // What the session writes for the project: the resolved file.
    put(c.fixture, { 'proj/mapping.json': '{"v":"resolved"}\n' });
    const proposal = () =>
      ({
        id: 'merge-1-abcd',
        status: 'open',
        changes: [],
        decisions: {},
      }) as unknown as Proposal;
    const open = { kind: 'unsupported-write', reason: 'merge-proposal-open' };
    const openEnv = { ...(await envFor(c.fixture)), proposal };
    expect(planOf(await planCommit(openEnv)).refusal).toEqual(open);
    expect(await commitSafely(openEnv, { message: 'm', author: AUTHOR })).toEqual({
      status: 'refused',
      refusal: open,
    });
    // Conclude merge…: the line is written, the proposal's folder is removed (D32).
    writeFileSync(
      gitPath(c.fixture, 'MERGE_MSG'),
      `${msg}# Mapping merge resolved: 3 (1 theirs, 1 ours, 1 edited)\n`,
    );
    const env = { ...(await envFor(c.fixture)), proposal: () => null };
    const plan = planOf(await planCommit(env));
    expect(plan.refusal).toBeNull();
    expect(plan.merge?.resolved).toEqual({ total: 3, theirs: 1, ours: 1, edited: 1 });
    expect(plan.files.map((f) => f.path).filter((p) => p.includes('proposals/'))).toEqual(
      [],
    );
    const outcome = await commitSafely(env, { message: 'Merge other\n', author: AUTHOR });
    if (outcome.status !== 'committed') throw new Error(JSON.stringify(outcome));
    await c.fixture.fromMemory(env.root as never);
    c.fixture.git('fsck', '--strict');
    expect(c.fixture.git('ls-files', '-u')).toBe('');
    expect(c.fixture.git('show', 'HEAD:proj/mapping.json')).toBe('{"v":"resolved"}\n');
    expect(c.fixture.git('ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(
      'proposals/',
    );
  });

  it('refuses an own merge whose mapping.json conflict has no proposal: Prepare did not finish', async () => {
    const c = mergeable(['proj/mapping.json']);
    merging(c);
    writeFileSync(
      gitPath(c.fixture, 'MERGE_MSG'),
      `Merge branch 'other' into main\n\n${MARKED}`,
    );
    const plan = planOf(await planCommit(await envFor(c.fixture)));
    expect(plan.refusal).toEqual({
      kind: 'unsupported-write',
      reason: 'unmerged',
      path: 'proj/mapping.json',
    });
  });
});

describe('an own merge whose mapping.json has conflict stages 1 or 3 but no stage 2', () => {
  it('refuses unmerged with the path and commits nothing', async () => {
    const c = mergeable(['proj/mapping.json']);
    merging(c);
    writeFileSync(
      gitPath(c.fixture, 'MERGE_MSG'),
      `Merge branch 'other' into main\n\n${MARKED}# Mapping merge proposal: merge-1-abcd\n`,
    );
    // Drop stage 2 (ours) from the index: only stages 1 and 3 remain.
    const stage = (n: number) =>
      c.fixture
        .git('ls-files', '-u', 'proj/mapping.json')
        .split('\n')
        .find((l) => l.includes(` ${n}\t`))
        ?.split(/\s+/)[1] as string;
    const [one, three] = [stage(1), stage(3)];
    const info = `0 ${'0'.repeat(40)}\tproj/mapping.json\n100644 ${one} 1\tproj/mapping.json\n100644 ${three} 3\tproj/mapping.json\n`;
    const done = spawnSync('git', ['update-index', '--index-info'], {
      cwd: c.fixture.dir,
      input: info,
    });
    expect(done.status).toBe(0);
    expect(c.fixture.git('ls-files', '-u').split('\n').filter(Boolean)).toHaveLength(2);
    const proposal = () =>
      ({
        id: 'merge-1-abcd',
        status: 'applied',
        changes: [],
        decisions: {},
      }) as unknown as Proposal;
    const env = { ...(await envFor(c.fixture)), proposal };
    const refusal = {
      kind: 'unsupported-write',
      reason: 'unmerged',
      path: 'proj/mapping.json',
    };
    const outcome = await commitSafely(env, { message: 'Merge other\n', author: AUTHOR });
    expect(outcome).toEqual({ status: 'refused', refusal });
    expect(c.fixture.git('rev-parse', 'HEAD').trim()).toBe(c.mainSha);
  });
});

describe('a merge commit whose MERGE_HEAD cannot be removed', () => {
  it('is reported as committed with mergeCleanup failed, and a retry only cleans up', async () => {
    const c = mergeable();
    merging(c);
    const env = await envFor(c.fixture);
    const gitDir = await env.root.getDirectoryHandle('.git');
    const original = gitDir.removeEntry.bind(gitDir);
    let broken = true;
    vi.spyOn(gitDir, 'removeEntry').mockImplementation(async (name: string) => {
      if (broken && name === 'MERGE_HEAD') throw new Error('EBUSY');
      return original(name);
    });
    const request = { message: "Merge branch 'other'\n", author: AUTHOR };
    const first = await commitSafely(env, request);
    if (first.status !== 'committed') throw new Error(JSON.stringify(first));
    expect(first.mergeCleanup).toBe('failed');
    broken = false;
    const second = await commitSafely(env, request);
    expect(second.status).not.toBe('committed');
    await c.fixture.fromMemory(env.root as never);
    expect(c.fixture.git('rev-parse', 'HEAD').trim()).toBe(first.hash);
    expect(c.fixture.git('rev-list', '--count', 'HEAD').trim()).toBe(
      String(Number(c.fixture.git('rev-list', '--count', `${c.mainSha}`).trim()) + 2),
    );
    expect(existsSync(gitPath(c.fixture, 'MERGE_HEAD'))).toBe(false);
    expect(existsSync(gitPath(c.fixture, 'MERGE_MSG'))).toBe(false);
  });
});

describe('commitSafely for the merge commit', () => {
  it('writes two parents and the message, ends the merge, and git agrees', async () => {
    const c = mergeable();
    merging(c);
    const env = await envFor(c.fixture);
    const outcome = await commitSafely(env, {
      message: "Merge branch 'other'\n",
      author: AUTHOR,
    });
    if (outcome.status !== 'committed') throw new Error(JSON.stringify(outcome));
    expect(outcome.merge).toBe(true);
    await c.fixture.fromMemory(env.root as never);
    c.fixture.git('fsck', '--strict');
    expect(c.fixture.git('rev-parse', 'HEAD').trim()).toBe(outcome.hash);
    expect(c.fixture.git('log', '-1', '--format=%P').trim()).toBe(
      `${c.mainSha} ${c.fixture.git('rev-parse', 'other').trim()}`,
    );
    expect(c.fixture.git('log', '--graph', '--format=%s', '-3')).toContain('|\\');
    for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE']) {
      expect(existsSync(gitPath(c.fixture, name))).toBe(false);
    }
    expect(existsSync(gitPath(c.fixture, 'ORIG_HEAD'))).toBe(true);
    c.fixture.git('status', '--porcelain=v2');
    expect(c.fixture.git('status', '--porcelain=v2')).toBe('');
    expect(c.fixture.git('reflog', '-1', '--format=%gs').trim()).toBe(
      "commit (merge): Merge branch 'other'",
    );
  });

  it('the tree equals the one git commit makes', async () => {
    const c = mergeable();
    merging(c);
    const reference = mergeable();
    merging(reference);
    reference.fixture.git('commit', '-q', '--no-edit');
    const env = await envFor(c.fixture);
    const outcome = await commitSafely(env, { message: 'Merge', author: AUTHOR });
    if (outcome.status !== 'committed') throw new Error(JSON.stringify(outcome));
    await c.fixture.fromMemory(env.root as never);
    expect(c.fixture.git('rev-parse', 'HEAD^{tree}')).toBe(
      reference.fixture.git('rev-parse', 'HEAD^{tree}'),
    );
  });

  it('a merge whose tree equals HEAD’s commits', async () => {
    const c = mergeable();
    c.fixture.git('merge', '-q', '--no-ff', '--no-commit', '-s', 'ours', 'other');
    const env = await envFor(c.fixture);
    const outcome = await commitSafely(env, { message: 'Merge ours', author: AUTHOR });
    expect(outcome.status).toBe('committed');
  });
});

// ------------------------------------------------------------------ rule 2 (stage #5290, decisions 2, 12, 14)

describe('concludeMerge: a merge proposal folder goes only when it is not committed', () => {
  const FOLDER = 'proj/proposals/old-merge';
  const applied = (): Proposal =>
    ({
      id: 'old-merge',
      status: 'applied',
      changes: [],
      decisions: {},
    }) as unknown as Proposal;
  const okRemove = () => vi.fn(() => Promise.resolve({ ok: true }));

  async function conclude(fixture: GitFixture, writeLine = false) {
    const remove = okRemove();
    const env = { ...(await envFor(fixture)), proposal: applied };
    const outcome = await concludeMerge(env, 'old-merge', remove, writeLine);
    return { outcome, remove, env };
  }

  it('keeps a folder that is in HEAD: nothing is removed', async () => {
    const fixture = build();
    put(fixture, { [`${FOLDER}/proposal.json`]: '{}\n' });
    fixture.git('add', '-A');
    fixture.commit('with the proposal');
    const { outcome, remove } = await conclude(fixture);
    expect(outcome).toEqual({ status: 'kept' });
    expect(remove).not.toHaveBeenCalled();
  });

  it('keeps a folder that is only in MERGE_HEAD (committed on the other branch, during a merge)', async () => {
    const fixture = build();
    fixture.git('checkout', '-q', '-b', 'other');
    put(fixture, {
      [`${FOLDER}/proposal.json`]: '{}\n',
      'proj/comments/c2.json': '{}\n',
    });
    fixture.git('add', '-A');
    fixture.commit('other');
    fixture.git('checkout', '-q', 'main');
    put(fixture, { 'ours-only.txt': 'o\n' });
    fixture.commit('main change');
    fixture.git('merge', '-q', '--no-ff', '--no-commit', 'other');
    // The folder is not in HEAD: only the commit being merged has it.
    expect(fixture.git('ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(
      'old-merge',
    );
    const { outcome, remove } = await conclude(fixture);
    expect(outcome).toEqual({ status: 'kept' });
    expect(remove).not.toHaveBeenCalled();
  });

  it('removes an untracked folder', async () => {
    const fixture = build();
    put(fixture, { [`${FOLDER}/proposal.json`]: '{}\n' });
    const { outcome, remove } = await conclude(fixture);
    expect(outcome).toEqual({ status: 'concluded' });
    expect(remove).toHaveBeenCalledWith('old-merge');
  });

  it('removes a folder staged with git add but not committed, and the next commit has no proposals/<id>/ (decision 12)', async () => {
    const fixture = build();
    put(fixture, { [`${FOLDER}/proposal.json`]: '{}\n' });
    put(fixture, { 'proj/comments/c3.json': '{"c":3}\n' });
    fixture.git('add', `${FOLDER}`);
    expect(fixture.git('ls-files')).toContain('old-merge');
    const env = { ...(await envFor(fixture)), proposal: applied };
    const remove = vi.fn(async () => {
      const proj = await env.root.getDirectoryHandle('proj');
      const proposals = await proj.getDirectoryHandle('proposals');
      await proposals.removeEntry('old-merge', { recursive: true });
      return { ok: true };
    });
    expect(await concludeMerge(env, 'old-merge', remove, false)).toEqual({
      status: 'concluded',
    });
    const outcome = await commitSafely(env, { message: 'next', author: AUTHOR });
    if (outcome.status !== 'committed') throw new Error(JSON.stringify(outcome));
    await fixture.fromMemory(env.root as never);
    expect(fixture.git('ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(
      'proposals/',
    );
    expect(fixture.git('ls-files')).not.toContain('proposals/');
  });

  it('keeps the folder when the tree cannot be read, and reports it (decision 14)', async () => {
    const fixture = build();
    put(fixture, { [`${FOLDER}/proposal.json`]: '{}\n' });
    const env = { ...(await envFor(fixture)), proposal: applied };
    // Drops HEAD's commit object from the copy the app reads.
    const sha = fixture.git('rev-parse', 'HEAD').trim();
    const objects = await env.root
      .getDirectoryHandle('.git')
      .then((g) => g.getDirectoryHandle('objects'));
    const fan = await objects.getDirectoryHandle(sha.slice(0, 2));
    await fan.removeEntry(sha.slice(2));
    const remove = okRemove();
    const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await concludeMerge(env, 'old-merge', remove, false)).toEqual({
      status: 'kept',
    });
    expect(remove).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalled();
    report.mockRestore();
  });

  it('keeps the folder and still writes the resolved line for the app’s own merge', async () => {
    const c = mergeable();
    c.fixture.git('checkout', '-q', 'other');
    put(c.fixture, { [`${FOLDER}/proposal.json`]: '{}\n' });
    c.fixture.git('add', '-A');
    c.fixture.commit('with proposal');
    c.fixture.git('checkout', '-q', 'main');
    merging(c);
    writeFileSync(
      gitPath(c.fixture, 'MERGE_MSG'),
      `Merge branch 'other' into main\n\n${MARKED}# Mapping merge proposal: old-merge\n`,
    );
    const remove = okRemove();
    const env = { ...(await envFor(c.fixture)), proposal: applied };
    const outcome = await concludeMerge(env, 'old-merge', remove, true);
    expect(outcome).toEqual({ status: 'kept' });
    expect(remove).not.toHaveBeenCalled();
    const msg = await (
      await (await env.root.getDirectoryHandle('.git')).getFileHandle('MERGE_MSG')
    ).getFile();
    expect(await msg.text()).toContain('# Mapping merge resolved:');
  });
});
