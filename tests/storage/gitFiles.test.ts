import { afterEach, describe, expect, it } from 'vitest';
import { GitFixture } from '../support/gitFixture';
import {
  readGitFile,
  readIndexModified,
  updateRef,
  withLock,
  writeConfigUnder,
  writeGitFileUnder,
  writeIndexFile,
} from '../../src/storage/git/gitFiles';
import { bytesToHex } from '../../src/storage/git/objects';
import { loadAttributeSources } from '../../src/storage/git/worktree';
import { MemoryDirectory } from './memoryFs';
import { chromeGitPolicy } from '../support/chromeGitPolicy';

const fixtures: GitFixture[] = [];
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.remove());
});

const blob = (bytes: Uint8Array) => new Blob([bytes as Uint8Array<ArrayBuffer>]);
const text = (s: string) => new TextEncoder().encode(s);

function gitDir(): MemoryDirectory {
  const root = new MemoryDirectory('.git');
  root.files.set('index', new Blob([text('old index'.padEnd(40, '.'))]));
  return root;
}

const LOCK_TEXT = 'someone else holds this';
const lockedDir = (name: string): MemoryDirectory => {
  const dir = gitDir();
  dir.files.set(name, new Blob([LOCK_TEXT]));
  return dir;
};

describe('withLock', () => {
  it('stops with locked, names the file and leaves the existing lock untouched', async () => {
    const git = lockedDir('index.lock');
    let ran = false;
    const result = await withLock(git, ['index'], async () => {
      ran = true;
      return { ok: true, value: 1 };
    });
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'index.lock' },
    });
    expect(ran).toBe(false);
    expect(await git.read('index.lock')).toBe(LOCK_TEXT);
  });

  it('names a nested file with its path under .git', async () => {
    const git = gitDir();
    const heads = await (
      await git.getDirectoryHandle('refs', { create: true })
    ).getDirectoryHandle('heads', { create: true });
    (heads as MemoryDirectory).files.set('main.lock', new Blob(['x']));
    const result = await withLock(git, ['refs', 'heads', 'main'], async () => ({
      ok: true,
      value: 1,
    }));
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'refs/heads/main.lock' },
    });
    expect(await git.read('refs/heads/main.lock')).toBe('x');
  });

  it('holds the lock while the body runs and removes it afterwards', async () => {
    const git = gitDir();
    let during: string | null = null;
    const result = await withLock(git, ['index'], async () => {
      during = await git.read('index.lock');
      return { ok: true, value: 'done' };
    });
    expect(result).toEqual({ ok: true, value: 'done' });
    expect(during).toBe('');
    expect(await git.read('index.lock')).toBeNull();
  });

  it('removes the lock when the body throws, and the error reaches the caller', async () => {
    const git = gitDir();
    await expect(
      withLock(git, ['index'], async () => {
        throw new Error('disk gone');
      }),
    ).rejects.toThrow('disk gone');
    expect(await git.read('index.lock')).toBeNull();
  });
});

describe('writeIndexFile', () => {
  function indexWith(checksumByte: number): Uint8Array {
    const bytes = new Uint8Array(40);
    bytes.fill(checksumByte, 20);
    return bytes;
  }

  it('replaces the index when its checksum is the expected one', async () => {
    const git = gitDir();
    git.files.set('index', blob(indexWith(1)));
    const next = indexWith(2);
    const result = await writeIndexFile(git, next, '01'.repeat(20));
    expect(result).toEqual({ ok: true, value: undefined });
    expect(new Uint8Array(await git.files.get('index')!.arrayBuffer())).toEqual(next);
    expect(await git.read('index.lock')).toBeNull();
  });

  it('refuses with index-changed when the checksum moved, and keeps the file', async () => {
    const git = gitDir();
    const current = indexWith(3);
    git.files.set('index', blob(current));
    const result = await writeIndexFile(git, indexWith(2), '01'.repeat(20));
    expect(result).toEqual({ ok: false, refusal: { kind: 'index-changed' } });
    expect(new Uint8Array(await git.files.get('index')!.arrayBuffer())).toEqual(current);
    expect(await git.read('index.lock')).toBeNull();
  });

  it('writes a new index when none exists and none was expected', async () => {
    const git = new MemoryDirectory('.git');
    const next = indexWith(2);
    expect(await writeIndexFile(git, next, null)).toEqual({ ok: true, value: undefined });
    expect(new Uint8Array(await git.files.get('index')!.arrayBuffer())).toEqual(next);
    expect(await writeIndexFile(git, next, null)).toEqual({
      ok: false,
      refusal: { kind: 'index-changed' },
    });
  });

  it('refuses with locked on index.lock and never removes it', async () => {
    const git = lockedDir('index.lock');
    const result = await writeIndexFile(git, indexWith(2), null);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'index.lock' },
    });
    expect(await git.read('index.lock')).toBe(LOCK_TEXT);
  });

  it('removes its lock and keeps the old file when the write fails', async () => {
    const git = gitDir();
    const before = await git.read('index');
    const expected = bytesToHex(
      new Uint8Array(await git.files.get('index')!.arrayBuffer()).subarray(20),
    );
    git.failWrites = new Error('quota');
    await expect(writeIndexFile(git, indexWith(2), expected)).rejects.toThrow('quota');
    expect(await git.read('index.lock')).toBeNull();
    expect(await git.read('index')).toBe(before);
  });
});

describe('updateRef', () => {
  const OLD = 'a'.repeat(40);
  const NEW = 'b'.repeat(40);

  it('writes the loose ref file with a newline when the old value matches', async () => {
    const git = gitDir();
    const result = await updateRef(
      git,
      'refs/heads/feature/x',
      null,
      NEW,
      async () => null,
    );
    expect(result).toEqual({ ok: true, value: undefined });
    expect(await git.read('refs/heads/feature/x')).toBe(`${NEW}\n`);
    expect(await git.read('refs/heads/feature/x.lock')).toBeNull();
  });

  it('refuses with ref-moved naming the ref when the current value differs', async () => {
    const git = gitDir();
    const result = await updateRef(git, 'refs/heads/main', OLD, NEW, async () =>
      'c'.repeat(40),
    );
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
    expect(await git.read('refs/heads/main')).toBeNull();
    expect(await git.read('refs/heads/main.lock')).toBeNull();
  });

  it('refuses with ref-moved when the ref appeared and none was expected', async () => {
    const git = gitDir();
    const result = await updateRef(git, 'refs/heads/main', null, NEW, async () => OLD);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'ref-moved', ref: 'refs/heads/main' },
    });
  });

  it('refuses with locked on the ref lock', async () => {
    const git = gitDir();
    const heads = (await (
      await git.getDirectoryHandle('refs', { create: true })
    ).getDirectoryHandle('heads', { create: true })) as MemoryDirectory;
    heads.files.set('main.lock', new Blob(['x']));
    const result = await updateRef(git, 'refs/heads/main', OLD, NEW, async () => OLD);
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'refs/heads/main.lock' },
    });
  });

  it('is accepted by real git', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const head = fixture.commit('one', { 'a.txt': 'a' });
    const root = await fixture.toMemory();
    const dotGit = (await root.getDirectoryHandle('.git')) as MemoryDirectory;
    const result = await updateRef(
      dotGit,
      'refs/heads/topic',
      null,
      head,
      async () => null,
    );
    expect(result.ok).toBe(true);
    await fixture.fromMemory(root);
    expect(fixture.git('rev-parse', 'refs/heads/topic').trim()).toBe(head);
    fixture.git('fsck', '--strict');
  });
});

describe('writeGitFileUnder', () => {
  it('writes MERGE_HEAD without creating any .lock entry', async () => {
    const git = gitDir();
    const creates: string[] = [];
    const watched = chromeGitPolicy(git, creates, true) as unknown as MemoryDirectory;
    const result = await writeGitFileUnder(watched, ['MERGE_HEAD'], text('abc\n'));
    expect(result).toEqual({ ok: true, value: undefined });
    expect(await git.read('MERGE_HEAD')).toBe('abc\n');
    expect(creates).toEqual(['MERGE_HEAD']);
    expect([...git.files.keys()].filter((n) => n.endsWith('.lock'))).toEqual([]);
  });

  it('refuses with locked when MERGE_HEAD.lock exists and leaves it alone', async () => {
    const git = lockedDir('MERGE_HEAD.lock');
    const result = await writeGitFileUnder(git, ['MERGE_HEAD'], text('abc\n'));
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'MERGE_HEAD.lock' },
    });
    expect(await git.read('MERGE_HEAD')).toBeNull();
    expect(await git.read('MERGE_HEAD.lock')).toBe(LOCK_TEXT);
  });

  it('replaces an existing file and aborts a failed write, keeping the old content', async () => {
    const git = gitDir();
    git.files.set('MERGE_MSG', new Blob(['old\n']));
    git.failWrites = new Error('quota');
    await expect(writeGitFileUnder(git, ['MERGE_MSG'], text('new\n'))).rejects.toThrow(
      'quota',
    );
    expect(await git.read('MERGE_MSG')).toBe('old\n');
    expect(git.abortedWrites).toBe(1);
    git.failWrites = null;
    await writeGitFileUnder(git, ['MERGE_MSG'], text('new\n'));
    expect(await git.read('MERGE_MSG')).toBe('new\n');
  });
});

/** A folder that, like a real file system, says `TypeMismatchError` for a name of the other kind. */
class MismatchDirectory extends MemoryDirectory {
  override async getDirectoryHandle(name: string, options: { create?: boolean } = {}) {
    if (this.files.has(name)) throw new DOMException(name, 'TypeMismatchError');
    return super.getDirectoryHandle(name, options);
  }
  override async getFileHandle(name: string, options: { create?: boolean } = {}) {
    if (this.dirs.has(name)) throw new DOMException(name, 'TypeMismatchError');
    return super.getFileHandle(name, options);
  }
}

describe('a file where a folder is expected (and the opposite) is a missing file', () => {
  it('readGitFile gives null', async () => {
    const root = new MismatchDirectory('root');
    root.files.set('docs', new Blob(['plain file']));
    root.dirs.set('data.json', new MemoryDirectory('data.json'));
    expect(await readGitFile(root, ['docs', 'a.json'])).toBeNull();
    expect(await readGitFile(root, ['data.json'])).toBeNull();
  });

  it('loadAttributeSources gives no source for them', async () => {
    const root = new MismatchDirectory('root');
    root.files.set('docs', new Blob(['plain file']));
    root.dirs.set('.gitattributes', new MemoryDirectory('.gitattributes'));
    const git = new MemoryDirectory('.git');
    expect(await loadAttributeSources(root, git, 'docs/a.json')).toEqual([]);
    expect(await loadAttributeSources(root, git, 'b.json')).toEqual([]);
  });
});

describe('readIndexModified', () => {
  it('gives the lastModified of .git/index, or null without one', async () => {
    const git = gitDir();
    git.modified.set('index', 1_700_000_000_123);
    expect(await readIndexModified(git)).toBe(1_700_000_000_123);
    expect(await readIndexModified(new MemoryDirectory('.git'))).toBeNull();
  });
});

describe('a missing file, as the browser and Node report it', () => {
  /** A rejection that is not an `Error` instance (a DOMException from another realm, jsdom's, Node's). */
  const missing = (name: string) => ({ name, message: `${name} not found` });

  function stub(failure: unknown): MemoryDirectory {
    const dir = gitDir();
    dir.getFileHandle = () => Promise.reject(failure);
    dir.getDirectoryHandle = () => Promise.reject(failure);
    return dir;
  }

  it('readGitFile answers null for a NotFoundError that is no Error instance', async () => {
    expect(await readGitFile(stub(missing('NotFoundError')), ['MERGE_HEAD'])).toBeNull();
    expect(
      await readGitFile(stub(missing('NotFoundError')), ['logs', 'HEAD']),
    ).toBeNull();
  });

  it('readGitFile answers null for a TypeMismatchError, and rethrows anything else', async () => {
    expect(await readGitFile(stub(missing('TypeMismatchError')), ['x'])).toBeNull();
    await expect(readGitFile(stub(missing('NotAllowedError')), ['x'])).rejects.toEqual(
      missing('NotAllowedError'),
    );
  });

  it('withLock treats the missing lock as absent', async () => {
    const dir = gitDir();
    const real = dir.getFileHandle.bind(dir);
    dir.getFileHandle = (name, options) =>
      name === 'index.lock' && !options?.create
        ? Promise.reject(missing('NotFoundError'))
        : real(name, options);
    const result = await withLock(dir, ['index'], async () => ({ ok: true, value: 1 }));
    expect(result).toEqual({ ok: true, value: 1 });
  });
});

describe('writeConfigUnder (decision 21 of stage #5063)', () => {
  const dirWith = (config: string | null): MemoryDirectory => {
    const dir = gitDir();
    if (config !== null) dir.files.set('config', new Blob([text(config)]));
    return dir;
  };

  it('replaces the config when it still holds the bytes the caller read, creating no config.lock', async () => {
    const creates: string[] = [];
    const git = chromeGitPolicy(dirWith('[core]\n'), creates, true);
    const result = await writeConfigUnder(git, text('[core]\n'), text('[core]\n[x]\n'));
    expect(result).toEqual({ ok: true, value: undefined });
    expect(
      new TextDecoder().decode((await readGitFile(git, ['config'])) as Uint8Array),
    ).toBe('[core]\n[x]\n');
    expect(creates).not.toContain('config.lock');
  });

  it('refuses locked for a config.lock that exists and never removes it', async () => {
    const dir = dirWith('[core]\n');
    dir.files.set('config.lock', new Blob([LOCK_TEXT]));
    const result = await writeConfigUnder(dir, text('[core]\n'), text('new'));
    expect(result).toEqual({
      ok: false,
      refusal: { kind: 'locked', file: 'config.lock' },
    });
    expect(dir.files.has('config.lock')).toBe(true);
    expect(
      new TextDecoder().decode((await readGitFile(dir, ['config'])) as Uint8Array),
    ).toBe('[core]\n');
  });

  it('compares the bytes first: a config that changed refuses ref-moved and writes nothing', async () => {
    const dir = dirWith('[core]\n\ta = 2\n');
    const result = await writeConfigUnder(dir, text('[core]\n'), text('new'));
    expect(result).toEqual({ ok: false, refusal: { kind: 'ref-moved', ref: 'config' } });
    expect(
      new TextDecoder().decode((await readGitFile(dir, ['config'])) as Uint8Array),
    ).toBe('[core]\n\ta = 2\n');
  });

  it('creates the file when there was none, and refuses when one appeared', async () => {
    expect(await writeConfigUnder(dirWith(null), null, text('x'))).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await writeConfigUnder(dirWith('y'), null, text('x'))).toMatchObject({
      ok: false,
    });
  });
});
