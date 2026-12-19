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
  if (!pending) return null;
  const close = () => {
    ui.pendingNotice.value = null;
  };
  const confirm = () => {
    pending.dismiss(session.perspectiveActions);
    close();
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
    </Dialog>
  );
}
