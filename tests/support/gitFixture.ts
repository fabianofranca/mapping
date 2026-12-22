import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryDirectory } from '../storage/memoryFs';

/**
 * Real git repositories built with the `git` CLI in a temporary folder, for the tests of the reader
 * (`src/storage/git/`). The identity and the dates are fixed, so the same script builds the same
 * hashes. `toMemory()` copies the repository into a `MemoryDirectory`, the folder the app reads.
 */

const BASE_TIME = 1_700_000_000;
const FIXED_AUTHOR = { name: 'Ana Souza', email: 'ana@example.com' };

// No background maintenance after a command (`git-config`: `maintenance.auto`, and `gc.auto` 0 for
// the older automatic `gc`): its lock files come and go while `.git` is copied. Passed through the
// environment, so nothing is written to the repository's config. An explicit `git gc` still runs.
const NO_AUTO_MAINTENANCE = {
  GIT_CONFIG_COUNT: '2',
  GIT_CONFIG_KEY_0: 'maintenance.auto',
  GIT_CONFIG_VALUE_0: 'false',
  GIT_CONFIG_KEY_1: 'gc.auto',
  GIT_CONFIG_VALUE_1: '0',
};

export interface GitFixtureOptions {
  /** `sha1` (default) or `sha256`. */
  readonly objectFormat?: 'sha1' | 'sha256';
  /** An existing folder (a clone): nothing is initialized. */
  readonly existingDir?: string;
}

type FileContent = string | Uint8Array | null;

export class GitFixture {
  /** The temporary folder that holds the repository (`<dir>/.git`). */
  readonly dir: string;
  private commits = 0;

  constructor(options: GitFixtureOptions = {}) {
    this.dir = options.existingDir ?? mkdtempSync(join(tmpdir(), 'mapping-git-'));
    if (options.existingDir) return;
    const format = options.objectFormat ?? 'sha1';
    this.git('init', '-q', '-b', 'main', `--object-format=${format}`);
  }

  /** Runs `git` in the repository and returns what it prints (text). */
  git(...args: string[]): string {
    return this.run(args).toString('utf8');
  }

  /** The same, as raw bytes (a blob printed by `cat-file`). */
  gitBytes(...args: string[]): Buffer {
    return this.run(args);
  }

  private run(args: string[], cwd: string = this.dir, input?: string): Buffer {
    const date = `${BASE_TIME + this.commits * 3600} +0000`;
    return execFileSync('git', args, {
      cwd,
      ...(input === undefined ? {} : { input }),
      maxBuffer: 256 * 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: this.dir,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        ...NO_AUTO_MAINTENANCE,
        GIT_AUTHOR_NAME: FIXED_AUTHOR.name,
        GIT_AUTHOR_EMAIL: FIXED_AUTHOR.email,
        GIT_COMMITTER_NAME: FIXED_AUTHOR.name,
        GIT_COMMITTER_EMAIL: FIXED_AUTHOR.email,
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      },
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
  }

  /**
   * Writes the files (`null` removes one), stages everything and commits; returns the commit hash.
   * With `sameDate`, the clock does not advance afterwards: the next commit gets the same date.
   */
  commit(
    message: string,
    files: Record<string, FileContent> = {},
    options: { sameDate?: boolean } = {},
  ): string {
    for (const [path, content] of Object.entries(files)) this.write(path, content);
    this.git('add', '-A');
    this.git('commit', '-q', '--allow-empty', '-m', message);
    if (!options.sameDate) this.commits++;
    return this.git('rev-parse', 'HEAD').trim();
  }

  /**
   * `count` commits in one `git fast-import` run (a 2,000-commit history in a moment). `files(i)`
   * gives the files of commit `i` (`null` removes one; text only); the dates keep the fixture's
   * hourly step. Returns the new commit hashes, oldest first. The working tree is reset to match.
   */
  bulkCommits(
    count: number,
    files: (index: number) => Record<string, string | null>,
    message: (index: number) => string = (i) => `bulk ${i}`,
  ): string[] {
    const lines: string[] = [];
    const hasHead = this.hasHead();
    for (let i = 0; i < count; i++) {
      const when = `${BASE_TIME + (this.commits + i) * 3600} +0000`;
      const subject = message(i);
      const who = `${FIXED_AUTHOR.name} <${FIXED_AUTHOR.email}> ${when}`;
      lines.push('commit refs/heads/main', `author ${who}`, `committer ${who}`);
      lines.push(`data ${Buffer.byteLength(subject)}`, subject);
      if (i === 0 && hasHead) lines.push('from refs/heads/main^0');
      for (const [path, content] of Object.entries(files(i))) {
        if (content === null) {
          lines.push(`D ${path}`);
          continue;
        }
        lines.push(
          `M 100644 inline ${path}`,
          `data ${Buffer.byteLength(content)}`,
          content,
        );
      }
      lines.push('');
    }
    this.run(['fast-import', '--quiet'], this.dir, lines.join('\n') + '\n');
    this.commits += count;
    this.git('reset', '-q', '--hard', 'HEAD');
    return this.git('rev-list', '--reverse', `-n${count}`, 'HEAD')
      .split('\n')
      .filter(Boolean);
  }

  private hasHead(): boolean {
    try {
      this.git('rev-parse', '--verify', '-q', 'HEAD');
      return true;
    } catch {
      return false;
    }
  }

  /** Merges `branch` with a merge commit; on a conflict, `resolution` is written and committed. */
  merge(
    branch: string,
    message: string,
    resolution: Record<string, FileContent> = {},
    strategy: string[] = [],
  ): string {
    try {
      this.git('merge', '-q', '--no-ff', ...strategy, '-m', message, branch);
    } catch {
      for (const [path, content] of Object.entries(resolution)) this.write(path, content);
      this.git('add', '-A');
      this.git('commit', '-q', '-m', message);
    }
    this.commits++;
    return this.git('rev-parse', 'HEAD').trim();
  }

  private write(path: string, content: FileContent): void {
    const full = join(this.dir, path);
    if (content === null) {
      rmSync(full, { force: true });
      return;
    }
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
  }

  /** `git gc` (packs every loose object and computes deltas). */
  gc(
    options: { aggressive?: boolean; refDeltas?: boolean; indexVersion?: 1 | 2 } = {},
  ): void {
    const config: string[] = [];
    if (options.refDeltas) config.push('-c', 'repack.useDeltaBaseOffset=false');
    if (options.indexVersion)
      config.push('-c', `pack.indexVersion=${options.indexVersion}`);
    const gcArgs = [
      'gc',
      '-q',
      '--prune=now',
      ...(options.aggressive ? ['--aggressive'] : []),
    ];
    this.git(...config, ...gcArgs);
  }

  /** A shallow clone (`--depth`) of this repository; returns a fixture over the clone's folder. */
  shallowClone(depth: number): GitFixture {
    const target = mkdtempSync(join(tmpdir(), 'mapping-git-clone-'));
    this.run(['clone', '-q', '--depth', String(depth), `file://${this.dir}`, target]);
    return new GitFixture({ existingDir: target });
  }

  /** Copies the repository (the `.git` and the working tree) into a `MemoryDirectory`. */
  async toMemory(): Promise<MemoryDirectory> {
    const root = new MemoryDirectory('repo');
    await copyInto(this.dir, readdirSync(this.dir), root);
    return root;
  }

  /**
   * Brings the `.git` of a `toMemory()` copy up to this repository's current one, in place (the
   * folder handles a reader already holds stay valid, as on disk): what a commit, a branch switch
   * or a `git gc` did shows up, and a file that is gone (a repacked loose object, an old pack)
   * is missing from the copy.
   */
  async syncInto(root: MemoryDirectory): Promise<void> {
    const git = (await root.getDirectoryHandle('.git', {
      create: true,
    })) as MemoryDirectory;
    const source = join(this.dir, '.git');
    await mirror(source, readdirSync(source), git);
  }

  /**
   * The reverse of `toMemory()`: replaces this repository's folder (the `.git` and the working tree)
   * with what the `MemoryDirectory` holds, so `git fsck --strict`, `git status` and `git ls-files`
   * run on what the app wrote. Each file keeps the memory copy's `lastModified`, so the index
   * entries the app wrote match the files on disk.
   */
  async fromMemory(root: MemoryDirectory): Promise<void> {
    for (const name of readdirSync(this.dir)) {
      rmSync(join(this.dir, name), { recursive: true, force: true });
    }
    await copyOut(root, this.dir);
  }

  remove(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

async function copyOut(source: MemoryDirectory, target: string): Promise<void> {
  mkdirSync(target, { recursive: true });
  for (const [name, blob] of source.files) {
    const full = join(target, name);
    writeFileSync(full, new Uint8Array(await blob.arrayBuffer()));
    const modified = source.modified.get(name);
    if (modified !== undefined) utimesSync(full, modified / 1000, modified / 1000);
  }
  for (const [name, dir] of source.dirs) await copyOut(dir, join(target, name));
}

/** `undefined` for an entry that is gone since it was listed; any other error still throws. */
function unlessVanished<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

type Entry = { names: string[] } | { content: Buffer<ArrayBuffer>; modified: number };

/** A folder's listing, or a file's bytes and `mtime`; `undefined` when it vanished. */
function readEntry(path: string): Entry | undefined {
  return unlessVanished(() => {
    const stat = statSync(path);
    if (stat.isDirectory()) return { names: readdirSync(path) };
    return { content: readFileSync(path), modified: Math.trunc(stat.mtimeMs) };
  });
}

async function copyInto(
  source: string,
  names: string[],
  target: MemoryDirectory,
): Promise<void> {
  for (const name of names) {
    const full = join(source, name);
    const entry = readEntry(full);
    if (!entry) continue;
    if ('names' in entry) {
      await copyInto(
        full,
        entry.names,
        await target.getDirectoryHandle(name, { create: true }),
      );
    } else {
      target.files.set(name, new Blob([entry.content]));
      target.modified.set(name, entry.modified);
    }
  }
}

/** A big text file of numbered lines: editing a few lines per commit makes `git gc` store deltas. */
export function bigText(lines: number, edits: Record<number, string> = {}): string {
  const out: string[] = [];
  for (let i = 0; i < lines; i++) {
    out.push(
      edits[i] ?? `line ${i}: the quick brown fox jumps over the lazy dog ${i * 7919}`,
    );
  }
  return out.join('\n') + '\n';
}

async function mirror(
  source: string,
  names: string[],
  target: MemoryDirectory,
): Promise<void> {
  const listed = new Set(names);
  for (const name of [...target.files.keys()])
    if (!listed.has(name)) target.files.delete(name);
  for (const name of [...target.dirs.keys()])
    if (!listed.has(name)) target.dirs.delete(name);
  for (const name of names) {
    const full = join(source, name);
    const entry = readEntry(full);
    if (!entry) {
      target.files.delete(name);
      target.dirs.delete(name);
    } else if ('names' in entry) {
      target.files.delete(name);
      const child = await target.getDirectoryHandle(name, { create: true });
      await mirror(full, entry.names, child as MemoryDirectory);
    } else {
      target.dirs.delete(name);
      target.files.set(name, new Blob([entry.content]));
    }
  }
}
