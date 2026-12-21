import { t } from '../../i18n';
import { Button } from '../controls';
import { useProjectHistory } from '../history/useMergeInProgress';
import { Notice } from '../Notice';

// The notice over the canvas for the merge reviews that ended while the repository could not be read
// (stage #5290, B2, decision 16): it shows while the History keeps such reviews and is not `ready`, with
// the button that reconnects. It publishes `data-connect-to-conclude` on its root.

export function ConnectToConcludeNotice() {
  const history = useProjectHistory();
  if (history === null || history.pendingConclusions.value.length === 0) return null;
  const status = history.connection.value.status;
  if (status === 'ready') return null;
  const waiting = status === 'idle' || status === 'connecting';
  const allow = status === 'permission';
  return (
    <div class="canvas-corner canvas-corner-start" data-canvas-obstacle="children">
      <div data-connect-to-conclude>
        <Notice
          tone="info"
          size="sm"
          icon="merge"
          actions={
            waiting ? undefined : (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void (allow ? history.allow() : history.pick())}
              >
                {allow
                  ? t('review.connectToConclude.allow')
                  : t('review.connectToConclude.connect')}
              </Button>
            )
          }
        >
          {t('review.connectToConclude.text')}
        </Notice>
      </div>
    </div>
  );
}
