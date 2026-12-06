import { t } from '../i18n';
import { buildProposal, serializeProposal, type Project } from '../model';
import {
  createGitSnapshot,
  type GitSnapshotSource,
  type SnapshotFiles,
  type SnapshotStorage,
} from '../storage/git/snapshotStorage';
import type { GitRepo } from '../storage/git/repo';
import { loadProject } from '../storage/loadProject';
import { loadProposals } from '../storage/loadProposals';
import { loadThreads } from '../storage/loadThreads';
import { openSession, type ProjectSession } from './session';

// The snapshot session of the History view (stage #3219, GH3, decisions 5 to 7): one commit's
// project, or a pair (A, B) whose diff is a synthetic proposal. Everything read-only: the session
// opens with `readOnly` and `remember: false`, over a storage that throws on every write, so it
// writes nothing to the repository, the project folder or this browser.

/** One side of the history: a commit's project folder, or the open project's working copy. */
export interface HistorySource {
  /** The 7-character hash, or `working` (the open project's working copy). */
  readonly id: string;
  /** The project folder's tree in the commit; `null` for the working copy. */
  readonly tree: string | null;
  /** The commit's author; `null` for the working copy. */
  readonly author: string | null;
  /** ISO 8601: when the commit was authored (the working copy: when it was chosen). */
  readonly at: string;
  /** The working copy: the open project as it was at the click (nothing is read from its tree). */
  readonly project?: Project;
  /** The working copy: its images and library packages, read through the project's storage. */
  readonly files?: SnapshotFiles;
}

/** What the History view shows. */
export type HistoryTarget =
  | {
      readonly kind: 'snapshot';
      readonly source: HistorySource;
      /**
       * The commit's first parent, or `'empty'` for a root commit (stage #4338, HC2, decision 8):
       * the commit opens as its diff against it. Absent: no parent to compare with, a plain snapshot.
       */
      readonly parent?: HistorySource | 'empty';
    }
  /** `before` is `'empty'` for the changes of a root commit: against an empty project. */
  | {
      readonly kind: 'compare';
      readonly before: HistorySource | 'empty';
      readonly after: HistorySource;
      /** "Changes in this commit": the view opens with the first changed item selected. */
      readonly selectFirst?: true;
    };

export interface OpenHistoryDeps {
  readonly repo: GitRepo;
  /** The project folder's name (the `<project>` of the references). */
  readonly folderName?: string;
  readonly now?: () => string;
}

export type OpenHistoryResult =
  | {
      readonly ok: true;
      readonly session: ProjectSession;
      readonly storage: SnapshotStorage;
      /** The synthetic proposal's id; `null` for a plain snapshot (no diff). */
      readonly proposalId: string | null;
    }
  | {
      readonly ok: false;
      readonly error: 'unreadable';
      /** The `loadProject` error code, for a tooltip. */
      readonly reason: string;
    };

const SHORT = 7;
export const WORKING_ID = 'working';
export const EMPTY_ID = 'empty';
const WORKING = WORKING_ID;
const EMPTY = EMPTY_ID;

/** `history-<a7>-<b7>`; `working` stands for the working copy and `empty` for no project. */
export function historyProposalId(a: string, b: string): string {
  return `history-${a.slice(0, SHORT)}-${b.slice(0, SHORT)}`;
}

/** The side as a `GitSnapshotSource`: the working copy reads its files, a commit its tree. */
function snapshotSource(source: HistorySource): GitSnapshotSource {
  return {
    id: source.id,
    tree: source.tree,
    ...(source.files === undefined ? {} : { files: source.files }),
  };
}

export type ReadResult =
  | { readonly ok: true; readonly project: Project }
  | { readonly ok: false; readonly reason: string };

/** The project of a side (`loadProject` over the snapshot, with every migration). */
export async function readHistoryProject(
  repo: GitRepo,
  source: HistorySource,
): Promise<ReadResult> {
  if (source.project !== undefined) return { ok: true, project: source.project };
  const loaded = await loadProject(
    createGitSnapshot(repo, { a: snapshotSource(source) }),
  );
  if (!loaded.ok) return { ok: false, reason: loaded.error };
  // A schema newer than the app opens read-only elsewhere; a past version cannot be shown faithfully.
  if (loaded.readOnly) return { ok: false, reason: 'schema-newer' };
  return { ok: true, project: loaded.project };
}

/**
 * The "empty project" a root commit is compared against: `after` with nothing in it but its
 * pages, so every layer, container, marking and annotation shows as created.
 */
export function emptyLike(after: Project): Project {
  return {
    ...after,
    specializations: [],
    platformRepos: {},
    docRepos: {},
    layers: [],
    containers: [],
    markings: [],
    arrows: [],
    perspectives: [],
    arrivals: [],
    annotations: [],
  };
}

const sideLabel = (side: HistorySource | 'empty'): string =>
  side === 'empty'
    ? t('history.root')
    : side.id === WORKING
      ? t('history.uncommitted')
      : side.id;

/** The session over the snapshot storage: read-only, with no per-device memory and no local perspectives. */
async function open(
  deps: OpenHistoryDeps,
  storage: SnapshotStorage,
  project: Project,
): Promise<ProjectSession> {
  return openSession({
    storage,
    project,
    readOnly: true,
    remember: false,
    localPerspectives: { store: null, initial: [] },
    proposals: await loadProposals(storage),
    threads: await loadThreads(storage),
    prepareImage: () => Promise.reject(new Error('A past version is read-only.')),
    ...(deps.now === undefined ? {} : { now: deps.now }),
  });
}

/**
 * Opens the History view's session. One commit: its diff against its parent, like "Changes in this
 * commit" (stage #4338, HC2, decision 9), or just its project when the parent is absent or cannot
 * be read. A pair: A's project, with a synthetic proposal `buildProposal(A, B)` (origin `git`,
 * B's author) that the review shows at Both, and B's images and packages served from
 * `proposals/<id>/…`. An unreadable side gives `unreadable` with the reason, and nothing is opened.
 */
export async function openHistorySession(
  deps: OpenHistoryDeps,
  target: HistoryTarget,
): Promise<OpenHistoryResult> {
  const { repo } = deps;
  const source = target.kind === 'snapshot' ? target.source : target.after;
  const afterRead = await readHistoryProject(repo, source);
  if (!afterRead.ok) return { ok: false, error: 'unreadable', reason: afterRead.reason };
  if (target.kind === 'compare') {
    return openComparison(deps, target.before, source, afterRead.project);
  }
  if (target.parent !== undefined) {
    const compared = await openComparison(deps, target.parent, source, afterRead.project);
    // A parent that cannot be read leaves the plain snapshot, with no diff.
    if (compared.ok) return compared;
  }
  const storage = createGitSnapshot(repo, {
    a: snapshotSource(source),
    ...folderOf(deps),
  });
  return {
    ok: true,
    session: await open(deps, storage, afterRead.project),
    storage,
    proposalId: null,
  };
}

const folderOf = (deps: OpenHistoryDeps): { folderName?: string } =>
  deps.folderName === undefined ? {} : { folderName: deps.folderName };

/**
 * The session of a diff: `before`'s project (the empty one for a root commit) with the synthetic
 * proposal that turns it into `after`'s, over a storage that serves both sides.
 */
async function openComparison(
  deps: OpenHistoryDeps,
  before: HistorySource | 'empty',
  after: HistorySource,
  afterProject: Project,
): Promise<OpenHistoryResult> {
  let base: Project;
  if (before === EMPTY) {
    base = emptyLike(afterProject);
  } else {
    const beforeRead = await readHistoryProject(deps.repo, before);
    if (!beforeRead.ok) {
      return { ok: false, error: 'unreadable', reason: beforeRead.reason };
    }
    base = beforeRead.project;
  }
  const id = historyProposalId(before === EMPTY ? EMPTY : before.id, after.id);
  const proposal = buildProposal(base, afterProject, {
    id,
    title: t('history.proposal.title', {
      a: sideLabel(before),
      b: sideLabel(after),
    }),
    origin: 'git',
    author: after.author,
    createdAt: after.at,
  });
  const storage = createGitSnapshot(deps.repo, {
    a: before === EMPTY ? { id: EMPTY, tree: null } : snapshotSource(before),
    b: snapshotSource(after),
    proposal: { id, text: serializeProposal(proposal) },
    ...folderOf(deps),
  });
  return { ok: true, session: await open(deps, storage, base), storage, proposalId: id };
}
