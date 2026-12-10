import { webcrypto } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GitWriteReason } from '../../src/storage/git/errors';
import {
  inspectRepoForWrite,
  requireBorn,
  type RepoWriteState,
} from '../../src/storage/git/repoState';
import { GitFixture } from '../support/gitFixture';
import { MemoryDirectory } from './memoryFs';

// jsdom has neither `crypto.subtle` nor `CompressionStream`: the tests give it Node's (the browser has them).
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
const extraDirs: string[] = [];
afterAll(() => {
  fixtures.forEach((f) => f.remove());
  extraDirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

function newFixture(options: ConstructorParameters<typeof GitFixture>[0] = {}) {
  const fixture = new GitFixture(options);
  fixtures.push(fixture);
  return fixture;
}

/** A fixture with one commit on `main` and a `feature` branch that conflicts with it on `a.txt`. */
function conflicting(): { fixture: GitFixture; feature: string; main2: string } {
  const fixture = newFixture();
  fixture.commit('base', { 'a.txt': 'base\n' });
  fixture.git('checkout', '-q', '-b', 'feature');
  const feature = fixture.commit('feature', { 'a.txt': 'feature\n' });
  fixture.git('checkout', '-q', 'main');
  const main2 = fixture.commit('main2', { 'a.txt': 'main\n' });
  return { fixture, feature, main2 };
}

function tryGit(fixture: GitFixture, ...args: string[]): void {
  try {
    fixture.git(...args);
  } catch {
    // a conflict stops the command with a non-zero exit: that is the state under test
  }
}

async function refusalOf(root: MemoryDirectory): Promise<GitWriteReason | string> {
  const result = await inspectRepoForWrite(root, { inflate });
  if (result.status !== 'refused') return result.status;
  const refusal = result.refusal;
  return refusal.kind === 'unsupported-write' ? refusal.reason : refusal.kind;
}

async function okState(root: MemoryDirectory): Promise<RepoWriteState> {
  const result = await inspectRepoForWrite(root, { inflate });
  if (result.status !== 'ok') throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.state;
}

describe('inspectRepoForWrite against real git', () => {
  it('gives none when there is no .git', async () => {
    const result = await inspectRepoForWrite(new MemoryDirectory('empty'), { inflate });
    expect(result).toEqual({ status: 'none' });
  });

  it('reports a normal repository as ok, with head, config, index and no merge', async () => {
    const fixture = newFixture();
    const commit = fixture.commit('first', { 'a.txt': 'a\n' });
    fixture.git('config', 'core.filemode', 'false');
    const state = await okState(await fixture.toMemory());
    expect(state.unborn).toBe(false);
    expect(state.head).toEqual({ ref: 'refs/heads/main', hash: commit });
    expect(state.config.fileMode).toBe(false);
    expect(state.index?.entries.map((e) => e.path)).toEqual(['a.txt']);
    expect(state.merge).toBeNull();
    expect(requireBorn(state)).toBeNull();
  });

  it('reports an unborn branch as ok, and requireBorn refuses it', async () => {
    const fixture = newFixture();
    const state = await okState(await fixture.toMemory());
    expect(state.unborn).toBe(true);
    expect(state.head.hash).toBeNull();
    expect(state.index).toBeNull();
    expect(requireBorn(state)).toEqual({
      kind: 'unsupported-write',
      reason: 'unborn-branch',
    });
  });

  it('refuses while index.lock exists', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    writeFileSync(join(fixture.dir, '.git', 'index.lock'), '');
    expect(await refusalOf(await fixture.toMemory())).toBe('index-lock');
  });

  it('refuses a rebase stopped on a conflict (rebase-merge and rebase-apply)', async () => {
    const { fixture } = conflicting();
    fixture.git('checkout', '-q', 'feature');
    tryGit(fixture, 'rebase', 'main');
    expect(await refusalOf(await fixture.toMemory())).toBe('rebase');
    tryGit(fixture, 'rebase', '--abort');
    tryGit(fixture, 'rebase', '--apply', 'main');
    expect(await refusalOf(await fixture.toMemory())).toBe('rebase');
  });

  it('refuses a cherry-pick stopped on a conflict', async () => {
    const { fixture, feature } = conflicting();
    tryGit(fixture, 'cherry-pick', feature);
    expect(await refusalOf(await fixture.toMemory())).toBe('cherry-pick');
  });

  it('refuses a revert stopped on a conflict', async () => {
    const fixture = newFixture();
    fixture.commit('base', { 'a.txt': 'base\n' });
    const middle = fixture.commit('middle', { 'a.txt': 'middle\n' });
    fixture.commit('last', { 'a.txt': 'last\n' });
    tryGit(fixture, 'revert', '--no-edit', middle);
    expect(await refusalOf(await fixture.toMemory())).toBe('revert');
  });

  it('refuses a bisect in progress', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    fixture.commit('second', { 'a.txt': 'b\n' });
    fixture.git('bisect', 'start');
    expect(await refusalOf(await fixture.toMemory())).toBe('bisect');
  });

  it('refuses a sequencer folder', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    mkdirSync(join(fixture.dir, '.git', 'sequencer'));
    writeFileSync(join(fixture.dir, '.git', 'sequencer', 'todo'), 'pick abc\n');
    expect(await refusalOf(await fixture.toMemory())).toBe('sequencer');
  });

  it('refuses a bare repository setting', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    fixture.git('config', 'core.bare', 'true');
    expect(await refusalOf(await fixture.toMemory())).toBe('bare');
  });

  it('refuses reftable ref storage', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    appendFileSync(
      join(fixture.dir, '.git', 'config'),
      '[extensions]\n\trefStorage = reftable\n',
    );
    expect(await refusalOf(await fixture.toMemory())).toBe('reftable');
  });

  it('refuses sparse checkout, and an index entry with skip-worktree', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    fixture.git('update-index', '--skip-worktree', 'a.txt');
    expect(await refusalOf(await fixture.toMemory())).toBe('skip-worktree');
    fixture.git('update-index', '--no-skip-worktree', 'a.txt');
    fixture.git('sparse-checkout', 'init', '--no-cone');
    expect(await refusalOf(await fixture.toMemory())).toBe('sparse-checkout');
  });

  it('ignores a stale config.worktree when extensions.worktreeConfig is not true', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    writeFileSync(
      join(fixture.dir, '.git', 'config.worktree'),
      '[core]\n\tsparseCheckout = true\n',
    );
    expect(await refusalOf(await fixture.toMemory())).toBe('ok');
    fixture.git('config', 'extensions.worktreeConfig', 'true');
    expect(await refusalOf(await fixture.toMemory())).toBe('sparse-checkout');
  });

  it('refuses a linked worktree (a .git file)', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a\n' });
    const linked = join(mkdtempSync(join(tmpdir(), 'mapping-wt-')), 'wt');
    extraDirs.push(join(linked, '..'));
    fixture.git('worktree', 'add', '-q', '-b', 'other', linked);
    const root = await new GitFixture({ existingDir: linked }).toMemory();
    expect(await refusalOf(root)).toBe('worktree');
  });

  it('refuses alternates, sha256 and a pack index v1', async () => {
    const withAlternates = newFixture();
    withAlternates.commit('first', { 'a.txt': 'a\n' });
    mkdirSync(join(withAlternates.dir, '.git', 'objects', 'info'), { recursive: true });
    writeFileSync(
      join(withAlternates.dir, '.git', 'objects', 'info', 'alternates'),
      '/elsewhere/objects\n',
    );
    expect(await refusalOf(await withAlternates.toMemory())).toBe('alternates');

    const sha256 = newFixture({ objectFormat: 'sha256' });
    sha256.commit('first', { 'a.txt': 'a\n' });
    expect(await refusalOf(await sha256.toMemory())).toBe('sha256');

    const v1 = newFixture();
    v1.commit('first', { 'a.txt': 'a\n' });
    v1.gc({ indexVersion: 1 });
    expect(await refusalOf(await v1.toMemory())).toBe('index-v1');
  });

  it('reports a merge in progress with MERGE_HEAD, MERGE_MSG and MERGE_MODE (not a refusal)', async () => {
    const { fixture, feature } = conflicting();
    tryGit(fixture, 'merge', '--no-ff', '-m', 'Merge feature', 'feature');
    const state = await okState(await fixture.toMemory());
    expect(state.merge?.mergeHead).toBe(feature);
    expect(state.merge?.message).toContain('Merge feature');
    expect(state.merge?.mode).toBe('no-ff');
    expect(state.index?.entries.some((e) => e.stage > 0)).toBe(true);
  });

  it('checks the lock before the in-progress operation and both before the config', async () => {
    const { fixture, feature } = conflicting();
    tryGit(fixture, 'cherry-pick', feature);
    fixture.git('config', 'core.bare', 'true');
    expect(await refusalOf(await fixture.toMemory())).toBe('cherry-pick');
    writeFileSync(join(fixture.dir, '.git', 'index.lock'), '');
    expect(await refusalOf(await fixture.toMemory())).toBe('index-lock');
  });
});
