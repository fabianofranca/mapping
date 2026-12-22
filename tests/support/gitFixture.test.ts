// @vitest-environment node
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryDirectory } from '../storage/memoryFs';
import { GitFixture } from './gitFixture';

// Stage #5754, finding CL1.1: git's background maintenance deletes its lock file while the fixture
// copies `.git`. The hooks below act right before a `node:fs` read, so a name that the listing gave
// is gone at the `stat` or at the read, with no timing and no retry loop.

type Read = 'statSync' | 'readFileSync' | 'readdirSync';

const hooks = vi.hoisted(() => ({
  before: undefined as undefined | ((read: string, path: string) => void),
}));

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const hooked = (read: string) => {
    const real = actual[read] as (...args: unknown[]) => unknown;
    return (...args: unknown[]) => {
      hooks.before?.(read, String(args[0]));
      return real(...args);
    };
  };
  return {
    ...actual,
    statSync: hooked('statSync'),
    readFileSync: hooked('readFileSync'),
    readdirSync: hooked('readdirSync'),
  };
});

const fixtures: GitFixture[] = [];

afterEach(() => {
  hooks.before = undefined;
  for (const fixture of fixtures.splice(0)) fixture.remove();
});

function repository(): GitFixture {
  const fixture = new GitFixture();
  fixtures.push(fixture);
  fixture.commit('base', { 'a.txt': 'a\n' });
  return fixture;
}

/** Deletes `path` right before the fixture's first `read` of it. */
function vanishAt(read: Read, path: string): void {
  hooks.before = (name, asked) => {
    if (name !== read || asked !== path) return;
    hooks.before = undefined;
    rmSync(path, { recursive: true });
  };
}

/** A lock file (or a folder) in `.git/objects`, as background maintenance leaves them. */
function lockFile(fixture: GitFixture): string {
  const path = join(fixture.dir, '.git', 'objects', 'maintenance.lock');
  writeFileSync(path, '');
  return path;
}

async function objects(root: MemoryDirectory): Promise<MemoryDirectory> {
  const git = await root.getDirectoryHandle('.git');
  return (await git.getDirectoryHandle('objects')) as MemoryDirectory;
}

describe('a file that vanishes after the listing', () => {
  for (const read of ['statSync', 'readFileSync'] as const) {
    it(`is left out by toMemory (gone at ${read})`, async () => {
      const fixture = repository();
      vanishAt(read, lockFile(fixture));
      const copy = await objects(await fixture.toMemory());
      expect(copy.files.has('maintenance.lock')).toBe(false);
      expect(copy.dirs.size).toBeGreaterThan(0);
    });

    it(`leaves the syncInto target too (gone at ${read})`, async () => {
      const fixture = repository();
      const lock = lockFile(fixture);
      const root = await fixture.toMemory();
      expect((await objects(root)).files.has('maintenance.lock')).toBe(true);
      vanishAt(read, lock);
      await fixture.syncInto(root);
      expect((await objects(root)).files.has('maintenance.lock')).toBe(false);
    });
  }

  it('is left out when it is a folder gone before it is listed', async () => {
    const fixture = repository();
    const folder = join(fixture.dir, '.git', 'objects', 'tmp_objdir');
    fixture.git('init', '-q', '--bare', folder);
    const root = await fixture.toMemory();
    vanishAt('readdirSync', folder);
    await fixture.syncInto(root);
    expect((await objects(root)).dirs.has('tmp_objdir')).toBe(false);
  });

  it('does not hide any other error', async () => {
    const fixture = repository();
    const lock = lockFile(fixture);
    const root = await fixture.toMemory();
    hooks.before = (_read, path) => {
      if (path === lock) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    };
    await expect(fixture.syncInto(root)).rejects.toThrow('denied');
    await expect(fixture.toMemory()).rejects.toThrow('denied');
  });
});

describe('the fixture repositories', () => {
  it('start no automatic background maintenance', () => {
    const fixture = repository();
    expect(fixture.git('config', '--get', 'maintenance.auto').trim()).toBe('false');
    expect(fixture.git('config', '--get', 'gc.auto').trim()).toBe('0');
  });
});
