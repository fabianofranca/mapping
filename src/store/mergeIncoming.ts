import {
  buildProposal,
  computeChanges,
  PROPOSAL_MERGE_FORMAT_VERSION,
  type Change,
  type Project,
  type Proposal,
} from '../model';
import type { GitHistory } from './gitHistory';

// What a merge brings in with no conflict (stage #5229, RV8, D9, D30, D31): the changes from the
// project at `HEAD` (ours) to the merged project, minus the ones a conflict already covers. All of it
// in memory: it is read to be shown and never written (not to `proposals/`, not to the project), and
// the review that shows it is a merge proposal with no change that nothing stores.

/** The id of the in-memory review of a merge with no conflict (never a folder of `proposals/`). */
export const INCOMING_REVIEW_ID = 'merge-incoming-review';

/** The prefix of the ids of the incoming changes: they never clash with the ids of a merge proposal's. */
const INCOMING_PREFIX = 'in-';

/** What the merge brings in directly, with the project at `HEAD` it was compared against. */
export interface MergeIncoming {
  readonly head: Project;
  readonly changes: readonly Change[];
}

/** The keys a conflict covers: `<entity>:<id>:<field>` for a field update, `<entity>:<id>` for the whole entity. */
function changeKey(c: Change): string {
  const whole = `${c.entity}:${c.entityId}`;
  return c.kind === 'update' && c.field !== null ? `${whole}:${c.field}` : whole;
}

function coveredKeys(conflicts: Pick<Proposal, 'changes'>): ReadonlySet<string> {
  return new Set(conflicts.changes.map(changeKey));
}

/** A change is covered by its own key or by a conflict on the whole entity. */
function isCovered(covered: ReadonlySet<string>, c: Change): boolean {
  return covered.has(changeKey(c)) || covered.has(`${c.entity}:${c.entityId}`);
}

/**
 * `computeChanges(head, merged)` without the entities that a conflict (a change of the merge
 * proposal) is about, each with an id of its own (`in-c1`). Pure: it changes neither project.
 */
export function incomingChanges(
  head: Project,
  merged: Project,
  conflicts: Pick<Proposal, 'changes'> | null,
): readonly Change[] {
  const covered = conflicts === null ? null : coveredKeys(conflicts);
  return computeChanges(head, merged)
    .filter((c) => covered === null || !isCovered(covered, c))
    .map((c) => ({ ...c, id: `${INCOMING_PREFIX}${c.id}` }));
}

/** The part of the History state the incoming changes need: the project at `HEAD`. */
export type HeadReader = Pick<GitHistory, 'readHeadProject'>;

/** Reads `HEAD` through the History and compares; `null` when `HEAD`'s project cannot be read. */
export async function readIncoming(
  history: HeadReader,
  merged: Project,
  conflicts: Pick<Proposal, 'changes'> | null,
): Promise<MergeIncoming | null> {
  const head = await history.readHeadProject();
  if (head === null) return null;
  return { head, changes: incomingChanges(head, merged, conflicts) };
}

/**
 * The review of a merge with no conflict (D31): an open merge proposal with no change, so the review
 * has the merge's bar and its Changes window (set on All) over the merged project. It lives in the
 * review's memory only.
 */
export function incomingReviewProposal(
  merged: Project,
  args: { readonly title: string; readonly createdAt: string },
): Proposal {
  const empty = buildProposal(merged, merged, {
    id: INCOMING_REVIEW_ID,
    title: args.title,
    createdAt: args.createdAt,
  });
  return { ...empty, formatVersion: PROPOSAL_MERGE_FORMAT_VERSION, merge: { kept: [] } };
}
