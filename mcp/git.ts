import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { posix } from 'node:path';
import { Cancelled } from './cancel';
import { ToolError } from './errors';

// What `get_project_at` reads from git (stage #3229, GR2; decisions 10 and 13): a project's place in its
// repository, a commit's metadata and the files of the project at that commit. Read-only by construction:
// no shell, plumbing commands only (`rev-parse`, `log`, `cat-file`), never a command that writes to the
// repository or to `.git`.
//
// Every failure is one of the documented error codes: `git-unavailable` (no `git`, a timeout or a crash),
// `not-a-repository`, `commit-not-found`, `file-too-large`, and `invalid-arguments` for a revision that
// could be read as an option. The git merge driver has its own runner (`mergeGit.ts`, no error codes: every
// failure there is "nothing found"); the safety rules are the same.

/** A command that takes longer than this is killed (`git-unavailable`). */
export const GIT_TIMEOUT_MS = 10_000;
/** The largest file read from a commit (`file-too-large`). */
export const MAX_COMMIT_FILE_BYTES = 64 * 1024 * 1024;
/** The most a command that prints text may print. */
const MAX_TEXT_BYTES = 1024 * 1024;

/** A project's place in its repository. */
export interface GitRepo {
  /** The repository's working-tree root. */
  readonly toplevel: string;
  /** The project folder's path from the root, with `/` and a trailing `/` (`''` at the root). */
  readonly prefix: string;
  /** A shallow clone: older commits may be missing. */
  readonly shallow: boolean;
}

/** The commit a revision named. */
export interface CommitInfo {
  readonly hash: string;
  readonly short: string;
  readonly subject: string;
  readonly author: string;
  /** Author date, strict ISO 8601 (`Z` or the offset, as the installed git writes it). */
  readonly date: string;
}

/** Variables that would send git to another repository than the folder's. */
const REPOSITORY_VARIABLES: ReadonlySet<string> = new Set([
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
]);

function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!REPOSITORY_VARIABLES.has(key)) env[key] = value;
  }
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
}

/** The arguments every command starts with. */
const BASE_ARGS = ['-c', 'core.fsmonitor=false'] as const;

interface Ran {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
}

function unavailable(
  reason: 'missing' | 'timeout' | 'failed',
  detail?: string,
): ToolError {
  const why =
    reason === 'missing'
      ? 'git is not installed on the machine that runs the server (or is not in its PATH)'
      : reason === 'timeout'
        ? `git did not answer in ${GIT_TIMEOUT_MS / 1000} s`
        : `git failed${detail === undefined ? '' : `: ${detail}`}`;
  return new ToolError('git-unavailable', why, { reason });
}

/** Runs `git <args>` in `cwd`: no shell, a timeout, the request's abort signal. Never throws for a non-zero exit. */
function runGit(
  cwd: string,
  args: readonly string[],
  signal: AbortSignal | undefined,
): Promise<Ran> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Cancelled());
    try {
      execFile(
        'git',
        [...BASE_ARGS, ...args],
        {
          cwd,
          env: gitEnvironment(),
          encoding: 'utf8',
          timeout: GIT_TIMEOUT_MS,
          maxBuffer: MAX_TEXT_BYTES,
          windowsHide: true,
          ...(signal === undefined ? {} : { signal }),
        },
        (error, stdout, stderr) => {
          if (signal?.aborted) return reject(new Cancelled());
          if (error === null) return resolve({ stdout, stderr, code: 0 });
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') return reject(unavailable('missing'));
          if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
            return reject(unavailable('failed', 'git printed more than it should'));
          }
          if ('killed' in error && error.killed === true) {
            return reject(unavailable('timeout'));
          }
          if (typeof code === 'number') return resolve({ stdout, stderr, code });
          reject(unavailable('failed', error.message.split('\n')[0]));
        },
      );
    } catch (error) {
      reject(unavailable('failed', error instanceof Error ? error.message : undefined));
    }
  });
}

/** The first line of git's complaint, for the error details. */
const firstLine = (text: string): string => text.trim().split('\n')[0] ?? '';

/**
 * Where the project folder `dir` sits in its repository (`rev-parse --show-toplevel` and `--show-prefix`,
 * run in the folder itself). Outside a work tree, or in a repository git refuses to read (another owner),
 * it is `not-a-repository`.
 */
export async function locateRepo(dir: string, signal?: AbortSignal): Promise<GitRepo> {
  const { stdout, stderr, code } = await runGit(
    dir,
    ['rev-parse', '--show-toplevel', '--show-prefix', '--is-shallow-repository'],
    signal,
  );
  const [toplevel, prefix = '', shallow = 'false'] = stdout.split('\n');
  if (code !== 0 || toplevel === undefined || toplevel === '') {
    throw new ToolError('not-a-repository', 'the project is not inside a git work tree', {
      git: firstLine(stderr),
    });
  }
  return { toplevel, prefix, shallow: shallow === 'true' };
}

/** `invalid-arguments` for a revision that git could read as an option or that holds a control character. */
export function checkRevision(revision: string, label = 'commit'): string {
  const text = revision.trim();
  if (text === '' || text.startsWith('-') || /[\0\r\n]/.test(text)) {
    throw new ToolError(
      'invalid-arguments',
      `${label} is not a revision: give a commit hash, a branch, a tag or a name like HEAD~1 (never one that starts with "-" or holds a line break)`,
      { [label]: revision.slice(0, 80) },
    );
  }
  return text;
}

const HASH_RE = /^[0-9a-f]{40,64}$/;

/**
 * The commit a revision names (`rev-parse --verify <revision>^{commit}`, after `--end-of-options`) with its
 * hash, author, date and subject. A revision no commit answers to is `commit-not-found`; in a shallow clone the
 * hint says the commit may only be missing from it.
 */
export async function resolveCommit(
  repo: GitRepo,
  revision: string,
  signal?: AbortSignal,
  label = 'commit',
): Promise<CommitInfo> {
  const wanted = checkRevision(revision, label);
  const found = await runGit(
    repo.toplevel,
    ['rev-parse', '--verify', '--quiet', '--end-of-options', `${wanted}^{commit}`],
    signal,
  );
  const hash = found.stdout.trim();
  if (found.code !== 0 || !HASH_RE.test(hash)) {
    throw new ToolError('commit-not-found', `no commit is named ${wanted}`, {
      [label]: wanted,
      ...(repo.shallow
        ? {
            hint: 'this is a shallow clone: the commit may only be missing from it; run `git fetch --unshallow` (or `git fetch --depth <n>`) and try again',
          }
        : {}),
    });
  }
  const shown = await runGit(
    repo.toplevel,
    [
      'log',
      '-1',
      '--no-show-signature',
      '--format=%h%x00%an%x00%aI%x00%s',
      '--end-of-options',
      hash,
    ],
    signal,
  );
  const [short = hash.slice(0, 7), author = '', date = '', ...subject] = shown.stdout
    .replace(/\n$/, '')
    .split('\0');
  if (shown.code !== 0) throw unavailable('failed', firstLine(shown.stderr));
  return { hash, short, author, date, subject: subject.join('\0') };
}

/** A file path of the project that `cat-file` may be asked for: relative, no `..`, no NUL, no line break. */
function safeFile(file: string): string | null {
  if (/[\0\r\n\\]/.test(file)) return null;
  const clean = posix.normalize(file);
  const bad =
    clean === '.' || clean === '..' || clean.startsWith('../') || posix.isAbsolute(clean);
  return bad ? null : clean;
}

/** The files of a project at one commit, read through a single `git cat-file --batch` process. */
export interface CommitReader {
  /** The bytes of a file of the project (`mapping.json`, `specs/…`) at the commit; `null` when it is not there. */
  read(file: string): Promise<Buffer | null>;
  /** The text of the file (`utf8`), or `null`. */
  text(file: string): Promise<string | null>;
  /** Ends the process. Safe to call twice. */
  close(): void;
}

interface Waiting {
  readonly resolve: (value: Buffer | null) => void;
  readonly reject: (error: unknown) => void;
  readonly file: string;
}

/** What `cat-file --batch` printed in front of an object: `<oid> <type> <size>`. */
interface Header {
  readonly size: number;
  readonly blob: boolean;
}

/**
 * What `cat-file --batch` printed for one request: `<oid> <type> <size>` for an object, `<name> missing` (or
 * `ambiguous`) for none. A size above the limit is `file-too-large`; any other line is not git's answer.
 */
function parseHeader(line: string, file: string): Header | 'missing' {
  // git echoes the object name it was asked for (`<commit>:<folder>/<file>`), which may hold spaces: the
  // missing case is told by how the line ends, and an object's `<oid> <type> <size>` is read from the end.
  if (line.endsWith(' missing') || line.endsWith(' ambiguous')) return 'missing';
  const [oid, type, text] = line.split(' ');
  const size = Number(text);
  if (
    oid === undefined ||
    type === undefined ||
    !Number.isSafeInteger(size) ||
    size < 0
  ) {
    throw unavailable('failed', `unexpected cat-file output: ${line.slice(0, 80)}`);
  }
  if (size > MAX_COMMIT_FILE_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${file}`, {
      file,
      limit: MAX_COMMIT_FILE_BYTES,
    });
  }
  return { size, blob: type === 'blob' };
}

/** One `cat-file --batch` process: requests go in one at a time, answers come back in order. */
class BatchReader implements CommitReader {
  private child: ChildProcessWithoutNullStreams;
  /** Bumped when the process is replaced: the events of an old one are ignored. */
  private generation = 0;
  /** The bytes of a header line still being read (a few dozen bytes). */
  private head: Buffer = Buffer.alloc(0);
  /** The chunks of the object being read, joined once when it is whole (no copy per chunk). */
  private body: Buffer[] = [];
  private bodyLength = 0;
  private header: Header | null = null;
  private current: Waiting | null = null;
  private timer: NodeJS.Timeout | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private failure: unknown = null;
  private closed = false;
  private stderr: Buffer[] = [];
  private readonly onAbort = () => this.fail(new Cancelled());
  private readonly prefix: string;

  constructor(
    private readonly repo: GitRepo,
    private readonly commit: string,
    private readonly signal: AbortSignal | undefined,
  ) {
    this.prefix = repo.prefix;
    this.child = this.start();
    if (signal?.aborted) this.fail(new Cancelled());
    else signal?.addEventListener('abort', this.onAbort, { once: true });
  }

  /** Starts a `cat-file --batch` process and listens to it for as long as it is the current one. */
  private start(): ChildProcessWithoutNullStreams {
    const generation = ++this.generation;
    const live = () => generation === this.generation;
    const child = spawn('git', [...BASE_ARGS, 'cat-file', '--batch'], {
      cwd: this.repo.toplevel,
      env: gitEnvironment(),
      windowsHide: true,
    });
    child.stdout.on('data', (chunk: Buffer) => live() && this.receive(chunk));
    child.stderr.on('data', (chunk: Buffer) => live() && this.stderr.push(chunk));
    child.stdin.on('error', () => undefined);
    child.on('error', (error: NodeJS.ErrnoException) => {
      if (!live()) return;
      this.fail(
        error.code === 'ENOENT'
          ? unavailable('missing')
          : unavailable('failed', error.message),
      );
    });
    child.on('close', () => {
      if (!live()) return;
      if (this.current !== null) {
        const detail = firstLine(Buffer.concat(this.stderr).toString('utf8'));
        this.fail(unavailable('failed', detail === '' ? 'cat-file ended early' : detail));
      }
      this.closed = true;
    });
    return child;
  }

  /**
   * Replaces the process after a request that left it in the middle of an object (a file over the limit): the
   * next request starts clean, and what is left of the old object is never read.
   */
  private restart(): void {
    const old = this.child;
    this.head = Buffer.alloc(0);
    this.body = [];
    this.bodyLength = 0;
    this.header = null;
    this.stderr = [];
    this.child = this.start();
    old.stdin.end();
    old.kill();
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private fail(error: unknown): void {
    this.failure ??= error;
    const waiting = this.current;
    this.current = null;
    this.clearTimer();
    waiting?.reject(error);
    this.close();
  }

  private finish(waiting: Waiting, value: Buffer | null): void {
    this.current = null;
    this.header = null;
    this.clearTimer();
    waiting.resolve(value);
  }

  /** The header line, once it is whole: `null` while it is not. Bytes after it start the body. */
  private takeHeader(chunk: Buffer, waiting: Waiting): 'missing' | 'object' | 'wait' {
    this.head = this.head.length === 0 ? chunk : Buffer.concat([this.head, chunk]);
    const end = this.head.indexOf(0x0a);
    if (end < 0) return 'wait';
    const line = this.head.subarray(0, end).toString('utf8');
    const rest = this.head.subarray(end + 1);
    this.head = Buffer.alloc(0);
    const parsed = parseHeader(line, waiting.file);
    if (parsed === 'missing') {
      this.head = rest;
      return 'missing';
    }
    this.header = parsed;
    this.body = rest.length === 0 ? [] : [rest];
    this.bodyLength = rest.length;
    return 'object';
  }

  /** What the process printed: a header line and, for a found object, its bytes and a line break. */
  private receive(chunk: Buffer): void {
    const waiting = this.current;
    if (waiting === null) return;
    try {
      if (this.header === null) {
        const found = this.takeHeader(chunk, waiting);
        if (found === 'wait') return;
        if (found === 'missing') return this.finish(waiting, null);
      } else {
        this.body.push(chunk);
        this.bodyLength += chunk.length;
      }
      this.takeBody(waiting);
    } catch (error) {
      // One file over the limit refuses that request only; anything else ends the reader.
      if (error instanceof ToolError && error.code === 'file-too-large') {
        this.current = null;
        this.clearTimer();
        waiting.reject(error);
        this.restart();
      } else {
        this.fail(error);
      }
    }
  }

  private takeBody(waiting: Waiting): void {
    const { size, blob } = this.header!;
    if (this.bodyLength < size + 1) return;
    const all = this.body.length === 1 ? this.body[0]! : Buffer.concat(this.body);
    this.body = [];
    this.bodyLength = 0;
    const bytes = all.subarray(0, size);
    // A folder (a tree) or a submodule (a commit) is not a file of the project.
    this.finish(waiting, blob ? bytes : null);
  }

  read(file: string): Promise<Buffer | null> {
    const clean = safeFile(file);
    if (clean === null) return Promise.resolve(null);
    const run = () =>
      new Promise<Buffer | null>((resolve, reject) => {
        if (this.failure !== null) return reject(this.failure);
        if (this.closed) return reject(unavailable('failed', 'the reader is closed'));
        this.current = { resolve, reject, file: clean };
        // Each request has its own time: a project with many files is not one slow command.
        this.timer = setTimeout(() => this.fail(unavailable('timeout')), GIT_TIMEOUT_MS);
        this.timer.unref();
        // `<commit>:<path from the root>`: the full hash, so it can never be read as an option.
        this.child.stdin.write(`${this.commit}:${this.prefix}${clean}\n`);
      });
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async text(file: string): Promise<string | null> {
    const bytes = await this.read(file);
    return bytes === null ? null : bytes.toString('utf8');
  }

  close(): void {
    this.clearTimer();
    this.signal?.removeEventListener('abort', this.onAbort);
    if (!this.closed && this.child.exitCode === null) {
      this.child.stdin.end();
      this.child.kill();
    }
  }
}

/**
 * Opens the reader of a project's files at `commit` (a full hash from `resolveCommit`): one `cat-file --batch`
 * process, only under the project's folder, with a 64 MiB limit per file. The caller closes it.
 */
export function openCommitReader(
  repo: GitRepo,
  commit: string,
  signal?: AbortSignal,
): CommitReader {
  return new BatchReader(repo, commit, signal);
}
