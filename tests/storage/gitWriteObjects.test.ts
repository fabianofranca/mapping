import { webcrypto } from 'node:crypto';
import { CompressionStream as NodeCompressionStream } from 'node:stream/web';
import { inflateSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bytesToHex, parseCommit } from '../../src/storage/git/objects';
import { openGitRepo, type GitRepo } from '../../src/storage/git/repo';
import {
  writeBlob,
  writeCommit,
  writeObjects,
  writeTree,
} from '../../src/storage/git/writeObjects';
import { deflate as nativeDeflate } from '../../src/storage/git/deflate';
import type { MemoryDirectory } from './memoryFs';
import { GitFixture } from '../support/gitFixture';

const enc = new TextEncoder();

// jsdom has neither `crypto.subtle` nor `CompressionStream`: the tests give it Node's (the browser has them).
beforeAll(() => {
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('CompressionStream', NodeCompressionStream);
});
afterAll(() => vi.unstubAllGlobals());
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));
const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function newFixture(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  return fixture;
}

async function open(root: MemoryDirectory, throwing = false): Promise<GitRepo> {
  const result = await openGitRepo(root, {
    inflate: throwing
      ? async () => {
          throw new Error('inflate must not be called');
        }
      : inflate,
  });
  if (result.status !== 'ok') throw new Error(`not ok: ${result.status}`);
  return result.repo;
}

async function emptyRepo(): Promise<{
  fixture: GitFixture;
  root: MemoryDirectory;
  repo: GitRepo;
}> {
  const fixture = newFixture();
  const root = await fixture.toMemory();
  return { fixture, root, repo: await open(root) };
}

describe('writeObjects against real git', () => {
  it('writes a blob, a tree and a commit with the hashes git gives, and fsck accepts them', async () => {
    // Real git builds the reference commit with the fixture's fixed identity and date.
    const reference = newFixture();
    const commitHash = reference.commit('first', {
      'a.txt': 'hello\n',
      'sub/b.txt': 'inner\n',
    });
    const rootTree = reference.git('rev-parse', 'HEAD^{tree}').trim();
    const subTree = reference.git('rev-parse', 'HEAD:sub').trim();
    const blobA = reference.git('rev-parse', 'HEAD:a.txt').trim();

    const { fixture, root, repo } = await emptyRepo();
    const git = repo.gitDir;
    expect(await writeBlob(git, repo, enc.encode('hello\n'))).toBe(blobA);
    const blobB = await writeBlob(git, repo, enc.encode('inner\n'));
    expect(
      await writeTree(git, repo, [{ mode: '100644', name: 'b.txt', hash: blobB }]),
    ).toBe(subTree);
    const tree = await writeTree(git, repo, [
      { mode: '40000', name: 'sub', hash: subTree },
      { mode: '100644', name: 'a.txt', hash: blobA },
    ]);
    expect(tree).toBe(rootTree);
    const who = {
      name: 'Ana Souza',
      email: 'ana@example.com',
      timestamp: 1_700_000_000,
      timezone: '+0000',
    };
    const commit = await writeCommit(git, repo, {
      tree,
      parents: [],
      author: who,
      committer: who,
      message: 'first',
    });
    expect(commit).toBe(commitHash);

    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('cat-file', '-p', commit)).toContain(`tree ${tree}`);
    expect(fixture.git('cat-file', '-p', blobA)).toBe('hello\n');
    expect(fixture.git('cat-file', '-p', tree)).toContain('040000 tree');
  });

  it('writes a commit with a parent and a negative timezone that fsck accepts', async () => {
    const { fixture, root, repo } = await emptyRepo();
    const git = repo.gitDir;
    const blob = await writeBlob(git, repo, enc.encode('x'));
    const tree = await writeTree(git, repo, [{ mode: '100644', name: 'x', hash: blob }]);
    const who = {
      name: 'Bob',
      email: 'b@example.com',
      timestamp: 1_700_000_000,
      timezone: '-0300',
    };
    const first = await writeCommit(git, repo, {
      tree,
      parents: [],
      author: who,
      committer: who,
      message: 'one',
    });
    const second = await writeCommit(git, repo, {
      tree,
      parents: [first],
      author: who,
      committer: who,
      message: 'two\n',
    });
    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict', '--no-dangling');
    const printed = fixture.git('cat-file', '-p', second);
    expect(printed).toContain(`parent ${first}`);
    expect(printed).toContain('Bob <b@example.com> 1700000000 -0300');
    expect(parseCommit(fixture.gitBytes('cat-file', 'commit', second)).message).toBe(
      'two\n',
    );
  });

  it('does not write an object that is already packed, or a duplicate in the list', async () => {
    const fixture = newFixture();
    fixture.commit('c', { 'p.txt': 'packed\n' });
    fixture.git('gc', '-q');
    const root = await fixture.toMemory();
    const repo = await open(root);
    const packedBlob = fixture.git('rev-parse', 'HEAD:p.txt').trim();
    const fresh = enc.encode('fresh\n');
    const result = await writeObjects(repo.gitDir, repo, [
      { type: 'blob', content: enc.encode('packed\n') },
      { type: 'blob', content: fresh },
      { type: 'blob', content: fresh },
    ]);
    expect(result.written).toHaveLength(1);
    expect(result.skipped).toHaveLength(2);
    expect(result.hashes[0]).toBe(packedBlob);
    expect(result.hashes[1]).toBe(result.hashes[2]);
    // Nothing for the packed blob was created loose.
    const loose = (await root.getDirectoryHandle('.git')) as MemoryDirectory;
    const objects = (await loose.getDirectoryHandle('objects')) as MemoryDirectory;
    expect(
      objects.dirs.has(packedBlob.slice(0, 2)) &&
        (objects.dirs.get(packedBlob.slice(0, 2)) as MemoryDirectory).files.has(
          packedBlob.slice(2),
        ),
    ).toBe(false);
    await fixture.fromMemory(root);
    fixture.git('fsck', '--strict', '--no-dangling');
    expect(fixture.git('cat-file', '-p', result.hashes[1]!)).toBe('fresh\n');
  });

  it('writes a second time nothing', async () => {
    const { repo } = await emptyRepo();
    const object = { type: 'blob' as const, content: enc.encode('once') };
    expect((await writeObjects(repo.gitDir, repo, [object])).written).toHaveLength(1);
    const again = await writeObjects(repo.gitDir, repo, [object]);
    expect(again.written).toHaveLength(0);
    expect(again.skipped).toHaveLength(1);
  });

  it('uses the injected sha1 and deflate', async () => {
    const { repo } = await emptyRepo();
    const sha1 = vi.fn(async () => new Uint8Array(20).fill(0x11));
    const deflate = vi.fn(nativeDeflate);
    const result = await writeObjects(
      repo.gitDir,
      repo,
      [{ type: 'blob', content: enc.encode('z') }],
      { sha1, deflate },
    );
    expect(result.hashes).toEqual(['11'.repeat(20)]);
    expect(sha1).toHaveBeenCalled();
    expect(deflate).toHaveBeenCalledTimes(1);
    const folder = await repo.gitDir.getDirectoryHandle('objects');
    const sub = await folder.getDirectoryHandle('11');
    const file = await (await sub.getFileHandle('11'.repeat(19))).getFile();
    const bytes = inflateSync(new Uint8Array(await file.arrayBuffer()));
    expect(new TextDecoder().decode(bytes)).toBe('blob 1\0z');
  });
});

describe('GitRepo.hasObject', () => {
  it('is true for loose and packed objects, false for missing, with no inflate or read', async () => {
    const fixture = newFixture();
    fixture.commit('one', { 'a.txt': 'a\n' });
    fixture.git('gc', '-q');
    fixture.commit('two', { 'b.txt': 'b\n' });
    const root = await fixture.toMemory();
    const repo = await open(root, true);
    const packed = fixture.git('rev-parse', 'HEAD~1:a.txt').trim();
    const loose = fixture.git('rev-parse', 'HEAD:b.txt').trim();
    expect(await repo.hasObject(packed)).toBe(true);
    expect(await repo.hasObject(loose)).toBe(true);
    expect(await repo.hasObject('f'.repeat(40))).toBe(false);
    expect(await repo.hasObject('not a hash')).toBe(false);
    expect(repo.stats.objectReads).toBe(0);
    expect(bytesToHex(new Uint8Array([1]))).toBe('01');
  });
});

describe('a failed write', () => {
  it('leaves no object file behind (an empty one would corrupt the repository)', async () => {
    const { root, repo } = await emptyRepo();
    const git = await root.getDirectoryHandle('.git');
    // A folder made after this inherits the failure: the object's `ce/` folder fails its write.
    ((await git.getDirectoryHandle('objects')) as MemoryDirectory).failWrites = new Error(
      'disk full',
    );
    await expect(writeBlob(repo.gitDir, repo, enc.encode('hello\n'))).rejects.toThrow();
    const hash = 'ce013625030ba8dba906f756967f9e9ca394464a';
    expect(await repo.hasObject(hash)).toBe(false);
    expect(
      await root.read(`.git/objects/${hash.slice(0, 2)}/${hash.slice(2)}`),
    ).toBeNull();
  });

  it('keeps a valid loose object that was already there when the write fails', async () => {
    const { root, repo } = await emptyRepo();
    const git = await root.getDirectoryHandle('.git');
    const objects = (await git.getDirectoryHandle('objects')) as MemoryDirectory;
    const hash = 'ce013625030ba8dba906f756967f9e9ca394464a';
    const folder = (await objects.getDirectoryHandle('ce', {
      create: true,
    })) as MemoryDirectory;
    const valid = await nativeDeflate(enc.encode('blob 6\0hello\n'));
    folder.files.set(hash.slice(2), new Blob([valid as Uint8Array<ArrayBuffer>]));
    folder.failWrites = new Error('disk full');
    const blind = { hasObject: async () => false };
    await expect(writeBlob(repo.gitDir, blind, enc.encode('hello\n'))).rejects.toThrow();
    expect(await root.read(`.git/objects/ce/${hash.slice(2)}`)).not.toBeNull();
  });
});
