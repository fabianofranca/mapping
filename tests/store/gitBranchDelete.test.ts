// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import { branchNotice } from '../../src/store/banners';
import {
  planDeleteOutcome,
  runDelete,
  runUndo,
  type BranchDeleteEnv,
} from '../../src/store/gitBranchDelete';
import { chromeGitPolicy } from '../support/chromeGitPolicy';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from '../storage/memoryFs';

// The delete flow of stage #5063 (BR5, decisions 8, 9, 23 to 25): plan, the confirmation for commits
// only the branch reaches, the write, the notice with Undo, and Undo, on a repository made with git.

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

async function harness(
  prepare: (f: GitFixture) => void,
): Promise<{ fixture: GitFixture; root: MemoryDirectory; env: BranchDeleteEnv }> {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('first', { 'a.txt': 'one\n' });
  fixture.commit('second', { 'a.txt': 'two\n' });
  prepare(fixture);
  const root = await fixture.toMemory();
  return {
    fixture,
    root,
    env: { root: chromeGitPolicy(root) as DirectoryHandleLike, inflate },
  };
}

/** A branch that only it reaches: one commit that no other branch has. */
const alone = (f: GitFixture): void => {
  f.git('switch', '-q', '-c', 'alone');
  f.commit('only here', { 'b.txt': 'b\n' });
  f.git('switch', '-q', 'main');
};

describe('planDeleteOutcome', () => {
  it('plans a merged branch with no commits of its own, and writes nothing', async () => {
    const h = await harness((f) => f.git('branch', 'merged', 'HEAD~1'));
    const outcome = await planDeleteOutcome(h.env, 'merged');
    expect(outcome).toMatchObject({ status: 'plan', plan: { name: 'merged' } });
    if (outcome.status !== 'plan') return;
    expect(outcome.plan.unreached.commits).toEqual([]);
    expect(branchNotice.value).toBeNull();
  });

  it('lists the commits only the branch reaches, newest first', async () => {
    const h = await harness(alone);
    const outcome = await planDeleteOutcome(h.env, 'alone');
    if (outcome.status !== 'plan') throw new Error(outcome.status);
    expect(outcome.plan.unreached.commits).toEqual([
      h.fixture.git('rev-parse', 'alone').trim(),
    ]);
  });

  it('refuses the current branch, and says missing for a name that is gone', async () => {
    const h = await harness(() => undefined);
    expect(await planDeleteOutcome(h.env, 'main')).toMatchObject({
      status: 'refused',
      refusal: { reason: 'current-branch' },
    });
    expect(await planDeleteOutcome(h.env, 'nope')).toEqual({ status: 'missing' });
  });
});

describe('runDelete', () => {
  it('a merged branch is deleted with no confirmation and the notice carries Undo data', async () => {
    const h = await harness((f) => f.git('branch', 'merged', 'HEAD~1'));
    const tip = h.fixture.git('rev-parse', 'merged').trim();
    expect(await runDelete(h.env, 'merged', false)).toEqual({
      status: 'deleted',
      branch: 'merged',
      tip,
    });
    expect(branchNotice.value).toEqual({
      kind: 'deleted',
      branch: 'merged',
      tip,
    });
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('for-each-ref', 'refs/heads/merged').trim()).toBe('');
  });

  it('a branch with commits only it reaches asks first and writes nothing without Delete anyway', async () => {
    const h = await harness(alone);
    const outcome = await runDelete(h.env, 'alone', false);
    expect(outcome.status).toBe('unreached');
    expect(branchNotice.value).toBeNull();
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('rev-parse', 'alone').trim()).toHaveLength(40);
  });

  it('with Delete anyway it is deleted, and Undo brings it back at the same tip', async () => {
    const h = await harness(alone);
    const configBefore = readFileSync(join(h.fixture.dir, '.git', 'config'), 'utf8');
    const tip = h.fixture.git('rev-parse', 'alone').trim();
    expect((await runDelete(h.env, 'alone', true)).status).toBe('deleted');
    const notice = branchNotice.value;
    if (notice?.kind !== 'deleted') throw new Error('no notice');
    expect(await runUndo(h.env, { name: notice.branch, tip: notice.tip })).toEqual({
      status: 'restored',
      branch: 'alone',
    });
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('rev-parse', 'alone').trim()).toBe(tip);
    expect(readFileSync(join(h.fixture.dir, '.git', 'config'), 'utf8')).toBe(
      configBefore,
    );
    h.fixture.git('fsck', '--strict', '--no-dangling');
  });

  it('the tip the dialog showed no longer is the branch: ref-moved, nothing removed', async () => {
    const h = await harness((f) => f.git('branch', 'x', 'HEAD~1'));
    const outcome = await runDelete(h.env, 'x', false, 'a'.repeat(40));
    expect(outcome).toEqual({
      status: 'refused',
      refusal: { kind: 'ref-moved', ref: 'refs/heads/x' },
    });
    expect(branchNotice.value).toBeNull();
  });
});

describe('a branch with a [branch] section (E1, decision 24)', () => {
  it('planDeleteOutcome and runDelete refuse it as config-write, writing nothing', async () => {
    const h = await harness((f) => {
      f.git('branch', 'tracked', 'HEAD~1');
      f.git('config', 'branch.tracked.description', 'kept');
    });
    const configBefore = readFileSync(join(h.fixture.dir, '.git', 'config'), 'utf8');
    const refused = {
      status: 'refused',
      refusal: { kind: 'unsupported-write', reason: 'config-write' },
    };
    expect(await planDeleteOutcome(h.env, 'tracked')).toEqual(refused);
    expect(await runDelete(h.env, 'tracked', true)).toEqual(refused);
    expect(branchNotice.value).toBeNull();
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('rev-parse', 'tracked').trim()).toHaveLength(40);
    expect(readFileSync(join(h.fixture.dir, '.git', 'config'), 'utf8')).toBe(
      configBefore,
    );
  });
});

describe('runUndo', () => {
  it('a tip this repository does not have (another repository) is an error, nothing written', async () => {
    const h = await harness(() => undefined);
    expect(await runUndo(h.env, { name: 'gone', tip: 'a'.repeat(40) })).toEqual({
      status: 'error',
    });
    await h.fixture.fromMemory(h.root);
    expect(h.fixture.git('for-each-ref', 'refs/heads/gone').trim()).toBe('');
  });

  it('a name taken meanwhile is invalid (New branch rule), and a folder clash too', async () => {
    const h = await harness((f) => {
      f.git('branch', 'x', 'HEAD');
      f.git('branch', 'feature', 'HEAD');
    });
    const deleted = {
      name: 'x',
      tip: h.fixture.git('rev-parse', 'HEAD').trim(),
    };
    expect(await runUndo(h.env, deleted)).toMatchObject({
      status: 'invalid',
      error: { rule: 'exists' },
    });
    expect(await runUndo(h.env, { ...deleted, name: 'feature/y' })).toMatchObject({
      status: 'invalid',
      error: { rule: 'clash' },
    });
  });
});
