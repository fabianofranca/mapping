import { webcrypto } from 'node:crypto';
import { symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DirectoryHandleLike, FileHandleLike } from '../../src/storage/folder';
import { parseAttributes } from '../../src/storage/git/attributes';
import type { GitIndex } from '../../src/storage/git/gitIndex';
import { readIndex } from '../../src/storage/git/gitIndex';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  type WorktreeStatus,
} from '../../src/storage/git/worktree';
import { GitFixture } from '../support/gitFixture';
import { MemoryDirectory } from './memoryFs';

// jsdom has neither `crypto.subtle` nor `CompressionStream`: the tests give it Node's (the browser has them).
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function newFixture(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  return fixture;
}

async function indexOf(root: MemoryDirectory): Promise<GitIndex> {
  const git = await root.getDirectoryHandle('.git');
  const index = await readIndex(git);
  if (!index) throw new Error('no index');
  return index;
}

/** The folder with every `arrayBuffer` call counted (a file read). */
function counting(root: MemoryDirectory): { dir: DirectoryHandleLike; reads: string[] } {
  const reads: string[] = [];
  const wrap = (dir: DirectoryHandleLike, prefix: string): DirectoryHandleLike => ({
    kind: 'directory',
    name: dir.name,
    getDirectoryHandle: async (name, options) =>
      wrap(await dir.getDirectoryHandle(name, options), `${prefix}${name}/`),
    getFileHandle: async (name, options): Promise<FileHandleLike> => {
      const handle = await dir.getFileHandle(name, options);
      return {
        ...handle,
        getFile: async () => {
          const file = await handle.getFile();
          return {
            size: file.size,
            lastModified: file.lastModified,
            arrayBuffer: () => {
              reads.push(`${prefix}${name}`);
              return file.arrayBuffer();
            },
          } as Blob & { readonly lastModified?: number };
        },
      };
    },
    removeEntry: (name, options) => dir.removeEntry(name, options),
    values: () => dir.values(),
  });
  return { dir: wrap(root, ''), reads };
}

async function statusOf(
  root: MemoryDirectory,
  paths: string[],
  options: { maxFileBytes?: number } = {},
): Promise<Record<string, WorktreeStatus>> {
  const result = await compareWorktree(root, await indexOf(root), paths, options);
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result.refusal)}`);
  return Object.fromEntries(result.value);
}

describe('compareWorktree against real git', () => {
  it('calls a file clean by size and mtime without reading it', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n', 'sub/b.txt': 'inner\n' });
    const root = await fixture.toMemory();
    const index = await indexOf(root);
    const { dir, reads } = counting(root);
    const result = await compareWorktree(dir, index, ['a.txt', 'sub/b.txt']);
    expect(result).toEqual({
      ok: true,
      value: new Map([
        ['a.txt', 'clean'],
        ['sub/b.txt', 'clean'],
      ]),
    });
    expect(reads).toEqual([]);
  });

  it('is clean through the hash when the mtime differs but the content is the same, reading once', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n' });
    const root = await fixture.toMemory();
    root.modified.set('a.txt', 1_800_000_000_000);
    const { dir, reads } = counting(root);
    const result = await compareWorktree(dir, await indexOf(root), ['a.txt']);
    expect(result).toEqual({ ok: true, value: new Map([['a.txt', 'clean']]) });
    expect(reads).toEqual(['a.txt']);
  });

  it('calls a changed file modified (same size, other content; and other size)', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n', 'b.txt': 'one\n' });
    const root = await fixture.toMemory();
    root.files.set('a.txt', new Blob(['jello\n']));
    root.modified.set('a.txt', 1_800_000_000_000);
    root.files.set('b.txt', new Blob(['one two\n']));
    expect(await statusOf(root, ['a.txt', 'b.txt'])).toEqual({
      'a.txt': 'modified',
      'b.txt': 'modified',
    });
  });

  it('does not trust size and mtime of an entry as new as the index (racy git)', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n' });
    const root = await fixture.toMemory();
    const index = await indexOf(root);
    const entry = index.entries[0]!;
    const entryMs = entry.mtimeSec * 1000 + Math.trunc(entry.mtimeNsec / 1_000_000);
    // Same size and same mtime as the entry, other content: only a read tells it apart.
    root.files.set('a.txt', new Blob(['jello\n']));
    root.modified.set('a.txt', entryMs);
    const trusted = counting(root);
    const later = await compareWorktree(trusted.dir, index, ['a.txt'], {
      indexLastModified: entryMs + 1,
    });
    expect(later).toEqual({ ok: true, value: new Map([['a.txt', 'clean']]) });
    expect(trusted.reads).toEqual([]);
    const racy = counting(root);
    const result = await compareWorktree(racy.dir, index, ['a.txt'], {
      indexLastModified: entryMs,
    });
    expect(result).toEqual({ ok: true, value: new Map([['a.txt', 'modified']]) });
    expect(racy.reads).toEqual(['a.txt']);
  });

  it('finds deleted and untracked files', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n', 'sub/b.txt': 'inner\n' });
    const root = await fixture.toMemory();
    root.files.delete('a.txt');
    root.files.set('new.txt', new Blob(['x']));
    ((await root.getDirectoryHandle('sub')) as MemoryDirectory).files.set(
      'c.txt',
      new Blob(['y']),
    );
    expect(await statusOf(root, ['a.txt', 'new.txt', 'sub/c.txt', 'gone/x.txt'])).toEqual(
      {
        'a.txt': 'deleted',
        'new.txt': 'untracked',
        'sub/c.txt': 'untracked',
        'gone/x.txt': 'untracked',
      },
    );
  });

  it('calls a path with a conflict stage modified', async () => {
    const fixture = newFixture();
    fixture.commit('base', { 'a.txt': 'base\n' });
    fixture.git('checkout', '-q', '-b', 'feature');
    fixture.commit('feature', { 'a.txt': 'feature\n' });
    fixture.git('checkout', '-q', 'main');
    fixture.commit('main2', { 'a.txt': 'main\n' });
    try {
      fixture.git('merge', 'feature');
    } catch {
      // the conflict is the state under test
    }
    const root = await fixture.toMemory();
    expect((await indexOf(root)).entries.some((e) => e.stage > 0)).toBe(true);
    expect(await statusOf(root, ['a.txt'])).toEqual({ 'a.txt': 'modified' });
  });

  it('refuses a file above the size limit that it must read, with its path', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n' });
    const root = await fixture.toMemory();
    root.modified.set('a.txt', 1_800_000_000_000);
    const result = await compareWorktree(root, await indexOf(root), ['a.txt'], {
      maxFileBytes: 4,
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'unsupported-write', reason: 'too-large', path: 'a.txt' },
    });
    // At the default limit the same file is read.
    expect(await statusOf(root, ['a.txt'])).toEqual({ 'a.txt': 'clean' });
  });
});

describe('checkWritePaths against real git', () => {
  it('refuses a tracked symlink and a submodule', async () => {
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'hello\n' });
    symlinkSync('a.txt', join(fixture.dir, 'link'));
    writeFileSync(join(fixture.dir, 'plain.txt'), 'p');
    fixture.git('add', 'link');
    fixture.git(
      'update-index',
      '--add',
      '--cacheinfo',
      `160000,${fixture.git('rev-parse', 'HEAD').trim()},sub`,
    );
    const index = await indexOf(await fixture.toMemory());
    const modes = index.entries.map((e) => ({ path: e.path, mode: e.mode }));
    expect(modes).toContainEqual({ path: 'link', mode: 0o120000 });
    expect(
      checkWritePaths(
        modes.filter((m) => m.path === 'link'),
        true,
      ),
    ).toEqual({
      kind: 'unsupported-write',
      reason: 'symlink',
      path: 'link',
    });
    expect(
      checkWritePaths(
        modes.filter((m) => m.path === 'sub'),
        true,
      ),
    ).toEqual({
      kind: 'unsupported-write',
      reason: 'submodule',
      path: 'sub',
    });
    expect(
      checkWritePaths(
        modes.filter((m) => m.path === 'a.txt'),
        true,
      ),
    ).toBeNull();
  });

  it('refuses mode 100755 unless core.filemode is false', async () => {
    const fixture = newFixture();
    writeFileSync(join(fixture.dir, 'run.sh'), '#!/bin/sh\n', { mode: 0o755 });
    fixture.commit('first');
    const index = await indexOf(await fixture.toMemory());
    const entries = index.entries.map((e) => ({ path: e.path, mode: e.mode }));
    expect(entries).toEqual([{ path: 'run.sh', mode: 0o100755 }]);
    expect(checkWritePaths(entries, true)).toEqual({
      kind: 'unsupported-write',
      reason: 'executable',
      path: 'run.sh',
    });
    expect(checkWritePaths(entries, false)).toBeNull();
    expect(checkWritePaths([{ path: 'x', mode: '100755' }], true)).toMatchObject({
      reason: 'executable',
    });
  });
});

describe('attributes of the working tree', () => {
  it('loads .gitattributes from the root down and .git/info/attributes last', async () => {
    const fixture = newFixture();
    fixture.commit('first', {
      'sub/deep/x.txt': 'x',
      'sub/deep/y.bin': 'y',
      'plain.txt': 'p',
    });
    // Written after the commit: `git add` would run the (absent) lfs filter and re-encode.
    writeFileSync(join(fixture.dir, '.gitattributes'), '*.bin filter=lfs\n');
    writeFileSync(
      join(fixture.dir, 'sub', '.gitattributes'),
      '*.txt working-tree-encoding=UTF-16\n',
    );
    writeFileSync(join(fixture.dir, '.git', 'info', 'attributes'), 'plain.txt text\n');
    const root = await fixture.toMemory();
    const git = await root.getDirectoryHandle('.git');
    const sources = await loadAttributeSources(root, git, 'sub/deep/x.txt');
    expect(sources.map((s) => s.dir)).toEqual(['', 'sub', '']);
    expect(checkAttributePaths(['sub/deep/x.txt'], sources)).toEqual({
      kind: 'unsupported-write',
      reason: 'working-tree-encoding',
      path: 'sub/deep/x.txt',
    });
    expect(checkAttributePaths(['plain.txt'], sources)).toBeNull();
    const lfs = await loadAttributeSources(root, git, 'sub/deep/y.bin');
    expect(checkAttributePaths(['sub/deep/y.bin'], lfs)).toEqual({
      kind: 'unsupported-write',
      reason: 'filter',
      path: 'sub/deep/y.bin',
    });
  });

  it('refuses filter=lfs and tolerates a repository with no attributes at all', async () => {
    const sources = [{ dir: '', rules: parseAttributes('*.psd filter=lfs\n', '') }];
    expect(checkAttributePaths(['a/b.psd'], sources)).toMatchObject({ reason: 'filter' });
    expect(checkAttributePaths(['a/b.txt'], sources)).toBeNull();
    const fixture = newFixture();
    fixture.commit('first', { 'a.txt': 'a' });
    const root = await fixture.toMemory();
    const none = await loadAttributeSources(
      root,
      await root.getDirectoryHandle('.git'),
      'a.txt',
    );
    expect(checkAttributePaths(['a.txt'], none)).toBeNull();
  });
});
