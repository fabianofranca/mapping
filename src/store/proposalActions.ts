import {
  addNote as addProposalNote,
  applyAccepted,
  buildRestoreProposal,
  concludeProposal as concludeProposalOf,
  decide,
  type Change,
  type JsonValue,
  decideEdited as decideEditedModel,
  mergeEditProblem,
  editNote as editProposalNote,
  isTextPackageFile,
  packageWithinLimits,
  setIconPacks,
  proposalIndex,
  quickReviewOf,
  removeNote as removeProposalNote,
  reviewKey,
  reviewTree,
  serializeSpec,
  type CatalogOptions,
  type ComponentCatalog,
  type PeopleLookup,
  type Project,
  type ProjectIconPack,
  type Proposal,
  type ProposalIconPackFile,
  type ProposalPackage,
  type ProposalDecisions,
  type ProposalIssue,
  type ProposalPerson,
  type ProposalStatus,
  type RestoreCommit,
  type ReviewTarget,
  droppedEntryOf,
  fileNameKey,
  unseenRevisedIds,
  withDroppedNote,
  withMergeEditFormat,
  withReviewerFormat,
} from '../model';
import { parseIconsFile, type IconSet } from '../model/components/icons';
import type { FlushResult } from '../storage/autosave';
import type { FolderOp } from '../storage/folderCalls';
import { FOLDER_CONCURRENCY } from '../storage/folderConcurrency';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { imageMimeType, type ProjectStorage } from '../storage/types';
import { mapLimit } from '../utils/mapLimit';
import { reportError } from '../utils/report';
import type { ReadonlySignal } from '@preact/signals';
import type { HistoryLink, LinkResult, ProjectStore } from './history';
import type { Identity } from './identity';
import { packageImageBytes, validatePackage } from './packageValidation';
import type { SpecPackageFiles } from './project';
import type { ProposalErrorCode, ProposalStore, RemoveProposalError } from './proposals';
import {
  freeRestoreId,
  readCommitImages,
  readRestoreCopies,
  restoreTexts,
} from './restoreFiles';

// Review actions on proposals (stage 4): decide, annotate and apply the accepted ones.
// They are the only ones that change a proposal; writing is done by `ProposalStore.mutate`. Each
// action is a pure function of the proposal (from `src/model/`), so, if the file changed
// outside, it is redone over the new version from disk.

export type DecisionError =
  /** The agent revised this change while the person was looking at the old version (decision 8). */
  | 'revised'
  | 'not-open'
  | 'unknown-target'
  | 'invalid-value'
  | 'no-project'
  /** A read-only session (a past version in the History view, stage #3219) decides nothing. */
  | 'read-only'
  | ProposalErrorCode;

/** What a decision changed, to explain ("4 changes rejected along with it") and for the batches' "Undo". */
export interface DecisionOutcome {
  readonly proposal: Proposal;
  /** Decisions before and after (the "Undo" rewrites `previous` in a single write). */
  readonly previous: ProposalDecisions;
  readonly decisions: ProposalDecisions;
  /** Requested changes whose state changed. */
  readonly changed: readonly string[];
  /** Changes outside the request that changed through dependencies. */
  readonly cascaded: readonly string[];
}

export type DecisionResult =
  | ({ readonly ok: true } & DecisionOutcome)
  | { readonly ok: false; readonly error: DecisionError };

export type NoteError =
  'unknown-target' | 'empty-note' | 'unknown-note' | 'read-only' | ProposalErrorCode;

export type NoteResult =
  | { readonly ok: true; readonly proposal: Proposal; readonly noteId: string | null }
  | { readonly ok: false; readonly error: NoteError };

export type RestoreError = 'not-open' | 'stale' | 'read-only' | ProposalErrorCode;

/**
 * "Conclude review": `not-open` (the proposal is already closed) and `incomplete` (something
 * new to decide or to apply: the review is not complete, for instance after an agent revision).
 */
export type ConcludeError = 'not-open' | 'incomplete' | 'read-only' | ProposalErrorCode;

export type ConcludeActionResult =
  | {
      readonly ok: true;
      readonly proposal: Proposal;
      /** The final status written: `applied` (something was applied earlier) or `rejected`. */
      readonly status: 'applied' | 'rejected';
    }
  | { readonly ok: false; readonly error: ConcludeError };

export type ApplyError =
  | 'no-project'
  | 'read-only'
  /** The accepted set would leave the project invalid (`issues`) or does not fit in it. */
  | 'blocked'
  /** The project changed during the application (reloaded from outside). */
  | 'stale'
  /** The new image is not in `proposals/<id>/…` (`path`). */
  | 'image-missing'
  /** The destination file already belongs to another image of the project (`path`). */
  | 'image-exists'
  /** No file of the library package in `proposals/<id>/specs/<folder>/` (`path`). */
  | 'package-missing'
  /** The proposal's package fails the library validation (or exceeds the limits) (`path`). */
  | 'package-invalid'
  /**
   * `mapping.json` was not written (external change, quota, permission): the changes were
   * undone and the proposal stays as it was (an external change opens the conflict dialog).
   */
  | 'save-failed'
  | 'failed'
  | ProposalErrorCode;

export type ApplyResult =
  | {
      readonly ok: true;
      readonly proposal: Proposal;
      /** Changes made effective now. */
      readonly applied: number;
      /** Images moved to `images/`. */
      readonly files: number;
    }
  | {
      readonly ok: false;
      readonly error: ApplyError;
      readonly issues?: readonly ProposalIssue[];
      readonly path?: string;
    };

/** What "Accept" on the canvas refuses with: the errors of "Apply accepted" and its own two. */
export type QuickAcceptError =
  | ApplyError
  /** The proposal is not open (decided, applied or closed meanwhile). */
  | 'not-open'
  /** The agent revised a change that the person has not seen yet (decision 6). */
  | 'revised';

export type QuickAcceptResult =
  | Extract<ApplyResult, { readonly ok: true }>
  | {
      readonly ok: false;
      readonly error: QuickAcceptError;
      readonly issues?: readonly ProposalIssue[];
      readonly path?: string;
    };

export type RemoveError =
  /** Read-only project: nothing in the storage changes. */
  | 'read-only'
  /** A proposal is under review: deleting belongs to the list, outside the review. */
  | 'reviewing'
  | RemoveProposalError;

export type RemoveResult =
  | { readonly ok: true; readonly proposal: Proposal }
  | { readonly ok: false; readonly error: RemoveError };

/** Why `restoreVersion` created nothing. */
export type RestoreVersionError =
  /** A read-only project (or a past version in the History view) restores nothing. */
  | 'read-only'
  /** A proposal is under review: a restore waits for it to end. */
  | 'reviewing'
  /** The pending `mapping.json` could not be saved first: the base would not be what the person sees. */
  | 'save-failed'
  /** The commit equals the open project. */
  | 'nothing-to-restore'
  /** The proposal or one of its files could not be written (nothing is left in `proposals/`). */
  | 'write-failed'
  /** Another proposal took the id meanwhile. */
  | 'exists';

/** What `restoreVersion` takes: the project at the commit, its files, and who asks. */
export interface RestoreVersionRequest {
  /** The project at the commit (`readHistoryProject`, with every schema migration). */
  readonly project: Project;
  /** The commit's project folder: its images and library packages. */
  readonly files: SnapshotFiles;
  readonly commit: RestoreCommit;
  /** The identity name of this device, or `null`. */
  readonly author: string | null;
}

export type RestoreVersionResult =
  | { readonly ok: true; readonly proposalId: string }
  | { readonly ok: false; readonly error: RestoreVersionError };

/** All the reasons the review actions refuse (for the message to the user). */
export type ProposalActionError =
  DecisionError | NoteError | RestoreError | ApplyError | RemoveError | ConcludeError;

export interface ProposalActions {
  /** Decides a level (accepts, rejects or clears) resolving the dependencies. */
  decide(
    proposalId: string,
    target: ReviewTarget,
    state: 'accepted' | 'rejected' | null,
  ): Promise<DecisionResult>;
  /**
   * The merge review's "Editar" (stage #5229, D12): accepts the change with the person's own `value`, applied in
   * place of its `to`; raises the file to formatVersion 21. Only an editable field of a merge proposal
   * (`unknown-target` otherwise).
   * A value the field does not take (`mergeEditProblem`) answers `invalid-value` and writes nothing.
   */
  decideEdited(
    proposalId: string,
    changeId: string,
    value: JsonValue,
  ): Promise<DecisionResult>;
  /**
   * Decides several targets in a single write (the batches: "Accept 12 visible" with filters).
   * At least one existing target.
   */
  decideMany(
    proposalId: string,
    targets: readonly ReviewTarget[],
    state: 'accepted' | 'rejected' | null,
  ): Promise<DecisionResult>;
  /**
   * Rewrites `previous` as the decisions, in a single write (the batch's "Undo"). Only valid
   * while the decisions are still `expected` (nobody decided anything afterwards).
   */
  restoreDecisions(
    proposalId: string,
    previous: ProposalDecisions,
    expected: ProposalDecisions,
  ): Promise<
    | { readonly ok: true; readonly proposal: Proposal }
    | { readonly ok: false; readonly error: RestoreError }
  >;
  addNote(proposalId: string, target: ReviewTarget, text: string): Promise<NoteResult>;
  /** Empty text removes the note. */
  editNote(proposalId: string, noteId: string, text: string): Promise<NoteResult>;
  removeNote(proposalId: string, noteId: string): Promise<NoteResult>;
  /**
   * "Apply accepted": makes the accepted, not yet applied changes effective in a single undo
   * entry of the project, moves the images from `proposals/<id>/` to `images/`, copies the
   * library packages from `proposals/<id>/specs/` to `specs/` (through the session; the files
   * stay in the proposal) and writes `applied` (and `status`, if everything was decided) to the
   * proposal. Undoing and redoing that entry also undo and redo the `applied` and the position of
   * the images.
   */
  applyAccepted(proposalId: string): Promise<ApplyResult>;
  /**
   * "Accept" of the quick review on the canvas (stage #1932, decision 6): decides the whole
   * proposal accepted and applies it, all in the same `proposals.mutate`: one `proposal.json` write
   * (decisions and `applied`) and one undo entry of the project. It refuses with `revised`, like
   * `decideMany`, when an agent revision is newer than the version the person sees. Undoing the
   * entry also clears the decisions it wrote (while they are still those), so the proposal is open
   * and undecided again; redoing it writes them again.
   */
  quickAccept(proposalId: string): Promise<QuickAcceptResult>;
  /**
   * "Conclude review" (stage #2085): closes an open proposal whose review is complete, as
   * `applied` (something was applied earlier) or `rejected`. It rereads the file and refuses with
   * `incomplete` if an agent revision left something new to decide. It does not touch
   * `mapping.json` and creates no undo entry.
   */
  concludeProposal(proposalId: string): Promise<ConcludeActionResult>;
  /**
   * Deletes a closed proposal (withdrawn, superseded, applied or rejected) from storage, with the
   * images that were waiting for acceptance. No undo. Its "Apply accepted" entry in the
   * history loses the link (`detachLinks`): the project's undo and redo remain
   * valid, without touching any proposal. The images the application copied to
   * `images/` belong to the project and follow the session's normal cleanup.
   */
  removeProposal(proposalId: string): Promise<RemoveResult>;
  /**
   * Discards an OPEN proposal by the person's action (the merge notice's Discard, stage #5290, decision
   * 17): the same removal, with `open: true`. Refuses on a read-only project and while a review is open.
   * The folder goes whether or not git has it committed; git shows the removal.
   */
  discardOpenProposal(proposalId: string): Promise<RemoveResult>;
  /**
   * "Restore this version" (stage #3229, decisions 4 to 7): turns a commit into an ordinary
   * proposal `restore-<7-hex>` whose changes take the open project back to it, with the commit's
   * images and library packages that the project lacks waiting in `proposals/<id>/`. It saves what
   * is pending first, takes the committed project as the base and writes nothing else: the project
   * changes only when the person applies what they accept. A library older at the commit is
   * migrated to the current version, never rolled back.
   */
  restoreVersion(request: RestoreVersionRequest): Promise<RestoreVersionResult>;
}

export interface ProposalActionsDeps {
  readonly store: ProjectStore;
  readonly proposals: ProposalStore;
  readonly storage: ProjectStorage;
  readonly now: () => string;
  readonly newId: () => string;
  /**
   * Who signs the review (`session.who.effective`), read at the time of each write: with a person every decision,
   * apply and note records them as `by` and raises the file to formatVersion 19; with `null` the write is as before
   * (stage #4168, decisions 9 and 10). Never blocks or asks.
   */
  readonly identity?: ReadonlySignal<Identity | null>;
  /** The components of the project's specializations: the apply keeps a component's size in units (stage #2335). */
  readonly catalog: () => ComponentCatalog;
  /** The people's names the settles measure a component with (`session.peopleLookup`, read at the time of use); none = the emails. */
  readonly people?: () => PeopleLookup | undefined;
  /** Writes the image to the project and registers it as written by the session (`stored`). */
  readonly putProjectImage: (path: string, data: Blob) => Promise<void>;
  /**
   * Everything that occupies a name in `images/` now: the files in the folder (cited or not) and
   * what the session keeps (undo history, trash, writes in progress). Compared by
   * `fileNameKey`, case-insensitively.
   */
  readonly takenImageFiles: () => Promise<ReadonlySet<string>>;
  /** Undoes `putProjectImage` (the application failed midway). */
  readonly dropProjectImage: (path: string) => Promise<void>;
  /**
   * Hands the session the specialization package (already validated) that the application will put
   * in the project: writing `specs/<folder>/` and undo/redo come from its cache.
   */
  readonly stagePackage: (
    spec: { readonly id: string; readonly version: number },
    files: SpecPackageFiles,
  ) => void;
  /** Saves now what the project has pending (the `mapping.json` before the proposal) and says whether it saved. */
  readonly flush: () => Promise<FlushResult>;
  /**
   * Measures on the folder's call counter (`decide`: writing a decision or note; `apply`:
   * applying the accepted ones, up to the `mapping.json` written). Without it, it only runs.
   */
  readonly measure?: <T>(op: FolderOp, fn: () => Promise<T>) => Promise<T>;
}

/** Is any of the changes about to change state one the agent revised without the person seeing? */
function touchesUnseen(
  unseen: ReadonlySet<string>,
  changed: readonly string[],
  cascaded: readonly string[],
): boolean {
  return [...changed, ...cascaded].some((changeId) => unseen.has(changeId));
}

function sameDecisions(a: ProposalDecisions, b: ProposalDecisions): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((id) => {
    const other = b[id];
    return other !== undefined && other.state === a[id]?.state && other.at === a[id]?.at;
  });
}

/** Image copied to `images/`: where it was, where it is and the content (to undo). */
interface MovedImage {
  readonly from: string;
  readonly to: string;
  readonly blob: Blob;
}

/** The file of a created icon pack, read from the proposal folder: where it waited, what it held, and its icons. */
interface PackSource {
  readonly packId: string;
  readonly from: string;
  readonly blob: Blob;
  /** The `mapping-icons` set the file holds; `null` if it is not a valid one. */
  readonly icons: IconSet | null;
}

/**
 * Reads, in memory, the files of the icon packs a proposal creates (`proposals/<id>/icons/<pack>.json`). A missing
 * file is no error (the creation's own `icons` carry the content); an invalid one holds no icons.
 */
async function readPackSources(
  storage: ProjectStorage,
  packs: readonly ProposalIconPackFile[],
): Promise<PackSource[]> {
  const read = await mapLimit(packs, FOLDER_CONCURRENCY, async (pack) => {
    const blob = await storage.readImage(pack.from);
    if (!blob) return null;
    return {
      packId: pack.id,
      from: pack.from,
      blob,
      icons: parseIconSet(await blob.text()),
    };
  });
  // A file that holds no valid icons is left where it is: it gives the pack nothing, so it must not be removed
  // at the end of the apply (it would be the only copy).
  return read.filter((source): source is PackSource => source?.icons != null);
}

function parseIconSet(text: string): IconSet | null {
  try {
    const parsed = parseIconsFile(JSON.parse(text));
    return parsed.ok ? parsed.set : null;
  } catch {
    // Not JSON: the file holds no icons (the pack stays as the change made it).
    return null;
  }
}

/** The project where a pack created with `icons: null` takes the icons of its file; every other pack stays as it is. */
function withPackContent(project: Project, sources: readonly PackSource[]): Project {
  const byPack = new Map(sources.map((source) => [source.packId, source.icons]));
  const fill = (pack: ProjectIconPack): ProjectIconPack => {
    const icons = byPack.get(pack.id) ?? null;
    return pack.icons === null && icons !== null ? { ...pack, icons } : pack;
  };
  const packs = project.iconPacks ?? [];
  const filled = packs.map(fill);
  return filled.some((pack, i) => pack !== packs[i])
    ? setIconPacks(project, filled)
    : project;
}

async function writeSources(
  storage: ProjectStorage,
  sources: readonly { readonly from: string; readonly blob: Blob }[],
): Promise<void> {
  for (const source of sources) await storage.writeImage(source.from, source.blob);
}

async function removeSources(
  storage: ProjectStorage,
  sources: readonly { readonly from: string }[],
): Promise<void> {
  for (const source of sources) await storage.removeImage(source.from);
}

/** Why a proposal's package could not be read. */
type PackageReadError = 'package-missing' | 'package-invalid';

/**
 * Reads into memory the package waiting in `proposals/<id>/specs/<folder>/` (text of the `.json`
 * and `.md`, `Blob` copied for the others, like the session's `snapshotPackage`) and validates it
 * through the three levels, with the applied version as the previous one (version contract). The
 * specialization file comes from `to.spec`, the source of truth: if the folder has its own, it is
 * replaced.
 */
async function readProposalPackage(
  storage: ProjectStorage,
  pkg: ProposalPackage,
  base: Project,
  proposalId: string,
): Promise<SpecPackageFiles | PackageReadError> {
  const prefix = `${pkg.from}/`;
  const paths = (await storage.listProposalFiles(proposalId)).filter((path) =>
    path.startsWith(prefix),
  );
  if (paths.length === 0) return 'package-missing';
  // Reads in parallel with a limit; the check and the map follow the order of the files.
  const read = await mapLimit(paths, FOLDER_CONCURRENCY, async (path) => {
    const blob = await storage.readImage(path);
    if (!blob) return null;
    const rel = path.slice(prefix.length);
    const data = isTextPackageFile(rel)
      ? await blob.text()
      : new Blob([await blob.arrayBuffer()], { type: blob.type });
    return { rel, data, size: blob.size };
  });
  const files = new Map<string, string | Blob>();
  let bytes = 0;
  for (const item of read) {
    if (!item) return 'package-missing';
    bytes += item.size;
    files.set(item.rel, item.data);
  }
  if (!packageWithinLimits(files.size, bytes) || pkg.spec === null) {
    return 'package-invalid';
  }
  files.set(pkg.file.slice(pkg.dir.length + 1), serializeSpec(pkg.spec));
  const previous = base.specializations.find((s) => s.id === pkg.specId)?.spec;
  const report = validatePackage(
    files,
    previous ?? undefined,
    await packageImageBytes(files),
  );
  return report.ok ? files : 'package-invalid';
}

/**
 * Reads a proposal's source images in parallel with a limit, in the order of `moves`: `null`
 * where the file does not exist. In-memory copy: reading again after deleting the source, on
 * undo, cannot fail.
 */
async function readImageSources(
  storage: ProjectStorage,
  moves: readonly { readonly from: string; readonly to: string }[],
): Promise<(Blob | null)[]> {
  return mapLimit(moves, FOLDER_CONCURRENCY, async (move) => {
    const source = await storage.readImage(move.from);
    if (!source) return null;
    return new Blob([await source.arrayBuffer()], {
      type: source.type || imageMimeType(move.to),
    });
  });
}

/** A name is stored as the rename actions store it: without the spaces around it. */
const storedEdit = (change: Change | undefined, value: JsonValue): JsonValue =>
  change?.field === 'name' && typeof value === 'string' ? value.trim() : value;

export function createProposalActions(deps: ProposalActionsDeps): ProposalActions {
  const { store, proposals, storage, now } = deps;
  /** The catalog and the names every settle of a proposal reads, at the time of use. */
  const settleWith = (): CatalogOptions => {
    const people = deps.people?.();
    return { catalog: deps.catalog(), ...(people && { people }) };
  };
  const measure = <T>(op: FolderOp, fn: () => Promise<T>): Promise<T> =>
    deps.measure ? deps.measure(op, fn) : fn();
  /** The person who signs this write (read now), or `undefined` without an identity. */
  const signer = (): ProposalPerson | undefined => {
    const me = deps.identity?.peek();
    return me ? { name: me.name, email: me.email } : undefined;
  };
  /** The proposal as a write by `by` leaves it: formatVersion 19 with a person, unchanged without. */
  const signed = (p: Proposal, by: ProposalPerson | undefined): Proposal =>
    by === undefined ? p : withReviewerFormat(p);

  const decideMany: ProposalActions['decideMany'] = async (id, targets, state) => {
    if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
    const result = await measure('decide', () =>
      proposals.mutate<DecisionOutcome, DecisionError>(id, (p, seen) => {
        const project = store.committed.peek();
        if (!project) return { ok: false, error: 'no-project' };
        if (p.status !== 'open') return { ok: false, error: 'not-open' };
        const tree = reviewTree(p, project);
        const at = now();
        const by = signer();
        const requested = new Set<string>();
        let current = p;
        for (const target of targets) {
          const decided = decide(current, tree, target, state, at, by);
          if (!decided.ok) {
            // A target that vanished in a batch is ignored; alone, it is an error.
            if (targets.length === 1) return { ok: false, error: decided.reason };
            continue;
          }
          for (const changeId of tree.changeIdsOf(target)) requested.add(changeId);
          current = { ...current, decisions: decided.decisions };
        }
        const changed: string[] = [];
        const cascaded: string[] = [];
        for (const c of p.changes) {
          const before = p.decisions[c.id];
          const after = current.decisions[c.id];
          if (before?.state === after?.state && before?.value === after?.value) continue;
          (requested.has(c.id) ? changed : cascaded).push(c.id);
        }
        if (touchesUnseen(unseenRevisedIds(seen, p), changed, cascaded)) {
          return { ok: false, error: 'revised' };
        }
        // Clearing a decision writes no `by`, so it does not raise the file either.
        const written = signed(current, state === null ? undefined : by);
        const outcome: DecisionOutcome = {
          proposal: written,
          previous: p.decisions,
          decisions: current.decisions,
          changed,
          cascaded,
        };
        return {
          ok: true,
          proposal: changed.length + cascaded.length === 0 ? p : written,
          value: outcome,
        };
      }),
    );
    if (!result.ok) return result;
    // Deciding is like editing: the "redo" of an undone application would no longer be valid.
    if (result.value.changed.length + result.value.cascaded.length > 0) {
      store.discardRedoOf(id);
    }
    return { ok: true, ...result.value, proposal: result.proposal };
  };

  const decideEditedAction: ProposalActions['decideEdited'] = async (
    id,
    changeId,
    value,
  ) => {
    if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
    const result = await measure('decide', () =>
      proposals.mutate<DecisionOutcome, DecisionError>(id, (p, seen) => {
        if (p.status !== 'open') return { ok: false, error: 'not-open' };
        if (touchesUnseen(unseenRevisedIds(seen, p), [changeId], [])) {
          return { ok: false, error: 'revised' };
        }
        const by = signer();
        const change = p.changes.find((c) => c.id === changeId);
        const edited = storedEdit(change, value);
        const decided = decideEditedModel(p, changeId, edited, now(), by);
        if (!decided.ok) {
          return {
            ok: false,
            error: decided.reason === 'not-open' ? 'not-open' : 'unknown-target',
          };
        }
        // After the decision, so that only an editable change has its value checked.
        const committed = store.committed.peek();
        if (change && committed && mergeEditProblem(committed, change, edited) !== null) {
          return { ok: false, error: 'invalid-value' };
        }
        const written = withMergeEditFormat({ ...p, decisions: decided.decisions });
        return {
          ok: true,
          proposal: written,
          value: {
            proposal: written,
            previous: p.decisions,
            decisions: decided.decisions,
            changed: [changeId],
            cascaded: [],
          },
        };
      }),
    );
    if (!result.ok) return result;
    store.discardRedoOf(id);
    return { ok: true, ...result.value, proposal: result.proposal };
  };

  const noteMutation = (
    id: string,
    mutation: (p: Proposal) => Proposal | NoteError,
    noteIdOf: (before: Proposal, after: Proposal) => string | null,
  ): Promise<NoteResult> =>
    store.readOnly.peek()
      ? Promise.resolve({ ok: false, error: 'read-only' })
      : measure('decide', () =>
          proposals.mutate<string | null, NoteError>(id, (p) => {
            const next = mutation(p);
            if (typeof next === 'string') return { ok: false, error: next };
            return { ok: true, proposal: next, value: noteIdOf(p, next) };
          }),
        ).then((result) =>
          result.ok
            ? { ok: true, proposal: result.proposal, noteId: result.value }
            : { ok: false, error: result.error },
        );

  /** The target exists in the proposal (so the note does not point to nothing). */
  const targetExists = (p: Proposal, target: ReviewTarget): boolean => {
    if (target.level === 'proposal' || target.level === 'project') return true;
    if (target.id === null) return false;
    if (target.level === 'change') return proposalIndex(p).changes.has(target.id);
    const project = store.committed.peek();
    return project ? reviewTree(p, project).nodes.has(reviewKey(target)) : false;
  };

  /**
   * Puts the note on the target. A change the agent withdrew in a revision no longer exists: the
   * note goes up to the proposal level and the withdrawn change claims it (decision 6).
   */
  const addNoteTo = (
    p: Proposal,
    target: ReviewTarget,
    text: string,
    by: ProposalPerson | undefined,
  ): Proposal | NoteError => {
    const noteId = deps.newId();
    if (targetExists(p, target)) {
      return signed(addProposalNote(p, target, text, now(), noteId, by), by);
    }
    const where =
      target.level === 'change' && target.id ? droppedEntryOf(p, target.id) : null;
    if (where === null) return 'unknown-target';
    const asProposal: ReviewTarget = { level: 'proposal', id: null };
    return signed(
      withDroppedNote(
        addProposalNote(p, asProposal, text, now(), noteId, by),
        where,
        noteId,
      ),
      by,
    );
  };

  /**
   * Quick accept, first half: the proposal with every change accepted, or the error that stops it
   * (the same `revised` guard as `decideMany`).
   */
  const acceptWhole = (
    p: Proposal,
    seen: Proposal,
  ): Proposal | 'no-project' | 'not-open' | 'stale' | 'revised' => {
    const project = store.committed.peek();
    if (!project) return 'no-project';
    // The version re-read from disk may no longer be a quick review (a decision made outside, a
    // revision with removals): accepting it all would overwrite what was decided.
    const eligible = quickReviewOf(p, project);
    if (!eligible.ok) return eligible.reason === 'not-open' ? 'not-open' : 'stale';
    const whole: ReviewTarget = { level: 'proposal', id: null };
    const by = signer();
    const decided = decide(p, reviewTree(p, project), whole, 'accepted', now(), by);
    if (!decided.ok) return decided.reason === 'not-open' ? 'not-open' : 'no-project';
    const changed = decided.changed;
    if (touchesUnseen(unseenRevisedIds(seen, p), changed, decided.cascaded)) {
      return 'revised';
    }
    return signed({ ...p, decisions: decided.decisions }, by);
  };

  const runApply = async (id: string, acceptAll: boolean): Promise<QuickAcceptResult> => {
    let issues: readonly ProposalIssue[] | undefined;
    let failedPath: string | undefined;
    const outcome = await measure('apply', () =>
      proposals.mutate<{ applied: number; files: number }, QuickAcceptError>(
        id,
        (original, seen) => {
          const base = store.project.peek();
          if (!base) return { ok: false, error: 'no-project' };
          if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
          let p = original;
          if (acceptAll) {
            const whole = acceptWhole(original, seen);
            if (typeof whole === 'string') return { ok: false, error: whole };
            p = whole;
          }
          const decisionsBefore = original.decisions;
          const decisionsWritten = p.decisions;
          const by = signer();
          const applying = applyAccepted(base, p, now(), settleWith(), by);
          if (!applying.ok) {
            issues = applying.issues;
            return { ok: false, error: 'blocked' };
          }
          const moved: MovedImage[] = [];
          // The icon pack files that waited in the proposal folder (moved like the images) and the project to apply.
          const packSources: PackSource[] = [];
          let nextProject = applying.project;
          const appliedIds = applying.applied.map((c) => c.id);
          const appliedAt = Object.fromEntries(
            appliedIds.map((changeId) => [changeId, applying.proposal.applied[changeId]]),
          );
          const statusBefore: ProposalStatus = p.status;
          const statusAfter: ProposalStatus = applying.proposal.status;
          // Writing `mapping.json` failed and the entry was undone: the link does nothing.
          let abandoned = false;
          // The project after `store.apply` (to undo only if it is still the one).
          let applied: Project | null = null;

          // Undo the entry: the proposal goes back to having the changes as accepted but not applied
          // and the images go back to `proposals/<id>/`. Redo: the opposite.
          const link: HistoryLink = {
            tag: id,
            undo: () => {
              if (abandoned) return undefined;
              return proposals
                .mutate<void, never>(id, (current) => {
                  const rest = { ...current.applied };
                  for (const changeId of appliedIds) delete rest[changeId];
                  // A quick accept also wrote the decisions: they go back only if still those.
                  const keepsOurs =
                    acceptAll && sameDecisions(current.decisions, decisionsWritten);
                  return {
                    ok: true,
                    value: undefined,
                    proposal: {
                      ...current,
                      decisions: keepsOurs ? decisionsBefore : current.decisions,
                      applied: rest,
                      status:
                        current.status === statusAfter ? statusBefore : current.status,
                    },
                    before: async () => {
                      for (const m of moved) await storage.writeImage(m.from, m.blob);
                      await writeSources(storage, packSources);
                      return null;
                    },
                  };
                })
                .then((r): LinkResult => {
                  if (!r.ok) reportError('proposals.undoApply', new Error(r.error));
                  return r.ok ? { ok: true } : { ok: false, error: r.error };
                });
            },
            redo: () => {
              if (abandoned) return undefined;
              return proposals
                .mutate<void, never>(id, (current) => {
                  const again = { ...current.applied };
                  const writesOurs =
                    acceptAll && sameDecisions(current.decisions, decisionsBefore);
                  const decisions = writesOurs ? decisionsWritten : current.decisions;
                  for (const changeId of appliedIds) {
                    const entry = appliedAt[changeId];
                    if (entry && decisions[changeId]?.state === 'accepted') {
                      again[changeId] = entry;
                    }
                  }
                  return {
                    ok: true,
                    value: undefined,
                    proposal: {
                      ...current,
                      decisions,
                      applied: again,
                      status:
                        current.status === statusBefore ? statusAfter : current.status,
                    },
                    after: async () => {
                      for (const m of moved) await storage.removeImage(m.from);
                      await removeSources(storage, packSources);
                    },
                  };
                })
                .then((r): LinkResult => {
                  if (!r.ok) reportError('proposals.redoApply', new Error(r.error));
                  return r.ok ? { ok: true } : { ok: false, error: r.error };
                });
            },
          };

          const rollback = async () => {
            for (const m of moved) {
              await deps
                .dropProjectImage(m.to)
                .catch((e: unknown) => reportError('proposals.rollback', e));
            }
          };

          const prepare = async (): Promise<ApplyError | null> => {
            // 0. The library packages are read, validated and handed to the session, which
            // writes them to `specs/<folder>/` together with the project (copied: they stay in the proposal).
            for (const pkg of applying.packages) {
              const read = await readProposalPackage(storage, pkg, base, id);
              if (typeof read === 'string') {
                failedPath = pkg.from;
                return read;
              }
              deps.stagePackage({ id: pkg.specId, version: pkg.version }, read);
            }
            // 0b. The icon pack files waiting in the proposal: the session writes `icons/<id>.json` from the pack in
            // the project, so what the file holds only matters for a pack created without content.
            packSources.push(...(await readPackSources(storage, applying.iconPacks)));
            nextProject = withPackContent(applying.project, packSources);
            // 1. The images go to their final place (copied; the source is removed only at the end).
            const taken = new Set<string>();
            for (const file of await deps.takenImageFiles()) taken.add(fileNameKey(file));
            for (const image of base.containers) {
              if (image.file !== null) taken.add(fileNameKey(image.file));
            }
            // The sources are all read at once (in parallel with a limit); the checks and the
            // writes below follow in order, with the same errors.
            const sources = await readImageSources(storage, applying.files);
            for (const [i, move] of applying.files.entries()) {
              if (taken.has(fileNameKey(move.to))) {
                failedPath = move.to;
                await rollback();
                return 'image-exists';
              }
              const blob = sources[i];
              if (!blob) {
                failedPath = move.from;
                await rollback();
                return 'image-missing';
              }
              await deps.putProjectImage(move.to, blob);
              moved.push({ from: move.from, to: move.to, blob });
              taken.add(fileNameKey(move.to));
            }
            // 2. The project, in one undo entry. If it changed while we were copying, give up.
            if (store.project.peek() !== base) {
              await rollback();
              return 'stale';
            }
            if (applying.applied.length > 0) {
              const result = store.apply(() => nextProject, { link });
              if (!result.ok) {
                await rollback();
                return result.error === 'read-only' ? 'read-only' : 'failed';
              }
              // An apply that made no entry (the rule dropped the whole creation) has nothing to undo.
              const after = store.project.peek();
              if (after !== base) applied = after;
            }
            // 3. `mapping.json` first: the proposal only says "applied" if it was written. Otherwise,
            // undo the entry (no "redo"), return the copies and do not write the proposal.
            const saved = await deps.flush();
            if (!saved.ok) {
              abandoned = true;
              const undone = applied !== null && store.project.peek() === applied;
              if (undone) store.undo();
              store.discardRedoOf(id);
              // Project already swapped (the undo was skipped): it may cite the copies, which stay.
              if (undone) await rollback();
              return 'save-failed';
            }
            return null;
          };

          const unchanged =
            !acceptAll &&
            applying.applied.length === 0 &&
            applying.proposal.status === p.status;
          return {
            ok: true,
            proposal: unchanged
              ? original
              : signed(applying.proposal, applying.applied.length > 0 ? by : undefined),
            value: { applied: applying.applied.length, files: applying.files.length },
            before: async () => {
              try {
                return await prepare();
              } catch (e) {
                // Storage exception (reading the package or image, writing the copy):
                // it becomes the typed write failure and the copies already made are removed.
                reportError('proposals.apply', e);
                await rollback();
                return 'write-failed';
              }
            },
            // 4. `mapping.json` was written, but `proposal.json` failed (phase 8.2, P7): the project
            // cannot stay applied with the proposal lacking `applied`. Undo the entry (the session
            // sees the confirmed state differ from the disk and schedules the rewrite), confirm the
            // rewrite with `flush` and only then remove the copies from `images/`: the `mapping.json`
            // on disk still cites them until the rewrite, and it never points to a deleted file. If
            // the rewrite fails, the copies are left for the session's cleanup when it succeeds.
            compensate: async () => {
              abandoned = true;
              const undone = applied !== null && store.project.peek() === applied;
              if (undone) store.undo();
              store.discardRedoOf(id);
              // The project is no longer the applied one (reloaded from outside in the write window):
              // there is nothing to rewrite, and the disk may cite the copies. They stay.
              if (!undone) return;
              const restored = await deps.flush();
              if (restored.ok) await rollback();
            },
            after: async () => {
              for (const m of moved) {
                await storage
                  .removeImage(m.from)
                  .catch((e: unknown) => reportError('proposals.removeSource', e));
              }
              await removeSources(storage, packSources).catch((e: unknown) =>
                reportError('proposals.removeSource', e),
              );
            },
          };
        },
      ),
    );
    if (!outcome.ok) {
      return {
        ok: false,
        error: outcome.error,
        ...(issues ? { issues } : {}),
        ...(failedPath ? { path: failedPath } : {}),
      };
    }
    store.discardRedoOf(id);
    return { ok: true, proposal: outcome.proposal, ...outcome.value };
  };

  const applyAcceptedChanges: ProposalActions['applyAccepted'] = async (id) => {
    const result = await runApply(id, false);
    if (result.ok) return result;
    const { error, ...rest } = result;
    // Without `acceptAll` the two quick-accept errors cannot happen.
    if (error === 'not-open' || error === 'revised')
      return { ok: false, error: 'failed' };
    return { ...rest, ok: false, error };
  };

  const restoreFrom = async ({
    project,
    files,
    commit,
    author,
  }: RestoreVersionRequest): Promise<RestoreVersionResult> => {
    const current = store.committed.peek();
    if (!current) return { ok: false, error: 'read-only' };
    const images = await readCommitImages(files, project, current);
    const taken = await deps.takenImageFiles();
    const used = new Set<string>([
      ...proposals.list.peek().map((p) => p.id),
      ...proposals.problems.peek().map((p) => p.id),
      ...(await storage.listProposals()),
    ]);
    const built = buildRestoreProposal({
      current,
      snapshot: project,
      commit,
      ...settleWith(),
      taken,
      unreadable: images.unreadable,
      specFiles: await files.listFiles('specs'),
      id: freeRestoreId(commit.hash, used),
      author,
      now: now(),
      ...restoreTexts(commit),
    });
    if (built.kind === 'empty') return { ok: false, error: 'nothing-to-restore' };
    const copies = await readRestoreCopies(files, built.copies, images.blobs);
    if (copies === null) return { ok: false, error: 'write-failed' };
    const created = await proposals.create(built.proposal, copies);
    if (created.ok) return { ok: true, proposalId: created.proposal.id };
    return {
      ok: false,
      error: created.error === 'exists' ? 'exists' : 'write-failed',
    };
  };

  return {
    decide: (id, target, state) => decideMany(id, [target], state),
    decideMany,
    decideEdited: decideEditedAction,

    async restoreDecisions(id, previous, expected) {
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      const result = await proposals.mutate<void, 'not-open' | 'stale'>(id, (p) => {
        if (p.status !== 'open') return { ok: false, error: 'not-open' };
        if (!sameDecisions(p.decisions, expected)) return { ok: false, error: 'stale' };
        // What was already applied remains accepted.
        if (
          Object.keys(p.applied).some(
            (changeId) => previous[changeId]?.state !== 'accepted',
          )
        ) {
          return { ok: false, error: 'stale' };
        }
        return { ok: true, value: undefined, proposal: { ...p, decisions: previous } };
      });
      if (!result.ok) return result;
      store.discardRedoOf(id);
      return { ok: true, proposal: result.proposal };
    },

    addNote: (id, target, text) =>
      noteMutation(
        id,
        (p) => {
          if (text.trim() === '') return 'empty-note';
          return addNoteTo(p, target, text, signer());
        },
        (_before, after) => after.notes.at(-1)?.id ?? null,
      ),

    editNote: (id, noteId, text) =>
      noteMutation(
        id,
        (p) => {
          const note = p.notes.find((n) => n.id === noteId);
          if (note === undefined) return 'unknown-note';
          // The same text is not an edit: the author and date stay.
          if (note.text === text) return p;
          const by = text.trim() === '' ? undefined : signer();
          return signed(editProposalNote(p, noteId, text, now(), by), by);
        },
        () => noteId,
      ),

    removeNote: (id, noteId) =>
      noteMutation(
        id,
        (p) =>
          p.notes.some((n) => n.id === noteId)
            ? removeProposalNote(p, noteId)
            : 'unknown-note',
        () => noteId,
      ),

    applyAccepted: applyAcceptedChanges,
    quickAccept: (id) => runApply(id, true),

    async concludeProposal(id) {
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      const result = await proposals.mutate<'applied' | 'rejected', ConcludeError>(
        id,
        (p) => {
          const concluded = concludeProposalOf(p);
          if (!concluded.ok) return { ok: false, error: concluded.reason };
          return { ok: true, proposal: concluded.proposal, value: concluded.status };
        },
      );
      if (!result.ok) return result;
      return { ok: true, proposal: result.proposal, status: result.value };
    },

    async restoreVersion(request) {
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
      if (!(await deps.flush()).ok) return { ok: false, error: 'save-failed' };
      try {
        return await restoreFrom(request);
      } catch (e) {
        // A storage or git read that throws is an answer, not a rejection the caller never sees.
        reportError('restore.version', e);
        return { ok: false, error: 'write-failed' };
      }
    },

    async removeProposal(id) {
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
      return proposals.remove(id, () => store.detachLinks(id));
    },

    async discardOpenProposal(id) {
      if (store.readOnly.peek()) return { ok: false, error: 'read-only' };
      if (store.reviewing.peek()) return { ok: false, error: 'reviewing' };
      return proposals.remove(id, () => store.detachLinks(id), { open: true });
    },
  };
}
