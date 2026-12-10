import {
  buildMergeProposal,
  changeImageFile,
  copiedImageName,
  isProposalIconPackFile,
  mergeProjects,
  mergeProposalId,
  packageDirOf,
  packageFoldersOf,
  packageWithinLimits,
  wantsFiles,
  withAgreedPacks,
  type Change,
  type JsonValue,
  type MergeResult,
  type MergeSides,
  type Project,
  type Proposal,
} from '../model';
import type { DirectoryHandleLike } from '../storage/folder';
import { commitSubject } from '../storage/git/commit';
import {
  GitFormatError,
  GitIndexPathError,
  type GitWriteRefusal,
} from '../storage/git/errors';
import { readIndexModified } from '../storage/git/gitFiles';
import { findEntries, type GitIndex } from '../storage/git/gitIndex';
import { resolveProjectTree, shortHash } from '../storage/git/history';
import type { Inflate } from '../storage/git/inflate';
import {
  AHEAD_CAP,
  createAheadCounter,
  findMergeBase,
  touchesProject,
  type AheadCount,
} from '../storage/git/mergeBase';
import type { GitCommit, GitTreeEntry } from '../storage/git/objects';
import type { GitRepo } from '../storage/git/repo';
import {
  inspectRepoForWrite,
  requireBorn,
  type RepoWriteInspection,
  type RepoWriteState,
} from '../storage/git/repoState';
import {
  mergeTrees,
  type TakenPath,
  type TreeMergeResult,
} from '../storage/git/treeMerge';
import {
  checkAttributePaths,
  checkWritePaths,
  compareWorktree,
  loadAttributeSources,
} from '../storage/git/worktree';
import { attributesFor } from '../storage/git/attributes';
import { MAPPING_FILE } from '../storage/types';
import { reportError } from '../utils/report';
import { readHistoryProject, type HistorySource } from './historySession';

// The merge plan (stage #4763, GW4, decisions 19 to 22 and 24): what merging a branch into the
// current one would do, computed from the repository and nothing written. This file first holds the
// CONTRACT the dialogs read; the plan itself is filled in by the same phase.

/** A branch the merge can take: a local one, or a remote-tracking one under its `<remote>/…` name. */
export interface MergeCandidate {
  /** The short name: `feature/x`, or `main` under a remote. */
  readonly name: string;
  /** The full ref: `refs/heads/feature/x`, `refs/remotes/origin/main`. */
  readonly ref: string;
  /** The tip commit. */
  readonly hash: string;
  /** `null` for a local branch. */
  readonly remote: string | null;
}

/** What a row of the branch list shows about its tip (decision 19); read one row at a time. */
export interface MergeRowInfo {
  /** Commits ahead of `HEAD` (`git rev-list --count HEAD..<tip>`), at most `AHEAD_CAP`. */
  readonly ahead: number;
  /** The count stopped at the cap: the row says "1000+". */
  readonly capped: boolean;
  /** The tip is an ancestor of `HEAD` (or equal): a disabled row. */
  readonly merged: boolean;
  /** The project folder's tree differs between the merge base and the tip. */
  readonly touchesProject: boolean;
  readonly author: string;
  /** ISO 8601, the tip's author date. */
  readonly at: string;
  /** The tip's subject line. */
  readonly subject: string;
}

export { AHEAD_CAP };

/** Why the merge cannot even be planned: each has its reason and fix in the dialog (decision 24). */
export type MergeRefusal =
  /** Decision 7's states (a lock, a rebase, a bare repository, …) and the writer's refusals. */
  | { readonly kind: 'repo'; readonly refusal: GitWriteRefusal }
  | { readonly kind: 'detached-head' }
  /** A merge is already in progress (`MERGE_HEAD`). */
  | { readonly kind: 'merge-in-progress' }
  /** Uncommitted or staged changes on a path the merge writes. `project`: some are in the project folder. */
  | {
      readonly kind: 'dirty';
      readonly paths: readonly string[];
      readonly project: boolean;
    }
  /** An untracked file where the merge would write. */
  | { readonly kind: 'untracked'; readonly paths: readonly string[] };

export type TreeConflictKind =
  'content' | 'add-add' | 'modify-delete' | 'file-folder' | 'mode';

/** Why the merge goes to the terminal (decisions 19, 22 and owner decision 5 / P3). */
export type TerminalReason =
  /** Unrelated histories. */
  | { readonly kind: 'no-base' }
  /** More than one best common ancestor (git would build a virtual base). */
  | { readonly kind: 'criss-cross' }
  /** The walk reached `.git/shallow` (or a missing object) before the base. */
  | { readonly kind: 'shallow' }
  /** A path both sides changed that the app does not resolve. `inside`: in the project folder. */
  | {
      readonly kind: 'conflict';
      readonly path: string;
      readonly inside: boolean;
      readonly conflict: TreeConflictKind;
    }
  /** The project's `mapping.json` of the three sides are different projects. */
  | { readonly kind: 'different-projects' }
  /** Theirs removed the project's `mapping.json` and ours did not change it. */
  | { readonly kind: 'project-removed' }
  /** A side's project cannot be read (not valid, a newer schema, a missing library). */
  | { readonly kind: 'unreadable-project'; readonly side: 'base' | 'ours' | 'theirs' };

/** The steps of the terminal dialog (decision 23) need these. */
export interface MergeTerminalPlan {
  readonly status: 'terminal';
  readonly candidate: MergeCandidate;
  readonly reasons: readonly TerminalReason[];
  /** The project folder as a path from the repository root (`.` at the root). */
  readonly projectFolder: string;
  /** `merge.mapping.driver` in `.git/config` and `merge=mapping` on the project's `mapping.json`. */
  readonly driverSet: boolean;
}

/** The merge the app can prepare (GW5 writes it): the preview of decision 24. */
export interface MergeReadyPlan {
  readonly status: 'ready';
  readonly candidate: MergeCandidate;
  readonly base: { readonly hash: string; readonly subject: string };
  /** "N changes come in directly": the project changes the merge applies without a conflict. */
  readonly direct: number;
  /** "N conflicts in the project": the changes of the merge proposal. */
  readonly conflicts: number;
  /** "N files outside the project come in the commit". */
  readonly outside: number;
  /** "N items stay as ours". */
  readonly kept: number;
  /** The tip descends from `HEAD`: the terminal would fast-forward, the app makes a merge commit (P4). */
  readonly fastForward: boolean;
}

export interface MergeRefusedPlan {
  readonly status: 'refused';
  readonly candidate: MergeCandidate;
  readonly refusal: MergeRefusal;
}

/** An unexpected failure while planning: the dialog says so and offers to try again. */
export interface MergeFailedPlan {
  readonly status: 'error';
  readonly candidate: MergeCandidate;
}

export type MergePlan =
  MergeReadyPlan | MergeTerminalPlan | MergeRefusedPlan | MergeFailedPlan;

// ---------------------------------------------------------------------------------------- the plan

export interface MergeEnv {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  /** The project folder under `root`. */
  readonly projectPath: readonly string[];
  readonly inflate: Inflate | undefined;
  /** Saves the open project to its folder (the session's `flush`) before anything is read. */
  readonly flush: () => Promise<unknown>;
  readonly now: () => Date;
  /** Four hex characters, for the merge proposal's id. */
  readonly suffix: () => string;
}

/** The four hex characters of a merge proposal's id. */
export function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Theirs' files a merge proposal carries, by their path inside `proposals/<id>/`. */
export interface MergeFiles {
  readonly images: ReadonlyMap<string, Uint8Array>;
  readonly packages: ReadonlyMap<string, Uint8Array>;
  readonly iconPacks: ReadonlyMap<string, Uint8Array>;
}

/** What the merge phase (GW5) writes: internal data of the plan, never shown. */
export interface PreparedMerge {
  readonly headHash: string;
  readonly theirsHash: string;
  readonly baseHash: string;
  /**
   * The project the merge writes to `mapping.json`; `null` when it writes none (theirs left the
   * project's `mapping.json` alone). When only theirs changed it, this is theirs' project and
   * `taken` carries its blob.
   */
  readonly project: Project | null;
  readonly result: MergeResult | null;
  /** The merge proposal, with its id and date; `null` with no conflict. */
  readonly proposal: Proposal | null;
  readonly proposalFiles: MergeFiles;
  /** What theirs changed alone, to write as it is (the project's `mapping.json` included). */
  readonly taken: readonly TakenPath[];
  /** The project's `mapping.json`, from the repository root. */
  readonly mappingPath: string;
}

export interface MergeRowEnv {
  readonly repo: GitRepo;
  readonly headHash: string;
  readonly projectPath: readonly string[];
}

interface Ctx {
  readonly env: MergeEnv;
  readonly state: RepoWriteState;
  readonly repo: GitRepo;
  readonly candidate: MergeCandidate;
  readonly headHash: string;
  readonly folder: string;
  /** `''` at the root, else `<folder>/`. */
  readonly prefix: string;
  readonly mappingPath: string;
}

type Side = 'base' | 'ours' | 'theirs';
interface SideCommit {
  readonly hash: string;
  readonly commit: GitCommit;
}
type SideCommits = Record<Side, SideCommit>;

const unsupported = (
  reason: 'non-utf8-path' | 'missing-index' | 'unmerged',
): GitWriteRefusal => ({ kind: 'unsupported-write', reason });

const refusedPlan = (candidate: MergeCandidate, refusal: MergeRefusal): MergePlan => ({
  status: 'refused',
  candidate,
  refusal,
});

const failedPlan = (candidate: MergeCandidate): MergePlan => ({
  status: 'error',
  candidate,
});

/** Saves the open project; `false` when the save failed (the plan would read a stale file). */
async function saved(env: MergeEnv): Promise<boolean> {
  const result = await env.flush();
  return !(typeof result === 'object' && result !== null && 'ok' in result && !result.ok);
}

async function inspectSafely(env: MergeEnv): Promise<RepoWriteInspection> {
  try {
    return await inspectRepoForWrite(
      env.root,
      env.inflate === undefined ? {} : { inflate: env.inflate },
    );
  } catch (error) {
    if (error instanceof GitIndexPathError) {
      return { status: 'refused', refusal: unsupported('non-utf8-path') };
    }
    throw error;
  }
}

function stateRefusal(state: RepoWriteState): MergeRefusal | null {
  const unborn = requireBorn(state);
  if (unborn) return { kind: 'repo', refusal: unborn };
  if (state.head.ref === null) return { kind: 'detached-head' };
  if (state.merge) return { kind: 'merge-in-progress' };
  if (state.index === null)
    return { kind: 'repo', refusal: unsupported('missing-index') };
  if (state.index.entries.some((entry) => entry.stage !== 0)) {
    return { kind: 'repo', refusal: unsupported('unmerged') };
  }
  return null;
}

type Checked =
  | { readonly state: RepoWriteState; readonly headHash: string }
  | { readonly plan: MergePlan };

/** Flushes, inspects the repository and applies the refusals every merge shares (decisions 7 and 24). */
async function checkRepo(env: MergeEnv, candidate: MergeCandidate): Promise<Checked> {
  if (!(await saved(env))) return { plan: failedPlan(candidate) };
  const inspected = await inspectSafely(env);
  if (inspected.status === 'none') return { plan: failedPlan(candidate) };
  if (inspected.status === 'refused') {
    return { plan: refusedPlan(candidate, { kind: 'repo', refusal: inspected.refusal }) };
  }
  const { state } = inspected;
  const refusal = stateRefusal(state);
  if (refusal !== null) return { plan: refusedPlan(candidate, refusal) };
  const headHash = state.head.hash;
  return headHash === null ? { plan: failedPlan(candidate) } : { state, headHash };
}

function contextOf(
  env: MergeEnv,
  state: RepoWriteState,
  headHash: string,
  candidate: MergeCandidate,
): Ctx {
  const folder = env.projectPath.length === 0 ? '.' : env.projectPath.join('/');
  const prefix = env.projectPath.length === 0 ? '' : `${folder}/`;
  return {
    env,
    state,
    repo: state.repo,
    candidate,
    headHash,
    folder,
    prefix,
    mappingPath: `${prefix}${MAPPING_FILE}`,
  };
}

const insideProject = (cx: Ctx, path: string): boolean => path.startsWith(cx.prefix);

async function driverIsSet(cx: Ctx): Promise<boolean> {
  if (cx.state.config.mappingMergeDriver === null) return false;
  const sources = await loadAttributeSources(cx.env.root, cx.repo.gitDir, cx.mappingPath);
  return attributesFor(cx.mappingPath, sources).merge === 'mapping';
}

async function terminalPlan(
  cx: Ctx,
  reasons: readonly TerminalReason[],
): Promise<MergeTerminalPlan> {
  return {
    status: 'terminal',
    candidate: cx.candidate,
    reasons,
    projectFolder: cx.folder,
    driverSet: await driverIsSet(cx),
  };
}

// ------------------------------------------------------------------------------ files of theirs

/** The folder `parts` below `tree`, or `null`. */
async function folderAt(
  repo: GitRepo,
  tree: string,
  parts: readonly string[],
): Promise<string | null> {
  let current = tree;
  for (const name of parts) {
    const entry = (await repo.readTree(current))?.find(
      (e) => e.name === name && e.type === 'tree',
    );
    if (!entry) return null;
    current = entry.hash;
  }
  return current;
}

/** The bytes of `path` (from the project folder's tree), or `null` when it is not a plain file there. */
async function blobAtTree(
  repo: GitRepo,
  projectTree: string,
  path: string,
): Promise<Uint8Array | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const folder = await folderAt(repo, projectTree, parts);
  if (folder === null) return null;
  const entry = (await repo.readTree(folder))?.find(
    (e) => e.name === name && e.type === 'blob' && e.mode !== '120000',
  );
  return entry ? repo.readBlob(entry.hash) : null;
}

interface Collected {
  readonly files: Map<string, Uint8Array>;
  bytes: number;
}

/** Walks a folder's files into `out`; `false` when the package limits are passed or a blob is missing. */
async function collectFiles(
  repo: GitRepo,
  tree: string,
  prefix: string,
  out: Collected,
): Promise<boolean> {
  for (const entry of (await repo.readTree(tree)) ?? []) {
    if (entry.type === 'tree') {
      if (!(await collectFiles(repo, entry.hash, `${prefix}${entry.name}/`, out)))
        return false;
    } else if (entry.type === 'blob' && entry.mode !== '120000') {
      const blob = await repo.readBlob(entry.hash);
      if (blob === null) return false;
      out.files.set(`${prefix}${entry.name}`, blob);
      out.bytes += blob.length;
      if (!packageWithinLimits(out.files.size, out.bytes)) return false;
    }
  }
  return true;
}

/** Theirs' files of one package folder, by path from the project folder; `null` when not all can be given. */
async function copyPackage(
  repo: GitRepo,
  projectTree: string,
  folder: string,
): Promise<Map<string, Uint8Array> | null> {
  const tree = await folderAt(repo, projectTree, folder.split('/'));
  if (tree === null) return null;
  const out: Collected = { files: new Map(), bytes: 0 };
  if (!(await collectFiles(repo, tree, `${folder}/`, out))) return null;
  return out.files.size === 0 ? null : out.files;
}

/** Theirs' pack files of the pack creations; `null` when one cannot be read or has no content. */
async function copyIconPacks(
  repo: GitRepo,
  projectTree: string,
  conflicts: readonly Change[],
): Promise<Map<string, Uint8Array> | null> {
  const iconPacks = new Map<string, Uint8Array>();
  for (const c of conflicts) {
    if (c.entity !== 'iconPack' || c.kind !== 'create') continue;
    const to = c.to as { file?: unknown; icons?: unknown } | null;
    const file = to?.file;
    if (typeof file !== 'string' || !isProposalIconPackFile(file) || to?.icons == null) {
      return null;
    }
    const blob = await blobAtTree(repo, projectTree, file);
    if (blob === null) return null;
    iconPacks.set(file, blob);
  }
  return iconPacks;
}

async function copyImages(
  repo: GitRepo,
  projectTree: string,
  conflicts: readonly Change[],
): Promise<{ conflicts: Change[]; images: Map<string, Uint8Array> } | null> {
  const images = new Map<string, Uint8Array>();
  const rewritten: Change[] = [];
  for (const c of conflicts) {
    const file = changeImageFile(c);
    if (file === null) {
      rewritten.push(c);
      continue;
    }
    const blob = await blobAtTree(repo, projectTree, file);
    if (blob === null) return null;
    const name = copiedImageName(file, c.entityId);
    images.set(name, blob);
    rewritten.push({ ...c, to: { ...(c.to as Record<string, JsonValue>), file: name } });
  }
  return { conflicts: rewritten, images };
}

/** Theirs' files the changes need and the changes with each image pointing to its copy; `null` when one is missing. */
async function copyTheirsFiles(
  repo: GitRepo,
  projectTree: string,
  conflicts: readonly Change[],
): Promise<{ conflicts: Change[]; files: MergeFiles } | null> {
  const copied = await copyImages(repo, projectTree, conflicts);
  if (copied === null) return null;
  const packages = new Map<string, Uint8Array>();
  for (const folder of packageFoldersOf(conflicts)) {
    const files = await copyPackage(repo, projectTree, folder);
    if (files === null) return null;
    for (const [file, data] of files) packages.set(file, data);
  }
  const iconPacks = await copyIconPacks(repo, projectTree, conflicts);
  if (iconPacks === null) return null;
  return {
    conflicts: copied.conflicts,
    files: { images: copied.images, packages, iconPacks },
  };
}

// ------------------------------------------------------------------------------ the project merge

const NO_FILES: MergeFiles = {
  images: new Map(),
  packages: new Map(),
  iconPacks: new Map(),
};

/** What the project merge covers: the files and package folders (from the project folder) its changes carry. */
interface Coverage {
  readonly files: ReadonlySet<string>;
  readonly folders: readonly string[];
}

const NO_COVERAGE: Coverage = { files: new Set(), folders: [] };

interface MergedProject {
  readonly project: Project;
  readonly result: MergeResult | null;
  readonly proposal: Proposal | null;
  readonly files: MergeFiles;
  readonly coverage: Coverage;
}

interface ProjectOutcome {
  readonly reasons: readonly TerminalReason[];
  readonly merged: MergedProject | null;
}

const NOTHING: ProjectOutcome = { reasons: [], merged: null };

/** What the tree merge says of the project's `mapping.json`. */
type MappingKind = 'none' | 'added' | 'taken' | 'both' | 'deleted';

function mappingKind(cx: Ctx, tree: TreeMergeResult): MappingKind {
  const taken = tree.taken.find((t) => t.path === cx.mappingPath);
  if (taken) {
    return taken.change === 'add'
      ? 'added'
      : taken.change === 'delete'
        ? 'deleted'
        : 'taken';
  }
  const conflict = tree.conflicts.find((c) => c.path === cx.mappingPath);
  return conflict?.kind === 'content' ? 'both' : 'none';
}

const SIDES_READ: Record<'added' | 'taken' | 'both', readonly Side[]> = {
  added: ['theirs'],
  taken: ['base', 'theirs'],
  both: ['base', 'ours', 'theirs'],
};

async function sourceOf(cx: Ctx, side: SideCommit): Promise<HistorySource> {
  return {
    id: shortHash(side.hash),
    tree: await resolveProjectTree(cx.repo, side.commit.tree, cx.env.projectPath),
    author: side.commit.author.name,
    at: new Date(side.commit.author.timestamp * 1000).toISOString(),
  };
}

/** Reads the sides the merge needs; or says which cannot be read (all of them). */
async function readSides(
  cx: Ctx,
  commits: SideCommits,
  kind: 'added' | 'taken' | 'both',
): Promise<{ sides: MergeSides } | { reasons: TerminalReason[] }> {
  const projects: Partial<Record<Side, Project>> = {};
  const reasons: TerminalReason[] = [];
  for (const side of SIDES_READ[kind]) {
    const read = await readHistoryProject(cx.repo, await sourceOf(cx, commits[side]));
    if (read.ok) projects[side] = read.project;
    else reasons.push({ kind: 'unreadable-project', side });
  }
  if (reasons.length > 0) return { reasons };
  const theirs = projects.theirs as Project;
  const base = projects.base ?? theirs;
  return { sides: withAgreedPacks({ base, ours: projects.ours ?? base, theirs }) };
}

interface Planned {
  readonly result: MergeResult;
  readonly files: MergeFiles;
}

/**
 * The merge of the three sides, as the driver plans it: `null` for different projects. When it keeps
 * an image or a library it merges again with `files: true` and copies theirs' files from its commit.
 */
async function planProjectMerge(
  cx: Ctx,
  sides: MergeSides,
  theirs: SideCommit,
): Promise<Planned | null> {
  const result = mergeProjects(sides.base, sides.ours, sides.theirs);
  if ('refused' in result) return null;
  const plain: Planned = { result, files: NO_FILES };
  if (!wantsFiles(result)) return plain;
  const again = mergeProjects(sides.base, sides.ours, sides.theirs, { files: true });
  if ('refused' in again) return plain;
  const tree = await resolveProjectTree(cx.repo, theirs.commit.tree, cx.env.projectPath);
  if (tree === null) return plain;
  const copied = await copyTheirsFiles(cx.repo, tree, again.conflicts);
  if (copied === null) return plain;
  return { result: { ...again, conflicts: copied.conflicts }, files: copied.files };
}

const FILE_OF_ENTITY: Record<
  string,
  (p: Project, id: string) => string | null | undefined
> = {
  image: (p, id) => p.containers.find((c) => c.id === id)?.file,
  specialization: (p, id) => p.specializations.find((s) => s.id === id)?.file,
  iconPack: (p, id) => p.iconPacks?.find((i) => i.id === id)?.file,
};

/** The file of an entity the changes name, on one side. */
function fileOfEntity(entity: string, id: string, p: Project): string | null {
  return FILE_OF_ENTITY[entity]?.(p, id) ?? null;
}

/** The files and package folders the project merge's changes and kept items stand for (decision 22). */
function coverageOf(result: MergeResult, sides: MergeSides): Coverage {
  const items = [
    ...result.conflicts.map((c) => ({ entity: c.entity as string, id: c.entityId })),
    ...result.kept.map((k) => ({ entity: k.entity as string, id: k.id })),
  ];
  const files = new Set<string>();
  const folders = new Set<string>();
  for (const { entity, id } of items) {
    for (const side of Object.values(sides)) {
      const file = fileOfEntity(entity, id, side);
      if (file === null) continue;
      const folder = entity === 'specialization' ? packageDirOf(file) : null;
      if (folder === null) files.add(file);
      else folders.add(folder);
    }
  }
  return { files, folders: [...folders] };
}

function isCovered(cx: Ctx, coverage: Coverage, path: string): boolean {
  if (!insideProject(cx, path)) return false;
  const rel = path.slice(cx.prefix.length);
  return coverage.files.has(rel) || coverage.folders.some((f) => rel.startsWith(`${f}/`));
}

function finishMerge(
  cx: Ctx,
  kind: 'added' | 'taken' | 'both',
  sides: MergeSides,
  planned: Planned | null,
): MergedProject {
  const { result, files } = planned ?? { result: null, files: NO_FILES };
  const project = kind === 'both' && result ? result.project : sides.theirs;
  const proposal =
    result && result.conflicts.length > 0
      ? buildMergeProposal(result, {
          id: mergeProposalId(cx.env.now(), cx.env.suffix()),
          createdAt: cx.env.now().toISOString(),
        })
      : null;
  return {
    project,
    result,
    proposal,
    files,
    coverage: result ? coverageOf(result, sides) : NO_COVERAGE,
  };
}

const conflictReason = (
  cx: Ctx,
  path: string,
  conflict: TreeConflictKind,
): TerminalReason => ({
  kind: 'conflict',
  path,
  inside: insideProject(cx, path),
  conflict,
});

/** Merges the project's `mapping.json` of the three sides (decisions 20 and 22). */
async function mergeProject(
  cx: Ctx,
  commits: SideCommits,
  tree: TreeMergeResult,
): Promise<ProjectOutcome> {
  const kind = mappingKind(cx, tree);
  if (kind === 'none') return NOTHING;
  if (kind === 'deleted') {
    return { reasons: [{ kind: 'project-removed' }], merged: null };
  }
  const read = await readSides(cx, commits, kind);
  if ('reasons' in read) return { reasons: read.reasons, merged: null };
  const planned =
    kind === 'added' ? null : await planProjectMerge(cx, read.sides, commits.theirs);
  if (kind !== 'added' && planned === null) {
    return { reasons: [{ kind: 'different-projects' }], merged: null };
  }
  return { reasons: [], merged: finishMerge(cx, kind, read.sides, planned) };
}

// ------------------------------------------------------------------------------------ refusals

/** The tree entry at `path` below `tree`, or `null`. */
async function entryAt(
  repo: GitRepo,
  tree: string,
  path: string,
): Promise<GitTreeEntry | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  const folder = await folderAt(repo, tree, parts);
  if (folder === null) return null;
  return (await repo.readTree(folder))?.find((e) => e.name === name) ?? null;
}

/** Does the index hold something at `path` that HEAD's tree does not (or the other way)? */
async function stagedDiffers(
  cx: Ctx,
  index: GitIndex,
  headTree: string,
  path: string,
): Promise<boolean> {
  const staged = findEntries(index, path).find((entry) => entry.stage === 0);
  const entry = await entryAt(cx.repo, headTree, path);
  if (!staged || !entry) return Boolean(staged) !== Boolean(entry);
  return staged.hash !== entry.hash || staged.mode.toString(8) !== entry.mode;
}

const isMissing = (error: unknown): boolean => {
  const name = (error as { name?: string } | null)?.name;
  return name === 'NotFoundError' || name === 'TypeMismatchError';
};

async function childFolder(
  dir: DirectoryHandleLike,
  name: string,
): Promise<DirectoryHandleLike | null> {
  try {
    return await dir.getDirectoryHandle(name);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

async function hasFile(dir: DirectoryHandleLike, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

/** Is something in the working tree where the merge would put a file: a file, a folder, or a file in the way? */
async function inTheWay(root: DirectoryHandleLike, path: string): Promise<boolean> {
  const parts = path.split('/');
  let dir = root;
  for (const [i, name] of parts.entries()) {
    const next = await childFolder(dir, name);
    if (next === null) return hasFile(dir, name);
    if (i === parts.length - 1) return true;
    dir = next;
  }
  return false;
}

/** The refusal for a mode or an attribute the writer cannot keep (decisions 6 and 8). */
async function unwritable(
  cx: Ctx,
  taken: readonly TakenPath[],
): Promise<MergeRefusal | null> {
  const entries = taken.flatMap((t) =>
    t.mode === null ? [] : [{ path: t.path, mode: t.mode }],
  );
  const byMode = checkWritePaths(entries, cx.state.config.fileMode);
  if (byMode) return { kind: 'repo', refusal: byMode };
  const cache = new Map();
  for (const { path } of entries) {
    const sources = await loadAttributeSources(cx.env.root, cx.repo.gitDir, path, cache);
    const byAttribute = checkAttributePaths([path], sources);
    if (byAttribute) return { kind: 'repo', refusal: byAttribute };
  }
  return null;
}

interface WritePaths {
  /** Paths that exist in ours and are written (modified, deleted, or the merged `mapping.json`). */
  readonly existing: readonly string[];
  /** Paths theirs adds. */
  readonly added: readonly string[];
}

function writePaths(
  cx: Ctx,
  taken: readonly TakenPath[],
  mappingMerged: boolean,
): WritePaths {
  const existing = taken.filter((t) => t.change !== 'add').map((t) => t.path);
  if (mappingMerged && !existing.includes(cx.mappingPath)) existing.push(cx.mappingPath);
  return { existing, added: taken.filter((t) => t.change === 'add').map((t) => t.path) };
}

/** The paths the merge writes that have a staged change or a modified or deleted working file. */
async function dirtyPaths(
  cx: Ctx,
  index: GitIndex,
  headTree: string,
  paths: WritePaths,
): Promise<{ dirty: string[] } | { refusal: GitWriteRefusal }> {
  const statuses = await compareWorktree(cx.env.root, index, paths.existing, {
    ...(await indexTime(cx)),
  });
  if (!statuses.ok) return { refusal: statuses.refusal };
  const dirty: string[] = [];
  for (const path of [...paths.existing, ...paths.added]) {
    const status = statuses.value.get(path);
    const worktree = status === 'modified' || status === 'deleted';
    if (worktree || (await stagedDiffers(cx, index, headTree, path))) dirty.push(path);
  }
  return { dirty };
}

async function indexTime(cx: Ctx): Promise<{ indexLastModified?: number }> {
  const modified = await readIndexModified(cx.repo.gitDir);
  return modified === null ? {} : { indexLastModified: modified };
}

/** The refusals of decision 24 on the paths the merge would write; `null` when there is none. */
async function writeRefusal(
  cx: Ctx,
  headTree: string,
  taken: readonly TakenPath[],
  mappingMerged: boolean,
): Promise<MergeRefusal | null> {
  const unfit = await unwritable(cx, taken);
  if (unfit) return unfit;
  const index = cx.state.index as GitIndex;
  const paths = writePaths(cx, taken, mappingMerged);
  const found = await dirtyPaths(cx, index, headTree, paths);
  if ('refusal' in found) return { kind: 'repo', refusal: found.refusal };
  if (found.dirty.length > 0) {
    return {
      kind: 'dirty',
      paths: found.dirty.sort(),
      project: found.dirty.some((p) => insideProject(cx, p)),
    };
  }
  const untracked: string[] = [];
  for (const path of paths.added) {
    if (await inTheWay(cx.env.root, path)) untracked.push(path);
  }
  return untracked.length > 0 ? { kind: 'untracked', paths: untracked.sort() } : null;
}

// ---------------------------------------------------------------------------------- the plan itself

const BASE_REASON = {
  none: 'no-base',
  multiple: 'criss-cross',
  shallow: 'shallow',
} as const;

async function readCommit(repo: GitRepo, hash: string): Promise<GitCommit> {
  const commit = await repo.readCommit(hash);
  if (commit === null) throw new GitFormatError(`Missing commit ${hash}`);
  return commit;
}

/** The tree conflicts the app does not resolve: all but the project's `mapping.json` and what the merge covers. */
function conflictReasons(
  cx: Ctx,
  tree: TreeMergeResult,
  coverage: Coverage,
): TerminalReason[] {
  return tree.conflicts
    .filter((c) => !(c.path === cx.mappingPath && c.kind === 'content'))
    .filter((c) => !isCovered(cx, coverage, c.path))
    .map((c) => conflictReason(cx, c.path, c.kind));
}

async function planWithBase(
  cx: Ctx,
  baseHash: string,
): Promise<{ plan: MergePlan; prepared: PreparedMerge | null }> {
  const theirsHash = cx.candidate.hash;
  const commits: SideCommits = {
    base: { hash: baseHash, commit: await readCommit(cx.repo, baseHash) },
    ours: { hash: cx.headHash, commit: await readCommit(cx.repo, cx.headHash) },
    theirs: { hash: theirsHash, commit: await readCommit(cx.repo, theirsHash) },
  };
  const tree = await mergeTrees(
    cx.repo,
    commits.base.commit.tree,
    commits.ours.commit.tree,
    commits.theirs.commit.tree,
  );
  const project = await mergeProject(cx, commits, tree);
  const coverage = project.merged?.coverage ?? NO_COVERAGE;
  const reasons = [...project.reasons, ...conflictReasons(cx, tree, coverage)];
  if (reasons.length > 0)
    return { plan: await terminalPlan(cx, reasons), prepared: null };
  const refusal = await writeRefusal(
    cx,
    commits.ours.commit.tree,
    tree.taken,
    project.merged !== null && !tree.taken.some((t) => t.path === cx.mappingPath),
  );
  if (refusal) return { plan: refusedPlan(cx.candidate, refusal), prepared: null };
  return readyPlan(cx, commits, tree, project.merged);
}

function readyPlan(
  cx: Ctx,
  commits: SideCommits,
  tree: TreeMergeResult,
  merged: MergedProject | null,
): { plan: MergePlan; prepared: PreparedMerge } {
  const result = merged?.result ?? null;
  const plan: MergeReadyPlan = {
    status: 'ready',
    candidate: cx.candidate,
    base: {
      hash: commits.base.hash,
      subject: commitSubject(commits.base.commit.message),
    },
    direct: result?.merged ?? 0,
    conflicts: result?.conflicts.length ?? 0,
    outside: tree.taken.filter((t) => !insideProject(cx, t.path)).length,
    kept: result?.kept.length ?? 0,
    fastForward: commits.base.hash === cx.headHash && commits.theirs.hash !== cx.headHash,
  };
  return { plan, prepared: preparedOf(cx, commits, tree, merged) };
}

function preparedOf(
  cx: Ctx,
  commits: SideCommits,
  tree: TreeMergeResult,
  merged: MergedProject | null,
): PreparedMerge {
  return {
    headHash: cx.headHash,
    theirsHash: commits.theirs.hash,
    baseHash: commits.base.hash,
    project: merged?.project ?? null,
    result: merged?.result ?? null,
    proposal: merged?.proposal ?? null,
    proposalFiles: merged?.files ?? NO_FILES,
    taken: tree.taken,
    mappingPath: cx.mappingPath,
  };
}

/**
 * What merging `candidate` into the current branch would do (decisions 19 to 24), and the data the
 * merge phase writes it with. Reads the repository and writes nothing.
 */
export async function computeMergePlan(
  env: MergeEnv,
  candidate: MergeCandidate,
): Promise<{ plan: MergePlan; prepared: PreparedMerge | null }> {
  const checked = await checkRepo(env, candidate);
  if ('plan' in checked) return { plan: checked.plan, prepared: null };
  const cx = contextOf(env, checked.state, checked.headHash, candidate);
  const base = await findMergeBase(cx.repo, cx.headHash, candidate.hash);
  if (base.kind !== 'base') {
    const reasons = [{ kind: BASE_REASON[base.kind] }] as const;
    return { plan: await terminalPlan(cx, reasons), prepared: null };
  }
  return planWithBase(cx, base.hash);
}

/** `computeMergePlan` for the dialog: the plan alone, an unexpected failure as the `error` plan. */
export async function planMergeSafely(
  env: MergeEnv,
  candidate: MergeCandidate,
): Promise<MergePlan> {
  try {
    return (await computeMergePlan(env, candidate)).plan;
  } catch (error) {
    reportError('history.mergePlan', error);
    return failedPlan(candidate);
  }
}

// ------------------------------------------------------------------------------------------ the row

/** The row of one branch of the list (decision 19); `null` when its tip commit cannot be read. */
export async function mergeRowInfoOf(
  env: MergeRowEnv,
  counter: (tip: string) => Promise<AheadCount>,
  candidate: MergeCandidate,
): Promise<MergeRowInfo | null> {
  try {
    const tip = await env.repo.readCommit(candidate.hash);
    if (tip === null) return null;
    const ahead = await counter(candidate.hash);
    const base = await findMergeBase(env.repo, env.headHash, candidate.hash);
    const unique = base.kind === 'base' ? base.hash : null;
    return {
      ahead: ahead.count,
      capped: ahead.capped,
      merged: unique === candidate.hash,
      touchesProject: await touchesProject(
        env.repo,
        unique ?? env.headHash,
        candidate.hash,
        env.projectPath,
      ),
      author: tip.author.name,
      at: new Date(tip.author.timestamp * 1000).toISOString(),
      subject: commitSubject(tip.message),
    };
  } catch (error) {
    reportError('history.mergeRow', error);
    return null;
  }
}

/** The row reader of one `HEAD`: one ahead counter for every row, rebuilt when `HEAD` moves. */
export function createMergeRowReader(
  env: MergeRowEnv,
): (candidate: MergeCandidate) => Promise<MergeRowInfo | null> {
  const counter = createAheadCounter(env.repo, env.headHash);
  return (candidate) => mergeRowInfoOf(env, counter, candidate);
}
