import { DecompressionStream as NodeDecompressionStream } from 'node:stream/web';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { canInflate, inflate as defaultInflate } from '../../src/storage/git/inflate';
import { GitFormatError } from '../../src/storage/git/errors';
import { bytesToHex, parseCommit, parseTree } from '../../src/storage/git/objects';
import {
  DEFAULT_CACHE_LIMIT_BYTES,
  openGitRepo,
  type GitRepo,
  type OpenGitRepoResult,
} from '../../src/storage/git/repo';
import { MemoryDirectory } from './memoryFs';
import { buildDelta, buildPackIndex, copyOp } from '../support/gitBytes';
import { GitFixture, bigText } from '../support/gitFixture';

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function newRepo(options?: ConstructorParameters<typeof GitFixture>[0]): GitFixture {
  const repo = new GitFixture(options);
  fixtures.push(repo);
  return repo;
}

async function open(dir: MemoryDirectory, cacheLimitBytes?: number): Promise<GitRepo> {
  const result = await openGitRepo(dir, { inflate, cacheLimitBytes });
  if (result.status !== 'ok') throw new Error(`not ok: ${JSON.stringify(result)}`);
  return result.repo;
}

interface ListedObject {
  hash: string;
  type: 'commit' | 'tree' | 'blob' | 'tag';
}

function listObjects(repo: GitFixture): ListedObject[] {
  return repo
    .git('cat-file', '--batch-all-objects', '--batch-check=%(objectname) %(objecttype)')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, type] = line.split(' ');
      return { hash: hash!, type: type as ListedObject['type'] };
    });
}

/** Every object of the repository, read by the reader, equals what `git cat-file` prints. */
async function expectSameAsGit(repo: GitFixture, reader: GitRepo): Promise<number> {
  const objects = listObjects(repo);
  for (const { hash, type } of objects) {
    const object = await reader.readObject(hash);
    expect(object, hash).not.toBeNull();
    expect(object!.type, hash).toBe(type);
    const expected = repo.gitBytes('cat-file', type, hash);
    expect(bytesToHex(object!.content), hash).toBe(expected.toString('hex'));
  }
  return objects.length;
}

function seed(repo: GitFixture): { first: string; last: string } {
  const png = Uint8Array.from([137, 80, 78, 71, 0, 1, 2, 255, 254, 0, 13, 10, 26, 10]);
  const first = repo.commit('Old format', {
    'projeto/mapping.json': '{"schemaVersion":1}\n',
    'projeto/images/login.png': png,
    'README.md': 'readme\n',
    'big.txt': bigText(900),
  });
  repo.commit('Rename and delete', {
    'projeto/mapping.json': '{"schemaVersion":1,"x":1}\n',
  });
  repo.commit('Add banner', {
    'projeto/specs/ui.json': '{"id":"ui"}\n',
    'big.txt': bigText(900, { 5: 'changed five', 6: 'changed six' }),
  });
  const last = repo.commit('Edit again', {
    'big.txt': bigText(900, { 5: 'changed five', 6: 'changed six', 400: 'changed 400' }),
    'projeto/images/login.png': null,
  });
  return { first, last };
}

describe('openGitRepo: loose objects', () => {
  it('reads every object the same as `git cat-file`', async () => {
    const repo = newRepo();
    seed(repo);
    const reader = await open(await repo.toMemory());
    expect(await expectSameAsGit(repo, reader)).toBeGreaterThan(10);
  });

  it('reads a commit and a tree the way `git cat-file -p` prints them', async () => {
    const repo = newRepo();
    const { first } = seed(repo);
    const reader = await open(await repo.toMemory());

    const commit = await reader.readCommit(first);
    expect(commit?.parents).toEqual([]);
    expect(commit?.author).toEqual({
      name: 'Ana Souza',
      email: 'ana@example.com',
      timestamp: 1_700_000_000,
      timezone: '+0000',
    });
    expect(commit?.message).toBe('Old format\n');
    expect(commit?.tree).toBe(repo.git('rev-parse', `${first}^{tree}`).trim());

    const entries = await reader.readTree(commit!.tree);
    const printed = repo
      .git('cat-file', '-p', commit!.tree)
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [meta, name] = line.split('\t');
        const [mode, type, hash] = meta!.split(' ');
        return { mode: String(Number(mode)), name, hash, type };
      });
    expect(
      entries?.map((e) => ({
        mode: String(Number(e.mode)),
        name: e.name,
        hash: e.hash,
        type: e.type,
      })),
    ).toEqual(printed);
  });

  it('gives null for an object that is not there and reads a blob', async () => {
    const repo = newRepo();
    const { last } = seed(repo);
    const reader = await open(await repo.toMemory());
    expect(await reader.readObject('0'.repeat(40))).toBeNull();
    const tree = await reader.readTree((await reader.readCommit(last))!.tree);
    const readme = tree!.find((e) => e.name === 'README.md')!;
    expect(new TextDecoder().decode((await reader.readBlob(readme.hash))!)).toBe(
      'readme\n',
    );
  });

  it('a commit read matches `git log` on a merge with two parents', async () => {
    const repo = newRepo();
    repo.commit('base', { 'a.txt': 'a\n' });
    repo.git('switch', '-q', '-c', 'side');
    const side = repo.commit('side', { 'b.txt': 'b\n' });
    repo.git('switch', '-q', 'main');
    const main = repo.commit('main work', { 'c.txt': 'c\n' });
    repo.git('merge', '-q', '--no-ff', '-m', 'Merge side', 'side');
    const merge = repo.git('rev-parse', 'HEAD').trim();
    const reader = await open(await repo.toMemory());
    expect((await reader.readCommit(merge))?.parents).toEqual([main, side]);
  });
});

describe('openGitRepo: packed objects with deltas', () => {
  it('reads every object after `git gc --aggressive` (OFS_DELTA chains)', async () => {
    const repo = newRepo();
    for (let i = 0; i < 14; i++) {
      repo.commit(`c${i}`, {
        'big.txt': bigText(900, { [i]: `e${i}`, [i + 100]: `f${i}` }),
      });
    }
    repo.gc({ aggressive: true });
    expect(repo.git('count-objects', '-v')).toMatch(/^count: 0$/m);
    const verify = repo.git(
      'verify-pack',
      '-v',
      `${repo.dir}/.git/objects/pack/${packName(repo)}.idx`,
    );
    expect(verify).toMatch(/ \d+ [0-9a-f]{40}$/m); // a delta: depth + base hash
    const reader = await open(await repo.toMemory());
    expect(await expectSameAsGit(repo, reader)).toBeGreaterThan(28);
  });

  it('reads every object with REF_DELTA entries', async () => {
    const repo = newRepo();
    for (let i = 0; i < 14; i++) {
      repo.commit(`c${i}`, {
        'big.txt': bigText(900, { [i]: `e${i}`, [i + 100]: `f${i}` }),
      });
    }
    repo.gc({ aggressive: true, refDeltas: true });
    const reader = await open(await repo.toMemory());
    expect(await expectSameAsGit(repo, reader)).toBeGreaterThan(28);
  });

  it('reads a repository that has loose objects and a pack at the same time', async () => {
    const repo = newRepo();
    for (let i = 0; i < 6; i++)
      repo.commit(`c${i}`, { 'big.txt': bigText(500, { [i]: `e${i}` }) });
    repo.gc();
    repo.commit('after gc', { 'big.txt': bigText(500, { 1: 'later' }) });
    const reader = await open(await repo.toMemory());
    expect(await expectSameAsGit(repo, reader)).toBeGreaterThan(10);
  });

  it('reads a pack received by a clone', async () => {
    const source = newRepo();
    seed(source);
    const clone = source.shallowClone(2);
    fixtures.push(clone);
    const reader = await open(await clone.toMemory());
    // A shallow clone lacks the old history: every object it has is read like `git cat-file`.
    expect(await expectSameAsGit(clone, reader)).toBeGreaterThan(4);
  });

  it('gives the same bytes on a second read (cache) without touching the storage', async () => {
    const repo = newRepo();
    seed(repo);
    repo.gc();
    const reader = await open(await repo.toMemory());
    const { hash } = listObjects(repo).find((o) => o.type === 'blob')!;
    const a = await reader.readObject(hash);
    const reads = reader.stats.objectReads;
    const b = await reader.readObject(hash);
    expect(bytesToHex(b!.content)).toBe(bytesToHex(a!.content));
    expect(reader.stats.objectReads).toBe(reads);
    expect(reader.stats.cacheHits).toBe(1);
  });
});

function packName(repo: GitFixture): string {
  const idx = readdirSync(`${repo.dir}/.git/objects/pack`).find((n) =>
    n.endsWith('.idx'),
  );
  expect(idx).toBeDefined();
  return idx!.replace('.idx', '');
}

describe('openGitRepo: HEAD, refs and shallow', () => {
  it('reads HEAD through ref: and the loose ref', async () => {
    const repo = newRepo();
    const { last } = seed(repo);
    const reader = await open(await repo.toMemory());
    expect(await reader.readHead()).toEqual({ ref: 'refs/heads/main', hash: last });
    expect(await reader.resolveRef('refs/heads/main')).toBe(last);
    expect(await reader.resolveRef('refs/heads/nope')).toBeNull();
  });

  it('reads a detached HEAD', async () => {
    const repo = newRepo();
    const { first } = seed(repo);
    repo.git('checkout', '-q', '--detach', first);
    const reader = await open(await repo.toMemory());
    expect(await reader.readHead()).toEqual({ ref: null, hash: first });
  });

  it('reads a ref that lives only in packed-refs (and a tag)', async () => {
    const repo = newRepo();
    const { first, last } = seed(repo);
    repo.git('tag', 'v1', first);
    repo.git('branch', 'feature', first);
    repo.gc(); // packs the refs
    const memory = await repo.toMemory();
    const git = (await memory.getDirectoryHandle('.git')) as MemoryDirectory;
    const refs = (await git.getDirectoryHandle('refs')) as MemoryDirectory;
    const heads = (await refs.getDirectoryHandle('heads')) as MemoryDirectory;
    expect([...heads.files.keys()]).toEqual([]);
    expect(await memory.read('.git/packed-refs')).toContain('refs/heads/main');
    const reader = await open(memory);
    expect(await reader.resolveRef('refs/heads/main')).toBe(last);
    expect(await reader.resolveRef('refs/heads/feature')).toBe(first);
    expect(await reader.resolveRef('refs/tags/v1')).toBe(first);
    expect(await reader.readHead()).toEqual({ ref: 'refs/heads/main', hash: last });
  });

  it('an unborn branch has a ref but no hash', async () => {
    const repo = newRepo();
    const reader = await open(await repo.toMemory());
    expect(await reader.readHead()).toEqual({ ref: 'refs/heads/main', hash: null });
  });

  it('follows a symbolic ref (refs/remotes/origin/HEAD)', async () => {
    const repo = newRepo();
    const { last } = seed(repo);
    const memory = await repo.toMemory();
    memory.put('.git/refs/remotes/origin/main', `${last}\n`);
    memory.put('.git/refs/remotes/origin/HEAD', 'ref: refs/remotes/origin/main\n');
    const reader = await open(memory);
    expect(await reader.resolveRef('refs/remotes/origin/HEAD')).toBe(last);
  });

  it('reads .git/shallow', async () => {
    const source = newRepo();
    seed(source);
    const clone = source.shallowClone(2);
    fixtures.push(clone);
    const reader = await open(await clone.toMemory());
    const expected = readFileLines(`${clone.dir}/.git/shallow`);
    expect(expected.length).toBeGreaterThan(0);
    expect([...reader.shallow].sort()).toEqual(expected.sort());
    const full = await open(await source.toMemory());
    expect(full.shallow.size).toBe(0);
  });
});

function readFileLines(path: string): string[] {
  return readFileSync(path, 'utf8').split('\n').filter(Boolean);
}

describe('openGitRepo: results that are not a repository', () => {
  it('gives `none` for a folder without .git', async () => {
    const result = await openGitRepo(new MemoryDirectory('empty'), { inflate });
    expect(result).toEqual({ status: 'none' });
  });

  it('unsupported: worktree (.git is a file with gitdir:)', async () => {
    const dir = new MemoryDirectory('wt');
    dir.put('.git', 'gitdir: /somewhere/.git/worktrees/wt\n');
    expect(await openGitRepo(dir, { inflate })).toEqual({
      status: 'unsupported',
      reason: 'worktree',
    });
  });

  it('unsupported: alternates', async () => {
    const repo = newRepo();
    seed(repo);
    const memory = await repo.toMemory();
    memory.put('.git/objects/info/alternates', '/other/repo/objects\n');
    expect(await openGitRepo(memory, { inflate })).toEqual({
      status: 'unsupported',
      reason: 'alternates',
    });
  });

  it('unsupported: sha256 (a repository built with --object-format=sha256)', async () => {
    const repo = newRepo({ objectFormat: 'sha256' });
    repo.commit('first', { 'a.txt': 'a\n' });
    const result = await openGitRepo(await repo.toMemory(), { inflate });
    expect(result).toEqual({ status: 'unsupported', reason: 'sha256' });
  });

  it('unsupported: sha256 (a detached HEAD with a 64-character hash)', async () => {
    const dir = new MemoryDirectory('r');
    dir.put('.git/HEAD', `${'a'.repeat(64)}\n`);
    expect(await openGitRepo(dir, { inflate })).toEqual({
      status: 'unsupported',
      reason: 'sha256',
    });
  });

  it('unsupported: index-v1 (a pack written with pack.indexVersion=1)', async () => {
    const repo = newRepo();
    seed(repo);
    repo.gc({ indexVersion: 1 });
    const result: OpenGitRepoResult = await openGitRepo(await repo.toMemory(), {
      inflate,
    });
    expect(result).toEqual({ status: 'unsupported', reason: 'index-v1' });
  });

  it('never throws to the caller for any of them', async () => {
    const dir = new MemoryDirectory('x');
    dir.put('.git/HEAD', 'ref: refs/heads/main\n');
    dir.put('.git/objects/info/alternates', 'x\n');
    await expect(openGitRepo(dir, { inflate })).resolves.toMatchObject({
      status: 'unsupported',
    });
  });
});

describe('a damaged repository gives typed errors', () => {
  it('a loose object that is not zlib throws a GitFormatError', async () => {
    const repo = newRepo();
    const { last } = seed(repo);
    const memory = await repo.toMemory();
    memory.put(`.git/objects/${last.slice(0, 2)}/${last.slice(2)}`, 'not zlib at all');
    const reader = await open(memory);
    await expect(reader.readObject(last)).rejects.toBeInstanceOf(GitFormatError);
  });

  it('the default inflate turns a corrupt stream into a GitFormatError', async () => {
    vi.stubGlobal('DecompressionStream', NodeDecompressionStream);
    try {
      await expect(
        defaultInflate(Uint8Array.from([1, 2, 3, 4, 5])),
      ).rejects.toBeInstanceOf(GitFormatError);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  const BLOB = 'aa'.repeat(20);
  const DELTA = 'bb'.repeat(20);

  /** A pack of two entries: a blob "hello" and an OFS_DELTA on it with the given distance back. */
  async function syntheticPack(
    distance: (blobLength: number) => number,
  ): Promise<GitRepo> {
    const blob = new Uint8Array(deflateSync(Buffer.from('hello')));
    const blobEntry = Uint8Array.from([0x35, ...blob]); // blob, size 5
    const rawDelta = buildDelta(5, 5, copyOp(0, 5));
    const payload = new Uint8Array(deflateSync(Buffer.from(rawDelta)));
    const deltaEntry = Uint8Array.from([
      0x60 | rawDelta.length,
      distance(blobEntry.length),
      ...payload,
    ]);
    const header = Uint8Array.from([0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 2]);
    const pack = new Uint8Array([
      ...header,
      ...blobEntry,
      ...deltaEntry,
      ...new Array<number>(20).fill(0),
    ]);
    const index = buildPackIndex([
      { hash: BLOB, offset: header.length },
      { hash: DELTA, offset: header.length + blobEntry.length },
    ]);
    const dir = new MemoryDirectory('r');
    dir.put('.git/HEAD', 'ref: refs/heads/main\n');
    const packDir = (await (
      await dir.getDirectoryHandle('.git', { create: true })
    ).getDirectoryHandle('objects', { create: true })) as MemoryDirectory;
    const inner = (await packDir.getDirectoryHandle('pack', {
      create: true,
    })) as MemoryDirectory;
    inner.files.set('pack-x.pack', new Blob([pack]));
    inner.files.set('pack-x.idx', new Blob([index.slice()]));
    return open(dir);
  }

  it('the synthetic pack reads when the distance is right (so the helper itself is sound)', async () => {
    const reader = await syntheticPack((blobLength) => blobLength);
    const object = await reader.readObject(DELTA);
    expect(new TextDecoder().decode(object!.content)).toBe('hello');
  });

  it('an OFS_DELTA whose distance points before the pack throws, not reads another entry', async () => {
    const reader = await syntheticPack(() => 100);
    await expect(reader.readObject(DELTA)).rejects.toThrow(/OFS_DELTA/);
  });

  it('an OFS_DELTA with a zero distance throws at once, not after thousands of rounds', async () => {
    const reader = await syntheticPack(() => 0);
    const started = Date.now();
    await expect(reader.readObject(DELTA)).rejects.toThrow(/OFS_DELTA/);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('a transient failure is not remembered', () => {
  it('a pack index that fails to read once is read again on the next lookup', async () => {
    const repo = newRepo();
    seed(repo);
    repo.gc();
    const memory = await repo.toMemory();
    const objects = (await (
      await memory.getDirectoryHandle('.git')
    ).getDirectoryHandle('objects')) as MemoryDirectory;
    const packDir = (await objects.getDirectoryHandle('pack')) as MemoryDirectory;
    const original = packDir.getFileHandle.bind(packDir);
    let idxCalls = 0;
    // The first call is the check at open; the second is the whole-index read, which fails once.
    packDir.getFileHandle = async (name, options) => {
      if (name.endsWith('.idx') && ++idxCalls === 2) {
        throw new DOMException('locked', 'NotReadableError');
      }
      return original(name, options);
    };
    const reader = await open(memory);
    const { hash } = listObjects(repo).find((o) => o.type === 'blob')!;
    await expect(reader.readObject(hash)).rejects.toThrow();
    expect((await reader.readObject(hash))?.type).toBe('blob');
  });
});

describe('the LRU cache', () => {
  it('the default budget is 32 MB', () => {
    expect(DEFAULT_CACHE_LIMIT_BYTES).toBe(32 * 1024 * 1024);
  });

  it('keeps under the budget with blobs larger than it', async () => {
    const repo = newRepo();
    const files: Record<string, string> = {};
    for (let i = 0; i < 4; i++) files[`blob${i}.txt`] = `${i}`.repeat(30_000);
    repo.commit('blobs', files);
    const budget = 70_000; // fits two 30 KB blobs, not four
    const reader = await open(await repo.toMemory(), budget);
    const blobs = listObjects(repo).filter((o) => o.type === 'blob');
    for (const { hash } of blobs) {
      await reader.readObject(hash);
      expect(reader.stats.cacheBytes).toBeLessThanOrEqual(budget);
    }
    expect(reader.stats.cacheBytes).toBeGreaterThan(0);
  });

  it('does not cache an object larger than the whole budget, but still returns it', async () => {
    const repo = newRepo();
    repo.commit('big', { 'big.txt': 'x'.repeat(50_000) });
    const reader = await open(await repo.toMemory(), 10_000);
    const { hash } = listObjects(repo).find((o) => o.type === 'blob')!;
    const object = await reader.readObject(hash);
    expect(object?.content.length).toBe(50_000);
    expect(reader.stats.cacheBytes).toBeLessThanOrEqual(10_000);
    const again = await reader.readObject(hash);
    expect(again?.content.length).toBe(50_000);
    expect(reader.stats.cacheHits).toBe(0);
  });

  it('evicts the least recently used first', async () => {
    const repo = newRepo();
    repo.commit('three', {
      'a.txt': 'a'.repeat(20_000),
      'b.txt': 'b'.repeat(20_000),
      'c.txt': 'c'.repeat(20_000),
    });
    const [a, b, c] = listObjects(repo).filter((o) => o.type === 'blob');
    const reader = await open(await repo.toMemory(), 45_000); // two blobs fit
    await reader.readObject(a!.hash);
    await reader.readObject(b!.hash);
    await reader.readObject(a!.hash); // a is the most recent now
    await reader.readObject(c!.hash); // evicts b
    const hits = reader.stats.cacheHits;
    await reader.readObject(a!.hash);
    expect(reader.stats.cacheHits).toBe(hits + 1);
    await reader.readObject(b!.hash);
    expect(reader.stats.cacheHits).toBe(hits + 1); // b was evicted: read again
  });
});

describe('the default inflate (DecompressionStream)', () => {
  // jsdom has no `DecompressionStream`: the tests give it the one from Node (the browser has it).
  const withNative = (run: () => Promise<void>) => async () => {
    vi.stubGlobal('DecompressionStream', NodeDecompressionStream);
    try {
      await run();
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it(
    'inflates a zlib stream',
    withNative(async () => {
      expect(canInflate()).toBe(true);
      const text = 'hello hello hello hello';
      const out = await defaultInflate(new Uint8Array(deflateSync(Buffer.from(text))));
      expect(new TextDecoder().decode(out)).toBe(text);
    }),
  );

  it(
    'inflates more than one chunk',
    withNative(async () => {
      const big = Buffer.from(Array.from({ length: 400_000 }, (_, i) => (i * 31) % 251));
      const out = await defaultInflate(new Uint8Array(deflateSync(big)));
      expect(Buffer.from(out).equals(big)).toBe(true);
    }),
  );

  it(
    'rejects data that is not zlib',
    withNative(async () => {
      await expect(defaultInflate(Uint8Array.from([1, 2, 3, 4, 5]))).rejects.toThrow();
    }),
  );

  it('canInflate is false without DecompressionStream', () => {
    expect(canInflate()).toBe(false);
  });

  it(
    'openGitRepo works with the default inflate on a real repository',
    withNative(async () => {
      const repo = newRepo();
      const { last } = seed(repo);
      repo.gc();
      const result = await openGitRepo(await repo.toMemory());
      expect(result.status).toBe('ok');
      if (result.status !== 'ok') return;
      expect((await result.repo.readCommit(last))?.message).toBe('Edit again\n');
      const commit = parseCommit((await result.repo.readObject(last))!.content);
      expect(
        parseTree((await result.repo.readObject(commit.tree))!.content).length,
      ).toBeGreaterThan(0);
    }),
  );
});

describe('the reader stays inside the CSP', () => {
  it('uses no network, eval, worker, innerHTML or inline style in src/storage/git/', () => {
    const dir = `${process.cwd()}/src/storage/git/`;
    const forbidden = [
      /\bfetch\s*\(/,
      /\beval\s*\(/,
      /new\s+Function\b/,
      /\bWorker\b/,
      /\binnerHTML\b/,
      /\bouterHTML\b/,
      /setAttribute\s*\(\s*['"]style['"]/,
      /XMLHttpRequest|WebSocket/,
    ];
    const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const code = readFileSync(`${dir}${file}`, 'utf8').replace(/\/\/.*$/gm, '');
      for (const pattern of forbidden)
        expect(code, `${file} ${pattern}`).not.toMatch(pattern);
    }
  });
});

describe('readGitFile', () => {
  it('reads a file under .git and gives null for a missing or unsafe path', async () => {
    const repo = newRepo();
    repo.commit('one', { 'a.txt': 'a\n' });
    const memory = await repo.toMemory();
    memory.put('.git/lfs/objects/aa/bb/object', 'bytes');
    const reader = await open(memory);
    const file = await reader.readGitFile(['lfs', 'objects', 'aa', 'bb', 'object']);
    expect(await file?.text()).toBe('bytes');
    expect(await reader.readGitFile(['lfs', 'objects', 'aa', 'bb', 'none'])).toBeNull();
    expect(await reader.readGitFile(['lfs', 'nodir', 'x'])).toBeNull();
    expect(await reader.readGitFile(['..', 'a.txt'])).toBeNull();
    expect(await reader.readGitFile(['lfs', '', 'x'])).toBeNull();
    expect(await reader.readGitFile([])).toBeNull();
  });
});

describe('readSmallBlob', () => {
  /** Incompressible bytes (a fixed linear generator), so a stored object is as big as its content. */
  function noise(length: number): Uint8Array {
    const out = new Uint8Array(length);
    let state = 12345;
    for (let i = 0; i < length; i++) {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      out[i] = (state >> 16) & 255;
    }
    return out;
  }

  /** `open` with an inflater that counts its calls: a large blob must not reach it. */
  async function openCounting(dir: MemoryDirectory): Promise<{
    reader: GitRepo;
    inflates: () => number;
  }> {
    let calls = 0;
    const counting = async (bytes: Uint8Array) => {
      calls++;
      return inflate(bytes);
    };
    const result = await openGitRepo(dir, { inflate: counting });
    if (result.status !== 'ok') throw new Error('not ok');
    return { reader: result.repo, inflates: () => calls };
  }

  function blobHash(repo: GitFixture, path: string): string {
    return repo.git('rev-parse', `HEAD:${path}`).trim();
  }

  const SMALL = new TextEncoder().encode('small blob\n');

  function seedBlobs(repo: GitFixture): void {
    repo.commit('blobs', { 'small.txt': SMALL, 'large.bin': noise(5000) });
  }

  it('a loose small blob gives its bytes and a loose large one gives large without inflating', async () => {
    const repo = newRepo();
    seedBlobs(repo);
    const { reader, inflates } = await openCounting(await repo.toMemory());
    const large = await reader.readSmallBlob(blobHash(repo, 'large.bin'), 1024);
    expect(large).toBe('large');
    expect(inflates()).toBe(0);
    expect(reader.stats.objectReads).toBe(0);
    expect(reader.stats.cacheBytes).toBe(0);

    const small = await reader.readSmallBlob(blobHash(repo, 'small.txt'), 1024);
    expect(small).toEqual(SMALL);
    expect(reader.stats.objectReads).toBe(1);
  });

  it('a packed plain large blob gives large with no inflate, a packed small one gives its bytes', async () => {
    const repo = newRepo();
    seedBlobs(repo);
    repo.gc();
    const { reader, inflates } = await openCounting(await repo.toMemory());
    expect(await reader.readSmallBlob(blobHash(repo, 'large.bin'), 1024)).toBe('large');
    expect(inflates()).toBe(0);
    expect(reader.stats.objectReads).toBe(0);
    expect(reader.stats.cacheBytes).toBe(0);

    expect(await reader.readSmallBlob(blobHash(repo, 'small.txt'), 1024)).toEqual(SMALL);
    expect(reader.stats.objectReads).toBe(1);
  });

  it('decides by the size alone: a blob of exactly maxBytes is small, one byte more is large', async () => {
    const repo = newRepo();
    repo.commit('sizes', { 'exact.bin': noise(100), 'over.bin': noise(101) });
    repo.gc();
    const reader = await open(await repo.toMemory());
    expect(await reader.readSmallBlob(blobHash(repo, 'exact.bin'), 100)).toEqual(
      noise(100),
    );
    expect(await reader.readSmallBlob(blobHash(repo, 'over.bin'), 100)).toBe('large');
  });

  it('a loose blob a little over maxBytes is still read and judged by its length', async () => {
    const repo = newRepo();
    repo.commit('sizes', { 'near.bin': noise(110) });
    const { reader } = await openCounting(await repo.toMemory());
    // The stored size is within `maxBytes + 64`, so it is inflated and measured exactly.
    expect(await reader.readSmallBlob(blobHash(repo, 'near.bin'), 100)).toBe('large');
    expect(reader.stats.objectReads).toBe(1);
  });

  it('a cached blob is answered by its length', async () => {
    const repo = newRepo();
    seedBlobs(repo);
    const reader = await open(await repo.toMemory());
    const hash = blobHash(repo, 'small.txt');
    await reader.readBlob(hash);
    const reads = reader.stats.objectReads;
    expect(await reader.readSmallBlob(hash, 1024)).toEqual(SMALL);
    expect(await reader.readSmallBlob(hash, 4)).toBe('large');
    expect(reader.stats.objectReads).toBe(reads);
    expect(reader.stats.cacheHits).toBe(2);
  });

  it('gives null for a missing hash and for one that is not a hash', async () => {
    const repo = newRepo();
    seedBlobs(repo);
    repo.gc();
    const reader = await open(await repo.toMemory());
    expect(await reader.readSmallBlob('cd'.repeat(20), 1024)).toBeNull();
    expect(await reader.readSmallBlob('not-a-hash', 1024)).toBeNull();
  });

  const BASE = 'aa'.repeat(20);
  const DELTA = 'bb'.repeat(20);

  /** A pack of a "hello" blob and an OFS_DELTA on it that repeats it `repeat` times. */
  async function deltaPack(repeat: number): Promise<{
    reader: GitRepo;
    inflates: () => number;
  }> {
    const blobEntry = Uint8Array.from([
      0x35,
      ...new Uint8Array(deflateSync(Buffer.from('hello'))),
    ]);
    const rawDelta = buildDelta(
      5,
      5 * repeat,
      ...Array.from({ length: repeat }, () => copyOp(0, 5)),
    );
    const payload = new Uint8Array(deflateSync(Buffer.from(rawDelta)));
    // The size of the delta as a pack entry header: type 6 (ofs-delta), then 7-bit groups.
    const sizeBytes: number[] = [];
    let rest = rawDelta.length >> 4;
    sizeBytes.push(0x60 | (rawDelta.length & 15) | (rest > 0 ? 0x80 : 0));
    while (rest > 0) {
      sizeBytes.push((rest & 0x7f) | (rest >> 7 > 0 ? 0x80 : 0));
      rest >>= 7;
    }
    expect(blobEntry.length).toBeLessThan(128);
    const deltaEntry = Uint8Array.from([...sizeBytes, blobEntry.length, ...payload]);
    const head = Uint8Array.from([0x50, 0x41, 0x43, 0x4b, 0, 0, 0, 2, 0, 0, 0, 2]);
    const pack = new Uint8Array([
      ...head,
      ...blobEntry,
      ...deltaEntry,
      ...new Array<number>(20).fill(0),
    ]);
    const index = buildPackIndex([
      { hash: BASE, offset: head.length },
      { hash: DELTA, offset: head.length + blobEntry.length },
    ]);
    const dir = new MemoryDirectory('r');
    dir.put('.git/HEAD', 'ref: refs/heads/main\n');
    const objects = (await (
      await dir.getDirectoryHandle('.git', { create: true })
    ).getDirectoryHandle('objects', { create: true })) as MemoryDirectory;
    const packs = (await objects.getDirectoryHandle('pack', {
      create: true,
    })) as MemoryDirectory;
    packs.files.set('pack-x.pack', new Blob([pack]));
    packs.files.set('pack-x.idx', new Blob([index.slice()]));
    return openCounting(dir);
  }

  it('a delta whose result is small is read and returned', async () => {
    const { reader } = await deltaPack(1);
    const content = await reader.readSmallBlob(DELTA, 1024);
    expect(new TextDecoder().decode(content as Uint8Array)).toBe('hello');
    expect(reader.stats.objectReads).toBe(1);
  });

  it('a delta whose result is large gives large: only the delta is inflated, no object is read', async () => {
    const { reader, inflates } = await deltaPack(400); // result 2000 bytes, delta well under 64 KiB
    expect(await reader.readSmallBlob(DELTA, 1024)).toBe('large');
    expect(inflates()).toBe(1);
    expect(reader.stats.objectReads).toBe(0);
    expect(reader.stats.cacheBytes).toBe(0);
  });
});

describe('stamp', () => {
  async function opened() {
    const repo = newRepo();
    seed(repo);
    const memory = await repo.toMemory();
    return { repo, memory, reader: await open(memory) };
  }

  it('is the same while nothing changes, and reading objects does not change it', async () => {
    const { repo, reader } = await opened();
    const before = await reader.stamp();
    expect(await reader.stamp()).toBe(before);
    const { hash } = await reader.readHead();
    await reader.readCommit(hash as string);
    await reader.readObject(hash as string);
    expect(await reader.stamp()).toBe(before);
    expect(repo.git('status', '--short')).toBe('');
  });

  it('changes after a new commit', async () => {
    const { repo, memory, reader } = await opened();
    const before = await reader.stamp();
    repo.commit('One more', { 'projeto/mapping.json': '{"schemaVersion":1,"y":2}\n' });
    await repo.syncInto(memory);
    expect(await reader.stamp()).not.toBe(before);
  });

  it('changes after a branch switch', async () => {
    const { repo, memory, reader } = await opened();
    repo.git('branch', 'other', 'HEAD~2');
    await repo.syncInto(memory);
    const before = await reader.stamp();
    repo.git('checkout', '-q', 'other');
    await repo.syncInto(memory);
    expect(await reader.stamp()).not.toBe(before);
  });

  it('changes after git gc, which packs the objects and the refs', async () => {
    const { repo, memory, reader } = await opened();
    const before = await reader.stamp();
    repo.gc();
    await repo.syncInto(memory);
    expect(await reader.stamp()).not.toBe(before);
  });

  it('changes after git pack-refs even though HEAD resolves to the same commit', async () => {
    const { repo, memory, reader } = await opened();
    const before = await reader.stamp();
    repo.git('pack-refs', '--all', '--prune');
    await repo.syncInto(memory);
    expect(await reader.stamp()).not.toBe(before);
  });

  it('changes when MERGE_HEAD appears and again when it goes away (decision 28)', async () => {
    const { memory, reader } = await opened();
    const { hash } = await reader.readHead();
    const before = await reader.stamp();
    memory.put('.git/MERGE_HEAD', `${hash as string}\n`);
    const during = await reader.stamp();
    expect(during).not.toBe(before);
    const git = (await memory.getDirectoryHandle('.git')) as MemoryDirectory;
    await git.removeEntry('MERGE_HEAD');
    expect(await reader.stamp()).toBe(before);
  });

  it('reads the hash HEAD resolves to fresh, not from the memoized packed-refs', async () => {
    const repo = newRepo();
    seed(repo);
    repo.git('pack-refs', '--all', '--prune');
    const memory = await repo.toMemory();
    const reader = await open(memory);
    await reader.readHead(); // memoizes packed-refs
    const before = await reader.stamp();
    repo.commit('After pack', { 'projeto/mapping.json': '{"schemaVersion":1,"z":3}\n' });
    await repo.syncInto(memory);
    expect(await reader.stamp()).not.toBe(before);
  });
});
