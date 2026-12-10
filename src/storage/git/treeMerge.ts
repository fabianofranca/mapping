import { GitFormatError } from './errors';
import type { GitTreeEntry } from './objects';
import type { GitRepo } from './repo';

// The three-way tree merge of decision 20 of stage #4763: the whole repository, path by path, with
// no rename detection. A subtree whose hash is equal on two sides is never read, and no blob is
// read at all: files are compared by hash and mode. `ours` is the tree the merge result starts
// from, so only what theirs changed alone is "taken"; what both changed differently is a conflict.

export type TreeConflictKind =
  'content' | 'add-add' | 'modify-delete' | 'file-folder' | 'mode';

export interface TakenPath {
  path: string;
  change: 'add' | 'modify' | 'delete';
  /** Theirs' blob hash and mode; `null` for a `delete`. */
  hash: string | null;
  mode: string | null;
}

export interface TreeConflict {
  path: string;
  kind: TreeConflictKind;
}

export interface TreeMergeResult {
  /** Files only, sorted by path. */
  taken: TakenPath[];
  /** Sorted by path; a file/folder conflict is at the path where the types differ. */
  conflicts: TreeConflict[];
}

/** What a tree holds under one name: a file-like entry (blob, symlink, submodule) or a folder. */
interface Slot {
  file?: GitTreeEntry;
  tree?: string;
}

type Hash = string | null;

function slotOf(entry: GitTreeEntry | undefined): Slot {
  if (!entry) return {};
  return entry.type === 'tree' ? { tree: entry.hash } : { file: entry };
}

function sameFile(a: GitTreeEntry | undefined, b: GitTreeEntry | undefined): boolean {
  if (!a || !b) return a === b;
  return a.hash === b.hash && a.mode === b.mode;
}

async function entriesOf(repo: GitRepo, hash: Hash): Promise<Map<string, GitTreeEntry>> {
  if (hash === null) return new Map();
  const entries = await repo.readTree(hash);
  if (!entries) throw new GitFormatError(`Missing tree ${hash}`);
  return new Map(entries.map((entry) => [entry.name, entry]));
}

function fileConflictKind(
  base: GitTreeEntry | undefined,
  ours: GitTreeEntry | undefined,
  theirs: GitTreeEntry | undefined,
): TreeConflictKind {
  if (ours && theirs) {
    if (ours.hash === theirs.hash) return 'mode';
    return base ? 'content' : 'add-add';
  }
  return 'modify-delete';
}

class Merge {
  readonly taken: TakenPath[] = [];
  readonly conflicts: TreeConflict[] = [];

  constructor(private readonly repo: GitRepo) {}

  /** Merges the folders `base`, `ours` and `theirs` (hashes, `null` for none) under `prefix`. */
  async dir(prefix: string, base: Hash, ours: Hash, theirs: Hash): Promise<void> {
    // Equal on both sides: nothing to take (ours has it, or theirs changed nothing).
    if (ours === theirs || theirs === base) return;
    const [b, o, t] = await Promise.all([
      entriesOf(this.repo, base),
      entriesOf(this.repo, ours),
      entriesOf(this.repo, theirs),
    ]);
    const names = new Set([...b.keys(), ...o.keys(), ...t.keys()]);
    for (const name of names) {
      await this.name(
        prefix + name,
        slotOf(b.get(name)),
        slotOf(o.get(name)),
        slotOf(t.get(name)),
      );
    }
  }

  private async name(path: string, base: Slot, ours: Slot, theirs: Slot): Promise<void> {
    if ((ours.file && theirs.tree) || (ours.tree && theirs.file)) {
      this.conflicts.push({ path, kind: 'file-folder' });
      return;
    }
    this.file(path, base.file, ours.file, theirs.file);
    await this.dir(`${path}/`, base.tree ?? null, ours.tree ?? null, theirs.tree ?? null);
  }

  private file(
    path: string,
    base: GitTreeEntry | undefined,
    ours: GitTreeEntry | undefined,
    theirs: GitTreeEntry | undefined,
  ): void {
    if (sameFile(ours, theirs) || sameFile(theirs, base)) return;
    if (!sameFile(ours, base)) {
      this.conflicts.push({ path, kind: fileConflictKind(base, ours, theirs) });
      return;
    }
    if (!theirs) {
      this.taken.push({ path, change: 'delete', hash: null, mode: null });
      return;
    }
    const change = ours ? 'modify' : 'add';
    this.taken.push({ path, change, hash: theirs.hash, mode: theirs.mode });
  }
}

function byPath(a: { path: string }, b: { path: string }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * Merges three ROOT tree hashes (`base` is `null` when there is no common base: every path present
 * on both sides and different is then an add-add). Reads trees only where the sides differ.
 */
export async function mergeTrees(
  repo: GitRepo,
  base: string | null,
  ours: string,
  theirs: string,
): Promise<TreeMergeResult> {
  const merge = new Merge(repo);
  await merge.dir('', base, ours, theirs);
  return { taken: merge.taken.sort(byPath), conflicts: merge.conflicts.sort(byPath) };
}
