import { useState } from 'preact/hooks';
import { t } from '../i18n';
import { Button } from './controls';
import { Dialog } from './Dialog';
import { useEditor } from './EditorContext';

// Confirmation of a notice pill's dismissal (stage #5127, LM7, decision 37). The canvas click sets `ui.pendingNotice`;
// "Dismiss" runs the notice's own `dismiss` (one undo entry: `Ctrl+Z` brings the notice back); "Cancel" and Esc change
// nothing. "Cancel" has the focus.

export function DismissNoticeDialog() {
  const { ui, session } = useEditor();
  const pending = ui.pendingNotice.value;
  const [failed, setFailed] = useState(false);
  if (!pending) return null;
  const close = () => {
    setFailed(false);
    ui.pendingNotice.value = null;
  };
  const confirm = () => {
    if (pending.dismiss(session.perspectiveActions).ok) close();
    else setFailed(true);
  };
  return (
    <Dialog
      title={t('notice.dismiss.title')}
      alert
      onCancel={close}
      actions={
        <>
          <Button autofocus onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={confirm}>
            {t('notice.dismiss.confirm')}
          </Button>
        </>
      }
    >
      <p>{t('notice.dismiss.body')}</p>
      {failed && (
        <p class="field-error" role="alert">
          {t('notice.dismiss.failed')}
        </p>
      )}
    </Dialog>
  );
}
