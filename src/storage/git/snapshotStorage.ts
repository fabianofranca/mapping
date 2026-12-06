import { PROPOSALS_DIR, PROPOSAL_FILE } from '../../model';
import {
  imageMimeType,
  proposalIdOfPath,
  type ProjectStorage,
  IMAGES_DIR,
  MAPPING_FILE,
} from '../types';
import {
  MAX_POINTER_BYTES,
  createLfsTracker,
  parseLfsPointer,
  type LfsReport,
  type LfsTracker,
} from './lfs';
import type { GitTreeEntry } from './objects';
import type { GitRepo } from './repo';

// A read-only `ProjectStorage` over git (decision 5 of stage #3219): one commit's project folder,
// or a pair (A, B) where the review's synthetic proposal finds its files under
// `proposals/<id>/…`, served from B. `loadProject` reads it unchanged, so an old `schemaVersion`
// migrates as it does from a folder. It has no `stat*` method (nothing polls), no conversations
// and no stored proposals. Every write throws `HistoryReadOnlyError`.

/** A write was asked of a past version. */
export class HistoryReadOnlyError extends Error {
  constructor(readonly operation: string) {
    super(`A past version is read-only: ${operation}`);
    this.name = 'HistoryReadOnlyError';
  }
}

/** The files of one version of the project folder: what a snapshot reads from. */
export interface SnapshotFiles {
  /** A file by its path from the project root; `null` if it is not there or the path is invalid. */
  readFile(path: string): Promise<Blob | null>;
  /** The files under `dir`, recursive, as paths from the project root, in alphabetical order. */
  listFiles(dir: string): Promise<string[]>;
  /**
   * The raw bytes (before LFS resolution) of every file under `dir` that is at most `maxBytes`, one
   * per distinct blob. Only a version read from git has it; a working side does not, so it is
   * skipped where this is the way in (the LFS notice).
   */
  smallFiles?(dir: string, maxBytes: number): Promise<Uint8Array[]>;
  /**
   * The raw bytes (before LFS resolution) of one file, only when it is at most `maxBytes`; `null`
   * when it is larger or not there. Like `smallFiles`, only a version read from git has it.
   */
  readSmall?(path: string, maxBytes: number): Promise<Uint8Array | null>;
}

export interface SnapshotSide {
  /** What `copyId` and the labels use: a short hash, or `working`. */
  readonly id: string;
  readonly files: SnapshotFiles;
}

/** The synthetic proposal of a pair, already built from the two projects. */
export interface SnapshotProposal {
  readonly id: string;
  /** The text of its `proposal.json`. */
  readonly text: string;
}

export interface SnapshotStorage extends ProjectStorage {
  readonly copyId: string;
  /**
   * Counts the images the snapshot keeps in Git LFS and the ones this clone does not have. It reads
   * the trees and only the blobs of 1 KB or less (a pointer is about 130 bytes), so a large image
   * is never inflated for it; a side with no git tree (Uncommitted changes) is skipped.
   */
  lfsReport(): Promise<LfsReport>;
}

export interface SnapshotOptions {
  readonly a: SnapshotSide;
  /** With `proposal`: the side the synthetic proposal's files come from. */
  readonly b?: SnapshotSide;
  readonly proposal?: SnapshotProposal;
  readonly lfs: LfsTracker;
  readonly folderName?: string;
}

function segmentsOf(path: string): string[] | null {
  const parts = path.split('/');
  return parts.some((p) => p === '' || p === '.' || p === '..' || p.includes('\\'))
    ? null
    : parts;
}

function sortedPaths(paths: string[]): string[] {
  return paths.sort();
}

/** The files of a tree of the repository (`null`: the folder does not exist in that commit). */
export function gitTreeFiles(
  repo: GitRepo,
  tree: string | null,
  lfs: LfsTracker,
): SnapshotFiles {
  const folderAt = async (parts: readonly string[]): Promise<string | null> => {
    let current = tree;
    for (const name of parts) {
      if (current === null) return null;
      const entry = (await repo.readTree(current))?.find(
        (e) => e.name === name && e.type === 'tree',
      );
      current = entry?.hash ?? null;
    }
    return current;
  };

  const fileEntry = (entries: GitTreeEntry[] | null, name: string): GitTreeEntry | null =>
    entries?.find((e) => e.name === name && e.type === 'blob' && e.mode !== '120000') ??
    null;

  const walkEntries = async (
    hash: string,
    prefix: string,
    out: { path: string; hash: string }[],
  ): Promise<void> => {
    for (const entry of (await repo.readTree(hash)) ?? []) {
      if (entry.type === 'tree')
        await walkEntries(entry.hash, `${prefix}${entry.name}/`, out);
      else if (entry.type === 'blob' && entry.mode !== '120000')
        out.push({ path: `${prefix}${entry.name}`, hash: entry.hash });
    }
  };

  return {
    async readFile(path) {
      const parts = segmentsOf(path);
      if (!parts || tree === null) return null;
      const name = parts[parts.length - 1] as string;
      const folder = await folderAt(parts.slice(0, -1));
      if (folder === null) return null;
      const entry = fileEntry(await repo.readTree(folder), name);
      const bytes = entry ? await repo.readBlob(entry.hash) : null;
      const content = bytes ? await lfs.resolve(bytes) : null;
      return content
        ? new Blob([content as Uint8Array<ArrayBuffer>], { type: imageMimeType(name) })
        : null;
    },
    async listFiles(dir) {
      const parts = segmentsOf(dir);
      if (!parts) return [];
      const folder = await folderAt(parts);
      if (folder === null) return [];
      const entries: { path: string; hash: string }[] = [];
      await walkEntries(folder, `${parts.join('/')}/`, entries);
      return sortedPaths(entries.map((entry) => entry.path));
    },
    async readSmall(path, maxBytes) {
      const parts = segmentsOf(path);
      if (!parts || tree === null) return null;
      const folder = await folderAt(parts.slice(0, -1));
      if (folder === null) return null;
      const entry = fileEntry(
        await repo.readTree(folder),
        parts[parts.length - 1] as string,
      );
      const content = entry ? await repo.readSmallBlob(entry.hash, maxBytes) : null;
      return content === 'large' ? null : content;
    },
    async smallFiles(dir, maxBytes) {
      const parts = segmentsOf(dir);
      const folder = parts ? await folderAt(parts) : null;
      if (parts === null || folder === null) return [];
      const entries: { path: string; hash: string }[] = [];
      await walkEntries(folder, `${parts.join('/')}/`, entries);
      const out: Uint8Array[] = [];
      for (const hash of new Set(entries.map((entry) => entry.hash))) {
        const content = await repo.readSmallBlob(hash, maxBytes);
        if (content !== null && content !== 'large') out.push(content);
      }
      return out;
    },
  };
}

function refuse(operation: string): Promise<never> {
  return Promise.reject(new HistoryReadOnlyError(operation));
}

/** The files a synthetic proposal serves: `proposals/<id>/…` is B's project folder. */
function proposalFiles(
  options: SnapshotOptions,
): { id: string; text: string; files: SnapshotFiles } | null {
  const { b, proposal } = options;
  return b && proposal ? { id: proposal.id, text: proposal.text, files: b.files } : null;
}

/** A read-only storage over one version of the project, or a pair for the review of a diff. */
export function createSnapshotStorage(options: SnapshotOptions): SnapshotStorage {
  const { a, b, lfs } = options;
  const synthetic = proposalFiles(options);
  const prefix = (id: string) => `${PROPOSALS_DIR}/${id}/`;

  /** The version and the path inside it that a project path stands for. */
  const route = (path: string): { files: SnapshotFiles; path: string } | null => {
    const id = proposalIdOfPath(path);
    if (id === null) return { files: a.files, path };
    if (!synthetic || id !== synthetic.id) return null;
    return { files: synthetic.files, path: path.slice(prefix(id).length) };
  };

  const read = async (path: string): Promise<Blob | null> => {
    if (synthetic && path === `${prefix(synthetic.id)}${PROPOSAL_FILE}`) {
      return new Blob([synthetic.text]);
    }
    const target = route(path);
    // A stored proposal's own files never show: only the synthetic one has any.
    if (!target || (target.files === a.files && path.startsWith(`${PROPOSALS_DIR}/`)))
      return null;
    if (target.files === a.files && (await missingInAfter(path))) return null;
    return target.files.readFile(target.path);
  };

  /**
   * An image the commit (B) keeps as an LFS pointer whose object is not in this clone: B's file has
   * the parent's name, so it is not listed as changed and would be read from A, showing the
   * parent's real image. It is missing (finding 1.2 of #4338). A's own view reads the same path, so
   * the Before view of that one image shows it missing too.
   */
  const missingInAfter = async (path: string): Promise<boolean> => {
    if (!b || !path.startsWith(`${IMAGES_DIR}/`)) return false;
    const raw = await b.files.readSmall?.(path, MAX_POINTER_BYTES);
    return (
      raw != null && parseLfsPointer(raw) !== null && (await lfs.resolve(raw)) === null
    );
  };

  const text = async (path: string): Promise<string | null> =>
    (await read(path))?.text() ?? null;

  const readonly: Pick<
    ProjectStorage,
    | 'saveMapping'
    | 'writeImage'
    | 'removeImage'
    | 'writeSpec'
    | 'removeSpec'
    | 'writeIconPack'
    | 'removeIconPack'
    | 'writeSpecFile'
    | 'removeSpecFile'
    | 'removeSpecDir'
    | 'writeProposal'
    | 'removeProposal'
    | 'writeThread'
    | 'removeThread'
    | 'writeBackup'
  > = {
    saveMapping: () => refuse('saveMapping'),
    writeImage: () => refuse('writeImage'),
    removeImage: () => refuse('removeImage'),
    writeSpec: () => refuse('writeSpec'),
    removeSpec: () => refuse('removeSpec'),
    writeIconPack: () => refuse('writeIconPack'),
    removeIconPack: () => refuse('removeIconPack'),
    writeSpecFile: () => refuse('writeSpecFile'),
    removeSpecFile: () => refuse('removeSpecFile'),
    removeSpecDir: () => refuse('removeSpecDir'),
    writeProposal: () => refuse('writeProposal'),
    removeProposal: () => refuse('removeProposal'),
    writeThread: () => refuse('writeThread'),
    removeThread: () => refuse('removeThread'),
    writeBackup: () => refuse('writeBackup'),
  };

  return {
    ...readonly,
    kind: 'folder',
    ...(options.folderName === undefined ? {} : { folderName: options.folderName }),
    copyId: b ? `history:${a.id}:${b.id}` : `history:${a.id}`,
    loadMapping: () => text(MAPPING_FILE),
    readImage: read,
    listImages: () => a.files.listFiles(IMAGES_DIR),
    readSpec: text,
    readIconPack: text,
    listSpecDir: (dir) => a.files.listFiles(dir),
    readSpecFile: read,
    listProposals: async () => (synthetic ? [synthetic.id] : []),
    readProposal: async (id) =>
      synthetic && id === synthetic.id ? synthetic.text : null,
    async listProposalFiles(id) {
      if (!synthetic || id !== synthetic.id) return [];
      const files = [`${prefix(id)}${PROPOSAL_FILE}`];
      for (const dir of [IMAGES_DIR, 'specs']) {
        for (const file of await synthetic.files.listFiles(dir)) {
          files.push(`${prefix(id)}${file}`);
        }
      }
      return sortedPaths(files);
    },
    listThreads: async () => [],
    readThread: async () => null,
    async lfsReport() {
      for (const side of [a, b]) {
        const small = await side?.files.smallFiles?.(IMAGES_DIR, MAX_POINTER_BYTES);
        for (const bytes of small ?? []) await lfs.check(bytes);
      }
      return lfs.report();
    },
  };
}

export interface GitSnapshotSource {
  readonly id: string;
  /** The project folder's tree in that commit (`HistoryEntry.projectTree`). */
  readonly tree: string | null;
  /**
   * The files of the open project's folder (Uncommitted changes, decision 11 of stage #3219), read
   * through its storage: used instead of `tree`, which is then `null`.
   */
  readonly files?: SnapshotFiles;
}

export interface GitSnapshotOptions {
  readonly a: GitSnapshotSource;
  readonly b?: GitSnapshotSource;
  readonly proposal?: SnapshotProposal;
  readonly folderName?: string;
}

/** A snapshot of one commit, or of a pair, read from the repository's objects. */
export function createGitSnapshot(
  repo: GitRepo,
  options: GitSnapshotOptions,
): SnapshotStorage {
  const lfs = createLfsTracker((path) => repo.readGitFile(path));
  const side = (source: GitSnapshotSource): SnapshotSide => ({
    id: source.id,
    files: source.files ?? gitTreeFiles(repo, source.tree, lfs),
  });
  return createSnapshotStorage({
    a: side(options.a),
    ...(options.b ? { b: side(options.b) } : {}),
    ...(options.proposal ? { proposal: options.proposal } : {}),
    lfs,
    ...(options.folderName === undefined ? {} : { folderName: options.folderName }),
  });
}
