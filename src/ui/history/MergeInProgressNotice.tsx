import { useState } from 'preact/hooks';
import { openMergeReview } from '../../app/historyView';
import { openProject } from '../../app/controller';
import { t } from '../../i18n';
import type { DiscardMergeResult, GitHistory } from '../../store/gitHistory';
import { showToast } from '../../store/ui';
import { Button } from '../controls';
import { Dialog } from '../Dialog';
import { useOptionalEditor } from '../EditorContext';
import { Icon } from '../icons';
import { Notice } from '../Notice';
import { incompleteStepText, repoRefusalText } from './mergeText';

// The merge in progress, in the History window (stage #4763, GW5, decisions 28, 29 and 31): "The
// merge of <branch> is not committed yet", with Commit merge… and, for the app's own merge, Discard
// merge behind a confirmation. A merge started in the terminal has no Discard: it says how to abort
// it there. It publishes `data-merge-notice` (`own` or `terminal`) on its root, `data-merge-commit`,
// `data-merge-review` (Review merge, with a proposal) and `data-merge-discard` on the buttons, and `data-merge-discard-failure` on a failure.

/** Why Discard did not finish, in the user's words; `null` when it did. */
export function discardFailureText(result: DiscardMergeResult): string | null {
  switch (result.status) {
    case 'discarded':
      return null;
    case 'permission':
      return t('history.mergeNotice.fail.permission');
    case 'not-own':
      return t('history.mergeNotice.fail.notOwn');
    case 'refused':
      return repoRefusalText(result.refusal);
    case 'busy':
      return t('history.mergeNotice.fail.busy');
    case 'incomplete':
      return t('history.mergeNotice.fail.incomplete', {
        step: incompleteStepText(result.step),
      });
    case 'error':
      return t('history.mergeNotice.fail.error');
  }
}

const ignore = (): void => undefined;

function ConfirmDiscard({
  running,
  onConfirm,
  onCancel,
}: {
  readonly running: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <Dialog
      title={t('history.mergeNotice.confirmTitle')}
      alert
      onCancel={running ? ignore : onCancel}
      actions={
        <>
          <Button disabled={running} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={running}
            data-merge-discard-confirm
            onClick={onConfirm}
          >
            {t('history.mergeNotice.discard')}
          </Button>
        </>
      }
    >
      <p>{t('history.mergeNotice.confirmText')}</p>
    </Dialog>
  );
}

/** Discard merge: the confirmation, then `git merge --abort`; the failure stays beside the button. */
export function DiscardMergeButton({ history }: { readonly history: GitHistory }) {
  const ui = useOptionalEditor()?.ui;
  const [asking, setAsking] = useState(false);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  const confirm = (): void => {
    setRunning(true);
    setFailure(null);
    const done = (result: DiscardMergeResult): void => {
      setRunning(false);
      setAsking(false);
      const text = discardFailureText(result);
      setFailure(text);
      if (text === null && ui) showToast(ui, t('history.mergeNotice.discarded'));
    };
    void history.discardMerge().then(done, () => done({ status: 'error' }));
  };
  return (
    <>
      <Button size="sm" data-merge-discard onClick={() => setAsking(true)}>
        {t('history.mergeNotice.discard')}
      </Button>
      {failure !== null && (
        <p class="field-error" role="alert" data-merge-discard-failure>
          {failure}
        </p>
      )}
      {asking && (
        <ConfirmDiscard
          running={running}
          onConfirm={confirm}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
}

/** Review merge: opens the review of the merge's proposal (stage #5229, RV6, D37). */
function ReviewMergeButton({ proposalId }: { readonly proposalId: string }) {
  return (
    <Button
      size="sm"
      data-merge-review
      onClick={() => openMergeReview(openProject.value, proposalId)}
    >
      <Icon name="proposal" />
      {t('history.mergeNotice.review')}
    </Button>
  );
}

function TerminalHelp() {
  return (
    <>
      <p>{t('history.mergeNotice.terminal')}</p>
      <p class="muted">{t('history.mergeNotice.terminalWhy')}</p>
    </>
  );
}

/**
 * The merge proposal Review merge opens, only while its folder is still in the open project's list
 * (#5291, decision 18 of #5290): Conclude merge… removes it, and a canceled commit dialog leaves the
 * merge with no proposal to open.
 */
function reviewableProposalId(proposalId: string | null): string | null {
  if (proposalId === null) return null;
  const list = openProject.value?.session.proposals.list.value;
  return list?.some((p) => p.id === proposalId) ? proposalId : null;
}

export function MergeInProgressNotice({
  history,
  onCommit,
}: {
  readonly history: GitHistory;
  readonly onCommit: () => void;
}) {
  const merge = history.mergeInProgress.value;
  if (merge === null) return null;
  const reviewId = reviewableProposalId(merge.proposalId);
  return (
    <div
      class="merge-notice"
      data-merge-notice={merge.ownMerge ? 'own' : 'terminal'}
      data-merge-proposal={merge.proposalId ?? undefined}
    >
      <Notice
        tone="warning"
        size="sm"
        icon="merge"
        title={t('history.mergeNotice.title', { branch: merge.branchLabel })}
        actions={
          <>
            {reviewId !== null && <ReviewMergeButton proposalId={reviewId} />}
            <Button size="sm" variant="primary" data-merge-commit onClick={onCommit}>
              <Icon name="check" />
              {t('history.mergeNotice.commit')}
            </Button>
            {merge.ownMerge && <DiscardMergeButton history={history} />}
          </>
        }
      >
        {merge.ownMerge ? <p>{t('history.mergeNotice.text')}</p> : <TerminalHelp />}
      </Notice>
    </div>
  );
}
