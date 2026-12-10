import { t, type TranslationKey } from '../../i18n';
import type { GitWriteRefusal } from '../../storage/git/errors';
import type { IncompleteStep } from '../../store/gitMerge';

// Texts the merge dialogs and the merge notice share (stage #4763, GW4 and GW5).

/** Why the writer refused a merge step, in the user's words. */
export function repoRefusalText(refusal: GitWriteRefusal): string {
  switch (refusal.kind) {
    case 'locked':
      return t('history.merge.refused.locked', { file: refusal.file });
    case 'ref-moved':
      return t('history.merge.refused.ref-moved');
    case 'index-changed':
      return t('history.merge.refused.index-changed');
    case 'unsupported-write':
      return t('history.merge.refused.unsupported', { reason: refusal.reason });
  }
}

/** The step of a merge that did not finish. */
export function incompleteStepText(step: IncompleteStep): string {
  return t(`history.merge.incompleteStep.${step}` as TranslationKey);
}
