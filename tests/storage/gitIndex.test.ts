import { createHash, webcrypto } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GitFormatError, GitIndexPathError } from '../../src/storage/git/errors';
import {
  findEntries,
  invalidateTree,
  makeEntry,
  parseIndex,
  readIndex,
  removeEntries,
  removeEntry,
  setEntries,
  serializeIndex,
  setEntry,
  writeIndex,
  type GitIndex,
} from '../../src/storage/git/gitIndex';
import { sha1 } from '../../src/storage/git/hash';
import { GitFixture } from '../support/gitFixture';
import type { MemoryDirectory } from './memoryFs';

// jsdom has no `crypto.subtle`: the tests give it Node's (the browser has it).
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
});
afterAll(() => {
  vi.unstubAllGlobals();
});

const fixtures: GitFixture[] = [];
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.remove());
});

function newRepo(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  return fixture;
}

const read = (fixture: GitFixture): Uint8Array =>
  new Uint8Array(readFileSync(join(fixture.dir, '.git', 'index')));

/** A repository with nested folders and long, prefix-sharing names (v4 compression, TREE). */
function nestedRepo(): GitFixture {
  const fixture = newRepo();
  fixture.commit('files', {
    'README.md': 'readme',
    'src/app/main.ts': 'main',
    'src/app/main.test.ts': 'test',
    'src/app/util/strings.ts': 'strings',
    'src/app/util/numbers.ts': 'numbers',
    'src/lib/a.ts': 'a',
    'docs/guide/intro.md': 'intro',
    'docs/guide/setup.md': 'setup',
    'zzz.txt': 'z',
  });
  return fixture;
}

function withVersion(fixture: GitFixture, version: number): void {
  fixture.git('update-index', `--index-version=${version}`);
}

async function expectRoundTrip(bytes: Uint8Array): Promise<GitIndex> {
  const index = await parseIndex(bytes);
  expect(await serializeIndex(index)).toEqual(bytes);
  return index;
}

/** The index with an extension chunk appended before the checksum, checksum recomputed. */
function withExtension(
  bytes: Uint8Array,
  signature: string,
  data: Uint8Array,
): Uint8Array {
  const body = bytes.subarray(0, bytes.length - 20);
  const chunk = new Uint8Array(8 + data.length);
  chunk.set(new TextEncoder().encode(signature), 0);
  new DataView(chunk.buffer).setUint32(4, data.length);
  chunk.set(data, 8);
  const out = new Uint8Array(body.length + chunk.length + 20);
  out.set(body, 0);
  out.set(chunk, body.length);
  out.set(
    createHash('sha1')
      .update(out.subarray(0, out.length - 20))
      .digest(),
    out.length - 20,
  );
  return out;
}

function gitDirOf(root: MemoryDirectory): Promise<MemoryDirectory> {
  return root.getDirectoryHandle('.git') as Promise<MemoryDirectory>;
}

describe('parseIndex and serializeIndex: byte-identical round trip', () => {
  it('version 2', async () => {
    const fixture = nestedRepo();
    withVersion(fixture, 2);
    const index = await expectRoundTrip(read(fixture));
    expect(index.version).toBe(2);
    expect(index.entries).toHaveLength(9);
    expect(index.entries[0]).toMatchObject({
      path: 'README.md',
      stage: 0,
      mode: 0o100644,
    });
    expect(index.extensions).toContain('TREE');
    expect(index.writeRefusal).toBeNull();
  });

  it('version 3 with extended flags (skip-worktree, intent-to-add)', async () => {
    const fixture = nestedRepo();
    writeFileSync(join(fixture.dir, 'added.txt'), 'new');
    fixture.git('add', '-N', 'added.txt');
    fixture.git('update-index', '--skip-worktree', 'src/lib/a.ts');
    withVersion(fixture, 3);
    const index = await expectRoundTrip(read(fixture));
    expect(index.version).toBe(3);
    expect(findEntries(index, 'added.txt')[0]).toMatchObject({ intentToAdd: true });
    expect(findEntries(index, 'src/lib/a.ts')[0]).toMatchObject({
      skipWorktree: true,
      intentToAdd: false,
    });
    expect(findEntries(index, 'zzz.txt')[0]).toMatchObject({ skipWorktree: false });
  });

  it('version 4 with path prefix compression', async () => {
    const fixture = nestedRepo();
    withVersion(fixture, 4);
    const bytes = read(fixture);
    const index = await expectRoundTrip(bytes);
    expect(index.version).toBe(4);
    expect(index.entries.map((e) => e.path)).toEqual(
      fixture.git('ls-files').trim().split('\n'),
    );
  });

  it('version 4 with an assume-unchanged flag', async () => {
    const fixture = nestedRepo();
    fixture.git('update-index', '--assume-unchanged', 'README.md');
    withVersion(fixture, 4);
    const index = await expectRoundTrip(read(fixture));
    expect(findEntries(index, 'README.md')[0]?.assumeValid).toBe(true);
  });

  it('a path longer than the 12-bit name length field survives in every version', async () => {
    const fixture = nestedRepo();
    const long = `${'deep/'.repeat(30)}${'x'.repeat(4200)}.txt`;
    for (const version of [2, 4]) {
      withVersion(fixture, version);
      const index = await parseIndex(read(fixture));
      const entry = makeEntry({
        path: long,
        mode: 0o100644,
        hash: 'c'.repeat(40),
        size: 1,
        lastModified: 5,
      });
      const bytes = await serializeIndex(setEntry(index, entry));
      const again = await parseIndex(bytes);
      expect(findEntries(again, long)).toHaveLength(1);
      expect(await serializeIndex(again)).toEqual(bytes);
    }
  });

  it('a merge-conflict index with stages 1, 2 and 3', async () => {
    const fixture = newRepo();
    fixture.commit('base', { 'f.txt': 'base\n', 'dir/g.txt': 'g\n' });
    fixture.git('switch', '-q', '-c', 'other');
    fixture.commit('other', { 'dir/g.txt': 'other\n' });
    fixture.git('switch', '-q', 'main');
    fixture.commit('main', { 'dir/g.txt': 'main\n' });
    expect(() => fixture.git('merge', 'other')).toThrow();
    const index = await expectRoundTrip(read(fixture));
    expect(findEntries(index, 'dir/g.txt').map((e) => e.stage)).toEqual([1, 2, 3]);
    withVersion(fixture, 4);
    await expectRoundTrip(read(fixture));
  });

  it('uses the injected Sha1 for the trailing checksum', async () => {
    const fixture = nestedRepo();
    const bytes = read(fixture);
    const spy = vi.fn(sha1);
    const index = await parseIndex(bytes, spy);
    expect(await serializeIndex(index, spy)).toEqual(bytes);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('parseIndex: bad bytes', () => {
  it('rejects a corrupt checksum, a short file, a bad signature and unknown versions', async () => {
    const fixture = nestedRepo();
    const bytes = read(fixture);
    const flipped = bytes.slice();
    flipped[flipped.length - 1] = (flipped[flipped.length - 1] ?? 0) ^ 0xff;
    await expect(parseIndex(flipped)).rejects.toBeInstanceOf(GitFormatError);
    await expect(parseIndex(bytes.subarray(0, 10))).rejects.toBeInstanceOf(
      GitFormatError,
    );
    await expect(parseIndex(bytes.subarray(0, bytes.length - 30))).rejects.toBeInstanceOf(
      GitFormatError,
    );
    for (const version of [1, 5]) {
      const bad = bytes.slice();
      new DataView(bad.buffer).setUint32(4, version);
      bad.set(
        createHash('sha1')
          .update(bad.subarray(0, bad.length - 20))
          .digest(),
        bad.length - 20,
      );
      await expect(parseIndex(bad)).rejects.toBeInstanceOf(GitFormatError);
    }
    const signature = bytes.slice();
    signature[0] = 0x58;
    await expect(parseIndex(signature)).rejects.toBeInstanceOf(GitFormatError);
  });
});

describe('the cache tree (TREE)', () => {
  it('is parsed fully and matches the trees git computed', async () => {
    const fixture = nestedRepo();
    const index = await parseIndex(read(fixture));
    const root = index.cacheTree!;
    expect(root.name).toBe('');
    expect(root.entryCount).toBe(9);
    expect(root.hash).toBe(fixture.git('rev-parse', 'HEAD^{tree}').trim());
    expect(root.children.map((c) => c.name).sort()).toEqual(['docs', 'src']);
    const src = root.children.find((c) => c.name === 'src')!;
    expect(src.entryCount).toBe(5);
    expect(src.hash).toBe(fixture.git('rev-parse', 'HEAD:src').trim());
    expect(src.children.map((c) => c.name).sort()).toEqual(['app', 'lib']);
    expect(src.children[0]!.children.map((c) => c.name)).toEqual(['util']);
  });

  it('invalidateTree marks the root and every folder of the path', async () => {
    const fixture = nestedRepo();
    const index = await parseIndex(read(fixture));
    const next = invalidateTree(index, 'src/app/util/strings.ts');
    const root = next.cacheTree!;
    const src = root.children.find((c) => c.name === 'src')!;
    const app = src.children.find((c) => c.name === 'app')!;
    const util = app.children.find((c) => c.name === 'util')!;
    for (const node of [root, src, app, util]) {
      expect(node.entryCount).toBe(-1);
      expect(node.hash).toBeNull();
    }
    expect(src.children.find((c) => c.name === 'lib')!.entryCount).toBe(1);
    expect(root.children.find((c) => c.name === 'docs')!.entryCount).toBe(2);
    // The input is not changed.
    expect(index.cacheTree!.entryCount).toBe(9);
    // An invalidated tree still serializes to something git reads.
    fixture.git('status', '--porcelain=v2');
  });

  it('setEntry and removeEntry invalidate the folders of the changed path', async () => {
    const fixture = nestedRepo();
    const index = await parseIndex(read(fixture));
    const entry = makeEntry({
      path: 'docs/guide/new.md',
      mode: 0o100644,
      hash: 'e'.repeat(40),
      size: 1,
      lastModified: 1_700_000_000_123,
    });
    const added = setEntry(index, entry);
    const docs = added.cacheTree!.children.find((c) => c.name === 'docs')!;
    expect(added.cacheTree!.entryCount).toBe(-1);
    expect(docs.entryCount).toBe(-1);
    expect(added.cacheTree!.children.find((c) => c.name === 'src')!.entryCount).toBe(5);
    const removed = removeEntry(index, 'src/lib/a.ts');
    expect(removed.cacheTree!.children.find((c) => c.name === 'src')!.entryCount).toBe(
      -1,
    );
    expect(removed.cacheTree!.children.find((c) => c.name === 'docs')!.entryCount).toBe(
      2,
    );
  });
});

describe('entries', () => {
  it('makeEntry has the size and the time of the file, and zero for the rest', () => {
    const entry = makeEntry({
      path: 'a/b.txt',
      mode: 0o100644,
      hash: 'a'.repeat(40),
      size: 12,
      lastModified: 1_700_000_001_250,
    });
    expect(entry).toMatchObject({
      path: 'a/b.txt',
      mode: 0o100644,
      hash: 'a'.repeat(40),
      size: 12,
      stage: 0,
      mtimeSec: 1_700_000_001,
      mtimeNsec: 250_000_000,
      ctimeSec: 0,
      ctimeNsec: 0,
      dev: 0,
      ino: 0,
      uid: 0,
      gid: 0,
      assumeValid: false,
      skipWorktree: false,
      intentToAdd: false,
    });
  });

  it('serializeIndex and makeEntry refuse an object id that is not 40 lowercase hex', async () => {
    for (const hash of ['abc', 'A'.repeat(40), 'a'.repeat(41), 'g'.repeat(40)]) {
      expect(() =>
        makeEntry({ path: 'a', mode: 0o100644, hash, size: 1, lastModified: 1 }),
      ).toThrow(/object id/);
    }
  });

  it('setEntry replaces the same path and stage, keeps the order, and returns a new index', async () => {
    const fixture = nestedRepo();
    const index = await parseIndex(read(fixture));
    const entry = makeEntry({
      path: 'src/app/main.ts',
      mode: 0o100644,
      hash: 'f'.repeat(40),
      size: 4,
      lastModified: 1_700_000_000_000,
    });
    const next = setEntry(index, entry);
    expect(next.entries).toHaveLength(9);
    expect(findEntries(next, 'src/app/main.ts')[0]!.hash).toBe('f'.repeat(40));
    expect(findEntries(index, 'src/app/main.ts')[0]!.hash).not.toBe('f'.repeat(40));
    const added = setEntry(
      index,
      makeEntry({
        path: 'aaa',
        mode: 0o100644,
        hash: 'f'.repeat(40),
        size: 0,
        lastModified: 1,
      }),
    );
    expect(added.entries.map((e) => e.path).slice(0, 2)).toEqual(['README.md', 'aaa']);
    expect(removeEntry(index, 'zzz.txt').entries).toHaveLength(8);
  });
});

describe('setEntry and conflict stages', () => {
  function conflicted(): GitFixture {
    const fixture = newRepo();
    fixture.commit('base', { 'f.txt': 'base\n', 'dir/g.txt': 'g\n' });
    fixture.git('switch', '-q', '-c', 'other');
    fixture.commit('other', { 'dir/g.txt': 'other\n' });
    fixture.git('switch', '-q', 'main');
    fixture.commit('main', { 'dir/g.txt': 'main\n' });
    expect(() => fixture.git('merge', 'other')).toThrow();
    return fixture;
  }
  const resolved = (hash: string, stage = 0) =>
    makeEntry({
      path: 'dir/g.txt',
      mode: 0o100644,
      hash,
      size: 9,
      lastModified: 1_700_000_000_000,
      stage,
    });

  it('a stage 0 entry drops the stages 1 to 3 of its path, as git add does', async () => {
    const fixture = conflicted();
    writeFileSync(join(fixture.dir, 'dir/g.txt'), 'resolved\n');
    const hash = fixture.git('hash-object', '-w', 'dir/g.txt').trim();
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const index = setEntry((await readIndex(git))!, resolved(hash));
    expect(findEntries(index, 'dir/g.txt').map((e) => e.stage)).toEqual([0]);
    expect((await writeIndex(git, index)).ok).toBe(true);
    await fixture.fromMemory(root);
    expect(fixture.git('ls-files', '-s', '-u').trim()).toBe('');
    fixture.git('fsck', '--strict');
    expect(fixture.git('status', '--porcelain=v2')).not.toMatch(/^u /m);
  });

  it('an entry with stage 1 to 3 drops the stage 0 entry of its path', async () => {
    const fixture = conflicted();
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const merged = setEntry((await readIndex(git))!, resolved('a'.repeat(40)));
    const index = setEntry(merged, resolved('b'.repeat(40), 2));
    expect(findEntries(index, 'dir/g.txt').map((e) => e.stage)).toEqual([2]);
  });
});

describe('the batch helpers (stage #4763, GW3)', () => {
  const entryAt = (path: string, hash: string, stage = 0) =>
    makeEntry({
      path,
      mode: 0o100644,
      hash,
      size: 3,
      lastModified: 1_700_000_000_000,
      stage,
    });
  const same = (a: GitIndex, b: GitIndex) => {
    expect(a.entries).toEqual(b.entries);
    expect(a.cacheTree).toEqual(b.cacheTree);
  };

  it('setEntries equals setEntry one by one: new, replaced and out of order paths', async () => {
    const index = await parseIndex(read(nestedRepo()));
    const first = index.entries[0];
    if (!first) throw new Error('empty index');
    const added = [
      entryAt('zz/last.txt', 'c'.repeat(40)),
      entryAt('src/app/new.ts', 'd'.repeat(40)),
      { ...first, hash: 'e'.repeat(40) },
      entryAt('0-first', 'f'.repeat(40)),
    ];
    same(
      setEntries(index, added),
      added.reduce((acc, entry) => setEntry(acc, entry), index),
    );
  });

  it('setEntries with nothing is the same index', async () => {
    const index = await parseIndex(read(nestedRepo()));
    expect(setEntries(index, [])).toBe(index);
    expect(removeEntries(index, [])).toBe(index);
  });

  it('removeEntries equals removeEntry one by one and invalidates their folders', async () => {
    const index = await parseIndex(read(nestedRepo()));
    const paths = index.entries.slice(0, 3).map((e) => e.path);
    same(
      removeEntries(index, paths),
      paths.reduce((acc, path) => removeEntry(acc, path), index),
    );
    expect(removeEntries(index, paths).entries).toHaveLength(index.entries.length - 3);
  });

  it('keeps the conflict rule of setEntry: stage 0 drops the stages, stages drop stage 0', async () => {
    const fixture = newRepo();
    fixture.commit('base', { 'f.txt': 'base\n', 'dir/g.txt': 'g\n' });
    fixture.git('switch', '-q', '-c', 'other');
    fixture.commit('other', { 'dir/g.txt': 'other\n' });
    fixture.git('switch', '-q', 'main');
    fixture.commit('main', { 'dir/g.txt': 'main\n' });
    expect(() => fixture.git('merge', 'other')).toThrow();
    const index = await parseIndex(read(fixture));
    const stage0 = entryAt('dir/g.txt', 'a'.repeat(40));
    same(setEntries(index, [stage0]), setEntry(index, stage0));
    expect(
      findEntries(setEntries(index, [stage0]), 'dir/g.txt').map((e) => e.stage),
    ).toEqual([0]);
    const staged = entryAt('f.txt', 'b'.repeat(40), 2);
    same(setEntries(index, [staged]), setEntry(index, staged));
    expect(findEntries(setEntries(index, [staged]), 'f.txt').map((e) => e.stage)).toEqual(
      [2],
    );
  });
});

describe('a path that is not UTF-8 (GW1 defect handled in GW3)', () => {
  it('parseIndex throws GitIndexPathError, a GitFormatError, and says nothing else', async () => {
    const fixture = newRepo();
    fixture.commit('files', { 'a.txt': 'a' });
    const bytes = read(fixture);
    // Rename `a.txt` to `a\xff.t`: same length, so the entry keeps its size and padding.
    const at = Buffer.from(bytes).indexOf(Buffer.from('a.txt'));
    expect(at).toBeGreaterThan(0);
    const bad = bytes.slice();
    bad[at + 1] = 0xff;
    bad.set(
      createHash('sha1')
        .update(bad.subarray(0, bad.length - 20))
        .digest(),
      bad.length - 20,
    );
    const error = await parseIndex(bad).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitIndexPathError);
    expect(error).toBeInstanceOf(GitFormatError);
  });
});

describe('writing through the app: git accepts the result', () => {
  for (const version of [2, 4]) {
    it(`adds and changes entries in a version ${version} index`, async () => {
      const fixture = nestedRepo();
      withVersion(fixture, version);
      // The new and the changed file are on disk with their blobs written, as the app does.
      writeFileSync(join(fixture.dir, 'docs/new file.md'), 'brand new\n');
      writeFileSync(join(fixture.dir, 'src/app/main.ts'), 'main changed\n');
      const added = fixture.git('hash-object', '-w', 'docs/new file.md').trim();
      const changed = fixture.git('hash-object', '-w', 'src/app/main.ts').trim();
      const root = await fixture.toMemory();
      const git = await gitDirOf(root);
      const read1 = await readIndex(git);
      expect(read1).not.toBeNull();
      const mtimeOf = (path: string): number => {
        const parts = path.split('/');
        let dir: MemoryDirectory = root;
        for (const part of parts.slice(0, -1)) dir = dir.dirs.get(part)!;
        return dir.modified.get(parts[parts.length - 1]!)!;
      };
      let index = read1!;
      index = setEntry(
        index,
        makeEntry({
          path: 'docs/new file.md',
          mode: 0o100644,
          hash: added,
          size: 10,
          lastModified: mtimeOf('docs/new file.md'),
        }),
      );
      index = setEntry(
        index,
        makeEntry({
          path: 'src/app/main.ts',
          mode: 0o100644,
          hash: changed,
          size: 13,
          lastModified: mtimeOf('src/app/main.ts'),
        }),
      );
      const result = await writeIndex(git, index);
      expect(result.ok).toBe(true);
      await fixture.fromMemory(root);
      fixture.git('fsck', '--strict');
      const lsFiles = fixture.git('ls-files', '-s');
      expect(lsFiles).toContain(`${added} 0\tdocs/new file.md`);
      expect(lsFiles).toContain(`${changed} 0\tsrc/app/main.ts`);
      // Git reads it as a version `version` index, and refreshes the entries once.
      expect(read(fixture)[7]).toBe(version);
      const first = fixture.git('status', '--porcelain=v2');
      expect(first).toMatch(/^1 A\. .* docs\/new file\.md$/m);
      expect(first).toMatch(/^1 M\. .* src\/app\/main\.ts$/m);
      fixture.git('update-index', '--refresh');
      const second = fixture.git('status', '--porcelain=v2');
      expect(second).toBe(first);
      expect(second).not.toMatch(/^1 \S[MD] /m);
      expect(second).not.toMatch(/^\?/m);
    });
  }

  it('removes an entry', async () => {
    const fixture = nestedRepo();
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const index = removeEntry((await readIndex(git))!, 'src/lib/a.ts');
    expect((await writeIndex(git, index)).ok).toBe(true);
    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict');
    expect(fixture.git('ls-files')).not.toContain('src/lib/a.ts');
    expect(fixture.git('status', '--porcelain=v2')).toMatch(
      /^1 D\. .* src\/lib\/a\.ts$/m,
    );
  });

  it('keeps stage entries and extended flags of what git wrote', async () => {
    const fixture = nestedRepo();
    fixture.git('update-index', '--skip-worktree', 'zzz.txt');
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const index = (await readIndex(git))!;
    expect(index.version).toBe(3);
    expect((await writeIndex(git, setEntry(index, index.entries[0]!))).ok).toBe(true);
    await fixture.fromMemory(root);
    expect(fixture.git('ls-files', '-t')).toMatch(/^S zzz\.txt$/m);
  });

  it('refuses to write when the index changed since it was read', async () => {
    const fixture = nestedRepo();
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const index = (await readIndex(git))!;
    git.files.set('index', new Blob([new Uint8Array(40)]));
    const result = await writeIndex(git, setEntry(index, index.entries[0]!));
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
  });

  it('refuses on index.lock and leaves the lock', async () => {
    const fixture = nestedRepo();
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    const index = (await readIndex(git))!;
    git.files.set('index.lock', new Blob(['git is busy']));
    const result = await writeIndex(git, index);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'index.lock' },
    });
    expect(await git.read('index.lock')).toBe('git is busy');
  });
});

describe('extensions', () => {
  it('drops UNTR on write and git still works', async () => {
    const fixture = nestedRepo();
    fixture.git('update-index', '--force-untracked-cache');
    writeFileSync(join(fixture.dir, 'untracked.txt'), 'u');
    fixture.git('status', '--porcelain');
    const bytes = read(fixture);
    const index = await parseIndex(bytes);
    expect(index.extensions).toContain('UNTR');
    expect(index.droppedExtensions.map((e) => e.signature)).toContain('UNTR');
    const written = await serializeIndex(index);
    const again = await parseIndex(written);
    expect(again.extensions).not.toContain('UNTR');
    expect(again.extensions).toContain('TREE');
    const root = await fixture.toMemory();
    const git = await gitDirOf(root);
    expect((await writeIndex(git, (await readIndex(git))!)).ok).toBe(true);
    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict');
    expect(fixture.git('status', '--porcelain=v2')).toMatch(/^\? untracked\.txt$/m);
  });

  it('drops FSMN, REUC, IEOT, EOIE and unknown optional extensions on write', async () => {
    const fixture = nestedRepo();
    let bytes = read(fixture);
    for (const signature of ['FSMN', 'REUC', 'IEOT', 'EOIE', 'ZZZZ']) {
      bytes = withExtension(bytes, signature, new Uint8Array([1, 2, 3, 4]));
    }
    const index = await parseIndex(bytes);
    expect(index.extensions).toEqual(['TREE', 'FSMN', 'REUC', 'IEOT', 'EOIE', 'ZZZZ']);
    expect(index.writeRefusal).toBeNull();
    const written = await serializeIndex(index);
    expect(written).toEqual(read(fixture));
  });

  it('refuses every write on link, sdir and an unknown required extension', async () => {
    const fixture = nestedRepo();
    const bytes = read(fixture);
    const cases: [string, string][] = [
      ['link', 'split-index'],
      ['sdir', 'sparse-index'],
      ['abcd', 'unknown-extension'],
    ];
    for (const [signature, reason] of cases) {
      const root = await fixture.toMemory();
      const git = await gitDirOf(root);
      const crafted = withExtension(bytes, signature, new Uint8Array(4));
      git.files.set('index', new Blob([crafted as Uint8Array<ArrayBuffer>]));
      const index = (await readIndex(git))!;
      expect(index.writeRefusal).toBe(reason);
      const result = await writeIndex(git, index);
      expect(result).toEqual({
        ok: false,
        refusal: { kind: 'unsupported-write', reason },
      });
      expect(new Uint8Array(await git.files.get('index')!.arrayBuffer())).toEqual(
        crafted,
      );
      expect(await git.read('index.lock')).toBeNull();
      await expect(serializeIndex(index)).rejects.toThrow();
    }
  });

  it('sees the link extension of a real split index', async () => {
    const fixture = nestedRepo();
    fixture.git('update-index', '--split-index');
    const index = await parseIndex(read(fixture));
    expect(index.extensions).toContain('link');
    expect(index.writeRefusal).toBe('split-index');
  });
});

describe('readIndex', () => {
  it('is null without an index file', async () => {
    const fixture = newRepo();
    const root = await fixture.toMemory();
    expect(await readIndex(await gitDirOf(root))).toBeNull();
  });
});
