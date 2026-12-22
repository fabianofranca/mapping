import { t } from '../../i18n';
import { useEditor } from '../EditorContext';
import { Notice } from '../Notice';
import { Button } from '../controls';

/**
 * The one-line "new conflicts" notice of a review, with the button that goes to them and the X.
 * The Proposals window draws it for an agent proposal and Changes for a merge (decision 45 of
 * stage #5731); where the button goes and where the focus lands are the caller's.
 */
export function StaleConflicts({
  onShow,
  onDismiss,
}: {
  readonly onShow: () => void;
  readonly onDismiss: () => void;
}) {
  const { review } = useEditor();
  const count = review.staleNotice.value.size;
  if (count === 0) return null;
  return (
    <Notice
      tone="warning"
      size="line"
      hint={`${t('review.stale.title')} ${t('review.stale.text', { count })}`}
      actions={
        <Button size="sm" aria-label={t('review.stale.show', { count })} onClick={onShow}>
          {t('review.stale.showShort')}
        </Button>
      }
      onDismiss={onDismiss}
    >
      {t('review.stale.short', { count })}
    </Notice>
  );
}
