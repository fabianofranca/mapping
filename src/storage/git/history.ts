import type { GitCommit } from './objects';
import type { GitRepo } from './repo';

// The history walk (decisions 3 and 15 of stage #3219): from `HEAD`, newest committer date first,
// it lists the commits whose project folder differs from the parent's (from every parent's, for a
// merge). A commit that did not touch the folder costs its own object and the trees down to the
// folder, and no more: the folder is an entry of its parent tree, so its hash is compared without
// reading the folder. It never reads a blob. It stops at the commits of `.git/shallow`.

export const HISTORY_PAGE_SIZE = 50;

export interface HistoryEntry {
  readonly hash: string;
  readonly commit: GitCommit;
  /** The project folder's tree in this commit; `null` when the commit removed the folder. */
  readonly projectTree: string | null;
  /**
   * The project folder's tree in the first parent: `null` for a root commit, for the oldest commit
   * of a shallow clone and when the parent has no project folder ("Changes in this commit" then
   * compares against an empty project).
   */
  readonly parentProjectTree: string | null;
}

export interface HistoryPage {
  readonly entries: readonly HistoryEntry[];
  /**
   * No commit is left in the walk. Commits still waiting may touch nothing, so a next page after
   * `done: false` can be empty.
   */
  readonly done: boolean;
  /** The walk reached a commit of `.git/shallow`: the history is cut there. */
  readonly shallow: boolean;
  /** A parent that is not in the repository and not in `.git/shallow` (a partial clone). */
  readonly incomplete: boolean;
}

export interface HistoryWalk {
  /** The next `pageSize` rows. Calls made at once run one after the other, never overlapping. */
  nextPage(pageSize?: number): Promise<HistoryPage>;
}

/** The 7-character hash a row shows. */
export function shortHash(hash: string): string {
  return hash.slice(0, 7);
}

/** The first line of a commit message. */
export function commitSubject(message: string): string {
  return (message.split('\n', 1)[0] ?? '').trim();
}

/**
 * The hash of the project folder's tree inside a commit's root tree, following the path's
 * segments; `null` if a segment is missing or is not a folder. The last folder is not read: it is
 * an entry of its parent tree. An empty path is the repository root.
 */
export async function resolveProjectTree(
  repo: GitRepo,
  rootTree: string,
  path: readonly string[],
): Promise<string | null> {
  let current = rootTree;
  for (const name of path) {
    const entries = await repo.readTree(current);
    const entry = entries?.find((e) => e.name === name && e.type === 'tree');
    if (!entry) return null;
    current = entry.hash;
  }
  return current;
}

interface Queued {
  readonly hash: string;
  readonly commit: GitCommit;
  /** The order in which the commit was found: it breaks a tie in the date. */
  readonly order: number;
}

function before(a: Queued, b: Queued): boolean {
  const ta = a.commit.committer.timestamp;
  const tb = b.commit.committer.timestamp;
  return ta !== tb ? ta > tb : a.order < b.order;
}

/** A binary heap: the newest committer date comes out first. */
class CommitQueue {
  private readonly items: Queued[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: Queued): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!before(items[i] as Queued, items[parent] as Queued)) break;
      [items[i], items[parent]] = [items[parent] as Queued, items[i] as Queued];
      i = parent;
    }
  }

  pop(): Queued | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (last === undefined || top === undefined) return top;
    if (items.length > 0) {
      items[0] = last;
      this.siftDown();
    }
    return top;
  }

  private siftDown(): void {
    const items = this.items;
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let first = i;
      if (left < items.length && before(items[left] as Queued, items[first] as Queued))
        first = left;
      if (right < items.length && before(items[right] as Queued, items[first] as Queued))
        first = right;
      if (first === i) return;
      [items[i], items[first]] = [items[first] as Queued, items[i] as Queued];
      i = first;
    }
  }
}

class Walk implements HistoryWalk {
  private readonly queue = new CommitQueue();
  private readonly seen = new Set<string>();
  private readonly commits = new Map<string, GitCommit | null>();
  private readonly trees = new Map<string, Promise<string | null>>();
  private started = false;
  /** Rows found by a call that failed afterwards: the next page gives them first. */
  private carry: HistoryEntry[] = [];
  private found = 0;
  private sawShallow = false;
  private incomplete = false;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repo: GitRepo,
    private readonly path: readonly string[],
  ) {}

  nextPage(pageSize: number = HISTORY_PAGE_SIZE): Promise<HistoryPage> {
    const run = this.chain.then(() => this.collect(Math.max(1, pageSize)));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async collect(pageSize: number): Promise<HistoryPage> {
    await this.start();
    const entries: HistoryEntry[] = this.carry;
    this.carry = [];
    while (entries.length < pageSize) {
      const next = this.queue.pop();
      if (!next) break;
      try {
        const entry = await this.visit(next);
        if (entry) entries.push(entry);
      } catch (error) {
        // A transient failure (a revoked permission, a locked file) must not leave a hole.
        this.queue.push(next);
        this.carry = entries;
        throw error;
      }
    }
    return {
      entries,
      done: this.queue.size === 0,
      shallow: this.sawShallow,
      incomplete: this.incomplete,
    };
  }

  private async start(): Promise<void> {
    if (this.started) return;
    const { hash } = await this.repo.readHead();
    if (hash) {
      const commit = await this.load(hash);
      if (commit) {
        this.seen.add(hash);
        this.queue.push({ hash, commit, order: this.found++ });
      }
    }
    // Only after it worked: a failed first read is tried again, not taken for an empty history.
    this.started = true;
  }

  private async load(hash: string): Promise<GitCommit | null> {
    if (this.commits.has(hash)) return this.commits.get(hash) ?? null;
    const commit = await this.repo.readCommit(hash);
    this.commits.set(hash, commit);
    return commit;
  }

  /** The project folder's tree in a commit, read once. */
  private projectTreeOf(hash: string, commit: GitCommit): Promise<string | null> {
    let tree = this.trees.get(hash);
    if (!tree) {
      tree = resolveProjectTree(this.repo, commit.tree, this.path);
      this.trees.set(hash, tree);
      tree.catch(() => this.trees.delete(hash));
    }
    return tree;
  }

  /** The commit's readable parents, queued for the walk; the cut ones of a shallow clone are none. */
  private async enqueueParents({
    hash,
    commit,
  }: Queued): Promise<{ hash: string; commit: GitCommit }[]> {
    const parents: { hash: string; commit: GitCommit }[] = [];
    if (this.repo.shallow.has(hash)) {
      this.sawShallow = true;
      return parents;
    }
    for (const parent of commit.parents) {
      const parentCommit = await this.load(parent);
      if (!parentCommit) {
        this.incomplete = true;
        continue;
      }
      parents.push({ hash: parent, commit: parentCommit });
      if (this.seen.has(parent)) continue;
      this.seen.add(parent);
      this.queue.push({ hash: parent, commit: parentCommit, order: this.found++ });
    }
    return parents;
  }

  private async visit(item: Queued): Promise<HistoryEntry | null> {
    const parents = await this.enqueueParents(item);
    const { hash, commit } = item;
    if (parents.length === 0) {
      const projectTree = await this.projectTreeOf(hash, commit);
      return projectTree === null
        ? null
        : { hash, commit, projectTree, parentProjectTree: null };
    }
    // The same root tree as a parent means the same project folder: nothing else is read.
    if (parents.some((parent) => parent.commit.tree === commit.tree)) return null;
    const projectTree = await this.projectTreeOf(hash, commit);
    const parentTrees: (string | null)[] = [];
    for (const parent of parents) {
      parentTrees.push(await this.projectTreeOf(parent.hash, parent.commit));
    }
    if (parentTrees.some((parentTree) => parentTree === projectTree)) return null;
    // The first parent only: when it could not be read, the second one is not its stand-in.
    const firstParentRead = parents[0]?.hash === commit.parents[0];
    return {
      hash,
      commit,
      projectTree,
      parentProjectTree: firstParentRead ? (parentTrees[0] ?? null) : null,
    };
  }
}

/** A walk over the history reachable from `HEAD`, for the project folder at `path` in the repository. */
export function createHistoryWalk(repo: GitRepo, path: readonly string[]): HistoryWalk {
  return new Walk(repo, path);
}
