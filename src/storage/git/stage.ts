import { GITIGNORE_FILE } from '../../model/backups';
import { IMAGES_DIR } from '../../model/containers';
import { COMMENTS_DIR } from '../../model/thread';
import { PEOPLE_DIR } from '../../model/people';
import { PROPOSALS_DIR } from '../../model/proposal';
import { SHARED_LINK_FILE } from '../../model/sharedFolder';
import { SPECS_DIR } from '../../model/specializations';
import type { DirectoryHandleLike } from '../folder';
import { ICONS_DIR } from '../types';
import type { GitWriteRefusal, GitWriteResult } from './errors';
import {
  makeEntry,
  removeEntries,
  setEntries,
  type GitIndex,
  type GitIndexEntry,
} from './gitIndex';
import { attributesFor } from './attributes';
import {
  convertToGit,
  eolActionFor,
  NO_EOL_CONFIG,
  type EolAction,
  type EolConfig,
} from './eol';
import { hashObject, sha1 as nativeSha1 } from './hash';
import { createIgnoreMatcher } from './ignore';
import type { GitRepo } from './repo';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  MAX_FILE_BYTES,
  type WorktreeStatus,
} from './worktree';
import { writeObjects, type WriteObjectsOptions } from './writeObjects';

/**
 * What a commit stages (decision 15 of stage #4763): `git add <project folder>`.
 *
 * - Every tracked file under the project folder that changed or is gone is staged, wherever it is.
 * - Every new file under the project's own content (`mapping.json`, the root `.gitignore` and
 *   `shared.json` the app writes, `images/`, `specs/`, `icons/`, `proposals/`, `comments/`,
 *   `people/`) is staged unless `.gitignore` or `.git/info/exclude` ignores it. Other new files
 *   (`backups/`, a user's `notes.txt`, a `.DS_Store` that only a global ignore file excludes) stay
 *   out, and so do temporaries: a name ending in `.crswap` (Chrome's swap file) or starting with
 *   `.` and ending in `.tmp` (the MCP's leftover), see `isTemporaryFile`.
 * - A tracked file keeps its index mode; a new one is `100644`.
 * - The bytes are what `git add` would store: `core.autocrlf` and the `text`, `eol` and `crlf`
 *   attributes turn CRLF into LF (`eol.ts`); `core.safecrlf=true` on such a file, and the `ident`
 *   attribute, are refused (`line-endings`), as are `filter` and `working-tree-encoding`.
 * - The browser cannot read the global ignore file (`core.excludesFile`), so a new file with a
 *   well-known OS junk name (`.DS_Store`, `Thumbs.db`, `desktop.ini`, `._*`) is never staged, as if
 *   a global ignore listed it. This is the safest side: a junk file silently committed cannot be
 *   taken back from the history. A file the index already tracks is always kept and followed.
 *
 * Nothing outside the project folder is touched: the commit's tree is the whole index, so what was
 * staged in the terminal goes in too, and the dialog lists it.
 */

/** The names under the project folder whose new files are staged. */
export const PROJECT_CONTENT: readonly string[] = [
  'mapping.json',
  GITIGNORE_FILE,
  SHARED_LINK_FILE,
  IMAGES_DIR,
  SPECS_DIR,
  ICONS_DIR,
  PROPOSALS_DIR,
  COMMENTS_DIR,
  PEOPLE_DIR,
];

export type StageChange = 'added' | 'modified' | 'deleted';

export interface StagedFile {
  /** Relative to the repository root, `/`-separated. */
  readonly path: string;
  readonly change: StageChange;
}

export interface StageRequest {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  readonly gitDir: DirectoryHandleLike;
  /** The project folder, as folder names under `root` (empty when it is the root). */
  readonly projectPath: readonly string[];
  readonly index: GitIndex;
  /** `core.filemode`. */
  readonly fileMode: boolean;
  readonly repo: Pick<GitRepo, 'hasObject'> & Partial<Pick<GitRepo, 'readBlob'>>;
  /** `core.autocrlf` and `core.safecrlf` (`ConfigSettings` has them); none when absent. */
  readonly eol?: EolConfig;
  /** `lastModified` of `.git/index` (`readIndexModified`), for the racy-git check. */
  readonly indexLastModified: number | null;
  /** Write the blobs now (`true`), or only hash them: the plan the dialog shows. */
  readonly write: boolean;
  readonly options?: WriteObjectsOptions & { readonly maxFileBytes?: number };
}

export interface StageResult {
  /** The index with the staged files; it is not written to disk. */
  readonly index: GitIndex;
  readonly staged: readonly StagedFile[];
  /** Blob objects written (not already in the repository). */
  readonly blobsWritten: number;
}

type StatFile = Blob & { readonly lastModified?: number };

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
}

async function folderAt(
  root: DirectoryHandleLike,
  path: readonly string[],
): Promise<DirectoryHandleLike | null> {
  let dir = root;
  try {
    for (const part of path) dir = await dir.getDirectoryHandle(part);
    return dir;
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function fileAtPath(
  root: DirectoryHandleLike,
  path: string,
): Promise<StatFile | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const dir = await folderAt(root, parts);
  if (!dir) return null;
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Every file below `dir` (names relative to `prefix`), folders walked depth first. */
async function walk(
  dir: DirectoryHandleLike,
  prefix: string,
  out: string[],
): Promise<void> {
  for await (const entry of dir.values()) {
    if (entry.kind === 'directory') await walk(entry, `${prefix}${entry.name}/`, out);
    else out.push(`${prefix}${entry.name}`);
  }
}

/** The files the project's own content has on disk (relative to the repository root). */
async function contentFiles(
  root: DirectoryHandleLike,
  projectPath: readonly string[],
): Promise<string[]> {
  const project = await folderAt(root, projectPath);
  if (!project) return [];
  const base = projectPath.length === 0 ? '' : `${projectPath.join('/')}/`;
  const out: string[] = [];
  for (const name of PROJECT_CONTENT) {
    const dir = await folderAt(project, [name]);
    if (dir) await walk(dir, `${base}${name}/`, out);
    else if (await fileAtPath(project, name)) out.push(`${base}${name}`);
  }
  return out;
}

const JUNK_NAMES: ReadonlySet<string> = new Set([
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
]);

/** A well-known OS junk file (`.DS_Store`, `Thumbs.db`, `desktop.ini`, AppleDouble `._*`). */
export function isOsJunk(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return JUNK_NAMES.has(name) || name.startsWith('._');
}

/**
 * A temporary leftover: Chrome's `<name>.crswap` swap file or the MCP's `.<name>.<hex>.tmp`. Never
 * staged when new; a tracked one is still followed.
 */
export function isTemporaryFile(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.endsWith('.crswap') || (name.startsWith('.') && name.endsWith('.tmp'));
}

const refusal = (
  reason: 'too-large',
  path: string,
): { ok: false; refusal: GitWriteRefusal } => ({
  ok: false,
  refusal: { kind: 'unsupported-write', reason, path },
});

interface Candidate {
  readonly path: string;
  readonly mode: number;
  readonly change: StageChange;
}

function compareOptions(request: StageRequest) {
  return {
    maxFileBytes: request.options?.maxFileBytes ?? MAX_FILE_BYTES,
    ...(request.indexLastModified === null
      ? {}
      : { indexLastModified: request.indexLastModified }),
    ...(request.options?.sha1 ? { sha1: request.options.sha1 } : {}),
  };
}

/**
 * What staging does to a tracked file. An intent-to-add entry (`git add -N`) is only a placeholder:
 * `git add` stages its file even when it still looks clean (an empty one).
 */
function trackedChange(
  entry: GitIndexEntry,
  status: WorktreeStatus | undefined,
): StageChange | null {
  if (status === 'modified' || status === 'deleted') return status;
  return entry.intentToAdd && status === 'clean' ? 'modified' : null;
}

/** Tracked files under the project and new files of its content, with what changed. */
async function findChanges(
  request: StageRequest,
  prefix: string,
): Promise<GitWriteResult<Candidate[]>> {
  const { root, gitDir, index, projectPath } = request;
  const tracked = index.entries.filter(
    (entry) => entry.stage === 0 && entry.path.startsWith(prefix),
  );
  const compared = await compareWorktree(
    root,
    index,
    tracked.map((entry) => entry.path),
    compareOptions(request),
  );
  if (!compared.ok) return compared;
  const out: Candidate[] = [];
  for (const entry of tracked) {
    const change = trackedChange(entry, compared.value.get(entry.path));
    if (change) out.push({ path: entry.path, mode: entry.mode, change });
  }
  const known = new Set(index.entries.map((entry) => entry.path));
  const ignore = createIgnoreMatcher(root, gitDir);
  for (const path of await contentFiles(root, projectPath)) {
    if (known.has(path) || isOsJunk(path) || isTemporaryFile(path)) continue;
    if (await ignore.isIgnored(path)) continue;
    out.push({ path, mode: 0o100644, change: 'added' });
  }
  return { ok: true, value: out };
}

/** How each file to stage has its line endings handled, or the refusal for the first it cannot honor. */
async function checkCandidates(
  request: StageRequest,
  candidates: readonly Candidate[],
): Promise<GitWriteResult<Map<string, EolAction>>> {
  const present = candidates.filter((c) => c.change !== 'deleted');
  const modes = checkWritePaths(present, request.fileMode);
  if (modes) return { ok: false, refusal: modes };
  const config = request.eol ?? NO_EOL_CONFIG;
  const cache = new Map();
  const actions = new Map<string, EolAction>();
  for (const candidate of present) {
    const sources = await loadAttributeSources(
      request.root,
      request.gitDir,
      candidate.path,
      cache,
    );
    const found = checkAttributePaths([candidate.path], sources);
    if (found) return { ok: false, refusal: found };
    const attrs = attributesFor(candidate.path, sources);
    if (attrs.ident !== null && attrs.ident !== false) {
      return {
        ok: false,
        refusal: {
          kind: 'unsupported-write',
          reason: 'line-endings',
          path: candidate.path,
        },
      };
    }
    actions.set(candidate.path, eolActionFor(attrs, config));
  }
  return { ok: true, value: actions };
}

/**
 * The hashes a dry run already computed, by repository folder, path, size and time: the History
 * counts the commit's files after every edit, so a new image is read and hashed once, not each time.
 * Only a dry run uses it (a write must put the blob in the repository).
 */
const DRY_HASHES = new WeakMap<object, Map<string, string>>();
const DRY_HASHES_MAX = 2000;

function dryHashes(root: object): Map<string, string> {
  let map = DRY_HASHES.get(root);
  if (!map) DRY_HASHES.set(root, (map = new Map()));
  if (map.size > DRY_HASHES_MAX) map.clear();
  return map;
}

interface BlobSource {
  readonly size: number;
  readonly lastModified?: number | undefined;
  /** What `git add` stores for the file (line endings converted); `null`: a conversion it refuses. */
  read(): Promise<Uint8Array | null>;
}

/** The blob's id, written to the repository unless this is a dry run (`newBlob`: it was not there). */
async function blobFor(
  request: StageRequest,
  path: string,
  file: BlobSource,
): Promise<{ hash: string; newBlob: boolean } | null> {
  if (!request.write) {
    const hash = await dryHash(request, path, file);
    return hash === null ? null : { hash, newBlob: false };
  }
  const content = await file.read();
  if (content === null) return null;
  const written = await writeObjects(
    request.gitDir,
    request.repo,
    [{ type: 'blob', content }],
    request.options ?? {},
  );
  return { hash: written.hashes[0] ?? '', newBlob: written.written.length > 0 };
}

async function dryHash(
  request: StageRequest,
  path: string,
  file: BlobSource,
): Promise<string | null> {
  const digest = request.options?.sha1 ?? nativeSha1;
  const hashOf = async (): Promise<string | null> => {
    const content = await file.read();
    return content === null ? null : hashObject('blob', content, digest);
  };
  if (!file.lastModified) return hashOf();
  const cache = dryHashes(request.root);
  const eol = request.eol ?? NO_EOL_CONFIG;
  const key = `${path}\0${file.size}\0${file.lastModified}\0${eol.autocrlf}${eol.safecrlf}`;
  let hash = cache.get(key);
  if (hash === undefined) {
    const computed = await hashOf();
    if (computed === null) return null;
    cache.set(key, (hash = computed));
  }
  return hash;
}

/** The working file's bytes as `git add` stores them (`indexBlob`: only read for an `auto` action). */
async function gitBytes(
  request: StageRequest,
  candidate: Candidate,
  action: EolAction,
  file: Blob,
): Promise<Uint8Array | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (action === 'binary') return bytes;
  const indexed =
    action === 'auto' && candidate.change === 'modified'
      ? request.index.entries.find((e) => e.stage === 0 && e.path === candidate.path)
      : undefined;
  const indexBlob = indexed ? await request.repo.readBlob?.(indexed.hash) : null;
  const converted = convertToGit({
    bytes,
    action,
    config: request.eol ?? NO_EOL_CONFIG,
    indexBlob,
  });
  return converted.ok ? converted.bytes : null;
}

async function entryFor(
  request: StageRequest,
  candidate: Candidate,
  action: EolAction,
): Promise<GitWriteResult<GitIndexEntry & { readonly newBlob: boolean }>> {
  const file = await fileAtPath(request.root, candidate.path);
  if (!file) return { ok: false, refusal: { kind: 'index-changed' } };
  if (file.size > (request.options?.maxFileBytes ?? MAX_FILE_BYTES)) {
    return refusal('too-large', candidate.path);
  }
  const source: BlobSource = {
    size: file.size,
    lastModified: file.lastModified,
    read: () => gitBytes(request, candidate, action, file),
  };
  const blob = await blobFor(request, candidate.path, source);
  if (blob === null) {
    return {
      ok: false,
      refusal: {
        kind: 'unsupported-write',
        reason: 'line-endings',
        path: candidate.path,
      },
    };
  }
  const entry = makeEntry({
    path: candidate.path,
    mode: candidate.mode,
    hash: blob.hash,
    size: file.size,
    lastModified: file.lastModified ?? 0,
  });
  return { ok: true, value: { ...entry, newBlob: blob.newBlob } };
}

interface Staging {
  readonly entries: GitIndexEntry[];
  readonly staged: StagedFile[];
  readonly blobsWritten: number;
}

/** A change the dialog lists: all but a file whose blob is the index's own (only its line endings differ), and an intent-to-add placeholder is always listed. */
function isListed(
  change: StageChange,
  old: GitIndexEntry | undefined,
  hash: string,
): boolean {
  return change !== 'modified' || old?.intentToAdd === true || old?.hash !== hash;
}

/** The index entry of each file to stage (`deleted` ones have none) and what the dialog lists. */
async function stageCandidates(
  request: StageRequest,
  candidates: readonly Candidate[],
  actions: ReadonlyMap<string, EolAction>,
): Promise<GitWriteResult<Staging>> {
  const before = new Map(
    request.index.entries.filter((e) => e.stage === 0).map((e) => [e.path, e]),
  );
  const entries: GitIndexEntry[] = [];
  const staged: StagedFile[] = [];
  let blobsWritten = 0;
  for (const candidate of candidates) {
    const { path, change } = candidate;
    if (change === 'deleted') {
      staged.push({ path, change });
      continue;
    }
    const made = await entryFor(request, candidate, actions.get(path) ?? 'binary');
    if (!made.ok) return made;
    const { newBlob, ...entry } = made.value;
    entries.push(entry);
    // Same blob as the index's (the file only differs by line endings): refresh the stat, stage nothing.
    if (isListed(change, before.get(path), entry.hash)) {
      staged.push({ path, change });
    }
    if (newBlob) blobsWritten++;
  }
  return { ok: true, value: { entries, staged, blobsWritten } };
}

/**
 * Stages the project's changes into `request.index` (in memory) and, with `write`, writes the new
 * blobs. Refuses with the path for a symbolic link, submodule, executable, an attribute the app
 * cannot honor (`filter`, `working-tree-encoding`) or a file above 64 MiB.
 */
export async function stageProject(
  request: StageRequest,
): Promise<GitWriteResult<StageResult>> {
  const prefix =
    request.projectPath.length === 0 ? '' : `${request.projectPath.join('/')}/`;
  const found = await findChanges(request, prefix);
  if (!found.ok) return found;
  const checked = await checkCandidates(request, found.value);
  if (!checked.ok) return checked;
  const built = await stageCandidates(request, found.value, checked.value);
  if (!built.ok) return built;
  const { entries, staged, blobsWritten } = built.value;
  const gone = found.value.filter((c) => c.change === 'deleted').map((c) => c.path);
  const index = removeEntries(setEntries(request.index, entries), gone);
  staged.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { ok: true, value: { index, staged, blobsWritten } };
}
