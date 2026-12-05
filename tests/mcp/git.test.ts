import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Cancelled } from '../../mcp/cancel';
import {
  MAX_COMMIT_FILE_BYTES,
  checkRevision,
  locateRepo,
  openCommitReader,
  resolveCommit,
  type GitRepo,
} from '../../mcp/git';
import { GitFixture } from '../support/gitFixture';

// The git runner of `get_project_at` (stage #3229, GR2, decision 10): no shell, plumbing only, a revision
// that can never be read as an option, one `cat-file --batch` per call, only under the project's folder, a
// limit per file. Real repositories (`GitFixture`).

const fixture = new GitFixture();
let first: string;
let second: string;
let repo: GitRepo;
const folders: string[] = [];

beforeAll(async () => {
  first = fixture.commit('First: the project', {
    'apps/p/mapping.json': '{"a":1}\n',
    'apps/p/specs/lib/spec.json': 'spec\n',
    'apps/p/images/a.bin': new Uint8Array([0, 1, 2, 10, 13, 255]),
    'apps/other/mapping.json': 'other\n',
    'README.md': 'root\n',
  });
  second = fixture.commit('Second: the change\n\nwith a body', {
    'apps/p/mapping.json': '{"a":2}\n',
  });
  repo = await locateRepo(join(fixture.dir, 'apps', 'p'));
});

afterAll(() => {
  fixture.remove();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

describe('locateRepo', () => {
  it('gives the work tree root and the project folder as a prefix', () => {
    expect(repo.prefix).toBe('apps/p/');
    expect(repo.shallow).toBe(false);
    // The root is the same folder (a temporary folder may be reached through a link).
    expect(existsSync(join(repo.toplevel, 'apps', 'p', 'mapping.json'))).toBe(true);
  });

  it('has an empty prefix at the root', async () => {
    expect((await locateRepo(fixture.dir)).prefix).toBe('');
  });

  it('is not-a-repository outside a work tree', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'mapping-git-none-'));
    folders.push(outside);
    await expect(locateRepo(outside)).rejects.toMatchObject({ code: 'not-a-repository' });
  });

  it('is not fooled by GIT_DIR in the server environment', async () => {
    const saved = process.env.GIT_DIR;
    process.env.GIT_DIR = join(tmpdir(), 'no-such-git-dir');
    try {
      expect((await locateRepo(join(fixture.dir, 'apps', 'p'))).prefix).toBe('apps/p/');
    } finally {
      if (saved === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = saved;
    }
  });

  it('is git-unavailable without git in the PATH', async () => {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      await expect(locateRepo(fixture.dir)).rejects.toMatchObject({
        code: 'git-unavailable',
        details: { reason: 'missing' },
      });
    } finally {
      process.env.PATH = saved;
    }
  });

  it('stops at once for an aborted request', async () => {
    const aborted = AbortSignal.abort();
    await expect(locateRepo(fixture.dir, aborted)).rejects.toBeInstanceOf(Cancelled);
  });
});

describe('checkRevision', () => {
  it('refuses what git could read as an option or what holds a control character', () => {
    for (const bad of ['', '  ', '-x', '--output=a', ' -x', 'a\nb', 'a\rb', 'a\0b']) {
      expect(() => checkRevision(bad), JSON.stringify(bad)).toThrowError(
        expect.objectContaining({ code: 'invalid-arguments' }),
      );
    }
  });

  it('accepts revisions, trimmed', () => {
    for (const ok of ['HEAD', 'HEAD~2', 'main', 'v1.0^{commit}', 'abc1234', 'a/b']) {
      expect(checkRevision(` ${ok} `)).toBe(ok);
    }
  });
});

describe('resolveCommit', () => {
  it('reads the hash, the author, the date and the subject of the commit', async () => {
    const info = await resolveCommit(repo, 'HEAD');
    expect(info).toMatchObject({
      hash: second,
      short: second.slice(0, 7),
      author: 'Ana Souza',
      subject: 'Second: the change',
    });
    expect(info.date).toMatch(/^2023-11-1\dT/);
    expect((await resolveCommit(repo, 'HEAD~1')).hash).toBe(first);
    expect((await resolveCommit(repo, ` ${first.slice(0, 8)} `)).hash).toBe(first);
  });

  it('is commit-not-found for what no commit answers to, with no hint in a full clone', async () => {
    for (const unknown of ['nope', 'HEAD~9', '0000000', 'HEAD:README.md']) {
      const error = await resolveCommit(repo, unknown).catch((e: unknown) => e);
      expect(error, unknown).toMatchObject({ code: 'commit-not-found' });
      expect(
        (error as { details: Record<string, unknown> }).details.hint,
      ).toBeUndefined();
    }
  });

  it('never runs a shell: shell syntax is only an unknown revision', async () => {
    const marker = join(tmpdir(), `mapping-git-shell-${process.pid}`);
    for (const text of [
      `$(touch ${marker})`,
      `HEAD; touch ${marker}`,
      `\`touch ${marker}\``,
    ]) {
      await expect(resolveCommit(repo, text)).rejects.toMatchObject({
        code: 'commit-not-found',
      });
    }
    expect(existsSync(marker)).toBe(false);
  });

  it('refuses an option as the revision before git sees it', async () => {
    await expect(resolveCommit(repo, '--output=/tmp/x')).rejects.toMatchObject({
      code: 'invalid-arguments',
    });
    await expect(resolveCommit(repo, '-x', undefined, 'compare')).rejects.toMatchObject({
      code: 'invalid-arguments',
      details: { compare: '-x' },
    });
  });

  it('says a shallow clone may only be missing the commit', async () => {
    const clone = fixture.shallowClone(1);
    try {
      const where = await locateRepo(join(clone.dir, 'apps', 'p'));
      expect(where.shallow).toBe(true);
      expect((await resolveCommit(where, 'HEAD')).hash).toBe(second);
      const error = await resolveCommit(where, first).catch((e: unknown) => e);
      expect(error).toMatchObject({ code: 'commit-not-found' });
      expect((error as { details: { hint: string } }).details.hint).toContain(
        'git fetch --unshallow',
      );
    } finally {
      clone.remove();
    }
  });
});

describe('the commit reader', () => {
  it('reads the project files at the commit, under the project folder', async () => {
    const old = openCommitReader(repo, first);
    const now = openCommitReader(repo, second);
    try {
      expect(await old.text('mapping.json')).toBe('{"a":1}\n');
      expect(await now.text('mapping.json')).toBe('{"a":2}\n');
      expect(await now.text('specs/lib/spec.json')).toBe('spec\n');
      // Bytes come back exactly, line breaks and zeros included.
      expect([...(await now.read('images/a.bin'))!]).toEqual([0, 1, 2, 10, 13, 255]);
    } finally {
      old.close();
      now.close();
    }
  });

  it('answers null for what is not there, a folder and anything outside the project folder', async () => {
    const reader = openCommitReader(repo, second);
    try {
      expect(await reader.text('absent.json')).toBeNull();
      expect(await reader.text('specs')).toBeNull();
      expect(await reader.text('specs/lib')).toBeNull();
      for (const outside of [
        '../other/mapping.json',
        '../../README.md',
        'specs/../../other/mapping.json',
        '/etc/passwd',
        'a\nb',
        'a\0b',
        'sub\\file',
        '.',
        '..',
      ]) {
        expect(await reader.text(outside), outside).toBeNull();
      }
      // It keeps working after the misses.
      expect(await reader.text('mapping.json')).toBe('{"a":2}\n');
    } finally {
      reader.close();
    }
  });

  it('answers many requests in order, even when sent together', async () => {
    const reader = openCommitReader(repo, first);
    try {
      const results = await Promise.all([
        reader.text('mapping.json'),
        reader.text('absent'),
        reader.text('specs/lib/spec.json'),
        reader.text('mapping.json'),
      ]);
      expect(results).toEqual(['{"a":1}\n', null, 'spec\n', '{"a":1}\n']);
    } finally {
      reader.close();
    }
  });

  it('reads a file at the limit and refuses one above it with file-too-large', async () => {
    const big = new GitFixture();
    try {
      // `git` stores the zeros compressed: the commit is small, the blob is not.
      big.commit('big', {
        'p/ok.bin': new Uint8Array(MAX_COMMIT_FILE_BYTES),
        'p/over.bin': new Uint8Array(MAX_COMMIT_FILE_BYTES + 1),
        'p/small.txt': 'small\n',
      });
      const where = await locateRepo(join(big.dir, 'p'));
      const commit = (await resolveCommit(where, 'HEAD')).hash;
      const ok = openCommitReader(where, commit);
      try {
        expect((await ok.read('ok.bin'))?.length).toBe(MAX_COMMIT_FILE_BYTES);
      } finally {
        ok.close();
      }
      const over = openCommitReader(where, commit);
      try {
        await expect(over.read('over.bin')).rejects.toMatchObject({
          code: 'file-too-large',
          details: { file: 'over.bin' },
        });
        // Only that request is refused: the same reader goes on with the next file.
        expect(await over.text('small.txt')).toBe('small\n');
        await expect(over.read('over.bin')).rejects.toMatchObject({
          code: 'file-too-large',
        });
        expect(await over.text('absent.txt')).toBeNull();
        expect(await over.text('small.txt')).toBe('small\n');
      } finally {
        over.close();
      }
    } finally {
      big.remove();
    }
  }, 60_000);

  it('reads and misses files in folders and with names that hold spaces', async () => {
    const spaced = new GitFixture();
    try {
      spaced.commit('spaces', { 'My Mappings/app one/specs/a b.json': 'spaced\n' });
      const where = await locateRepo(join(spaced.dir, 'My Mappings', 'app one'));
      expect(where.prefix).toBe('My Mappings/app one/');
      const reader = openCommitReader(where, (await resolveCommit(where, 'HEAD')).hash);
      try {
        expect(await reader.text('specs/a b.json')).toBe('spaced\n');
        // git echoes `<commit>:<folder with spaces>/<file> missing`: still just a missing file.
        expect(await reader.text('mapping.json')).toBeNull();
        expect(await reader.text('specs/c d.json')).toBeNull();
      } finally {
        reader.close();
      }
    } finally {
      spaced.remove();
    }
  });

  it('stops when the request is aborted', async () => {
    const controller = new AbortController();
    const reader = openCommitReader(repo, second, controller.signal);
    try {
      expect(await reader.text('mapping.json')).toBe('{"a":2}\n');
      controller.abort();
      await expect(reader.text('mapping.json')).rejects.toBeInstanceOf(Cancelled);
    } finally {
      reader.close();
    }
  });

  it('is git-unavailable without git, and closing twice is harmless', async () => {
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      const reader = openCommitReader(repo, second);
      await expect(reader.text('mapping.json')).rejects.toMatchObject({
        code: 'git-unavailable',
      });
      reader.close();
      reader.close();
    } finally {
      process.env.PATH = saved;
    }
  });
});
