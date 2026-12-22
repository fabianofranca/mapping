import { useEffect } from 'preact/hooks';
import { t } from '../../i18n';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { useEditor } from '../EditorContext';
import { proposalKey } from './mergeText';
import { sideName } from './replacementRows';
import { applyAskOf } from './replacementUi';

// The confirmation before Apply (stage #3206, RV7, decision 13): a replacement whose creation is
// accepted and whose removal is rejected leaves the new marking inside the one that was kept. It
// lists those pairs; Apply anyway goes on, Back applies nothing. It never blocks.

export function ReplacementApplyDialog() {
  const { review, store } = useEditor();
  const ask = applyAskOf(review).value;
  // The bar leaves with the question open: it is answered "Back", never left hanging.
  useEffect(() => () => applyAskOf(review).peek()?.resolve(false), [review]);
  if (!ask) return null;
  const current = store.committed.value;
  const preview = review.derived.fullPreview.value;
  const warnings = review.derived.replacementWarnings.value;
  return (
    <Dialog
      title={t('review.replacementApply.title')}
      onCancel={() => ask.resolve(false)}
      actions={
        <div class="exit-review-actions">
          <Button onClick={() => ask.resolve(false)}>
            {t('review.replacementApply.back')}
          </Button>
          <Button variant="primary" onClick={() => ask.resolve(true)}>
            {t('review.replacementApply.apply')}
          </Button>
        </div>
      }
    >
      <p>{t('review.replacementApply.text')}</p>
      <ul class="exit-review-summary">
        {warnings.map((w) => (
          <li key={w.pair.removed}>
            {t(proposalKey(review.derived.proposal.value, 'replacement.warning'), {
              new: sideName({ project: preview, id: w.newId }),
              old: sideName({ project: current, id: w.oldId }),
            })}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
