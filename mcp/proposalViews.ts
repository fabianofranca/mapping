import {
  perspectiveItemRoot,
  layoutAfterOperation,
  patchOptionsOf,
  patchProject,
  projectIndex,
  proposalIndex,
  reviewProgress,
  summarizeDecisions,
  droppedNoteOrigin,
  latestRevisionSummary,
  revisionMark,
  visibleRevisedChanges,
  type Change,
  type ChangeStatus,
  type ItemKind,
  type JsonValue,
  type Project,
  type Proposal,
  type ProposalNote,
  type ReviewNode,
  type ReviewTree,
} from '../src/model';
import { builtinFontBook, measurerFor } from './image/textMeasurer';
import { Refs } from './items';
import type { LoadedProject } from './projects';
import { isRecord } from './shared';

// Compact views of proposals for the agent (stage 4.2): state of each change, review
// levels, progress and notes. Every rule (levels, decisions, conflicts) comes from `src/model/`.

type Json = Record<string, unknown>;

/**
 * Labels and `mapping://` references of a proposal's entities. Uses the "as it would
 * be" project (with all the changes, for the created items) and, failing that, the current project
 * (for the removed items).
 */
export class ProposalLabels {
  private constructor(
    private readonly proposed: Refs,
    private readonly current: Refs,
  ) {}

  /** `proposed` is the project with all the proposal's changes applied (`patchProject`). */
  static of(loaded: LoadedProject, proposed: Project): ProposalLabels {
    return new ProposalLabels(
      new Refs({ ...loaded, project: proposed }),
      new Refs(loaded),
    );
  }

  /** For the preview of a new proposal: the after is the result of the batch. */
  static ofRefs(proposed: Refs, current: Refs): ProposalLabels {
    return new ProposalLabels(proposed, current);
  }

  /** Reference of the marking, container or annotation; `null` if it exists in neither. */
  ref(kind: ItemKind, id: string): string | null {
    for (const refs of [this.proposed, this.current]) {
      const index = projectIndex(refs.project);
      const map =
        kind === 'm'
          ? index.markings
          : kind === 'i'
            ? index.containers
            : index.annotations;
      if (map.has(id)) return refs.ref(kind, id);
    }
    return null;
  }

  private layerName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const layer = projectIndex(refs.project).layers.get(id);
      if (layer) return layer.name;
    }
    return id;
  }

  private perspectiveName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const found = refs.project.perspectives.find((x) => x.id === id);
      if (found) return found.name;
    }
    return id;
  }

  private styleName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const style = refs.project.styles?.find((x) => x.id === id);
      if (style) return style.name;
    }
    return id;
  }

  private tagName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const tag = refs.project.tags?.find((x) => x.id === id);
      if (tag) return `${tag.set}/${tag.name}`;
    }
    return id;
  }

  private iconPackName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const pack = refs.project.iconPacks?.find((x) => x.id === id);
      if (pack) return pack.name;
    }
    return id;
  }

  private pageName(id: string): string {
    for (const refs of [this.proposed, this.current]) {
      const page = refs.project.pages.find((g) => g.id === id);
      if (page) return page.name;
    }
    return id;
  }

  /** `{ id, name }` of the perspective a change is about: the name the proposal gives, else the current one. */
  perspectiveOf(c: Change): { id: string; name: string } | null {
    if (c.entity !== 'perspective') return null;
    const given = c.field === 'name' && typeof c.to === 'string' ? c.to.trim() : null;
    return { id: c.entityId, name: given ?? this.perspectiveName(c.entityId) };
  }

  /** The reference of the root an `items.<rootId>` change of a perspective is about. */
  rootRef(c: Change): string | null {
    const root = c.entity === 'perspective' ? perspectiveItemRoot(c.field) : null;
    return root === null ? null : (this.ref('i', root) ?? this.ref('m', root));
  }

  /** The readable target of a change. */
  target(c: Change): string {
    switch (c.entity) {
      case 'image':
        return this.ref('i', c.entityId) ?? `container ${c.entityId}`;
      case 'marking':
        return this.ref('m', c.entityId) ?? `marking ${c.entityId}`;
      case 'arrow':
        return `arrow ${c.entityId}`;
      case 'annotation':
        return this.ref('a', c.entityId) ?? `annotation ${c.entityId}`;
      case 'layer':
        return `layer "${this.layerName(c.entityId)}"`;
      case 'page':
        return `page "${this.pageName(c.entityId)}"`;
      case 'specialization':
        return `specialization ${c.entityId}`;
      case 'platformRepo':
        return `platform repository ${c.entityId}`;
      case 'docRepo':
        return `documents repository ${c.entityId}`;
      case 'project':
        return 'project drawing mode and direction';
      case 'perspective':
        return `perspective "${this.perspectiveName(c.entityId)}"`;
      case 'style':
        return `style "${this.styleName(c.entityId)}"`;
      case 'iconPack':
        return `icon pack "${this.iconPackName(c.entityId)}"`;
      case 'tag':
        return `tag "${this.tagName(c.entityId)}"`;
    }
  }
}

/** The whole specialization (`spec`) is not in the response: the agent has it in the file it sent. */
function slim(c: Change, value: JsonValue): JsonValue {
  if (c.entity !== 'specialization' || !isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'spec'));
}

export type ChangeState = 'pending' | 'accepted' | 'rejected' | 'applied';

export function stateOf(p: Proposal, id: string): ChangeState {
  if (Object.hasOwn(p.applied, id)) return 'applied';
  return p.decisions[id]?.state ?? 'pending';
}

export function conflictView(status: ChangeStatus): Json | null {
  if (!status.conflict) return null;
  if (status.renamed) {
    const { kind, from, to } = status.renamed;
    return { current: status.current ?? null, renamed: { kind, from, to } };
  }
  return status.current === undefined
    ? { current: null, missing: true }
    : { current: status.current };
}

/** The change's revision mark for the agent (`revised`), or `null` if no revision cites it. */
export function revisedView(p: Proposal, c: Change): Json | null {
  const mark = revisionMark(p, c.id);
  if (mark === null) return null;
  return {
    at: mark.at,
    kind: mark.kind,
    ...(mark.previous
      ? { previous: { to: slim(c, mark.previous.to), state: mark.previous.state } }
      : {}),
  };
}

/** Summary of the proposal's revisions (`revisions`): how many and the date and counts of the last one. */
export function revisionsView(p: Proposal): Json {
  const last = latestRevisionSummary(p);
  if (last === null) return {};
  return { revisions: { count: p.revisions!.length, last } };
}

/** The merge marker of a merge proposal (`merge.kept`: what the merge kept as ours); nothing on an ordinary one. */
export function mergeView(p: Proposal): Json {
  return p.merge === undefined ? {} : { merge: { kept: p.merge.kept } };
}

/** Can be revised by the agent: open and with nothing applied; never a merge proposal (the person reviews it). */
export const isRevisable = (p: Proposal): boolean =>
  p.status === 'open' && p.merge === undefined && Object.keys(p.applied).length === 0;

/**
 * A change as the agent reads it, without the review's state: kind, readable target and the values before and
 * after. `get_proposal` adds the state, conflict and revision mark (`changeView`); `get_project_at` with
 * `compare` has no proposal, so it gives these rows as they are.
 */
export function changeRow(c: Change, labels: ProposalLabels): Json {
  const perspective = labels.perspectiveOf(c);
  const root = labels.rootRef(c);
  return {
    id: c.id,
    kind: c.kind,
    entity: c.entity,
    target: labels.target(c),
    ...(perspective ? { perspective } : {}),
    ...(c.field !== null ? { field: c.field } : {}),
    ...(root === null ? {} : { ref: root }),
    ...(c.kind !== 'create' ? { from: slim(c, c.from) } : {}),
    ...(c.kind !== 'remove' ? { to: slim(c, c.to) } : {}),
  };
}

/** An edited merge decision (formatVersion 21): `edited: true` and the value that applies in place of `to`. */
function editedView(p: Proposal, id: string): { edited?: true; editedValue?: JsonValue } {
  const value = p.decisions[id]?.value;
  return value === undefined ? {} : { edited: true, editedValue: value };
}

/** A change: state, target and values before and after (and conflict/lock, if any). */
export function changeView(
  p: Proposal,
  c: Change,
  status: ChangeStatus,
  labels: ProposalLabels,
): Json {
  const conflict = conflictView(status);
  // The mark only applies without a decision (the same rule as `visibleRevisedChanges`).
  const revised = p.decisions[c.id] === undefined ? revisedView(p, c) : null;
  const { id, ...row } = changeRow(c, labels);
  return {
    id,
    state: stateOf(p, c.id),
    ...row,
    ...(conflict ? { conflict } : {}),
    ...(status.locked ? { locked: true } : {}),
    ...(revised ? { revised } : {}),
    ...editedView(p, c.id),
    ...(p.decisions[c.id]?.by ? { decidedBy: personView(p.decisions[c.id]!.by!) } : {}),
    ...(p.applied[c.id]?.by ? { appliedBy: personView(p.applied[c.id]!.by!) } : {}),
  };
}

/** Who decided, applied or wrote: `{ name, email }`, only what the file carries (stage #4168, decision 20). */
export function personView(by: { readonly name: string; readonly email: string }): Json {
  return { name: by.name, email: by.email };
}

/** Replaced and new changes still awaiting the user's decision (they are not rejected). */
export function awaitingView(p: Proposal, labels: ProposalLabels): Json[] {
  const byId = proposalIndex(p).changes;
  return visibleRevisedChanges(p).map((id) => {
    const c = byId.get(id)!;
    return {
      change: id,
      target: labels.target(c),
      ...(c.field !== null ? { field: c.field } : {}),
      revised: revisedView(p, c),
    };
  });
}

/** Note that rose to the proposal level: which withdrawn change it came from. */
export function droppedFrom(p: Proposal, noteId: string, labels: ProposalLabels): Json {
  const origin = droppedNoteOrigin(p, noteId);
  if (origin === null) return {};
  return {
    fromDroppedChange: {
      id: origin.id,
      target: labels.target(origin),
      ...(origin.field !== null ? { field: origin.field } : {}),
    },
  };
}

/** Non-overlapping counts: they add up to the total of changes. */
export function progressView(p: Proposal): Json {
  const progress = reviewProgress(p);
  return {
    total: progress.total,
    pending: progress.undecided,
    accepted: progress.acceptedPending,
    rejected: progress.rejected,
    applied: progress.applied,
    complete: progress.complete,
  };
}

function countItems(node: ReviewNode): number {
  return node.children.reduce((sum, child) => sum + 1 + countItems(child), 0);
}

/** The kind of change of each container, from a single scan of the proposal's changes. */
function imageKinds(p: Proposal): Map<string, 'new' | 'removed' | 'changed'> {
  const kinds = new Map<string, 'new' | 'removed' | 'changed'>();
  for (const c of p.changes) {
    if (c.entity !== 'image') continue;
    const current = kinds.get(c.entityId);
    if (c.kind === 'create') kinds.set(c.entityId, 'new');
    else if (c.kind === 'remove' && current !== 'new') kinds.set(c.entityId, 'removed');
    else if (current === undefined) kinds.set(c.entityId, 'changed');
  }
  return kinds;
}

/** Summary by level: Project and each container (level `image` in `proposal.json`), with the decision state and the counts. */
export function levelsView(p: Proposal, tree: ReviewTree, labels: ProposalLabels): Json {
  const summarize = (node: ReviewNode) => {
    const summary = summarizeDecisions(
      p,
      tree.changeIdsOf({ level: node.level, id: node.id }),
    );
    return {
      state: summary.state,
      changes: summary.total,
      pending: summary.undecided,
      accepted: summary.accepted - summary.applied,
      rejected: summary.rejected,
      applied: summary.applied,
    };
  };
  const kinds = imageKinds(p);
  const project = tree.nodes.get('project:');
  return {
    ...(project ? { project: summarize(project) } : {}),
    containers: tree.root.children
      .filter((node) => node.level === 'image')
      .map((node) => ({
        container: labels.ref('i', node.id!) ?? node.id,
        change: kinds.get(node.id!) ?? 'items',
        items: countItems(node),
        ...summarize(node),
      })),
  };
}

/** Counts by kind of change, for the summary of a new proposal. */
export function kindCounts(p: Proposal): Json {
  return kindCountsOf(p.changes);
}

/** Counts by kind of a list of changes (`get_project_at`'s `compare` has no proposal). */
export function kindCountsOf(changes: readonly Change[]): Json {
  const counts = { create: 0, update: 0, remove: 0 };
  for (const c of changes) counts[c.kind]++;
  return { total: changes.length, ...counts };
}

/** Note with the readable target (reference of the container or item; id of the change). */
export function noteView(p: Proposal, note: ProposalNote, labels: ProposalLabels): Json {
  const { level, id } = note.target;
  let target: string | null = null;
  let on: string | undefined;
  if (level === 'image' && id) target = labels.ref('i', id) ?? id;
  else if (level === 'item' && id) target = labels.ref('m', id) ?? id;
  else if (level === 'change' && id) {
    target = id;
    const change = proposalIndex(p).changes.get(id);
    if (change) on = labels.target(change);
  }
  return {
    id: note.id,
    level,
    ...(target !== null ? { target } : {}),
    ...(on !== undefined ? { on } : {}),
    text: note.text,
    at: note.at,
    ...(note.by ? { by: personView(note.by) } : {}),
  };
}

/**
 * The project with all the proposal's changes (to label created and removed items), laid out as the app's Proposed
 * view shows it (stage #3136, decision 10): the trees the changes touch, with the components of the loaded project.
 */
export function proposedProject(
  loaded: Pick<LoadedProject, 'project' | 'catalog' | 'fonts' | 'people'>,
  p: Proposal,
): Project {
  const patched = patchProject(loaded.project, p.changes, {
    ...patchOptionsOf(p),
    catalog: loaded.catalog,
  }).project;
  return layoutAfterOperation(
    loaded.project,
    patched,
    loaded.catalog,
    measurerFor(loaded.fonts ?? builtinFontBook()),
    true,
    undefined,
    loaded.people,
  ).project;
}

const REVISE_HINT =
  'the proposal can still be corrected under the same reference: use revise_proposal (replace the value with `operations` or withdraw it with `drop`; an accepted change is frozen) instead of sending another proposal';
const SUPERSEDE_HINT =
  'correct only what was rejected (and the conflicts) by reading the current project, and send with propose_changes and supersedes pointing to this proposal';

/** The path as a shell word: as is when it is plain, else in single quotes (a folder with spaces still works when pasted). */
function shellQuoted(path: string): string {
  return /^[\w@%+=:,./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

/** What finishes a git merge: one `git add` of the project folder (its absolute real path works from any folder of the repository). */
export function mergeAddText(folder: string): string {
  return `git add ${shellQuoted(folder)} (the merged mapping.json and the files the merge copied; the app removes the proposal folder when the review ends) and a commit`;
}

/**
 * Hint of a merge proposal: the person reviews it; the agent never revises or supersedes it. A closed one
 * (rejected, withdrawn, superseded) has nothing left to wait for; an applied or finished one only needs the commit.
 */
function mergeHint(p: Proposal, progress: { complete: boolean }, folder: string): string {
  const finish = `finish the merge with ${mergeAddText(folder)}`;
  if (p.status === 'open' && !progress.complete) {
    return `a merge proposal is reviewed by the person; it is not revised: tell them and wait for the review to finish, then ${mergeAddText(folder)}`;
  }
  if (p.status === 'withdrawn' || p.status === 'superseded') {
    return `the merge proposal is closed (${p.status}): there is nothing to revise or send again; ${finish} if the person asks`;
  }
  return `the review of the merge proposal finished: nothing to fix or send again here; ${finish} (the person does it, or you if they ask)`;
}

/** Text of the `get_proposal_review` hint: revise in the same proposal or supersede it. */
export function reviewHint(
  p: Proposal,
  progress: { complete: boolean; undecided: number; acceptedPending: number },
  toFix: number,
  folder: string,
): string {
  if (p.merge !== undefined) return mergeHint(p, progress, folder);
  if (p.status === 'rejected')
    return 'the user rejected every change and concluded the review: to propose again, send a new proposal (propose_changes with supersedes) that takes the notes into account';
  const revisable = isRevisable(p);
  if (!progress.complete) {
    const wait = `the review has not finished yet (${progress.undecided} undecided, ${progress.acceptedPending} accepted without being applied)`;
    if (revisable && toFix > 0)
      return `${wait}, but there is something to fix: ${REVISE_HINT}`;
    return `${wait}: tell the user and wait before ${revisable ? 'correcting' : 'sending a proposal that supersedes it (propose_changes with supersedes)'}`;
  }
  if (toFix === 0)
    return 'the review finished with no rejections or conflicts: there is nothing to fix';
  return revisable
    ? `the review finished: ${REVISE_HINT}. If something was applied or a library package is new, ${SUPERSEDE_HINT}`
    : `the review finished: ${SUPERSEDE_HINT}`;
}
