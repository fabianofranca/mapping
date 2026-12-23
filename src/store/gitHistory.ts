import { batch, computed, effect, signal, type ReadonlySignal } from '@preact/signals';
import {
  computeChanges,
  reviewEntries,
  type ChangeType,
  type EntryKind,
  type Project,
} from '../model';
import {
  ensurePermission,
  isReopenable,
  type DirectoryHandleLike,
} from '../storage/folder';
import type { GitUnsupportedReason } from '../storage/git/errors';
import { readGitFile } from '../storage/git/gitFiles';
import { parseMergeMessage } from '../storage/git/mergeWrite';
import {
  createHistoryWalk,
  resolveProjectTree,
  shortHash,
  type HistoryEntry,
  type HistoryWalk,
} from '../storage/git/history';
import type { Inflate } from '../storage/git/inflate';
import { openGitRepo, type GitRepo } from '../storage/git/repo';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { listBranches, type Branch, type BranchList } from '../storage/git/branches';
import { AHEAD_CAP, countAhead, isAncestor } from '../storage/git/mergeBase';
import type { GitRepoFolders, RepoFolderResult } from '../storage/gitRepoFolders';
import { reportError } from '../utils/report';
import {
  commitSafely,
  concludeMerge,
  planCommit,
  type CommitEnv,
  type ConcludeMergeOutcome,
  type CommitOutcome,
  type CommitPlanResult,
  type CommitRequest,
} from './gitCommit';
import { branchNotice } from './banners';
import {
  deleteSafely,
  planDeleteOutcome,
  undoSafely,
  type BranchDeleteEnv,
  type DeleteOutcome,
  type UndoOutcome,
} from './gitBranchDelete';
import {
  newBranchSafely,
  type NewBranchOutcome,
  type NewBranchRequest,
} from './gitNewBranch';
import {
  createMergeRowReader,
  discardMerge,
  planMergeSafely,
  prepareMerge,
  randomSuffix,
  type DiscardMergeOutcome,
  type MergeCandidate,
  type MergeDeps,
  type MergeEnv,
  type MergePlan,
  type MergeRowInfo,
  type PrepareMergeOptions,
  type PrepareMergeOutcome,
} from './gitMerge';
import {
  planSwitchOutcome,
  runSwitch,
  type SwitchChoice,
  type SwitchEnv,
  type SwitchOutcome,
  type SwitchTargetRef,
} from './gitSwitch';
import type { ProposalStore } from './proposals';
import {
  EMPTY_ID,
  WORKING_ID,
  emptyLike,
  readHistoryProject,
  type HistorySource,
  type HistoryTarget,
} from './historySession';

export { historyProposalId } from './historySession';
export type { HistorySource, HistoryTarget } from './historySession';
export type { NewBranchOutcome, NewBranchRequest } from './gitNewBranch';
export type { DeleteOutcome, UndoOutcome } from './gitBranchDelete';
export type {
  DiscardMergeOutcome,
  MergeCandidate,
  MergePlan,
  MergeRowInfo,
  PrepareMergeOutcome,
} from './gitMerge';
export type {
  CommitFile,
  CommitMergePlan,
  CommitOutcome,
  CommitPlan,
  CommitPlanResult,
  CommitRequest,
} from './gitCommit';

/** The branch `HEAD` is on: `ref` and `name` are `null` when `HEAD` is detached. */
export interface CurrentBranch {
  /** `refs/heads/main`. */
  readonly ref: string | null;
  /** `main`. */
  readonly name: string | null;
  readonly hash: string | null;
}

/** Can the app write the repository? `unknown` until the connection is ready. */
export type WriteAccess = 'unknown' | 'granted' | 'prompt' | 'denied' | 'unavailable';

/** A merge in progress (`MERGE_HEAD` present), whoever started it (decision 28). */
export interface MergeInProgressState {
  /** The commit being merged. */
  readonly mergeHead: string;
  /** What `MERGE_MSG` calls the branch: `feature/x`, `origin/x`; its first line when it has no known shape. */
  readonly branchLabel: string;
  /** `MERGE_MSG`'s first line. */
  readonly subject: string;
  /** The app started it (`MERGE_MSG` has the app's marker): Discard exists. Else the terminal's `git merge --abort`. */
  readonly ownMerge: boolean;
  /** The merge proposal `MERGE_MSG` names; `null` with none. */
  readonly proposalId: string | null;
}

/** `PrepareMergeOutcome`, or `permission` when the write permission was not granted. */
export type PrepareMergeResult = PrepareMergeOutcome | { readonly status: 'permission' };
export type ConcludeMergeResult =
  ConcludeMergeOutcome | { readonly status: 'permission' };
export type DiscardMergeResult = DiscardMergeOutcome | { readonly status: 'permission' };

const NO_BRANCHES: BranchList = { local: [], remotes: [] };
const MERGED_BRANCH = /^Merge (?:remote-tracking )?branch '([^']+)'/;

/** The merge in progress of a repository, read from `MERGE_HEAD` and `MERGE_MSG`; `null` with none. */
async function readMergeState(from: GitRepo): Promise<MergeInProgressState | null> {
  const decoder = new TextDecoder();
  const head = await readGitFile(from.gitDir, ['MERGE_HEAD']);
  const mergeHead = head === null ? '' : decoder.decode(head).split('\n')[0]?.trim();
  if (!mergeHead) return null;
  const message = await readGitFile(from.gitDir, ['MERGE_MSG']);
  const parsed = parseMergeMessage(message === null ? '' : decoder.decode(message));
  return {
    mergeHead,
    branchLabel: MERGED_BRANCH.exec(parsed.subject)?.[1] ?? parsed.subject,
    subject: parsed.subject,
    ownMerge: parsed.own,
    proposalId: parsed.proposalId,
  };
}
const HEADS = 'refs/heads/';

// The History state (stage #3219, GH3, decisions 3, 4, 7, 10 and 11): the repository's connection,
// the listed rows and their summaries (computed in the background, one at a time, cached by the
// pair of `mapping.json` blobs), Uncommitted changes, and the selection of one or two rows. UI
// state only: nothing here writes to the project, to `.git` or to this browser. The History view's
// session is opened from `target` by `openHistorySession`.

/** A merge review that ended while the repository could not be read, waiting to be concluded. */
export interface PendingConclusion {
  readonly id: string;
  readonly own: boolean;
}

/** The repository folder is not usable, or is ready. */
export type HistoryConnection =
  | { readonly status: 'idle' }
  | { readonly status: 'connecting' }
  | { readonly status: 'ready' }
  /** No `.git` in the project folder and no repository folder connected for this project. */
  | { readonly status: 'no-folder' }
  /** The connected folder needs the read permission again (a click). */
  | { readonly status: 'permission' }
  | { readonly status: 'no-repo' }
  | { readonly status: 'not-inside' }
  | { readonly status: 'unsupported'; readonly reason: GitUnsupportedReason }
  /** An unexpected failure reading the repository. */
  | { readonly status: 'error' };

export type ChangeCounts = Readonly<Record<ChangeType, number>>;

/** What a row says about its commit: the counts by change type, or why they are missing. */
export type RowSummary =
  | { readonly status: 'pending' }
  | { readonly status: 'ready'; readonly counts: ChangeCounts; readonly total: number }
  /** The project cannot be read at this commit: the row cannot be selected. `reason` is for the tooltip. */
  | { readonly status: 'unreadable'; readonly reason: string }
  /** The commit reads, but its parent does not: there is nothing to compare it with. */
  | { readonly status: 'unknown' };

export type UncommittedState =
  | { readonly status: 'none' }
  | {
      readonly status: 'changes';
      readonly counts: ChangeCounts;
      readonly total: number;
      /** Files under the project folder (or staged elsewhere) that a commit would commit (decision 18). */
      readonly files: number;
    };

/** The selected rows, newest first: keys are commit hashes, or `working` for Uncommitted changes. */
export type HistorySelection =
  | { readonly kind: 'none' }
  | { readonly kind: 'rows'; readonly keys: readonly string[] }
  /** "Changes in this commit": the first parent against the commit. */
  | { readonly kind: 'changes'; readonly key: string };

/** The branch picker's row against the current commit; a count at `AHEAD_CAP` with `capped` reads "1000+". */
export interface BranchRowInfo {
  readonly ahead: number;
  readonly aheadCapped: boolean;
  readonly behind: number;
  readonly behindCapped: boolean;
  /** The tip is an ancestor of `HEAD` (or its commit). */
  readonly merged: boolean;
}

export interface SwitchProgress {
  readonly branch: string;
  readonly done: number;
  readonly total: number;
}

export interface GitHistory {
  readonly connection: ReadonlySignal<HistoryConnection>;
  /** Looks for the repository (the project folder itself, then the connected folder) and lists it. */
  connect(): Promise<void>;
  /** "Connect repository…": the picker, only from a click. */
  pick(): Promise<void>;
  /** "Allow reading the repository": renews the permission, only from a click, then connects. */
  allow(): Promise<void>;
  /**
   * Brings the list up to the repository on disk (a new commit, a branch switch, a repack) without
   * closing the open view. While `connecting`, it is the attach in progress; in a state that is not
   * `ready`, it is `connect()`; `ready` reads the repository's stamp and reloads only when it
   * changed, or always with `force`. Calls made while a reload runs share it.
   */
  refresh(options?: { readonly force?: boolean }): Promise<void>;
  /** `true` from the start of a reload to its swap or failure (a stamp check alone does not set it). */
  readonly refreshing: ReadonlySignal<boolean>;
  /** The branch `HEAD` is on; `null` until the connection is ready. Follows every attach and reload. */
  readonly branch: ReadonlySignal<CurrentBranch | null>;
  /** The local and remote-tracking branches; empty until the connection is ready. */
  readonly branches: ReadonlySignal<BranchList>;
  /** The write permission of the repository's folder, read after every attach and reload. */
  readonly writeAccess: ReadonlySignal<WriteAccess>;
  /**
   * The merge in progress, `null` with none. Read after every attach and reload, and the repository's
   * stamp includes `MERGE_HEAD`, so Refresh and focus see one the terminal started or ended.
   */
  readonly mergeInProgress: ReadonlySignal<MergeInProgressState | null>;
  /**
   * The merge proposals of merges that were in progress while this History was open and are not any
   * more (committed, discarded or aborted in the terminal). A merge proposal NOT in this set with no
   * merge in progress is a rebase, cherry-pick or stash apply of the merge driver: it still applies.
   */
  readonly endedMerges: ReadonlySignal<ReadonlySet<string>>;
  /**
   * The merge proposals whose review ended while the History was not `ready` (stage #5290, B2, decision 16):
   * kept in memory until the repository connects, then concluded with rule 2 and dropped. Closing the project
   * drops the list: the folder stays and reviewing it again retries.
   */
  readonly pendingConclusions: ReadonlySignal<readonly PendingConclusion[]>;
  /** A merge is in progress: New branch… and Merge branch… are disabled (decision 28). */
  readonly branchActionsBlocked: ReadonlySignal<boolean>;
  /** `granted` or `prompt` (a click can ask): the write actions show; otherwise they stay hidden. */
  readonly canWrite: ReadonlySignal<boolean>;
  /**
   * Creates a branch (only from a click: it asks for the write permission first). Another commit
   * as the start never switches. Reloads the list after a write.
   */
  createBranch(request: NewBranchRequest): Promise<NewBranchOutcome>;
  /** The switch that is writing (decision 18): the branch and how many files it has written; `null` otherwise. */
  readonly switching: ReadonlySignal<SwitchProgress | null>;
  /**
   * What switching to `target` needs from the person (decisions 3, 5 and 7): `ready` when nothing, otherwise the
   * status of the first dialog (`changes`, `detached`, `project-missing`) or why it refuses. Saves the open
   * project first, so the plan reads the disk; writes nothing and asks no permission.
   */
  planSwitch(target: SwitchTargetRef): Promise<SwitchOutcome>;
  /**
   * Switches to `target` as `choice` says (only from a click: it asks for the write permission first). The
   * session is suspended while it writes and the project reopens from the folder (decisions 15 to 17), so a
   * `switched` outcome comes with this History already disposed; any other status leaves the project as it was.
   */
  switchBranch(target: SwitchTargetRef, choice: SwitchChoice): Promise<SwitchOutcome>;
  /**
   * What deleting `branch` needs from the person (decisions 8 and 10): `plan` with the commits only it reaches
   * (the plain or the danger dialog), or why it refuses. Writes nothing and asks no permission.
   */
  planDelete(branch: string): Promise<DeleteOutcome>;
  /**
   * Deletes `branch` as `git branch -D` does (only from a click: it asks for the write permission first and
   * reloads the list after). `confirmUnreached` is **Delete anyway**; `tip` is the one the dialog showed.
   * Sets the notice with Undo.
   */
  deleteBranch(
    branch: string,
    confirmUnreached: boolean,
    tip?: string,
  ): Promise<DeleteOutcome>;
  /** Undo of the last delete (the notice's data): the branch comes back at the same tip. Only from a click. */
  undoDelete(): Promise<UndoOutcome>;
  /** What a row of the branch picker shows (decision 1): ahead, behind and merged against `HEAD`. Reads commits only. */
  branchRowInfo(branch: Pick<Branch, 'ref' | 'hash'>): Promise<BranchRowInfo | null>;
  /** What a commit would commit now: the dialog's files, author and refusal. Writes nothing. */
  commitPlan(): Promise<CommitPlanResult>;
  /**
   * Commits the project folder (only from a click: it asks for the write permission first). Reloads
   * the list after a write, so the new commit is on top and Uncommitted changes is gone.
   */
  commit(request: CommitRequest): Promise<CommitOutcome>;
  /**
   * What a row of the Merge branch list shows about its tip (decision 19): the commits ahead (capped), whether
   * it is already merged and whether it touches the project. Reads commits only; `null` when the tip cannot be read.
   */
  mergeRowInfo(candidate: MergeCandidate): Promise<MergeRowInfo | null>;
  /** The plan of merging `candidate` into the current branch (decisions 19 to 24). Writes nothing. */
  planMerge(candidate: MergeCandidate): Promise<MergePlan>;
  /**
   * Prepare merge (decision 25; only from a click: it asks for the write permission first). Reloads the
   * list when the merge was started, so `mergeInProgress` shows it. `noConflict` goes to the commit dialog,
   * or, with `review`, to the in-memory review of what comes in (RV8).
   */
  prepareMerge(
    candidate: MergeCandidate,
    options?: PrepareMergeOptions,
  ): Promise<PrepareMergeResult>;
  /**
   * The project at `HEAD` (ours, while a merge is in progress), for what a merge brings in (stage #5229, RV8). Reads
   * only; `null` when there is no repository, no commit or its project cannot be read.
   */
  readHeadProject(): Promise<Project | null>;
  /** The id of the commit at `HEAD`, reading no tree; `null` with no repository or no commit. */
  readHeadId(): Promise<string | null>;
  /** Discard merge (decision 31), only for the app's own merge; asks for the write permission first. */
  discardMerge(): Promise<DiscardMergeResult>;
  /**
   * Conclude merge…, once the merge proposal's decisions are applied (stage #5229, D32): writes the
   * resolved line into `MERGE_MSG` and removes `proposals/<id>/`, so the commit never carries it.
   */
  concludeMerge(proposalId: string, writeLine?: boolean): Promise<ConcludeMergeResult>;
  /** Lists an ended merge review for when the repository connects (runs at once while `ready`); `own`: it was the app's own merge. */
  addPendingConclusion(proposalId: string, own: boolean): void;
  /** Commits the merge (decision 29): the same as `commit`, whose `commitPlan().merge` and refusals describe it. */
  commitMerge(request: CommitRequest): Promise<CommitOutcome>;
  /** The repository once `connection` is `ready`. */
  repo(): GitRepo | null;
  /** The listed rows, newest first; "Load more" appends. */
  readonly rows: ReadonlySignal<readonly HistoryEntry[]>;
  /** Every commit was walked. */
  readonly done: ReadonlySignal<boolean>;
  /** The walk reached the edge of a shallow clone. */
  readonly shallow: ReadonlySignal<boolean>;
  loadMore(): Promise<void>;
  /** Each row's summary, by commit hash. A row that is not in the map is `pending`. */
  readonly summaries: ReadonlySignal<ReadonlyMap<string, RowSummary>>;
  readonly uncommitted: ReadonlySignal<UncommittedState>;
  readonly selection: ReadonlySignal<HistorySelection>;
  /**
   * A click selects `key`; with `additive` (Ctrl/⌘), it adds a second row, takes out a selected one
   * or, with two, replaces the older. `false` when the key is not a row or the commit cannot be read.
   */
  select(key: string, additive?: boolean): boolean;
  /** "Changes in this commit". */
  selectChanges(key: string): boolean;
  clearSelection(): void;
  /** What the History view shows for the selection; `null` with none. */
  readonly target: ReadonlySignal<HistoryTarget | null>;
  /** Resolves when the summaries and Uncommitted changes have caught up. */
  idle(): Promise<void>;
  dispose(): void;
}

export interface GitHistoryDeps {
  /** `project.id`: keys the connected repository folder. */
  readonly projectId: string;
  /** The open project's folder. */
  readonly projectHandle: DirectoryHandleLike;
  readonly folders: GitRepoFolders;
  /** Defaults to the native `DecompressionStream`. */
  readonly inflate?: Inflate;
  /** The open project (the committed one): Uncommitted changes follows it. */
  readonly openProject: ReadonlySignal<Project | null>;
  /** The open project's images and library packages, read through its storage. */
  readonly workingFiles: SnapshotFiles;
  /** Milliseconds Uncommitted changes waits after a change of the open project. Default 400. */
  readonly delay?: number;
  readonly now?: () => string;
  /** Saves the open project to its folder: a commit stages what is on disk. Default: nothing. */
  readonly flush?: () => Promise<unknown>;
  /**
   * What the switch needs of the app (decisions 15 to 17): the session's `suspend` and `resume`, the open
   * project for the summary, and the reopen and close of the project. Without them `switchBranch` answers `error`.
   */
  readonly switch?: Pick<
    SwitchEnv,
    'suspend' | 'resume' | 'project' | 'reopen' | 'close'
  >;
  /**
   * The open project's proposals and session, for the merge (decisions 25, 29 and 31). Without them
   * Prepare and Discard answer `error`, and a merge commit sees every merge proposal as missing.
   */
  readonly merge?: {
    readonly proposals: Pick<ProposalStore, 'create' | 'remove' | 'get'>;
    readonly adoptProject: MergeDeps['adoptProject'];
  };
}

const PROJECT_CACHE = 8;
const NO_COUNTS: ChangeCounts = {
  created: 0,
  removed: 0,
  moved: 0,
  changed: 0,
  replaced: 0,
};

/** The Uncommitted changes row: absent when neither the model nor the files changed. */
function uncommittedOf(
  counts: ChangeCounts,
  total: number,
  files: number,
): UncommittedState {
  return total === 0 && files === 0
    ? { status: 'none' }
    : { status: 'changes', counts, total, files };
}

/** A date as ISO 8601, from a commit's seconds since the epoch. */
const isoOf = (seconds: number): string => new Date(seconds * 1000).toISOString();

/**
 * The keys after a click on `key`: a plain click selects it alone; with Ctrl/⌘ it adds a second
 * row, takes out a selected one or, with two selected, replaces the older (the lower row).
 */
function nextKeys(keys: readonly string[], key: string, additive: boolean): string[] {
  if (!additive || keys.length === 0) return [key];
  if (keys.includes(key)) return keys.filter((k) => k !== key);
  if (keys.length === 1) return [...keys, key];
  return [keys[0] as string, key];
}

/** What a repository says besides its commits. */
interface Extras {
  readonly branch: CurrentBranch;
  readonly branches: BranchList;
  readonly access: WriteAccess;
  readonly merge: MergeInProgressState | null;
}

type Opened = { readonly repo: GitRepo } | { readonly refused: HistoryConnection };

/** The repository in a folder, or why it cannot be read. */
async function openRepoAt(
  root: DirectoryHandleLike,
  inflate: Inflate | undefined,
): Promise<Opened> {
  const opened = await openGitRepo(root, inflate === undefined ? {} : { inflate });
  if (opened.status === 'none') return { refused: { status: 'no-repo' } };
  if (opened.status === 'unsupported') {
    return { refused: { status: 'unsupported', reason: opened.reason } };
  }
  return { repo: opened.repo };
}

/** The row as a side of the history. */
export function sourceOfEntry(entry: HistoryEntry): HistorySource {
  return {
    id: shortHash(entry.hash),
    tree: entry.projectTree,
    author: entry.commit.author.name,
    at: isoOf(entry.commit.author.timestamp),
  };
}

/** The first parent of a row, or `'empty'` when it has none to compare with. */
function parentSource(entry: HistoryEntry): HistorySource | 'empty' {
  const parent = entry.commit.parents[0];
  if (parent === undefined || entry.parentProjectTree === null) return 'empty';
  return {
    id: shortHash(parent),
    tree: entry.parentProjectTree,
    author: null,
    at: isoOf(entry.commit.author.timestamp),
  };
}

const ENTRY_COUNT_KEY: Readonly<Record<EntryKind, ChangeType>> = {
  new: 'created',
  changed: 'changed',
  removed: 'removed',
};

function countChanges(
  before: Project,
  after: Project,
): { counts: ChangeCounts; total: number } {
  // One entry per item, not per change (stage #5229, D21): a marking and its annotations count once,
  // and the kind is Novo / Alterado / Removido (the moved and replaced ones are Alterado).
  const counts: Record<ChangeType, number> = { ...NO_COUNTS };
  const entries = reviewEntries({ changes: computeChanges(before, after) });
  for (const e of entries) counts[ENTRY_COUNT_KEY[e.kind]]++;
  return { counts, total: entries.length };
}

/** A session's `flush()` result says `ok: false` when a pending change did not reach the disk; anything else is fine. */
const flushedOk = (result: unknown): boolean =>
  !(typeof result === 'object' && result !== null && Reflect.get(result, 'ok') === false);

export function createGitHistory(deps: GitHistoryDeps): GitHistory {
  const delay = deps.delay ?? 400;
  const connection = signal<HistoryConnection>({ status: 'idle' });
  const rows = signal<readonly HistoryEntry[]>([]);
  const done = signal(false);
  const shallow = signal(false);
  const summaries = signal<ReadonlyMap<string, RowSummary>>(new Map());
  const uncommitted = signal<UncommittedState>({ status: 'none' });
  const selection = signal<HistorySelection>({ kind: 'none' });
  /** The open project as it was when Uncommitted changes was chosen. */
  const workingAtClick = signal<Project | null>(null);
  /** The time of the click that selected Uncommitted changes: the side keeps it while selected. */
  let workingAt = '';

  const branch = signal<CurrentBranch | null>(null);
  const branches = signal<BranchList>(NO_BRANCHES);
  const writeAccess = signal<WriteAccess>('unknown');
  const mergeInProgress = signal<MergeInProgressState | null>(null);
  const endedMerges = signal<ReadonlySet<string>>(new Set());
  const pendingConclusions = signal<readonly PendingConclusion[]>([]);
  let running = false;
  /** Sets the merge in progress; the proposal of one that ended is remembered in `endedMerges`. */
  const setMerge = (next: MergeInProgressState | null): void => {
    const was = mergeInProgress.peek()?.proposalId ?? null;
    if (was !== null && was !== (next?.proposalId ?? null)) {
      endedMerges.value = new Set([...endedMerges.peek(), was]);
    }
    mergeInProgress.value = next;
  };
  const branchActionsBlocked = computed(() => mergeInProgress.value !== null);
  const switching = signal<SwitchProgress | null>(null);
  const canWrite = computed(
    () => writeAccess.value === 'granted' || writeAccess.value === 'prompt',
  );
  let repo: GitRepo | null = null;
  /** The folder that holds the repository's `.git`. */
  let root: DirectoryHandleLike | null = null;
  let walk: HistoryWalk | null = null;
  let path: readonly string[] = [];
  let head: HistorySource | null = null;
  let generation = 0;
  let disposed = false;
  let loadingMore: Promise<void> | null = null;
  /** The repository's stamp at the last attach or reload; `null` when it could not be read. */
  let stamp: string | null = null;
  let attaching: Promise<void> | null = null;
  let reloading: Promise<void> | null = null;
  const refreshing = signal(false);

  const summaryCache = new Map<string, RowSummary>();
  const projectCache = new Map<string, Project>();
  const queue: HistoryEntry[] = [];
  let pumping: Promise<void> | null = null;
  let uncommittedWork: Promise<void> | null = null;
  let uncommittedTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveWork: (() => void) | null = null;
  const settleUncommitted = (): void => {
    uncommittedWork = null;
    resolveWork?.();
    resolveWork = null;
  };

  const setSummary = (hash: string, summary: RowSummary): void => {
    const next = new Map(summaries.peek());
    next.set(hash, summary);
    summaries.value = next;
  };

  /** The `mapping.json` blob of a project folder tree: tells whether the folder holds a project. */
  const mappingBlob = async (tree: string): Promise<string | null> => {
    const entries = await repo?.readTree(tree);
    return (
      entries?.find((e) => e.name === 'mapping.json' && e.type === 'blob')?.hash ?? null
    );
  };

  /** A project read from a tree, kept by its `mapping.json` blob; a string is the reason it cannot be read. */
  const projectAt = async (
    id: string,
    tree: string | null,
  ): Promise<{ project: Project | null; reason: string; key: string | null }> => {
    if (repo === null || tree === null)
      return { project: null, reason: 'not-found', key: null };
    if ((await mappingBlob(tree)) === null)
      return { project: null, reason: 'not-found', key: null };
    // The folder's tree, not only its `mapping.json`: the specs it cites are read from beside it.
    const key = tree;
    const hit = projectCache.get(key);
    if (hit !== undefined) {
      // Most recently used last, so the oldest goes first.
      projectCache.delete(key);
      projectCache.set(key, hit);
      return { project: hit, reason: '', key };
    }
    const read = await readHistoryProject(repo, { id, tree, author: null, at: '' });
    // Only what was read is kept: a failure may be a passing one (a missing object, a permission).
    if (read.ok) projectCache.set(key, read.project);
    while (projectCache.size > PROJECT_CACHE) {
      const oldest = projectCache.keys().next().value;
      if (oldest === undefined) break;
      projectCache.delete(oldest);
    }
    return read.ok
      ? { project: read.project, reason: '', key }
      : { project: null, reason: read.reason, key };
  };

  const summarize = async (entry: HistoryEntry): Promise<RowSummary> => {
    const after = await projectAt(shortHash(entry.hash), entry.projectTree);
    if (after.project === null) return { status: 'unreadable', reason: after.reason };
    let before: Project;
    let beforeKey = 'empty';
    if (entry.parentProjectTree === null) {
      before = emptyLike(after.project);
    } else {
      const parent = entry.commit.parents[0] ?? EMPTY_ID;
      const read = await projectAt(shortHash(parent), entry.parentProjectTree);
      if (read.project === null) return { status: 'unknown' };
      before = read.project;
      beforeKey = read.key ?? beforeKey;
    }
    const pair = `${beforeKey}:${after.key}`;
    const cached = summaryCache.get(pair);
    if (cached !== undefined) return cached;
    const counted = countChanges(before, after.project);
    const summary: RowSummary = { status: 'ready', ...counted };
    summaryCache.set(pair, summary);
    return summary;
  };

  const pump = async (): Promise<void> => {
    const mine = generation;
    for (;;) {
      // Stale first: a swap refilled the queue for the new repository, which is not this pump's.
      if (disposed || mine !== generation) return;
      const entry = queue.shift();
      if (entry === undefined) return;
      let summary: RowSummary;
      try {
        summary = await summarize(entry);
      } catch (error) {
        reportError('history.summary', error);
        summary = { status: 'unreadable', reason: 'failed' };
      }
      // A reconnect while it computed: the result belongs to the old repository, drop it.
      if (mine !== generation || disposed) return;
      setSummary(entry.hash, summary);
      // One row at a time: the interface gets the thread back between two of them.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  };

  const startPump = (): void => {
    if (pumping !== null) return;
    pumping = pump().finally(() => {
      pumping = null;
      if (queue.length > 0 && !disposed) startPump();
    });
  };

  const enqueue = (entries: readonly HistoryEntry[]): void => {
    for (const entry of entries) {
      if (!summaries.peek().has(entry.hash)) queue.push(entry);
    }
    if (queue.length > 0) startPump();
  };

  const loadMore = (): Promise<void> => {
    if (walk === null || done.peek()) return Promise.resolve();
    if (loadingMore !== null) return loadingMore;
    const mine = generation;
    const current = walk;
    loadingMore = current
      .nextPage()
      .then((page) => {
        if (mine !== generation || disposed) return;
        batch(() => {
          rows.value = [...rows.peek(), ...page.entries];
          done.value = page.done;
          shallow.value = page.shallow;
        });
        enqueue(page.entries);
      })
      .catch((error: unknown) => {
        reportError('history.list', error);
        if (mine === generation) connection.value = { status: 'error' };
      })
      .finally(() => {
        // `reset()` already cleared the guard of an older attach: a newer load keeps its own.
        if (mine === generation) loadingMore = null;
      });
    return loadingMore;
  };

  /** `HEAD` of a repository as a side: its commit, and the project folder's tree in it. */
  const resolveHeadOf = async (
    from: GitRepo,
    folder: readonly string[],
  ): Promise<HistorySource | null> => {
    const { hash } = await from.readHead();
    if (hash === null) return null;
    const commit = await from.readCommit(hash);
    if (commit === null) return null;
    return {
      id: shortHash(hash),
      tree: await resolveProjectTree(from, commit.tree, folder),
      author: commit.author.name,
      at: isoOf(commit.author.timestamp),
    };
  };

  /**
   * What Uncommitted changes starts from: the project at HEAD; an empty one when HEAD has no
   * project folder (everything in the open project is new); `null` when HEAD's cannot be read.
   */
  const headBase = async (open: Project): Promise<Project | null> => {
    // An unborn branch (no commit yet) has no project: everything in the open project is new.
    if (head === null) return branch.peek()?.hash === null ? emptyLike(open) : null;
    const base = await projectAt(head.id, head.tree);
    if (base.project !== null) return base.project;
    return head.tree === null ? emptyLike(open) : null;
  };

  /** The project at `HEAD`; `null` with no repository, no commit or an unreadable project. */
  const readHeadProject = async (): Promise<Project | null> => {
    if (repo === null) return null;
    const source = await resolveHeadOf(repo, path);
    if (source === null) return null;
    return (await projectAt(source.id, source.tree)).project;
  };

  const readHeadId = async (): Promise<string | null> => {
    const hash = (await repo?.readHead())?.hash ?? null;
    return hash === null ? null : shortHash(hash);
  };

  /** The commit's environment, or `null` before the connection is ready. */
  const commitEnv = (): CommitEnv | null =>
    root === null
      ? null
      : {
          root,
          projectPath: path,
          inflate: deps.inflate,
          flush: deps.flush ?? (() => Promise.resolve()),
          proposal: (id) => deps.merge?.proposals.get(id) ?? null,
        };

  /**
   * The files a commit would commit (decision 18): hashing only what the size and time do not
   * settle. Reads only; no flush. A repository the writer refuses has none.
   */
  const changedFiles = async (): Promise<number> => {
    const env = commitEnv();
    if (env === null) return 0;
    const result = await planCommit({ ...env, flush: () => Promise.resolve() });
    return result.status === 'plan' ? result.plan.files.length : 0;
  };

  const computeUncommitted = async (): Promise<void> => {
    const open = deps.openProject.peek();
    if (repo === null || open === null) {
      uncommitted.value = { status: 'none' };
      return;
    }
    const mine = generation;
    const before = await headBase(open);
    if (mine !== generation || disposed) return;
    if (before === null) {
      uncommitted.value = { status: 'none' };
      return;
    }
    const { counts, total } = countChanges(before, deps.openProject.peek() ?? open);
    const files = await changedFiles();
    if (mine !== generation || disposed) return;
    uncommitted.value = uncommittedOf(counts, total, files);
  };

  /** The delayed recomputation of Uncommitted changes (the open project changes on every edit). */
  const scheduleUncommitted = (): void => {
    if (uncommittedTimer !== null) clearTimeout(uncommittedTimer);
    if (repo === null) return;
    uncommittedWork ??= new Promise<void>((resolve) => {
      resolveWork = resolve;
    });
    uncommittedTimer = setTimeout(() => {
      uncommittedTimer = null;
      void computeUncommitted()
        .catch((error: unknown) => reportError('history.uncommitted', error))
        .finally(() => {
          // A change that arrived meanwhile has its own timer: it settles the work.
          if (uncommittedTimer === null) settleUncommitted();
        });
    }, delay);
  };

  // Follows the open project: every change (its revision moves with it) recomputes, with a delay.
  const stopFollowing = effect(() => {
    void deps.openProject.value;
    if (repo !== null) scheduleUncommitted();
  });

  const reset = (): void => {
    generation++;
    queue.length = 0;
    loadingMore = null;
    walk = null;
    repo = null;
    head = null;
    if (uncommittedTimer !== null) clearTimeout(uncommittedTimer);
    uncommittedTimer = null;
    settleUncommitted();
    batch(() => {
      rows.value = [];
      done.value = false;
      shallow.value = false;
      summaries.value = new Map();
      uncommitted.value = { status: 'none' };
      selection.value = { kind: 'none' };
      workingAtClick.value = null;
      branch.value = null;
      branches.value = NO_BRANCHES;
      writeAccess.value = 'unknown';
      setMerge(null);
    });
  };

  /** The current branch, the branch list and the write permission of a repository. */
  const readExtras = async (from: GitRepo): Promise<Extras> => {
    const current = await from.readHead();
    const access = await deps.folders.canWrite(deps.projectId, deps.projectHandle);
    return {
      branch: {
        ref: current.ref,
        name: current.ref?.startsWith(HEADS) ? current.ref.slice(HEADS.length) : null,
        hash: current.hash,
      },
      branches: await listBranches(from),
      access,
      merge: await readMergeState(from),
    };
  };

  const applyExtras = (extras: Extras): void => {
    batch(() => {
      branch.value = extras.branch;
      branches.value = extras.branches;
      writeAccess.value = extras.access;
      setMerge(extras.merge);
    });
  };

  const attachNow = async (result: RepoFolderResult): Promise<void> => {
    reset();
    if (result.status !== 'ok') {
      connection.value = { status: result.status };
      return;
    }
    const mine = generation;
    connection.value = { status: 'connecting' };
    try {
      const opened = await openRepoAt(result.root, deps.inflate);
      if (mine !== generation || disposed) return;
      if ('refused' in opened) {
        connection.value = opened.refused;
        return;
      }
      repo = opened.repo;
      root = result.root;
      path = result.path;
      walk = createHistoryWalk(repo, path);
      // Read before HEAD: a commit made while the rest loads shows as a changed stamp later.
      stamp = await stampOf(repo);
      head = await resolveHeadOf(repo, path);
      const extras = await readExtras(repo);
      if (mine !== generation || disposed) return;
      applyExtras(extras);
      connection.value = { status: 'ready' };
      void runPendingConclusions();
      scheduleUncommitted();
      await loadMore();
    } catch (error) {
      reportError('history.connect', error);
      if (mine === generation) connection.value = { status: 'error' };
    }
  };

  /** The attach in progress, so `refresh()` can hand it back while `connecting`. */
  const attach = (result: RepoFolderResult): Promise<void> => {
    const run = attachNow(result).finally(() => {
      if (attaching === run) attaching = null;
    });
    attaching = run;
    return run;
  };

  /** The stamp of a repository, or `null` when it cannot be read (the next refresh reloads). */
  const stampOf = async (from: GitRepo): Promise<string | null> => {
    try {
      return await from.stamp();
    } catch (error) {
      reportError('history.stamp', error);
      return null;
    }
  };

  /** What the selection keeps after a reload: the keys still listed, `working` while HEAD stayed. */
  const keptSelection = (
    entries: readonly HistoryEntry[],
    headMoved: boolean,
  ): HistorySelection => {
    const listed = new Set(entries.map((e) => e.hash));
    const current = selection.peek();
    if (current.kind === 'changes') {
      return listed.has(current.key) ? current : { kind: 'none' };
    }
    if (current.kind === 'none') return current;
    const keys = current.keys.filter((k) =>
      k === WORKING_ID ? !headMoved : listed.has(k),
    );
    return keys.length === 0 ? { kind: 'none' } : { kind: 'rows', keys };
  };

  /** A reload ended in a state the window cannot show the list in: as an attach ends today. */
  const failReload = (state: HistoryConnection): void => {
    reset();
    connection.value = state;
  };

  /** Pages of a new walk, until it lists as many rows as before (at least one page) or ends. */
  const readPages = async (
    from: HistoryWalk,
    wanted: number,
  ): Promise<{ entries: HistoryEntry[]; done: boolean; shallow: boolean }> => {
    const entries: HistoryEntry[] = [];
    let page: Awaited<ReturnType<HistoryWalk['nextPage']>>;
    do {
      page = await from.nextPage();
      entries.push(...page.entries);
    } while (!page.done && page.entries.length > 0 && entries.length < wanted);
    return {
      entries,
      done: page.done || page.entries.length === 0,
      shallow: page.shallow,
    };
  };

  /**
   * The repository read again into local values: a new `GitRepo`, its stamp, `HEAD` and the walk's
   * pages. `null` when a newer attach or `dispose()` made it stale; a connection state when the
   * folder cannot be used any more. Nothing here touches what the window shows.
   */
  const readFresh = async (
    mine: number,
    wanted: number,
  ): Promise<Reloaded | HistoryConnection | null> => {
    const located = await deps.folders.locate(deps.projectId, deps.projectHandle);
    if (mine !== generation || disposed) return null;
    if (located.status !== 'ok') return { status: located.status };
    const opened = await openRepoAt(located.root, deps.inflate);
    if (mine !== generation || disposed) return null;
    if ('refused' in opened) return opened.refused;
    const next = opened.repo;
    const nextStamp = await next.stamp();
    const nextHead = await resolveHeadOf(next, located.path);
    const extras = await readExtras(next);
    const nextWalk = createHistoryWalk(next, located.path);
    const pages = await readPages(nextWalk, wanted);
    if (mine !== generation || disposed) return null;
    return {
      repo: next,
      root: located.root,
      extras,
      path: located.path,
      walk: nextWalk,
      head: nextHead,
      stamp: nextStamp,
      entries: pages.entries,
      done: pages.done,
      shallow: pages.shallow,
    };
  };

  /** Reads the repository again, then swaps it in whole (decision 3). */
  const reloadNow = async (): Promise<void> => {
    const mine = generation;
    refreshing.value = true;
    try {
      const fresh = await readFresh(mine, rows.peek().length);
      if (fresh === null) return;
      if ('status' in fresh) failReload(fresh);
      else swapIn(fresh);
    } catch (error) {
      reportError('history.refresh', error);
      if (mine === generation && !disposed) failReload({ status: 'error' });
    } finally {
      refreshing.value = false;
    }
  };

  interface Reloaded {
    readonly repo: GitRepo;
    readonly root: DirectoryHandleLike;
    readonly extras: Extras;
    readonly path: readonly string[];
    readonly walk: HistoryWalk;
    readonly head: HistorySource | null;
    readonly stamp: string;
    readonly entries: readonly HistoryEntry[];
    readonly done: boolean;
    readonly shallow: boolean;
  }

  const swapIn = (next: Reloaded): void => {
    const headMoved = next.head?.id !== head?.id;
    // The old repository's work is dropped: its summaries and pages would read the old packs.
    generation++;
    queue.length = 0;
    loadingMore = null;
    repo = next.repo;
    root = next.root;
    path = next.path;
    walk = next.walk;
    head = next.head;
    stamp = next.stamp;
    const kept = new Map<string, RowSummary>();
    const listed = new Set(next.entries.map((e) => e.hash));
    for (const [hash, summary] of summaries.peek()) {
      if (summary.status === 'ready' && listed.has(hash)) kept.set(hash, summary);
    }
    const nextSelection = keptSelection(next.entries, headMoved);
    batch(() => {
      rows.value = next.entries;
      done.value = next.done;
      shallow.value = next.shallow;
      summaries.value = kept;
      branch.value = next.extras.branch;
      branches.value = next.extras.branches;
      writeAccess.value = next.extras.access;
      setMerge(next.extras.merge);
      selection.value = nextSelection;
      // Counts against the old HEAD are stale; they come back with the recomputation below.
      if (headMoved) uncommitted.value = { status: 'none' };
      if (!(nextSelection.kind === 'rows' && nextSelection.keys.includes(WORKING_ID))) {
        workingAtClick.value = null;
      }
    });
    enqueue(next.entries);
    scheduleUncommitted();
  };

  let connecting: Promise<void> | null = null;
  /** One connect at a time, from the folder lookup on; a lookup that throws ends in `error`. */
  const connect = (): Promise<void> => {
    if (connecting !== null) return connecting;
    const run = (async () => {
      try {
        await attach(await deps.folders.locate(deps.projectId, deps.projectHandle));
      } catch (error) {
        reportError('history.connect', error);
        if (!disposed) connection.value = { status: 'error' };
      }
    })().finally(() => {
      if (connecting === run) connecting = null;
    });
    connecting = run;
    return run;
  };

  /** One reload at a time: calls made meanwhile share it. */
  const refresh = (options: { readonly force?: boolean } = {}): Promise<void> => {
    const status = connection.peek().status;
    if (status === 'connecting') return attaching ?? Promise.resolve();
    if (status !== 'ready') return connect();
    if (reloading !== null) return reloading;
    const mine = generation;
    const run = (async () => {
      if (options.force !== true && repo !== null) {
        const now = await stampOf(repo);
        if (mine !== generation || disposed) return;
        if (now !== null && now === stamp) return;
      }
      await reloadNow();
    })().finally(() => {
      if (reloading === run) reloading = null;
    });
    reloading = run;
    return run;
  };

  /** The merge plan's environment, or `null` before the connection is ready. */
  const mergeEnv = (): MergeEnv | null =>
    root === null
      ? null
      : {
          root,
          projectPath: path,
          inflate: deps.inflate,
          flush: deps.flush ?? (() => Promise.resolve()),
          now: () => new Date(),
          suffix: randomSuffix,
        };

  /**
   * What merging `candidate` would do: nothing is written to the repository, so no write
   * permission is asked. The open project is saved first, as a commit does, so the plan reads
   * what the merge would work on; a failed save is an `error` plan.
   */
  const planMerge = async (candidate: MergeCandidate): Promise<MergePlan> => {
    const env = mergeEnv();
    return env === null
      ? { status: 'error', candidate }
      : planMergeSafely(env, candidate);
  };

  /** One row reader per repository and `HEAD`: its ahead counts are computed once each. */
  let rowReader: {
    readonly repo: GitRepo;
    readonly head: string;
    readonly read: (candidate: MergeCandidate) => Promise<MergeRowInfo | null>;
  } | null = null;

  const mergeRowInfo = async (
    candidate: MergeCandidate,
  ): Promise<MergeRowInfo | null> => {
    const current = repo;
    if (current === null) return null;
    try {
      const { hash } = await current.readHead();
      if (hash === null) return null;
      if (rowReader?.repo !== current || rowReader.head !== hash) {
        const env = { repo: current, headHash: hash, projectPath: path };
        rowReader = { repo: current, head: hash, read: createMergeRowReader(env) };
      }
      return await rowReader.read(candidate);
    } catch (error) {
      reportError('history.mergeRow', error);
      return null;
    }
  };

  /**
   * The write permission, asked inside the click: the stored handle of the connected folder
   * (`allowWrite`) and then the handle the writer itself uses (`root`), when the browser can be asked
   * about it, so the writes never meet a folder whose permission was not asked for.
   */
  const ensureWrite = async (): Promise<boolean> => {
    if (!(await deps.folders.allowWrite(deps.projectId, deps.projectHandle)))
      return false;
    if (root === null || !isReopenable(root)) return true;
    try {
      return await ensurePermission(root);
    } catch {
      return false;
    }
  };

  const commitPlan = async (): Promise<CommitPlanResult> => {
    const env = commitEnv();
    return env === null ? { status: 'error' } : planCommit(env);
  };

  /** "Commit…": asks for the permission first (the click's activation), then flushes, stages and writes. */
  const commit = async (request: CommitRequest): Promise<CommitOutcome> => {
    let outcome: CommitOutcome;
    try {
      if (!(await ensureWrite())) {
        return { status: 'permission' };
      }
      const env = commitEnv();
      if (env === null) return { status: 'error' };
      outcome = await commitSafely(env, request);
    } catch (error) {
      reportError('history.commit', error);
      return { status: 'error' };
    }
    if (outcome.status === 'committed') {
      if (reloading !== null) await reloading.catch(() => undefined);
      await refresh({ force: true });
    }
    return outcome;
  };

  /** "New branch": asks for the permission first (the click's activation), then checks and writes. */
  const createBranch = async (request: NewBranchRequest): Promise<NewBranchOutcome> => {
    let outcome: NewBranchOutcome;
    try {
      if (!(await ensureWrite())) {
        return { status: 'permission' };
      }
      if (root === null) return { status: 'error' };
      const listed = new Set(rows.peek().map((r) => r.hash));
      outcome = await newBranchSafely({ root, inflate: deps.inflate, listed }, request);
    } catch (error) {
      reportError('history.newBranch', error);
      return { status: 'error' };
    }
    if (outcome.status === 'created') {
      // A reload already in flight began before the write: let it end, then read again.
      if (reloading !== null) await reloading.catch(() => undefined);
      await refresh({ force: true });
    }
    return outcome;
  };

  const deleteEnv = (): BranchDeleteEnv | null =>
    root === null ? null : { root, inflate: deps.inflate };

  /** "Delete branch…" before the dialog: the plan, written nothing. */
  const planDelete = async (branch: string): Promise<DeleteOutcome> => {
    try {
      const env = deleteEnv();
      return env === null ? { status: 'error' } : await planDeleteOutcome(env, branch);
    } catch (error) {
      reportError('history.deletePlan', error);
      return { status: 'error' };
    }
  };

  /** "Delete": asks for the permission first (the click's activation), then plans again and writes. */
  const deleteBranch = async (
    branch: string,
    confirmUnreached: boolean,
    tip?: string,
  ): Promise<DeleteOutcome> => {
    let outcome: DeleteOutcome;
    try {
      if (!(await ensureWrite())) return { status: 'permission' };
      const env = deleteEnv();
      if (env === null) return { status: 'error' };
      outcome = await deleteSafely(env, branch, confirmUnreached, tip);
    } catch (error) {
      reportError('history.deleteBranch', error);
      return { status: 'error' };
    }
    const stale = ['deleted', 'refused', 'missing', 'unreached'];
    if (stale.includes(outcome.status)) {
      if (!disposed) await reloadAfterWrite();
    }
    return outcome;
  };

  /** **Undo** of the deleted notice: asks for the permission first, then brings the branch back. */
  const undoDelete = async (): Promise<UndoOutcome> => {
    const notice = branchNotice.value;
    if (notice === null || notice.kind !== 'deleted') return { status: 'error' };
    let outcome: UndoOutcome;
    try {
      if (!(await ensureWrite())) return { status: 'permission' };
      const env = deleteEnv();
      if (env === null) return { status: 'error' };
      outcome = await undoSafely(env, {
        name: notice.branch,
        tip: notice.tip,
      });
    } catch (error) {
      reportError('history.undoDelete', error);
      return { status: 'error' };
    }
    if (outcome.status === 'restored') {
      branchNotice.value = null;
      if (!disposed) await reloadAfterWrite();
    }
    return outcome;
  };

  /** After a write that changed the repository: a reload already in flight began before it, so read again. */
  const reloadAfterWrite = async (): Promise<void> => {
    if (reloading !== null) await reloading.catch(() => undefined);
    await refresh({ force: true });
  };

  /** "Prepare merge": asks for the permission first, then runs decision 25 and reloads when the merge started. */
  const prepare = async (
    candidate: MergeCandidate,
    options: PrepareMergeOptions = {},
  ): Promise<PrepareMergeResult> => {
    let outcome: PrepareMergeOutcome;
    try {
      if (!(await ensureWrite())) {
        return { status: 'permission' };
      }
      const env = mergeEnv();
      if (env === null || deps.merge === undefined) return { status: 'error' };
      outcome = await prepareMerge(env, candidate, deps.merge, {}, options);
    } catch (error) {
      reportError('history.mergePrepare', error);
      return { status: 'error' };
    }
    if (outcome.status === 'prepared' || outcome.status === 'incomplete') {
      await reloadAfterWrite();
    }
    return outcome;
  };

  /** "Discard merge": asks for the permission first; reloads after, also after an unfinished one (the merge is still shown). */
  let discardRunning = false;
  const discard = async (): Promise<DiscardMergeResult> => {
    // One writer at a time: a switch or another Discard that is suspending the session answers `busy`.
    if (switchRunning || discardRunning) return { status: 'busy' };
    discardRunning = true;
    try {
      return await discardOnce();
    } finally {
      discardRunning = false;
    }
  };
  const discardOnce = async (): Promise<DiscardMergeResult> => {
    let outcome: DiscardMergeOutcome;
    try {
      if (!(await ensureWrite())) {
        return { status: 'permission' };
      }
      const env = mergeEnv();
      if (env === null || deps.merge === undefined) return { status: 'error' };
      // The switch's hooks: Discard suspends the session, writes `mapping.json` and reopens the project.
      outcome = await discardMerge(env, {
        ...deps.merge,
        ...(deps.switch === undefined ? {} : { switch: deps.switch }),
      });
    } catch (error) {
      reportError('history.mergeDiscard', error);
      return { status: 'error' };
    }
    // After a reopen this History is disposed (the project has a new one): there is nothing to reload.
    if (
      (outcome.status === 'discarded' || outcome.status === 'incomplete') &&
      !disposed
    ) {
      await reloadAfterWrite();
    }
    return outcome;
  };

  /**
   * "Conclude merge…": the resolved line in `MERGE_MSG` (the app's own merge only), then the proposal's
   * folder goes if it is not committed (rule 2, stage #5290); reloads after. Only the line needs the write
   * permission (decision 15): a bare removal reads `.git` and removes through the project's storage.
   */
  const concludeMergeAction = async (
    proposalId: string,
    writeLine = true,
  ): Promise<ConcludeMergeResult> => {
    try {
      if (writeLine && !(await ensureWrite())) return { status: 'permission' };
      const env = commitEnv();
      if (env === null || deps.merge === undefined) return { status: 'error' };
      const { proposals } = deps.merge;
      const outcome = await concludeMerge(
        env,
        proposalId,
        (id) => proposals.remove(id),
        writeLine,
      );
      // A `kept` folder with no line written changed nothing: no reload.
      if (outcome.status === 'concluded' || (outcome.status === 'kept' && writeLine)) {
        await reloadAfterWrite();
      }
      return outcome;
    } catch (error) {
      reportError('history.mergeConclude', error);
      return { status: 'error' };
    }
  };

  /**
   * Concludes every listed review once the connection is `ready` (decision 16): rule 2 for each, the resolved
   * line only for the app's own merge still in progress that names it. A concluded or kept one leaves the
   * list; a failed one stays for the next time the repository connects.
   */
  const runPendingConclusions = async (): Promise<void> => {
    if (running || connection.peek().status !== 'ready') return;
    running = true;
    const tried = new Set<string>();
    try {
      for (;;) {
        // The list may grow during a run, and closing the project empties it.
        const entry = pendingConclusions.peek().find((c) => !tried.has(c.id));
        if (entry === undefined || disposed) break;
        tried.add(entry.id);
        const merge = mergeInProgress.peek();
        const writeLine =
          merge !== null && merge.ownMerge && merge.proposalId === entry.id;
        const outcome = await concludeMergeAction(entry.id, writeLine);
        if (outcome.status === 'concluded' || outcome.status === 'kept') {
          pendingConclusions.value = pendingConclusions
            .peek()
            .filter((c) => c.id !== entry.id);
        }
      }
    } finally {
      running = false;
    }
  };

  const addPendingConclusion = (proposalId: string, own: boolean): void => {
    if (disposed || pendingConclusions.peek().some((c) => c.id === proposalId)) return;
    pendingConclusions.value = [...pendingConclusions.peek(), { id: proposalId, own }];
    // Nothing else starts the connection while `idle`: the notice would wait forever.
    if (connection.peek().status === 'idle') void connect();
    void runPendingConclusions();
  };

  /** The switch's environment, or `null` before the connection is ready or without the app's hooks. */
  const switchEnv = (target: SwitchTargetRef): SwitchEnv | null =>
    root === null || deps.switch === undefined
      ? null
      : {
          root,
          projectPath: path,
          inflate: deps.inflate,
          flush: async () =>
            deps.flush === undefined ? true : flushedOk(await deps.flush()),
          commit: async (request) => {
            const env = commitEnv();
            const outcome: CommitOutcome =
              env === null ? { status: 'error' } : await commitSafely(env, request);
            committedBySwitch ||= outcome.status === 'committed';
            return outcome;
          },
          progress: (progress) => {
            switching.value =
              progress === null ? null : { branch: target.name, ...progress };
          },
          ...deps.switch,
        };

  /** A switch is running (from the click to the outcome): a second one answers `busy`. */
  let switchRunning = false;
  /** The Commit of "Commit first…" ran during this switch, so the list is stale whatever the outcome. */
  let committedBySwitch = false;

  const planSwitch = async (target: SwitchTargetRef): Promise<SwitchOutcome> => {
    try {
      const env = switchEnv(target);
      return env === null ? { status: 'error' } : await planSwitchOutcome(env, target);
    } catch (error) {
      reportError('history.switchPlan', error);
      return { status: 'error' };
    }
  };

  /** "Switch to this branch": asks for the permission first (the click's activation), then runs the flow. */
  const switchOnce = async (
    target: SwitchTargetRef,
    choice: SwitchChoice,
  ): Promise<SwitchOutcome> => {
    let outcome: SwitchOutcome;
    try {
      if (!(await ensureWrite())) return { status: 'permission' };
      const env = switchEnv(target);
      if (env === null) return { status: 'error' };
      outcome = await runSwitch(env, target, choice);
    } catch (error) {
      reportError('history.switch', error);
      switching.value = null;
      return { status: 'error' };
    }
    // A refusal after the branch was created (Create branch and switch), a failure, or the Commit of
    // "Commit first…" with the switch still waiting for an answer leave a list to read again.
    const moved = outcome.status === 'switched' || outcome.status === 'closed';
    const stale = outcome.status === 'refused' || outcome.status === 'error';
    if (!moved && (stale || committedBySwitch) && !disposed) await reloadAfterWrite();
    return outcome;
  };

  /** "Switch to this branch" and the dialogs' buttons: one switch at a time. */
  const switchBranch = async (
    target: SwitchTargetRef,
    choice: SwitchChoice,
  ): Promise<SwitchOutcome> => {
    if (switchRunning || discardRunning) return { status: 'busy' };
    switchRunning = true;
    committedBySwitch = false;
    try {
      return await switchOnce(target, choice);
    } finally {
      switchRunning = false;
    }
  };

  /** Ahead, behind and merged by pair of tips, one walk at a time (the walks share the reader's cache). */
  const rowCache = new Map<string, BranchRowInfo>();
  let rowChain: Promise<unknown> = Promise.resolve();
  const branchRowInfo = (
    branch: Pick<Branch, 'ref' | 'hash'>,
  ): Promise<BranchRowInfo | null> => {
    const current = repo;
    if (current === null) return Promise.resolve(null);
    const run = rowChain.then(async () => {
      const { hash: head } = await current.readHead();
      if (head === null) return null;
      const key = `${head}:${branch.hash}`;
      const known = rowCache.get(key);
      if (known) return known;
      const ahead = await countAhead(current, head, branch.hash, AHEAD_CAP);
      const behind = await countAhead(current, branch.hash, head, AHEAD_CAP);
      const info: BranchRowInfo = {
        ahead: ahead.count,
        aheadCapped: ahead.capped,
        behind: behind.count,
        behindCapped: behind.capped,
        merged: await isAncestor(current, branch.hash, head),
      };
      rowCache.set(key, info);
      return info;
    });
    rowChain = run.catch(() => undefined);
    return run.catch((error: unknown) => {
      reportError('history.branchRow', error);
      return null;
    });
  };

  const rowKeys = (): readonly string[] => [
    ...(uncommitted.peek().status === 'changes' ? [WORKING_ID] : []),
    ...rows.peek().map((r) => r.hash),
  ];

  const workingHasProjectChanges = (): boolean => {
    const state = uncommitted.peek();
    return state.status === 'changes' && state.total > 0;
  };

  const selectable = (key: string): boolean => {
    if (!rowKeys().includes(key)) return false;
    // Files outside the project alone have no project comparison to open: Commit… stays.
    if (key === WORKING_ID) return workingHasProjectChanges();
    return summaries.peek().get(key)?.status !== 'unreadable';
  };

  /** Newest first: Uncommitted changes on top, then the rows in their order. */
  const byPosition = (keys: readonly string[]): string[] => {
    const order = rowKeys();
    return [...new Set(keys)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  };

  const select = (key: string, additive = false): boolean => {
    if (!selectable(key)) return false;
    const current = selection.peek();
    const keys = current.kind === 'rows' ? current.keys : [];
    const next = nextKeys(keys, key, additive);
    batch(() => {
      // Uncommitted changes takes the open project as it is at the click, and keeps it while selected.
      if (!next.includes(WORKING_ID)) workingAtClick.value = null;
      else if (!keys.includes(WORKING_ID)) {
        workingAtClick.value = deps.openProject.peek();
        workingAt = (deps.now ?? (() => new Date().toISOString()))();
      }
      selection.value =
        next.length === 0 ? { kind: 'none' } : { kind: 'rows', keys: byPosition(next) };
    });
    return true;
  };

  const entryOf = (hash: string): HistoryEntry | undefined =>
    rows.peek().find((r) => r.hash === hash);

  const workingSource = (): HistorySource | null => {
    const project = workingAtClick.value;
    if (project === null) return null;
    return {
      id: WORKING_ID,
      tree: null,
      author: null,
      at: workingAt,
      project,
      files: deps.workingFiles,
    };
  };

  const sourceOfKey = (key: string): HistorySource | null => {
    if (key === WORKING_ID) return workingSource();
    const entry = entryOf(key);
    return entry === undefined ? null : sourceOfEntry(entry);
  };

  /** One selected row: that commit, or HEAD against the working copy for Uncommitted changes. */
  const singleTarget = (key: string): HistoryTarget | null => {
    const source = sourceOfKey(key);
    if (source === null) return null;
    if (key !== WORKING_ID) {
      // A tap on a commit opens its diff against its first parent (stage #4338, HC2, decision 8).
      const entry = entryOf(key);
      return {
        kind: 'snapshot',
        source,
        parent: entry ? parentSource(entry) : undefined,
      };
    }
    return head === null
      ? null
      : { kind: 'compare', before: head.tree === null ? EMPTY_ID : head, after: source };
  };

  const target = computed((): HistoryTarget | null => {
    const current = selection.value;
    // Read so the target follows the rows and the working copy chosen at the click.
    void rows.value;
    void workingAtClick.value;
    if (current.kind === 'none') return null;
    if (current.kind === 'changes') {
      const entry = entryOf(current.key);
      return entry === undefined
        ? null
        : {
            kind: 'compare',
            before: parentSource(entry),
            after: sourceOfEntry(entry),
            selectFirst: true,
          };
    }
    const [first, second] = current.keys;
    if (first === undefined) return null;
    if (second === undefined) return singleTarget(first);
    // The lower row is Before; Uncommitted changes is always After.
    const after = sourceOfKey(first);
    const before = sourceOfKey(second);
    return after === null || before === null ? null : { kind: 'compare', before, after };
  });

  const dispose = (): void => {
    disposed = true;
    pendingConclusions.value = [];
    stopFollowing();
    reset();
    connection.value = { status: 'idle' };
  };

  return {
    connection,
    connect,
    refresh,
    refreshing,
    async pick() {
      const result = await deps.folders.pick(deps.projectId, deps.projectHandle);
      if (result.status === 'cancelled') return;
      await attach(result);
    },
    async allow() {
      await deps.folders.request(deps.projectId);
      await attach(await deps.folders.locate(deps.projectId, deps.projectHandle));
    },
    repo: () => repo,
    branch,
    branches,
    writeAccess,
    mergeInProgress,
    endedMerges,
    pendingConclusions,
    branchActionsBlocked,
    canWrite,
    createBranch,
    switching,
    planSwitch,
    switchBranch,
    planDelete,
    deleteBranch,
    undoDelete,
    branchRowInfo,
    commitPlan,
    commit,
    commitMerge: commit,
    prepareMerge: prepare,
    readHeadProject,
    readHeadId,
    discardMerge: discard,
    concludeMerge: concludeMergeAction,
    addPendingConclusion,
    mergeRowInfo,
    planMerge,
    rows,
    done,
    shallow,
    loadMore,
    summaries,
    uncommitted,
    selection,
    select,
    selectChanges(key) {
      if (!selectable(key) || key === WORKING_ID) return false;
      workingAtClick.value = null;
      selection.value = { kind: 'changes', key };
      return true;
    },
    clearSelection() {
      batch(() => {
        selection.value = { kind: 'none' };
        workingAtClick.value = null;
      });
    },
    target,
    async idle() {
      for (;;) {
        const work = [loadingMore, pumping, uncommittedWork, reloading].filter(
          (w): w is Promise<void> => w !== null,
        );
        if (work.length === 0) return;
        await Promise.all(work);
      }
    },
    dispose,
  };
}
