import type { TranslationKey } from '../../i18n';
import type { Project } from '../../model';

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

/** The key of a text: the merge variant on a merge proposal, the ordinary one otherwise. */
export function reviewKey(merge: boolean, name: MergeWorded): TranslationKey {
  return merge ? `review.merge.${name}` : `review.${name}`;
}

/** The same, for a caller that holds the proposal (the pure helpers) rather than the hook's flag. */
export function proposalKey(
  p: { readonly merge?: unknown } | null | undefined,
  name: MergeWorded,
): TranslationKey {
  return reviewKey(isMergeProposal(p), name);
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
