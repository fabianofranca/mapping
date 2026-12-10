import { webcrypto } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  commitSafely,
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

  it('refuses while a merge is in progress', async () => {
    const fixture = build();
    writeFileSync(join(fixture.dir, '.git', 'MERGE_HEAD'), `${'a'.repeat(40)}\n`);
    const plan = planOf(await planCommit(await envFor(fixture)));
    expect(plan.refusal).toEqual({
      kind: 'unsupported-write',
      reason: 'merge-in-progress',
    });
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
