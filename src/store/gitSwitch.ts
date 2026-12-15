import { changeType, computeChanges, type ChangeType, type Project } from '../model';
import type { DirectoryHandleLike } from '../storage/folder';
import { branchNameError, listBranches, type Branch } from '../storage/git/branches';
import type { GitWriteRefusal } from '../storage/git/errors';
import { readIndexChecksum } from '../storage/git/gitFiles';
import type { Inflate } from '../storage/git/inflate';
import { uniqueCommits } from '../storage/git/mergeBase';
import {
  createBranch,
  readHeadFresh,
  type RefClock,
  type RefWriteOptions,
} from '../storage/git/refs';
import {
  inspectRepoForWrite,
  requireBorn,
  type RepoWriteState,
} from '../storage/git/repoState';
import { planSwitch, type SwitchPlan } from '../storage/git/switchPlan';
import { writeSwitch, type SwitchMode } from '../storage/git/switchWrite';
import { reportError } from '../utils/report';
import { branchNotice, type SwitchSummary } from './banners';
import type { CommitOutcome, CommitRequest } from './gitCommit';
import { reflogIdentity } from './gitIdentity';

// The switch in the app (stage #5063, BR3, decisions 2, 3, 5, 7 and 15 to 18): flush, plan, the
// person's choice, suspend the session, write, reopen the project (or close it when the target has
// none) and note what changed. The caller has already asked for the write permission (it needs the
// click's user activation). The session is the single writer of `mapping.json` except here: the switch
// writes it byte for byte from the target's blob, only while the session is suspended (decision 15).
// Discard merge shares the suspend guard (`runSuspended`) and the reopen failure (`closeAfterReopenFailure`).

/** Where `HEAD` goes: a local branch, or a remote-tracking one (the local branch is created tracking it). */
export type SwitchTargetRef =
  | { readonly kind: 'local'; readonly name: string }
  | { readonly kind: 'remote'; readonly remote: string; readonly name: string };

/** What the person decided in the dialogs; each gate that is not answered stops the flow with its own status. */
export interface SwitchChoice {
  /**
   * Uncommitted changes (decision 3): `commit` runs the Commit and replans (`commit` is its request),
   * `take-along` and `discard` write with them.
   */
  readonly changes?: 'commit' | 'take-along' | 'discard';
  readonly commit?: CommitRequest;
  /** The "`<project>` does not exist in `<branch>`" dialog was confirmed (decision 5). */
  readonly acceptMissingProject?: boolean;
  /** Leaving a detached `HEAD` with commits no branch reaches (decision 7): keep them in a branch, or drop them. */
  readonly detached?: { readonly keepAs: string } | 'drop';
}

export type ReopenResult =
  | { readonly status: 'opened'; readonly project: Project }
  /** The target's project could not be opened: the app closed it and the open's usual error is shown. */
  | { readonly status: 'failed' };

export interface SwitchEnv {
  /** The folder that holds `.git`. */
  readonly root: DirectoryHandleLike;
  /** The project folder inside the repository. */
  readonly projectPath: readonly string[];
  readonly inflate: Inflate | undefined;
  /** Saves the open project so the plan reads the disk; `false` when it could not. */
  readonly flush: () => Promise<boolean>;
  /** The session's `suspend()` / `resume()` (decision 16). */
  readonly suspend: () => Promise<
    { readonly ok: true } | { readonly ok: false; readonly error: 'busy' }
  >;
  readonly resume: () => void;
  /** The open project (the committed one), for the summary of what the switch changed. */
  readonly project: () => Project | null;
  /** Opens the project again from the same folder (decision 17). */
  readonly reopen: () => Promise<ReopenResult>;
  /** Closes the project as Close project does. */
  readonly close: () => Promise<void>;
  /** The Commit of "Commit first…" (asks nothing: the permission was asked at the click). */
  readonly commit: (request: CommitRequest) => Promise<CommitOutcome>;
  /** The progress line while the write runs; `null` when it ended (decision 18). */
  readonly progress: (
    progress: { readonly done: number; readonly total: number } | null,
  ) => void;
  readonly now?: () => RefClock;
}

/** The commits only the detached `HEAD` reaches, newest first (the dialog reads each subject from the repository). */
export interface DetachedCommits {
  readonly hashes: readonly string[];
  /** The list stopped at the cap, or the history was cut: there may be more. */
  readonly more: boolean;
}

export type SwitchOutcome =
  | {
      readonly status: 'switched';
      readonly branch: string;
      readonly previous: string | null;
      readonly summary: SwitchSummary | null;
    }
  /** The target's project is missing or could not be opened: the project closed. */
  | { readonly status: 'closed'; readonly reason: 'open-failed' }
  /** Already on that branch. */
  | { readonly status: 'current' }
  /** Planning only (`planSwitchOutcome`): nothing to ask, the switch can run. */
  | { readonly status: 'ready'; readonly plan: SwitchPlan }
  /** Uncommitted changes: choose (the plan says which choices are open). */
  | { readonly status: 'changes'; readonly plan: SwitchPlan }
  | {
      readonly status: 'detached';
      readonly commits: DetachedCommits;
      readonly plan: SwitchPlan;
    }
  | { readonly status: 'project-missing'; readonly plan: SwitchPlan }
  | { readonly status: 'commit-failed'; readonly outcome: CommitOutcome }
  | { readonly status: 'invalid'; readonly name: string }
  | { readonly status: 'refused'; readonly refusal: GitWriteRefusal }
  /** The session could not be suspended (a gesture, a save in error, the conflict dialog). */
  | { readonly status: 'busy' }
  | { readonly status: 'permission' }
  | { readonly status: 'error' };

const ERROR: SwitchOutcome = { status: 'error' };

const DETACHED_CAP = 100;
const HEADS = 'refs/heads/';

const refusal = (
  reason: 'in-the-way' | 'merge-in-progress',
  path?: string,
): SwitchOutcome => ({
  status: 'refused',
  refusal: { kind: 'unsupported-write', reason, ...(path === undefined ? {} : { path }) },
});

/** The branch and commit a target resolves to; `null` when it is gone, and `invalid` when a clash blocks it. */
async function resolveTarget(
  repo: Parameters<typeof listBranches>[0],
  target: SwitchTargetRef,
): Promise<{ branch: Branch; local: readonly Branch[] } | { invalid: string } | null> {
  const list = await listBranches(repo);
  if (target.kind === 'local') {
    const branch = list.local.find((b) => b.name === target.name);
    return branch ? { branch, local: list.local } : null;
  }
  const remote = list.remotes.find((r) => r.remote === target.remote);
  const branch = remote?.branches.find((b) => b.name === target.name);
  if (!branch) return null;
  const clash = branchNameError(
    target.name,
    list.local.map((b) => b.name),
  );
  return clash ? { invalid: target.name } : { branch, local: list.local };
}

const branchOf = (ref: string | null): string | null =>
  ref !== null && ref.startsWith(HEADS) ? ref.slice(HEADS.length) : null;

/** What the switch changed in the project, by kind; `null` when either side is unknown. */
function summaryOf(before: Project | null, after: Project): SwitchSummary | null {
  if (before === null) return null;
  const counts: Record<ChangeType, number> = {
    created: 0,
    removed: 0,
    moved: 0,
    changed: 0,
    replaced: 0,
  };
  for (const change of computeChanges(before, after)) counts[changeType(change)]++;
  return counts;
}

interface Evaluated {
  readonly plan: SwitchPlan;
  readonly head: { ref: string | null; hash: string | null };
  readonly checksum: string | null;
  readonly branch: Branch;
  readonly git: DirectoryHandleLike;
  readonly repo: Parameters<typeof listBranches>[0];
  readonly options: RefWriteOptions;
  readonly local: readonly Branch[];
}

/** The repository as a write needs it, or why the switch cannot start. */
async function inspectForSwitch(
  env: SwitchEnv,
): Promise<{ readonly stop: SwitchOutcome } | { readonly state: RepoWriteState }> {
  const inspected = await inspectRepoForWrite(
    env.root,
    env.inflate === undefined ? {} : { inflate: env.inflate },
  );
  if (inspected.status === 'none') return { stop: ERROR };
  if (inspected.status === 'refused') {
    return { stop: { status: 'refused', refusal: inspected.refusal } };
  }
  const { state } = inspected;
  const unborn = requireBorn(state);
  if (unborn !== null) return { stop: { status: 'refused', refusal: unborn } };
  if (state.merge !== null) return { stop: refusal('merge-in-progress') };
  return { state };
}

/** Plans the switch against the disk as it is now; a status stops the flow, a plan goes on. */
async function evaluate(
  env: SwitchEnv,
  target: SwitchTargetRef,
): Promise<{ readonly stop: SwitchOutcome } | { readonly go: Evaluated }> {
  const inspected = await inspectForSwitch(env);
  if ('stop' in inspected) return inspected;
  const { state } = inspected;
  const resolved = await resolveTarget(state.repo, target);
  if (resolved === null) return { stop: ERROR };
  if ('invalid' in resolved)
    return { stop: { status: 'invalid', name: resolved.invalid } };
  if (target.kind === 'local' && branchOf(state.head.ref) === target.name) {
    return { stop: { status: 'current' } };
  }
  const git = state.repo.gitDir;
  // Read before the plan: whatever moves after it makes the write refuse `ref-moved` / `index-changed`.
  const head = await readHeadFresh(git);
  const checksum = await readIndexChecksum(git);
  const planned = await planSwitch({
    root: env.root,
    target: {
      branch: resolved.branch.name,
      commit: resolved.branch.hash,
      ...(target.kind === 'remote' ? { remote: target.remote } : {}),
    },
    project: env.projectPath,
    ...(env.inflate === undefined ? {} : { inflate: env.inflate }),
  });
  if (!planned.ok) return { stop: { status: 'refused', refusal: planned.refusal } };
  return {
    go: {
      plan: planned.plan,
      head,
      checksum,
      branch: resolved.branch,
      git,
      repo: state.repo,
      options: {
        identity: reflogIdentity(state.config),
        logAllRefUpdates: state.config.logAllRefUpdates,
        ...(env.now === undefined ? {} : { now: env.now }),
      },
      local: resolved.local,
    },
  };
}

/** The commits only a detached `HEAD` reaches, or `null` when every branch reaches it. */
async function strandedCommits(e: Evaluated): Promise<DetachedCommits | null> {
  if (e.head.ref !== null || e.head.hash === null) return null;
  const list = await listBranches(e.repo);
  const others = [
    ...list.local.map((b) => b.hash),
    ...list.remotes.flatMap((r) => r.branches.map((b) => b.hash)),
  ];
  const found = await uniqueCommits(e.repo, others, e.head.hash, DETACHED_CAP);
  if (found.commits.length === 0 && !found.cut) return null;
  return { hashes: found.commits, more: found.capped || found.cut };
}

type Gate = { readonly stop: SwitchOutcome } | { readonly mode: SwitchMode };

/** Uncommitted changes against the choice (decision 3): the write mode, or the `changes` question again. */
function changesGate(plan: SwitchPlan, choice: SwitchChoice): Gate {
  if (plan.uncommitted.length === 0) return { mode: 'clean' };
  const wanted =
    choice.changes === 'take-along' || choice.changes === 'discard'
      ? choice.changes
      : null;
  const open = wanted === 'take-along' ? plan.choices.takeAlong : plan.choices.discard;
  return wanted !== null && open
    ? { mode: wanted }
    : { stop: { status: 'changes', plan } };
}

/** The choice against the plan: each question the person has not answered stops with its status. */
async function gate(e: Evaluated, choice: SwitchChoice): Promise<Gate> {
  const { plan } = e;
  if (plan.inTheWay.length > 0) return { stop: refusal('in-the-way', plan.inTheWay[0]) };
  const changes = changesGate(plan, choice);
  if ('stop' in changes) return changes;
  const stranded = choice.detached === undefined ? await strandedCommits(e) : null;
  if (stranded !== null) return { stop: { status: 'detached', commits: stranded, plan } };
  if (!plan.projectInTarget && choice.acceptMissingProject !== true) {
    return { stop: { status: 'project-missing', plan } };
  }
  return changes;
}

/**
 * Evaluates the target and, for "Commit first…" (decision 3) with changes still to commit, runs the Commit
 * and plans again. The target is checked first (a current or missing one commits nothing) and a plan with
 * nothing uncommitted skips the Commit, so a retry after a later question does not commit twice.
 */
async function evaluateAfterCommit(
  env: SwitchEnv,
  target: SwitchTargetRef,
  choice: SwitchChoice,
): Promise<
  | { readonly stop: SwitchOutcome }
  | { readonly go: Evaluated; readonly committed: boolean }
> {
  const first = await evaluate(env, target);
  if ('stop' in first) return first;
  if (choice.changes !== 'commit' || choice.commit === undefined)
    return { go: first.go, committed: false };
  if (first.go.plan.uncommitted.length === 0) return { go: first.go, committed: false };
  const outcome = await env.commit(choice.commit);
  if (outcome.status !== 'committed')
    return { stop: { status: 'commit-failed', outcome } };
  const again = await evaluate(env, target);
  return 'stop' in again ? again : { go: again.go, committed: true };
}

/**
 * The plan the write checks, read again under the suspended session after a Commit: `suspend()` settles
 * the writes the session still had queued, so what lands after the commit is in the plan the write
 * compares with, never a `ref-moved` / `index-changed` of our own doing. A real external move still refuses.
 */
async function replanSuspended(
  env: SwitchEnv,
  target: SwitchTargetRef,
  choice: SwitchChoice,
): Promise<
  { readonly stop: SwitchOutcome } | { readonly go: Evaluated; readonly mode: SwitchMode }
> {
  const again = await evaluate(env, target);
  if ('stop' in again) return again;
  const gated = await gate(again.go, choice);
  return 'stop' in gated ? gated : { go: again.go, mode: gated.mode };
}

/**
 * "Create branch and switch" (decision 7): the branch that keeps a detached `HEAD`'s commits. Only a
 * detached `HEAD` has commits to keep; a name that already holds `HEAD`'s commit (a retry) is the same branch.
 */
async function keepDetached(
  e: Evaluated,
  choice: SwitchChoice,
): Promise<SwitchOutcome | null> {
  const keep = typeof choice.detached === 'object' ? choice.detached.keepAs : null;
  if (keep === null || e.head.ref !== null || e.head.hash === null) return null;
  if (e.local.some((b) => b.name === keep && b.hash === e.head.hash)) return null;
  const clash = branchNameError(
    keep,
    e.local.map((b) => b.name),
  );
  if (clash !== null) return { status: 'invalid', name: keep };
  const made = await createBranch(e.git, {
    name: keep,
    hash: e.head.hash,
    start: 'HEAD',
    switchFrom: null,
    options: e.options,
  });
  return made.ok ? null : { status: 'refused', refusal: made.refusal };
}

/** The write itself, under a suspended session; the session comes back unless the write happened. */
async function write(
  env: SwitchEnv,
  e: Evaluated,
  target: SwitchTargetRef,
  mode: SwitchMode,
  choice: SwitchChoice,
): Promise<SwitchOutcome | null> {
  const kept = await keepDetached(e, choice);
  if (kept !== null) return kept;
  env.progress({ done: 0, total: e.plan.paths.length });
  const written = await writeSwitch({
    root: env.root,
    plan: e.plan,
    mode,
    target: {
      branch: e.branch.name,
      commit: e.branch.hash,
    },
    head: e.head,
    indexChecksum: e.checksum,
    options: e.options,
    ...(env.inflate === undefined ? {} : { inflate: env.inflate }),
    onProgress: (done, total) => env.progress({ done, total }),
  });
  return written.ok ? null : { status: 'refused', refusal: written.refusal };
}

/** After the write: the project reopens (or closes, with no project in the target) and the notice is set. */
async function finish(
  env: SwitchEnv,
  e: Evaluated,
  before: Project | null,
): Promise<SwitchOutcome> {
  const previous = branchOf(e.head.ref);
  const branch = e.branch.name;
  if (!e.plan.projectInTarget) {
    await env.close();
    branchNotice.value = {
      kind: 'project-missing',
      branch,
      project: before?.project.name ?? '',
    };
    return { status: 'switched', branch, previous, summary: null };
  }
  const reopened = await env.reopen();
  if (reopened.status === 'failed') return { status: 'closed', reason: 'open-failed' };
  const summary = summaryOf(before, reopened.project);
  branchNotice.value =
    summary === null ? null : { kind: 'switched', branch, previous, summary };
  return { status: 'switched', branch, previous, summary };
}

/** What switching needs from the person, or `ready`: the flow up to the choice, writing nothing. */
export async function planSwitchOutcome(
  env: SwitchEnv,
  target: SwitchTargetRef,
): Promise<SwitchOutcome> {
  if (!(await env.flush())) return ERROR;
  const first = await evaluate(env, target);
  if ('stop' in first) return first.stop;
  const gated = await gate(first.go, {});
  return 'stop' in gated ? gated.stop : { status: 'ready', plan: first.go.plan };
}

/**
 * Switches to `target` as the person chose (decisions 2 to 7, 14 and 15 to 18). A status other than
 * `switched`, `closed` or an error writes nothing and leaves the session as it was.
 */
export async function runSwitch(
  env: SwitchEnv,
  target: SwitchTargetRef,
  choice: SwitchChoice,
): Promise<SwitchOutcome> {
  if (!(await env.flush())) return ERROR;
  const first = await evaluateAfterCommit(env, target, choice);
  if ('stop' in first) return first.stop;
  const gated = await gate(first.go, choice);
  if ('stop' in gated) return gated.stop;
  const before = env.project();
  let used = first.go;
  const guarded = await writeSuspended(env, async () => {
    let mode = gated.mode;
    if (first.committed) {
      const settled = await replanSuspended(env, target, choice);
      if ('stop' in settled) return settled.stop;
      used = settled.go;
      mode = settled.mode;
    }
    return writeCaught(env, used, target, mode, choice);
  });
  if (guarded.busy) return { status: 'busy' };
  return guarded.value ?? finishSafely(env, used, before);
}

/** After a write the old session is not coming back: whatever the reopen throws, the project closes. */
async function finishSafely(
  env: SwitchEnv,
  e: Evaluated,
  before: Project | null,
): Promise<SwitchOutcome> {
  try {
    return await finish(env, e, before);
  } catch (error) {
    await closeAfterReopenFailure(env, error);
    return { status: 'closed', reason: 'open-failed' };
  }
}

/** A reopen that threw: the old session is gone, so the project closes (the open's usual error is shown). */
export async function closeAfterReopenFailure(
  env: Pick<SwitchEnv, 'close'>,
  error: unknown,
): Promise<void> {
  reportError('history.switchReopen', error);
  await env
    .close()
    .catch((closing: unknown) => reportError('history.switchClose', closing));
}

/**
 * A write that goes under a suspended session, for the switch and for Discard merge (decisions 15 and
 * 19): `suspend()` first (`busy` with a gesture in progress, a save in error or the conflict dialog open,
 * and then nothing is written), then `run`; a result that `wrote` is not coming back and leaves the
 * session suspended (the caller reopens the project), any other result and a throw give the session back.
 */
export async function runSuspended<T>(
  env: Pick<SwitchEnv, 'suspend' | 'resume'>,
  run: () => Promise<T>,
  wrote: (value: T) => boolean,
): Promise<{ readonly busy: true } | { readonly busy: false; readonly value: T }> {
  const suspended = await env.suspend();
  if (!suspended.ok) return { busy: true };
  try {
    const value = await run();
    if (!wrote(value)) env.resume();
    return { busy: false, value };
  } catch (error) {
    env.resume();
    throw error;
  }
}

/** The switch's write under `runSuspended`: `null` is a write that happened, anything else gave the session back. */
const writeSuspended = (env: SwitchEnv, run: () => Promise<SwitchOutcome | null>) =>
  runSuspended(env, run, (refused) => refused === null);

/** The write of the switch, with a failure answered as `error` and the progress line cleared. */
async function writeCaught(
  env: SwitchEnv,
  e: Evaluated,
  target: SwitchTargetRef,
  mode: SwitchMode,
  choice: SwitchChoice,
): Promise<SwitchOutcome | null> {
  try {
    return await write(env, e, target, mode, choice);
  } catch (error) {
    reportError('history.switch', error);
    return ERROR;
  } finally {
    env.progress(null);
  }
}
