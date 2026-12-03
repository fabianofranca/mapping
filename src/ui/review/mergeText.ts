import type { TranslationKey } from '../../i18n';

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
