import type { DirectoryHandleLike } from '../folder';
import {
  attributesFor,
  parseAttributes,
  refusedAttribute,
  type AttrSource,
} from './attributes';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import { readGitFile } from './gitFiles';
import { findEntries, type GitIndex, type GitIndexEntry } from './gitIndex';
import { hashObject, sha1, type Sha1 } from './hash';

/**
 * The working tree against the index (decision 8 of stage #4763). A path is `clean`, `modified`,
 * `deleted` or `untracked`. A file is clean when its size and `lastModified` (to the millisecond)
 * match its index entry; otherwise its blob hash is computed and compared. Each file is read once;
 * one that must be read and is above 64 MiB refuses the operation.
 */

export type WorktreeStatus = 'clean' | 'modified' | 'deleted' | 'untracked';

/** The largest file the app reads to hash (decision 8). */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;

export interface CompareWorktreeOptions {
  readonly sha1?: Sha1;
  /** Defaults to 64 MiB; a file that must be read and is bigger refuses with `too-large`. */
  readonly maxFileBytes?: number;
  /**
   * The `lastModified` (ms) of `.git/index` (`readIndexModified`): an entry whose mtime is not
   * before it may be a file changed within the same timestamp tick (racy git), so size and mtime
   * are not trusted for it and the file is hashed. Without it, every entry is trusted.
   */
  readonly indexLastModified?: number;
}

interface CompareLimits {
  readonly digest: Sha1;
  readonly maxFileBytes: number;
  readonly indexLastModified: number;
}

type StatFile = Blob & { readonly lastModified?: number };

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

/** The file at `path` (relative to `root`, `/`-separated), or `null` when it or a folder is missing. */
async function fileAt(root: DirectoryHandleLike, path: string): Promise<StatFile | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  try {
    let dir = root;
    for (const part of parts) dir = await dir.getDirectoryHandle(part);
    return await (await dir.getFileHandle(name)).getFile();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** The entry's mtime in whole milliseconds, as the `lastModified` it was made from. */
function entryMillis(entry: GitIndexEntry): number {
  return entry.mtimeSec * 1000 + Math.trunc(entry.mtimeNsec / 1_000_000);
}

const tooLarge = (path: string): GitWriteRefusal => ({
  kind: 'unsupported-write',
  reason: 'too-large',
  path,
});

/** Size and mtime match the entry, and the entry is older than the index (not racy). */
function trustedByStat(
  file: StatFile,
  entry: GitIndexEntry,
  limits: CompareLimits,
): boolean {
  const millis = entryMillis(entry);
  return (
    file.lastModified !== undefined &&
    Math.trunc(file.lastModified) === millis &&
    millis < limits.indexLastModified
  );
}

async function compareFile(
  path: string,
  file: StatFile,
  entry: GitIndexEntry,
  limits: CompareLimits,
): Promise<GitWriteResult<WorktreeStatus>> {
  const { digest, maxFileBytes } = limits;
  if (file.size !== entry.size) return { ok: true, value: 'modified' };
  if (trustedByStat(file, entry, limits)) return { ok: true, value: 'clean' };
  if (file.size > maxFileBytes) return { ok: false, refusal: tooLarge(path) };
  const content = new Uint8Array(await file.arrayBuffer());
  const hash = await hashObject('blob', content, digest);
  return { ok: true, value: hash === entry.hash ? 'clean' : 'modified' };
}

async function compareOne(
  root: DirectoryHandleLike,
  index: GitIndex,
  path: string,
  limits: CompareLimits,
): Promise<GitWriteResult<WorktreeStatus>> {
  const entries = findEntries(index, path);
  const file = await fileAt(root, path);
  if (!file) return { ok: true, value: entries.length > 0 ? 'deleted' : 'untracked' };
  const merged = entries.find((entry) => entry.stage === 0);
  if (entries.length === 0) return { ok: true, value: 'untracked' };
  if (!merged) return { ok: true, value: 'modified' };
  return compareFile(path, file, merged, limits);
}

/**
 * The status of each path (relative to the repository root, `/`-separated). A path with only
 * conflict stages is `modified`; one with no entry that exists is `untracked`; an entry whose
 * file is gone is `deleted`. The first file that cannot be read (too large) refuses.
 */
export async function compareWorktree(
  root: DirectoryHandleLike,
  index: GitIndex,
  paths: readonly string[],
  options: CompareWorktreeOptions = {},
): Promise<GitWriteResult<Map<string, WorktreeStatus>>> {
  const limits: CompareLimits = {
    digest: options.sha1 ?? sha1,
    maxFileBytes: options.maxFileBytes ?? MAX_FILE_BYTES,
    indexLastModified: options.indexLastModified ?? Infinity,
  };
  const out = new Map<string, WorktreeStatus>();
  for (const path of paths) {
    const result = await compareOne(root, index, path, limits);
    if (!result.ok) return result;
    out.set(path, result.value);
  }
  return { ok: true, value: out };
}

// ---- modes ------------------------------------------------------------------------------------

/** A mode as the index holds it (a number, `0o120000`) or as a tree does (octal text, `'120000'`). */
export type PathMode = number | string;

const asOctal = (mode: PathMode): string =>
  typeof mode === 'number' ? mode.toString(8) : mode;

/**
 * The refusal for the first path an operation would write or stage with a mode the File System
 * Access API cannot keep: a symbolic link (`120000`), a submodule (`160000`) or an executable file
 * (`100755`, unless `core.filemode` is false: `fileMode` false), which it would write as `100644`.
 */
export function checkWritePaths(
  entries: readonly { readonly path: string; readonly mode: PathMode }[],
  fileMode: boolean,
): GitWriteRefusal | null {
  for (const { path, mode } of entries) {
    const octal = asOctal(mode);
    if (octal === '120000') return refusal('symlink', path);
    if (octal === '160000') return refusal('submodule', path);
    if (octal === '100755' && fileMode) return refusal('executable', path);
  }
  return null;
}

function refusal(
  reason: 'symlink' | 'submodule' | 'executable' | 'filter' | 'working-tree-encoding',
  path: string,
): GitWriteRefusal {
  return { kind: 'unsupported-write', reason, path };
}

// ---- attributes -------------------------------------------------------------------------------

/** The refusal for the first path with a `filter` or `working-tree-encoding` attribute. */
export function checkAttributePaths(
  paths: readonly string[],
  sources: readonly AttrSource[],
): GitWriteRefusal | null {
  for (const path of paths) {
    const reason = refusedAttribute(attributesFor(path, sources));
    if (reason) return refusal(reason, path);
  }
  return null;
}

const decoder = new TextDecoder();

/**
 * The attribute sources for `path`: the `.gitattributes` of the root and of each folder down to the
 * path's own, in that order, then `.git/info/attributes` (`dir` `''`, last: it wins). A missing file
 * gives no source. Pass the same `cache` for several paths to read each file once.
 */
export async function loadAttributeSources(
  root: DirectoryHandleLike,
  gitDir: DirectoryHandleLike,
  path: string,
  cache: Map<string, AttrSource | null> = new Map(),
): Promise<AttrSource[]> {
  const folders = path.split('/').slice(0, -1);
  const sources: AttrSource[] = [];
  for (let depth = 0; depth <= folders.length; depth++) {
    const dir = folders.slice(0, depth).join('/');
    const source = await cached(cache, `w:${dir}`, async () =>
      parseSource(
        await readGitFile(root, [...folders.slice(0, depth), '.gitattributes']),
        dir,
      ),
    );
    if (source) sources.push(source);
  }
  const info = await cached(cache, 'info', async () =>
    parseSource(await readGitFile(gitDir, ['info', 'attributes']), ''),
  );
  if (info) sources.push(info);
  return sources;
}

function parseSource(bytes: Uint8Array | null, dir: string): AttrSource | null {
  return bytes
    ? { dir, rules: parseAttributes(decoder.decode(bytes), dir), macros: dir === '' }
    : null;
}

async function cached(
  cache: Map<string, AttrSource | null>,
  key: string,
  load: () => Promise<AttrSource | null>,
): Promise<AttrSource | null> {
  if (cache.has(key)) return cache.get(key) ?? null;
  const value = await load();
  cache.set(key, value);
  return value;
}
