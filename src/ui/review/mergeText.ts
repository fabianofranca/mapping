import { t, type TranslationKey } from '../../i18n';
import type { Project, Proposal } from '../../model';
import { reviewOrigin, type ReviewOrigin } from './reviewOrigin';

// The wording of the review of a merge proposal (stage #3231, MR4, decisions 15 to 20 and 25): ours
// and theirs in place of before and after. The one test lives here: components never read `merge`
// themselves, they ask this module for the key. Pure: no Preact, no store.

/** Is this proposal the result of a git merge? */
export function isMergeProposal(
  p: { readonly merge?: unknown } | null | undefined,
): boolean {
  return p?.merge !== undefined;
}

/**
 * The texts a merge proposal says in its own words: the key without the `review.` prefix. The merge
 * variant of each lives at `review.merge.<name>` in `src/i18n/review.ts` (both locales).
 */
export type MergeWorded =
  | 'view.before'
  | 'view.after'
  | 'compare.before'
  | 'compare.after'
  | 'compare.beforeTag'
  | 'compare.afterTag'
  | 'compare.names'
  | 'compare.handle'
  | 'compare.blend'
  | 'compare.valueText'
  | 'compare.valueTextBefore'
  | 'preview.before'
  | 'preview.after'
  | 'preview.beforeName'
  | 'preview.afterName'
  | 'panel.notInView.before'
  | 'panel.notInView.after'
  | 'panel.seeBefore'
  | 'panel.seeAfter'
  | 'panel.createdByProposal'
  | 'tree.removed'
  | 'diff.current'
  | 'diff.before'
  | 'diff.after'
  | 'decidedBy.accepted'
  | 'decidedBy.rejected'
  | 'pop.proposed'
  | 'pop.decidedBy.accepted'
  | 'pop.decidedBy.rejected'
  | 'pop.overwrite'
  | 'pop.keepCurrent'
  | 'pop.acceptConflict'
  | 'pop.rejectConflict'
  | 'decide.acceptConflict'
  | 'decide.rejectConflict'
  | 'decide.acceptConflictHint'
  | 'decide.rejectConflictHint'
  | 'hint.conflict'
  | 'hint.conflictEntity'
  | 'details.decideHint'
  | 'issue.closed'
  | 'issue.generic'
  | 'issue.styleMissing'
  | 'locked.text'
  | 'panel.rejectedNotice'
  | 'panel.removesWith'
  | MergeOnly;

/** The texts only a merge words differently: History and restore say the agent's. */
type MergeOnly =
  | 'legend.rejected'
  | 'lockedItem'
  | 'issue.crossPage'
  | 'issue.pageParent'
  | 'panel.rejectedCreation'
  | 'panel.creationRejected'
  | 'replacement.accept'
  | 'replacement.state.accepted'
  | 'replacement.state.undecided'
  | 'replacement.warning'
  | 'pop.closed'
  | 'pop.closedBy.accepted'
  | 'pop.closedBy.acceptedBy'
  | 'applying';

/** The texts a History comparison says in its own words (`review.history.<name>`): the rest is the agent's. */
type HistoryWorded =
  'diff.current' | 'pop.proposed' | 'panel.createdByProposal' | 'tree.removed';

const HISTORY_WORDED: ReadonlySet<MergeWorded> = new Set<HistoryWorded>([
  'diff.current',
  'pop.proposed',
  'panel.createdByProposal',
  'tree.removed',
]);

/** The texts a restore says in its own words (`review.restore.<name>`): Current and Restored. */
type RestoreWorded = Exclude<
  MergeWorded,
  | 'decidedBy.accepted'
  | 'decidedBy.rejected'
  | 'pop.decidedBy.accepted'
  | 'pop.decidedBy.rejected'
  | 'pop.overwrite'
  | 'pop.keepCurrent'
  | 'pop.acceptConflict'
  | 'pop.rejectConflict'
  | 'decide.acceptConflict'
  | 'decide.rejectConflict'
  | 'decide.acceptConflictHint'
  | 'decide.rejectConflictHint'
  | 'hint.conflict'
  | 'hint.conflictEntity'
  | 'details.decideHint'
  | 'issue.closed'
  | 'issue.generic'
  | 'issue.styleMissing'
  | 'locked.text'
  | 'panel.rejectedNotice'
  | 'panel.removesWith'
  | MergeOnly
>;

const RESTORE_WORDED: ReadonlySet<MergeWorded> = new Set<RestoreWorded>([
  'view.before',
  'view.after',
  'compare.before',
  'compare.after',
  'compare.beforeTag',
  'compare.afterTag',
  'compare.names',
  'compare.handle',
  'compare.blend',
  'compare.valueText',
  'compare.valueTextBefore',
  'preview.before',
  'preview.after',
  'preview.beforeName',
  'preview.afterName',
  'panel.notInView.before',
  'panel.notInView.after',
  'panel.seeBefore',
  'panel.seeAfter',
  'diff.current',
  'diff.before',
  'diff.after',
  'pop.proposed',
  'panel.createdByProposal',
  'tree.removed',
]);

/**
 * The key of a text per review origin (D17): the merge variant on a merge, the History and restore
 * variants where they differ, the agent's (ordinary) one otherwise. A boolean stands for a merge.
 */
export function reviewKey(
  origin: boolean | ReviewOrigin,
  name: MergeWorded,
): TranslationKey {
  const o: ReviewOrigin = origin === true ? 'merge' : origin === false ? 'agent' : origin;
  if (o === 'merge') return `review.merge.${name}`;
  if (o === 'history' && HISTORY_WORDED.has(name)) {
    return `review.history.${name as HistoryWorded}`;
  }
  if (o === 'restore' && RESTORE_WORDED.has(name)) {
    return `review.restore.${name as RestoreWorded}`;
  }
  return `review.${name}`;
}

/** The same, for a caller that holds the proposal (the pure helpers) rather than the hook's flag. */
export function proposalKey(
  p: { readonly id?: string; readonly merge?: unknown } | null | undefined,
  name: MergeWorded,
): TranslationKey {
  return reviewKey(
    p?.id === undefined ? isMergeProposal(p) : reviewOrigin({ id: p.id, merge: p.merge }),
    name,
  );
}

/** What a change of a merge says about its decision: the side chosen, never accept or reject. */
export function mergeStateKey(state: string | null): TranslationKey {
  if (state === 'accepted') return 'review.merge.side.theirs';
  return state === 'rejected' ? 'review.merge.side.ours' : 'review.merge.mark.none';
}

/** The sides of a set of merge conflicts: an edited one counts only as edited. */
export interface MergeCounts {
  readonly none: number;
  readonly ours: number;
  readonly theirs: number;
  readonly edited: number;
}

export function mergeCounts(
  p: Pick<Proposal, 'decisions'>,
  ids: readonly string[],
): MergeCounts {
  const counts = { none: 0, ours: 0, theirs: 0, edited: 0 };
  for (const id of ids) {
    const decision = p.decisions[id];
    if (decision?.state === 'rejected') counts.ours += 1;
    else if (decision?.state !== 'accepted') counts.none += 1;
    else if (decision.value === undefined) counts.theirs += 1;
    else counts.edited += 1;
  }
  return counts;
}

const COUNT_KEYS = {
  none: ['review.merge.counts.none', 'review.merge.counts.none'],
  ours: ['review.merge.counts.oursOne', 'review.merge.counts.oursMany'],
  theirs: ['review.merge.counts.theirs', 'review.merge.counts.theirs'],
  edited: ['review.merge.counts.editedOne', 'review.merge.counts.editedMany'],
} as const satisfies Record<keyof MergeCounts, readonly [TranslationKey, TranslationKey]>;

/** The counts that are not zero, each with its text, in the order none, ours, theirs, edited. */
export function mergeCountParts(
  c: MergeCounts,
): { readonly side: keyof MergeCounts; readonly text: string }[] {
  return (['none', 'ours', 'theirs', 'edited'] as const)
    .filter((side) => c[side] > 0)
    .map((side) => {
      const [one, many] = COUNT_KEYS[side];
      return { side, text: t(c[side] === 1 ? one : many, { count: c[side] }) };
    });
}

/** "1 no choice, 1 ours". */
export function mergeCountsText(c: MergeCounts): string {
  return mergeCountParts(c)
    .map((part) => part.text)
    .join(', ');
}

/** The mark of a merge level: any side (Ours, Theirs or Edited) is a choice. */
export type MergeMark = 'none' | 'chosen' | 'partial';

export function mergeMarkOf(c: {
  readonly none: number;
  readonly total: number;
}): MergeMark {
  if (c.none === 0) return 'chosen';
  return c.none === c.total ? 'none' : 'partial';
}

/** The keys a side of a decision says: `accepted` is Theirs, `rejected` is Ours, `null` is no choice. */
export function mergeAnnouncementKey(
  state: 'accepted' | 'rejected' | null,
): TranslationKey {
  if (state === null) return 'review.merge.announce.cleared';
  return state === 'accepted'
    ? 'review.merge.announce.theirs'
    : 'review.merge.announce.ours';
}

const usageByProject = new WeakMap<Project, ReadonlyMap<string, number>>();

/**
 * How many markings have an own annotation typed by the specialization `specId` in `project`
 * (decision 22). One pass over the annotations per project, memoized on the project: the rows of a
 * proposal read it, none recomputes it per render.
 */
export function specializationUsage(project: Project, specId: string): number {
  let counts = usageByProject.get(project);
  if (!counts) {
    const markings = new Map<string, Set<string>>();
    for (const a of project.annotations) {
      if (!a.type) continue;
      const set = markings.get(a.type.specId) ?? new Set<string>();
      set.add(a.markingId);
      markings.set(a.type.specId, set);
    }
    counts = new Map([...markings].map(([id, set]) => [id, set.size]));
    usageByProject.set(project, counts);
  }
  return counts.get(specId) ?? 0;
}
