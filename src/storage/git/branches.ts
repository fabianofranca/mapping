import type { DirectoryHandleLike } from '../folder';
import { readGitFile } from './gitFiles';
import type { GitRepo } from './repo';

/**
 * The branch list and the branch-name rules (decisions 12 and 13 of stage #4763). The list has the
 * local branches (`refs/heads/**`, loose and packed) and the remote-tracking ones
 * (`refs/remotes/<remote>/**`, without the `HEAD` symbolic ref), grouped by remote; tags are not
 * listed. The names follow git's `check-ref-format` rules for a branch.
 */

export interface Branch {
  /** The short name: `feature/x`, or `main` under a remote. */
  readonly name: string;
  /** The full ref: `refs/heads/feature/x`, `refs/remotes/origin/main`. */
  readonly ref: string;
  readonly hash: string;
}

export interface RemoteBranches {
  readonly remote: string;
  readonly branches: readonly Branch[];
}

export interface BranchList {
  /** Sorted by name. */
  readonly local: readonly Branch[];
  /** Sorted by remote, then by name. */
  readonly remotes: readonly RemoteBranches[];
}

const HEADS = 'refs/heads/';
const REMOTES = 'refs/remotes/';

export async function listBranches(repo: GitRepo): Promise<BranchList> {
  const [heads, tracking] = await Promise.all([
    repo.listRefs(HEADS),
    repo.listRefs(REMOTES),
  ]);
  const local: Branch[] = [...heads].map(([ref, hash]) => ({
    name: ref.slice(HEADS.length),
    ref,
    hash,
  }));
  const byRemote = new Map<string, Branch[]>();
  for (const [ref, hash] of tracking) {
    const rest = ref.slice(REMOTES.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) continue;
    const name = rest.slice(slash + 1);
    if (name === 'HEAD') continue;
    const remote = rest.slice(0, slash);
    byRemote.set(remote, [...(byRemote.get(remote) ?? []), { name, ref, hash }]);
  }
  const byName = (a: Branch, b: Branch): number =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  return {
    local: local.sort(byName),
    remotes: [...byRemote]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([remote, branches]) => ({ remote, branches: branches.sort(byName) })),
  };
}

/** The rule a refused name breaks; each is one line of the dialog's error. */
export type BranchNameRule =
  | 'empty'
  | 'space'
  | 'control'
  | 'forbidden-char'
  | 'double-dot'
  | 'at-brace'
  | 'double-slash'
  | 'at-alone'
  | 'component-dot'
  | 'component-lock'
  | 'leading-dash'
  | 'leading-slash'
  | 'trailing-slash'
  | 'trailing-dot'
  | 'head'
  | 'exists'
  | 'clash';

export interface BranchNameError {
  readonly rule: BranchNameRule;
  readonly name: string;
  /** `forbidden-char`: the character found. */
  readonly char?: string;
  /** `clash`: the existing branch the name clashes with. */
  readonly other?: string;
}

const FORBIDDEN = new Set(['~', '^', ':', '?', '*', '[', '\\']);

/** A character the name may not hold: a space, a control character or one of `~^:?*[\`. */
function badCharacter(name: string): BranchNameError | null {
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    if (char === ' ') return { rule: 'space', name };
    if (code < 0x20 || code === 0x7f) return { rule: 'control', name };
    if (FORBIDDEN.has(char)) return { rule: 'forbidden-char', name, char };
  }
  return null;
}

/** The sequences and edges git refuses in a ref name. */
function badShape(name: string): BranchNameError | null {
  const rules: ReadonlyArray<[BranchNameRule, boolean]> = [
    ['at-alone', name === '@'],
    ['head', name === 'HEAD'],
    ['leading-dash', name.startsWith('-')],
    ['leading-slash', name.startsWith('/')],
    ['trailing-slash', name.endsWith('/')],
    ['trailing-dot', name.endsWith('.')],
    ['double-dot', name.includes('..')],
    ['at-brace', name.includes('@{')],
    ['double-slash', name.includes('//')],
    ['component-dot', name.split('/').some((part) => part.startsWith('.'))],
    ['component-lock', name.split('/').some((part) => part.endsWith('.lock'))],
  ];
  const broken = rules.find(([, hit]) => hit);
  return broken ? { rule: broken[0], name } : null;
}

/**
 * The first rule `name` breaks as a new local branch, or `null`. `existing` holds the short names
 * of the local branches: the name must not be one of them, nor clash folder-to-file with one
 * (`feature` exists and `feature/x` is asked, or the reverse).
 */
export function branchNameError(
  name: string,
  existing: Iterable<string>,
): BranchNameError | null {
  if (name === '') return { rule: 'empty', name };
  const found = badCharacter(name) ?? badShape(name);
  if (found) return found;
  for (const other of existing) {
    if (other === name) return { rule: 'exists', name };
    if (name.startsWith(`${other}/`) || other.startsWith(`${name}/`)) {
      return { rule: 'clash', name, other };
    }
  }
  return null;
}

const decoder = new TextDecoder();

/**
 * The branches (`refs/heads/...`) checked out in the linked worktrees (decision 10 of stage
 * #5063): the `HEAD` of each `.git/worktrees/<name>`. The main worktree's own `HEAD` is not listed,
 * and a detached linked worktree names no branch. A switch or a delete of one of them refuses.
 */
export async function checkedOutElsewhere(
  gitDir: DirectoryHandleLike,
): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  const worktrees = await worktreesFolder(gitDir);
  if (!worktrees) return found;
  for await (const entry of worktrees.values()) {
    if (entry.kind !== 'directory') continue;
    const branch = await linkedBranch(entry);
    if (branch !== null) found.add(branch);
  }
  return found;
}

async function worktreesFolder(
  gitDir: DirectoryHandleLike,
): Promise<DirectoryHandleLike | null> {
  try {
    return await gitDir.getDirectoryHandle('worktrees');
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'NotFoundError' || name === 'TypeMismatchError') return null;
    throw error;
  }
}

/** The first line of a file under a linked worktree's git folder, `null` when it is not there. */
async function firstLine(
  worktree: DirectoryHandleLike,
  path: readonly string[],
): Promise<string | null> {
  const bytes = await readGitFile(worktree, path);
  return bytes ? (decoder.decode(bytes).split('\n')[0]?.trim() ?? null) : null;
}

/**
 * The branch ref a linked worktree holds: the one its `HEAD` names, or, with `HEAD` detached by a
 * rebase or a bisect, the one that operation will return to (`head-name`, `BISECT_START`).
 */
async function linkedBranch(worktree: DirectoryHandleLike): Promise<string | null> {
  const head = await firstLine(worktree, ['HEAD']);
  if (head?.startsWith('ref: refs/heads/')) return head.slice('ref: '.length);
  for (const path of [
    ['rebase-merge', 'head-name'],
    ['rebase-apply', 'head-name'],
  ]) {
    const name = await firstLine(worktree, path);
    if (name?.startsWith('refs/heads/')) return name;
  }
  const start = await firstLine(worktree, ['BISECT_START']);
  return start ? `refs/heads/${start}` : null;
}
