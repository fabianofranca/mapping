import type { GitCommit } from './objects';
import { resolveProjectTree } from './history';
import type { GitRepo } from './repo';

// The commit graph questions of the git writer (decision 19 of stage #4763): the merge base of two
// commits, "is this an ancestor of that" and "how many commits is that tip ahead". The walk is
// git's `paint_down_to_common`: both tips go down the history newest committer date first, each
// commit carries the flags of the tips that reach it, and a commit both tips reach is a candidate
// whose own ancestors are marked stale, so the walk ends as soon as every commit waiting is stale.
// It reads commit objects only, never a tree or a blob, and never more of the history than it
// needs. A walk that reaches a commit of `.git/shallow` or a parent that is not in the repository
// cannot see what lies beyond: it never answers a base that history might contradict.

/** Where a count of commits ahead stops (the same number as `src/store/gitMerge.ts`). */
export const AHEAD_CAP = 1000;

export type MergeBaseResult =
  /** Exactly one best common ancestor. */
  | { readonly kind: 'base'; readonly hash: string }
  /** Unrelated histories. */
  | { readonly kind: 'none' }
  /** A criss-cross: git would build a virtual base from these (terminal here). */
  | { readonly kind: 'multiple'; readonly hashes: readonly string[] }
  /** The walk reached the cut of a shallow clone (or a missing commit) before it could decide. */
  | { readonly kind: 'shallow' };

export interface AheadCount {
  readonly count: number;
  /** The count stopped at the cap: there are more commits ahead. */
  readonly capped: boolean;
}

const FROM_ONE = 1;
const FROM_TWO = 2;
const STALE = 4;
const RESULT = 8;
const SIDES = FROM_ONE | FROM_TWO;

// ---------------------------------------------------------------------------------- the frontier

interface Waiting {
  readonly hash: string;
  readonly commit: GitCommit;
  /** The order in which the commit was queued: it breaks a tie in the date. */
  readonly order: number;
}

function newer(a: Waiting, b: Waiting): boolean {
  const ta = a.commit.committer.timestamp;
  const tb = b.commit.committer.timestamp;
  return ta !== tb ? ta > tb : a.order < b.order;
}

/** A binary heap: the newest committer date comes out first. */
class DateQueue {
  private readonly items: Waiting[] = [];

  push(item: Waiting): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!newer(items[i] as Waiting, items[parent] as Waiting)) break;
      [items[i], items[parent]] = [items[parent] as Waiting, items[i] as Waiting];
      i = parent;
    }
  }

  /** The committer date of the newest waiting commit, or `null` when none waits. */
  newestDate(): number | null {
    return this.items[0]?.commit.committer.timestamp ?? null;
  }

  pop(): Waiting | undefined {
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
      if (left < items.length && newer(items[left] as Waiting, items[first] as Waiting))
        first = left;
      if (right < items.length && newer(items[right] as Waiting, items[first] as Waiting))
        first = right;
      if (first === i) return;
      [items[i], items[first]] = [items[first] as Waiting, items[i] as Waiting];
      i = first;
    }
  }
}

interface Popped {
  readonly hash: string;
  readonly commit: GitCommit;
  /** The commit's flags at the moment it comes out. */
  readonly flags: number;
}

/**
 * The commits waiting to be visited, with the flags each carries. A commit is queued once and
 * again when it gets a flag it did not have. `dead` is the flag that makes a commit not worth
 * visiting; `hasLive` says whether a commit that is not dead still waits.
 */
class Frontier {
  private readonly flags = new Map<string, number>();
  private readonly queue = new DateQueue();
  private readonly queued = new Set<string>();
  private live = 0;
  private order = 0;

  constructor(private readonly dead: number) {}

  get hasLive(): boolean {
    return this.live > 0;
  }

  /** Does a commit (dead or not) wait that is no older than `date`? */
  waitsSince(date: number): boolean {
    const newest = this.queue.newestDate();
    return newest !== null && newest >= date;
  }

  flagsOf(hash: string): number {
    return this.flags.get(hash) ?? 0;
  }

  /** Gives the commit these flags; it is queued again when they were not all there already. */
  add(hash: string, commit: GitCommit, extra: number): void {
    const old = this.flagsOf(hash);
    const next = old | extra;
    if (next === old) return;
    this.flags.set(hash, next);
    if (this.queued.has(hash)) {
      if (!(old & this.dead) && next & this.dead) this.live--;
      return;
    }
    this.queued.add(hash);
    this.queue.push({ hash, commit, order: this.order++ });
    if (!(next & this.dead)) this.live++;
  }

  /** A flag that does not make the commit wait again. */
  mark(hash: string, flag: number): void {
    this.flags.set(hash, this.flagsOf(hash) | flag);
  }

  pop(): Popped | null {
    const item = this.queue.pop();
    if (!item) return null;
    this.queued.delete(item.hash);
    const flags = this.flagsOf(item.hash);
    if (!(flags & this.dead)) this.live--;
    return { hash: item.hash, commit: item.commit, flags };
  }
}

/** The commits of a walk, each read once; `null` for one that is not in the repository. */
class Commits {
  private readonly known = new Map<string, GitCommit | null>();

  constructor(private readonly repo: GitRepo) {}

  async load(hash: string): Promise<GitCommit | null> {
    if (this.known.has(hash)) return this.known.get(hash) ?? null;
    const commit = await this.repo.readCommit(hash);
    this.known.set(hash, commit);
    return commit;
  }

  /** Is the commit one of `.git/shallow`: its parents exist, but this clone does not have them. */
  cutsBelow(hash: string): boolean {
    return this.repo.shallow.has(hash);
  }

  /** The commit's parents; a commit of `.git/shallow` has none, whatever its object says. */
  parentsOf(hash: string, commit: GitCommit): readonly string[] {
    return this.repo.shallow.has(hash) ? [] : commit.parents;
  }
}

// ------------------------------------------------------------------------------------- the paint

interface Painted {
  /** The commits both tips reach and no other such commit's walk made stale. */
  readonly results: readonly string[];
  /** A commit not stale ended at the cut of a shallow clone or at a missing parent. */
  readonly cut: boolean;
}

/** Hands the flags to the parents; says whether the walk was cut short (a shallow or missing one). */
async function paintParents(
  repo: GitRepo,
  commits: Commits,
  frontier: Frontier,
  node: Popped,
  flags: number,
): Promise<boolean> {
  const live = !(flags & STALE);
  if (repo.shallow.has(node.hash)) return live;
  let cut = false;
  for (const parent of commits.parentsOf(node.hash, node.commit)) {
    const commit = await commits.load(parent);
    if (commit) frontier.add(parent, commit, flags);
    else cut ||= live;
  }
  return cut;
}

async function paintDown(repo: GitRepo, one: string, two: string): Promise<Painted> {
  const commits = new Commits(repo);
  const [first, second] = [await commits.load(one), await commits.load(two)];
  if (!first || !second) return { results: [], cut: true };
  const frontier = new Frontier(STALE);
  frontier.add(one, first, FROM_ONE);
  frontier.add(two, second, FROM_TWO);
  const found: string[] = [];
  let cut = false;
  while (frontier.hasLive) {
    const node = frontier.pop();
    if (!node) break;
    let flags = node.flags & (SIDES | STALE);
    if (flags === SIDES) {
      if (!(node.flags & RESULT)) {
        frontier.mark(node.hash, RESULT);
        found.push(node.hash);
      }
      flags |= STALE;
    }
    cut = (await paintParents(repo, commits, frontier, node, flags)) || cut;
  }
  return { results: found.filter((hash) => !(frontier.flagsOf(hash) & STALE)), cut };
}

/** `yes`, `no` or `unknown` (the walk was cut before it could tell). */
async function ancestorState(
  repo: GitRepo,
  ancestor: string,
  descendant: string,
): Promise<'yes' | 'no' | 'unknown'> {
  if (ancestor === descendant) return 'yes';
  const painted = await paintDown(repo, ancestor, descendant);
  if (painted.results.includes(ancestor)) return 'yes';
  return painted.cut ? 'unknown' : 'no';
}

/** The candidates no other candidate descends from, or `null` when the history is cut. */
async function dropRedundant(
  repo: GitRepo,
  candidates: readonly string[],
): Promise<string[] | null> {
  const kept: string[] = [];
  for (const candidate of candidates) {
    let redundant = false;
    for (const other of candidates) {
      if (other === candidate) continue;
      const state = await ancestorState(repo, candidate, other);
      if (state === 'unknown') return null;
      if (state === 'yes') redundant = true;
    }
    if (!redundant) kept.push(candidate);
  }
  return kept;
}

function resultOf(hashes: readonly string[]): MergeBaseResult {
  if (hashes.length === 0) return { kind: 'none' };
  if (hashes.length === 1) return { kind: 'base', hash: hashes[0] as string };
  return { kind: 'multiple', hashes: [...hashes] };
}

/**
 * The best common ancestors of two commits, as `git merge-base --all ours theirs`: none, one, or
 * several (a criss-cross). `shallow` when the history is cut before the walk could decide; the one
 * case it can still answer there is a tip that is an ancestor of the other.
 */
export async function findMergeBase(
  repo: GitRepo,
  ours: string,
  theirs: string,
): Promise<MergeBaseResult> {
  const painted = await paintDown(repo, ours, theirs);
  if (ours === theirs)
    return painted.cut ? { kind: 'shallow' } : { kind: 'base', hash: ours };
  if (painted.cut) {
    const tip = [ours, theirs].find((hash) => painted.results.includes(hash));
    return tip ? { kind: 'base', hash: tip } : { kind: 'shallow' };
  }
  if (painted.results.length < 2) return resultOf(painted.results);
  const kept = await dropRedundant(repo, painted.results);
  return kept ? resultOf(kept) : { kind: 'shallow' };
}

/**
 * Is `ancestor` reachable from `descendant` (or the same commit)? A history cut before the walk
 * could tell answers `false`.
 */
export async function isAncestor(
  repo: GitRepo,
  ancestor: string,
  descendant: string,
): Promise<boolean> {
  return (await ancestorState(repo, ancestor, descendant)) === 'yes';
}

// ------------------------------------------------------------------------------------ the count

const FROM_HEAD = 1;
const FROM_TIP = 2;

async function queueParents(
  commits: Commits,
  frontier: Frontier,
  node: Popped,
): Promise<boolean> {
  let cut = commits.cutsBelow(node.hash);
  for (const parent of commits.parentsOf(node.hash, node.commit)) {
    const commit = await commits.load(parent);
    if (commit) frontier.add(parent, commit, node.flags & (FROM_HEAD | FROM_TIP));
    else cut = true;
  }
  return cut;
}

/** Can a commit still waiting drop one of the counted commits (it is not older than the oldest)? */
function waitsForCounted(
  frontier: Frontier,
  ahead: ReadonlyMap<string, number>,
): boolean {
  if (ahead.size === 0) return false;
  let oldest = Infinity;
  for (const date of ahead.values()) if (date < oldest) oldest = date;
  return frontier.waitsSince(oldest);
}

interface AheadWalk {
  /** The commits only the tip reaches, newest first (the order they came out of the walk). */
  readonly commits: readonly string[];
  readonly capped: boolean;
  /** A commit that is counted ended at the cut of a shallow clone or at a missing parent. */
  readonly cut: boolean;
}

/** The frontier with `heads` and `tip` queued, or `null` when there is nothing to walk. */
async function seedAhead(
  commits: Commits,
  heads: readonly string[],
  tip: string,
): Promise<Frontier | null> {
  const tipCommit = await commits.load(tip);
  if (!tipCommit || heads.includes(tip)) return null;
  const frontier = new Frontier(FROM_HEAD);
  for (const head of heads) {
    const headCommit = await commits.load(head);
    if (headCommit) frontier.add(head, headCommit, FROM_HEAD);
  }
  frontier.add(tip, tipCommit, FROM_TIP);
  return frontier;
}

/**
 * The commits reachable from `tip` and from none of `heads`: `git rev-list tip --not heads…`,
 * stopping after `cap`. A commit of `.git/shallow` and a parent that is not in the repository end
 * their branch of the walk, and a counted commit whose branch ended that way marks the walk `cut`.
 */
async function walkAhead(
  repo: GitRepo,
  heads: readonly string[],
  tip: string,
  cap: number,
): Promise<AheadWalk> {
  const commits = new Commits(repo);
  const frontier = await seedAhead(commits, heads, tip);
  if (!frontier) return { commits: [], capped: false, cut: false };
  // A commit that pops before `head`'s walk reaches it (a clock skew) is counted for now and
  // dropped when it pops again with `FROM_HEAD`, so the count is the one of `rev-list`.
  // Once nothing live waits, the walk goes on while a commit of `head`'s side that is no older
  // than the oldest counted one waits: with equal dates (commits made within one second) it can
  // still reach a counted commit and drop it, as `rev-list` does.
  const ahead = new Map<string, number>();
  const cutAt = new Set<string>();
  while (frontier.hasLive || waitsForCounted(frontier, ahead)) {
    const node = frontier.pop();
    if (!node) break;
    if (node.flags & FROM_HEAD) ahead.delete(node.hash);
    else if (ahead.set(node.hash, node.commit.committer.timestamp).size > cap)
      return { commits: [...ahead.keys()].slice(0, cap), capped: true, cut: false };
    if (await queueParents(commits, frontier, node)) cutAt.add(node.hash);
  }
  const cut = [...cutAt].some((hash) => ahead.has(hash));
  return { commits: [...ahead.keys()], capped: false, cut };
}

/**
 * The commits reachable from `tip` and not from `head`, as `git rev-list --count head..tip`,
 * stopping at `cap` (a count of `cap` with `capped` says there are more). A commit of
 * `.git/shallow` and a parent that is not in the repository end their branch of the walk.
 */
export async function countAhead(
  repo: GitRepo,
  head: string,
  tip: string,
  cap: number = AHEAD_CAP,
): Promise<AheadCount> {
  const walk = await walkAhead(repo, [head], tip, cap);
  return { count: walk.commits.length, capped: walk.capped };
}

export interface UniqueCommits {
  /** Newest first; at most `cap` of them. */
  readonly commits: readonly string[];
  /** The list stopped at the cap: there are more. */
  readonly capped: boolean;
  /**
   * The history was cut (a shallow clone or a missing commit) below a commit counted here, so
   * commits that others reach may be listed, or some unique ones missed: the danger path, which a
   * caller reads as "there are unique commits". It is only meaningful when `capped` is false (a
   * capped list already has unique commits), and it does not see a cut on the `others` side that
   * hides a path to a listed commit: a caller that must be sure fetches the full history.
   */
  readonly cut: boolean;
}

/**
 * The commits only `tip` reaches (decision 22 of stage #5063): `git rev-list tip --not others…`,
 * newest first, stopping at `cap`. It reads commit objects only.
 */
export async function uniqueCommits(
  repo: GitRepo,
  others: readonly string[],
  tip: string,
  cap: number = AHEAD_CAP,
): Promise<UniqueCommits> {
  return walkAhead(repo, others, tip, cap);
}

/**
 * The ahead counts of tips against one head, each computed once, one at a time (the walks share
 * the reader's cache, and the list asks for many tips at once).
 */
export function createAheadCounter(
  repo: GitRepo,
  head: string,
): (tip: string) => Promise<AheadCount> {
  const done = new Map<string, AheadCount>();
  let chain: Promise<unknown> = Promise.resolve();
  return (tip) => {
    const run = chain.then(async () => {
      const known = done.get(tip);
      if (known) return known;
      const count = await countAhead(repo, head, tip);
      done.set(tip, count);
      return count;
    });
    chain = run.catch(() => undefined);
    return run;
  };
}

// ----------------------------------------------------------------------------------- the project

/**
 * Does the tip touch the project: is the project folder's tree at the tip not the one at the base?
 * A folder missing on one side only counts as different; missing on both is the same. A `null`
 * base (no common ancestor) has no folder.
 */
export async function touchesProject(
  repo: GitRepo,
  base: string | null,
  tip: string,
  path: readonly string[],
): Promise<boolean> {
  const tipCommit = await repo.readCommit(tip);
  const baseCommit = base === null ? null : await repo.readCommit(base);
  if (tipCommit && baseCommit && tipCommit.tree === baseCommit.tree) return false;
  const atTip = tipCommit ? await resolveProjectTree(repo, tipCommit.tree, path) : null;
  const atBase = baseCommit
    ? await resolveProjectTree(repo, baseCommit.tree, path)
    : null;
  return atTip !== atBase;
}
