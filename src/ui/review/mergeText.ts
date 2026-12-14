import type { TranslationKey } from '../../i18n';
import type { Project } from '../../model';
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
  | 'preview.cropName'
  | 'preview.cropCaption'
  | 'panel.notInView.before'
  | 'panel.notInView.after'
  | 'panel.seeBefore'
  | 'panel.seeAfter'
  | 'panel.createdByProposal'
  | 'tree.removed'
  | 'diff.current'
  | 'diff.before'
  | 'diff.after'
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
  | 'details.decideHint';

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
  'preview.cropName',
  'preview.cropCaption',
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
