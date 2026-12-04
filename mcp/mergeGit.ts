import { execFile } from 'node:child_process';
import { isAbsolute, posix, resolve } from 'node:path';
import { readMergeSide } from './proposalStore';

// What the git merge driver reads from git (stage #3231, MR2; decisions 6 and 7): the commit each
// side of the merge comes from, and the library files of each side at that commit. Read-only: the
// runner never runs a command that writes, only `rev-parse`, `merge-base`, `cat-file` and `ls-tree`
// (MR3 also reads theirs' images and package files from its commit for the merge proposal).
//
// Every failure is "nothing found" (`null`): outside a work tree, with no `git`, on a timeout. The
// driver then treats the side as having no commit and borrows its library from another side.

export type Side = 'base' | 'ours' | 'theirs';

/** The sides in the order the driver reports them. */
export const SIDES: readonly Side[] = ['ours', 'theirs', 'base'];

/** Where git runs: its working directory (the one git ran the driver in) and the driver's environment. */
export interface GitContext {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
}

/** The commit each side comes from; `null` when no commit is known to hold that side's file. */
export type SideCommits = Record<Side, string | null>;

/** The bytes of the file git handed the driver for each side (`%O`, `%A`, `%B`). */
export type SideFiles = Record<Side, Buffer>;

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 64 * 1024 * 1024;

/** A commit name the runner accepts: hexadecimal only, so it can never be read as an option. */
const SHA_RE = /^[0-9a-f]{4,64}$/;

/** Runs `git` read-only: no shell, no optional locks, no fsmonitor, a timeout. `null` on any failure. */
function runGit(git: GitContext, args: readonly string[]): Promise<Buffer | null> {
  return new Promise((done) => {
    try {
      execFile(
        'git',
        ['-c', 'core.fsmonitor=false', ...args],
        {
          cwd: git.cwd,
          env: { ...git.env, GIT_OPTIONAL_LOCKS: '0' },
          encoding: 'buffer',
          timeout: TIMEOUT_MS,
          maxBuffer: MAX_BYTES,
          windowsHide: true,
        },
        (error, stdout) => done(error === null ? stdout : null),
      );
    } catch {
      done(null);
    }
  });
}

/** The lines `git` printed, or none. */
async function gitLines(git: GitContext, args: readonly string[]): Promise<string[]> {
  const out = await runGit(git, args);
  return out === null ? [] : out.toString('utf8').split('\n').filter(Boolean);
}

/** The commit a name (`HEAD`, a hexadecimal prefix) points to, or `null`. */
async function commitOf(git: GitContext, name: string): Promise<string | null> {
  if (name !== 'HEAD' && !SHA_RE.test(name)) return null;
  const [sha] = await gitLines(git, ['rev-parse', '-q', '--verify', `${name}^{commit}`]);
  return sha !== undefined && SHA_RE.test(sha) ? sha : null;
}

/** A path inside the repository that `cat-file` may be asked for: relative, no `..`, no NUL. */
function safePath(path: string): string | null {
  const clean = posix.normalize(path);
  const bad =
    path.includes('\0') ||
    path.includes('\\') ||
    isAbsolute(clean) ||
    clean === '..' ||
    clean.startsWith('../');
  return bad ? null : clean;
}

/** The bytes of `<path>` at `<commit>`, or `null` when it is not there. */
export async function blobAt(
  git: GitContext,
  commit: string,
  path: string,
): Promise<Buffer | null> {
  const clean = safePath(path);
  return clean === null ? null : runGit(git, ['cat-file', 'blob', `${commit}:${clean}`]);
}

/**
 * The files under the folder `dir` at `commit`, as paths from the repository's top level (`ls-tree -r`);
 * `null` when git cannot list it or `dir` is not a safe path. A folder with no file lists as `[]`.
 */
export async function filesUnder(
  git: GitContext,
  commit: string,
  dir: string,
): Promise<string[] | null> {
  const clean = safePath(dir);
  if (clean === null || !SHA_RE.test(commit)) return null;
  const out = await runGit(git, [
    'ls-tree',
    '-r',
    '-z',
    '--name-only',
    '--full-tree',
    commit,
    '--',
    clean,
  ]);
  if (out === null) return null;
  const prefix = `${clean}/`;
  return out
    .toString('utf8')
    .split('\0')
    .filter((file) => file.startsWith(prefix) && safePath(file) !== null);
}

/** The commit whose file at `path` is exactly `bytes`; the first of `candidates` that is. */
async function firstMatching(
  git: GitContext,
  candidates: readonly string[],
  path: string,
  bytes: Buffer,
): Promise<string | null> {
  for (const commit of candidates) {
    const blob = await blobAt(git, commit, path);
    if (blob !== null && blob.equals(bytes)) return commit;
  }
  return null;
}

/** `GITHEAD_<sha>` names the commits a `git merge` or `git pull` brings in. */
function mergeHeads(env: NodeJS.ProcessEnv): string[] {
  const heads: string[] = [];
  for (const key of Object.keys(env)) {
    const sha = /^GITHEAD_([0-9a-f]{40,64})$/.exec(key)?.[1];
    if (sha !== undefined) heads.push(sha);
  }
  return heads;
}

/** The commit a `git rebase` is replaying: the second word of the last line of `rebase-merge/done`. */
async function rebaseHead(git: GitContext): Promise<string | null> {
  const [dir] = await gitLines(git, ['rev-parse', '--git-path', 'rebase-merge']);
  if (dir === undefined) return null;
  let text: string;
  try {
    text = await readMergeSide(resolve(git.cwd, dir, 'done'));
  } catch {
    return null;
  }
  const last = text
    .split('\n')
    .filter((row) => row.trim() !== '')
    .pop();
  const word = last?.trim().split(/\s+/)[1];
  return word === undefined ? null : commitOf(git, word);
}

/** The commits that can be theirs: the merge heads, else the commit a rebase is replaying. */
async function theirsCandidates(git: GitContext): Promise<string[]> {
  const heads = mergeHeads(git.env);
  if (heads.length > 0) return heads;
  const picked = await rebaseHead(git);
  return picked === null ? [] : [picked];
}

/** The commits the base can be: the merge bases of `HEAD` and theirs, then theirs' parent. */
async function baseCandidates(
  git: GitContext,
  theirs: readonly string[],
): Promise<string[]> {
  const found: string[] = [];
  for (const commit of theirs) {
    found.push(...(await gitLines(git, ['merge-base', '--all', 'HEAD', commit])));
    found.push(...(await gitLines(git, ['rev-parse', '-q', '--verify', `${commit}^`])));
  }
  return found.filter((sha) => SHA_RE.test(sha));
}

/**
 * The commit each side of the merge comes from (decision 6). Ours is `HEAD`; theirs is a merge head
 * or the commit a rebase replays; the base is a merge base or theirs' parent. A commit is a side's
 * only when its project file at `path` is byte-identical to the file git handed the driver; a side
 * with no such commit is `null`.
 */
export async function findSideCommits(
  git: GitContext,
  path: string,
  files: SideFiles,
): Promise<SideCommits> {
  const head = await commitOf(git, 'HEAD');
  const ours = head === null ? null : await firstMatching(git, [head], path, files.ours);
  const heads = await theirsCandidates(git);
  const theirs = await firstMatching(git, heads, path, files.theirs);
  const bases = await baseCandidates(git, heads);
  const base = await firstMatching(git, bases, path, files.base);
  return { base, ours, theirs };
}

/** One library a side's `mapping.json` cites. */
export interface LibraryRef {
  readonly id: string;
  readonly version: unknown;
  /** The path of its file, relative to the project folder (`specs/<folder>/<id>.spec.json`). */
  readonly file: string;
}

/** The libraries a not-yet-validated `mapping.json` cites; none when it cannot be read. */
export function libraryRefsOf(raw: unknown): LibraryRef[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const list: unknown = (raw as { specializations?: unknown }).specializations;
  if (!Array.isArray(list)) return [];
  const refs: LibraryRef[] = [];
  for (const entry of list as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { id, version, file } = entry as Record<string, unknown>;
    if (typeof id === 'string' && typeof file === 'string') {
      refs.push({ id, version, file });
    }
  }
  return refs;
}

/** What the driver needs to know of one side to read its libraries. */
export interface SideLibraries {
  readonly refs: readonly LibraryRef[];
  readonly commit: string | null;
}

/** A library whose content nothing could give. */
export interface MissingLibrary {
  readonly side: Side;
  readonly id: string;
  readonly version: string;
}

/** Library files the git commit of a side holds: `ref.file` → text. */
type OwnContents = Map<string, string>;

/** The libraries of a side at its commit (nothing for a side with no commit). */
async function readOwn(
  git: GitContext,
  projectPath: string,
  side: SideLibraries,
): Promise<OwnContents> {
  const own: OwnContents = new Map();
  if (side.commit === null) return own;
  const dir = posix.dirname(projectPath);
  for (const ref of side.refs) {
    const blob = await blobAt(git, side.commit, posix.join(dir, ref.file));
    if (blob !== null) own.set(ref.file, blob.toString('utf8'));
  }
  return own;
}

/** The content of another side's library with the same `id` and `version`; ours first, then theirs, then the base. */
function borrow(
  ref: LibraryRef,
  from: readonly Side[],
  sides: Record<Side, SideLibraries>,
  own: Record<Side, OwnContents>,
): string | undefined {
  for (const other of from) {
    const match = sides[other].refs.find(
      (r) => r.id === ref.id && r.version === ref.version,
    );
    const text = match === undefined ? undefined : own[other].get(match.file);
    if (text !== undefined) return text;
  }
  return undefined;
}

/**
 * The library files of each side (decision 7): read at the side's commit; a side with no commit, or
 * with a file missing at it, borrows the content of another side with the same library `id` and
 * `version`. When some content is still missing, it says which (the driver stops).
 */
export async function readLibraries(
  git: GitContext,
  projectPath: string,
  sides: Record<Side, SideLibraries>,
): Promise<{ specs: Record<Side, Map<string, string>> } | { missing: MissingLibrary }> {
  const own = {
    ours: await readOwn(git, projectPath, sides.ours),
    theirs: await readOwn(git, projectPath, sides.theirs),
    base: await readOwn(git, projectPath, sides.base),
  };
  const specs: Record<Side, Map<string, string>> = {
    ours: new Map(),
    theirs: new Map(),
    base: new Map(),
  };
  for (const side of SIDES) {
    for (const ref of sides[side].refs) {
      const others = SIDES.filter((s) => s !== side);
      const text = own[side].get(ref.file) ?? borrow(ref, others, sides, own);
      if (text === undefined) {
        return { missing: { side, id: ref.id, version: String(ref.version) } };
      }
      specs[side].set(ref.file, text);
    }
  }
  return { specs };
}
