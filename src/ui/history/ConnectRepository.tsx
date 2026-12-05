import { useEffect, useRef } from 'preact/hooks';
import { t } from '../../i18n';
import type { GitHistory, HistoryConnection } from '../../store/gitHistory';
import { Button } from '../controls';
import { focusLost } from './focusLost';

// What the History window says when the repository is not (yet) readable (stage #3219, GH4,
// decisions 1, 2 and 14): looking for it, no repository (Connect repository…), the permission to
// renew (Allow reading the repository), the notices of a folder the app cannot use and, for an
// error, Try again (stage #3742, decision 6).

/** The notice's text key for each state that is not `ready`. */
function noticeKey(state: HistoryConnection): Parameters<typeof t>[0] {
  switch (state.status) {
    case 'idle':
    case 'connecting':
      return 'history.connecting';
    case 'no-folder':
      return 'history.noFolder';
    case 'permission':
      return 'history.allowBody';
    case 'no-repo':
      return 'history.noRepo';
    case 'not-inside':
      return 'history.notInside';
    case 'unsupported':
      return `history.unsupported.${state.reason}`;
    default:
      return 'history.error';
  }
}

export function ConnectRepository({ history }: { readonly history: GitHistory }) {
  const state = history.connection.value;
  const waiting = state.status === 'idle' || state.status === 'connecting';
  const retry = useRef<HTMLButtonElement>(null);
  // Refresh (or the rows) left the DOM for this notice: the focus goes to Try again, never to `body`.
  useEffect(() => {
    if (state.status === 'error' && focusLost()) retry.current?.focus();
  }, [state.status]);
  return (
    <div class="history-notice" data-history-state={state.status}>
      <p role={waiting ? 'status' : undefined}>{t(noticeKey(state))}</p>
      {state.status === 'permission' && (
        <Button variant="primary" onClick={() => void history.allow()}>
          {t('history.allow')}
        </Button>
      )}
      {state.status === 'error' && (
        <Button
          variant="primary"
          buttonRef={retry}
          onClick={() => void history.refresh({ force: true })}
        >
          {t('history.retry')}
        </Button>
      )}
      {!waiting && state.status !== 'permission' && (
        <Button onClick={() => void history.pick()}>{t('history.connect')}</Button>
      )}
    </div>
  );
}
