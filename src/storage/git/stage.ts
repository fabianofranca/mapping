import { IMAGES_DIR } from '../../model/containers';
import { COMMENTS_DIR } from '../../model/thread';
import { PEOPLE_DIR } from '../../model/people';
import { PROPOSALS_DIR } from '../../model/proposal';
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
import { hashObject, sha1 as nativeSha1 } from './hash';
import { createIgnoreMatcher } from './ignore';
import type { GitRepo } from './repo';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
  MAX_FILE_BYTES,
} from './worktree';
import { writeObjects, type WriteObjectsOptions } from './writeObjects';

/**
 * What a commit stages (decision 15 of stage #4763): `git add <project folder>`.
 *
 * - Every tracked file under the project folder that changed or is gone is staged, wherever it is.
 * - Every new file under the project's own content (`mapping.json`, `images/`, `specs/`, `icons/`,
 *   `proposals/`, `comments/`, `people/`) is staged unless `.gitignore` or `.git/info/exclude`
 *   ignores it. Other new files (`backups/`, a `.DS_Store` that only a global ignore file excludes)
 *   stay out.
 * - A tracked file keeps its index mode; a new one is `100644`.
 *
 * Nothing outside the project folder is touched: the commit's tree is the whole index, so what was
 * staged in the terminal goes in too, and the dialog lists it.
 */

/** The names under the project folder whose new files are staged. */
export const PROJECT_CONTENT: readonly string[] = [
  'mapping.json',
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
  readonly repo: Pick<GitRepo, 'hasObject'>;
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
    const status = compared.value.get(entry.path);
    if (status === 'modified' || status === 'deleted') {
      out.push({ path: entry.path, mode: entry.mode, change: status });
    }
  }
  const known = new Set(index.entries.map((entry) => entry.path));
  const ignore = createIgnoreMatcher(root, gitDir);
  for (const path of await contentFiles(root, projectPath)) {
    if (known.has(path) || (await ignore.isIgnored(path))) continue;
    out.push({ path, mode: 0o100644, change: 'added' });
  }
  return { ok: true, value: out };
}

async function checkCandidates(
  request: StageRequest,
  candidates: readonly Candidate[],
): Promise<GitWriteRefusal | null> {
  const present = candidates.filter((c) => c.change !== 'deleted');
  const modes = checkWritePaths(present, request.fileMode);
  if (modes) return modes;
  const cache = new Map();
  for (const candidate of present) {
    const sources = await loadAttributeSources(
      request.root,
      request.gitDir,
      candidate.path,
      cache,
    );
    const found = checkAttributePaths([candidate.path], sources);
    if (found) return found;
  }
  return null;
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
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** The blob's id, written to the repository unless this is a dry run (`newBlob`: it was not there). */
async function blobFor(
  request: StageRequest,
  path: string,
  file: BlobSource,
): Promise<{ hash: string; newBlob: boolean }> {
  if (!request.write) return { hash: await dryHash(request, path, file), newBlob: false };
  const content = new Uint8Array(await file.arrayBuffer());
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
): Promise<string> {
  const digest = request.options?.sha1 ?? nativeSha1;
  if (!file.lastModified) {
    return hashObject('blob', new Uint8Array(await file.arrayBuffer()), digest);
  }
  const cache = dryHashes(request.root);
  const key = `${path}\0${file.size}\0${file.lastModified}`;
  let hash = cache.get(key);
  if (hash === undefined) {
    hash = await hashObject('blob', new Uint8Array(await file.arrayBuffer()), digest);
    cache.set(key, hash);
  }
  return hash;
}

async function entryFor(
  request: StageRequest,
  candidate: Candidate,
): Promise<GitWriteResult<GitIndexEntry & { readonly newBlob: boolean }>> {
  const file = await fileAtPath(request.root, candidate.path);
  if (!file) return { ok: false, refusal: { kind: 'index-changed' } };
  if (file.size > (request.options?.maxFileBytes ?? MAX_FILE_BYTES)) {
    return refusal('too-large', candidate.path);
  }
  const { hash, newBlob } = await blobFor(request, candidate.path, file);
  const entry = makeEntry({
    path: candidate.path,
    mode: candidate.mode,
    hash,
    size: file.size,
    lastModified: file.lastModified ?? 0,
  });
  return { ok: true, value: { ...entry, newBlob } };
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
  const refused = await checkCandidates(request, found.value);
  if (refused) return { ok: false, refusal: refused };
  const entries: GitIndexEntry[] = [];
  const staged: StagedFile[] = [];
  let blobsWritten = 0;
  for (const candidate of found.value) {
    staged.push({ path: candidate.path, change: candidate.change });
    if (candidate.change === 'deleted') continue;
    const made = await entryFor(request, candidate);
    if (!made.ok) return made;
    const { newBlob, ...entry } = made.value;
    entries.push(entry);
    if (newBlob) blobsWritten++;
  }
  const gone = found.value.filter((c) => c.change === 'deleted').map((c) => c.path);
  const index = removeEntries(setEntries(request.index, entries), gone);
  staged.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { ok: true, value: { index, staged, blobsWritten } };
}
