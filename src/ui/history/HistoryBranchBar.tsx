import { useState } from 'preact/hooks';
import { openMergeReview } from '../../app/historyView';
import { openProject } from '../../app/controller';
import { t } from '../../i18n';
import { shortHash } from '../../storage/git/history';
import type { GitHistory } from '../../store/gitHistory';
import { Button, IconButton } from '../controls';
import { Icon } from '../icons';
import { Flag } from '../review/Flag';
import { CommitDialog } from './CommitDialog';
import { MergeBranchDialog } from './MergeBranchDialog';
import { NewBranchDialog } from './NewBranchDialog';

// The branch strip of the History window (stage #4763, GW2): the branch `HEAD` is on, Refresh and
// the write actions. It publishes `data-history-branch` (the branch's short name, or `detached`)
// and `data-history-head` (the full hash of the commit) for the tests and the tester. While a merge
// is in progress (stage #4763, GW5, decision 28) the strip carries `data-merge-in-progress` and the
// badge, and New branch… and Merge branch… are disabled.

/** The strip's title: the branch name, or where `HEAD` is detached. */
function branchTitle(name: string | null, hash: string | null): string {
  if (name !== null) return name;
  return t('history.branch.detached', { hash: hash === null ? '' : shortHash(hash) });
}

function BranchInfo({ history }: { readonly history: GitHistory }) {
  const branch = history.branch.value;
  const name = branch?.name ?? null;
  const hash = branch?.hash ?? null;
  return (
    <div class="history-branch-info">
      <span class="history-branch-name">
        <Icon name="branch" />
        <strong>{branchTitle(name, hash)}</strong>
      </span>
      {name !== null && hash !== null && (
        <span class="muted history-branch-caption">
          {t('history.branch.current', { hash: shortHash(hash) })}
        </span>
      )}
    </div>
  );
}

/** New branch… and Merge branch…: only where the app can write. */
function WriteActions({
  blocked,
  onNew,
  onMerge,
}: {
  readonly blocked: boolean;
  readonly onNew: () => void;
  readonly onMerge: () => void;
}) {
  const title = blocked ? t('history.branch.blocked') : undefined;
  return (
    <>
      <Button size="sm" disabled={blocked} title={title} onClick={onNew}>
        <Icon name="branch" />
        {t('history.branch.new')}
      </Button>
      <Button
        size="sm"
        disabled={blocked}
        title={title}
        data-history-merge
        onClick={onMerge}
      >
        <Icon name="merge" />
        {t('history.branch.merge')}
      </Button>
    </>
  );
}

function MergeBadge() {
  return (
    <span class="history-merge-badge" data-merge-badge>
      <Flag tone="warn" icon="merge">
        {t('history.branch.mergeInProgress')}
      </Flag>
    </span>
  );
}

type BranchDialog = 'new' | 'merge' | 'commit' | null;

function BranchDialogs({
  history,
  dialog,
  prepared,
  close,
}: {
  readonly history: GitHistory;
  readonly dialog: BranchDialog;
  readonly prepared: (noConflict: boolean, proposalId: string | null) => void;
  readonly close: () => void;
}) {
  return (
    <>
      {dialog === 'new' && <NewBranchDialog history={history} onClose={close} />}
      {dialog === 'merge' && (
        <MergeBranchDialog history={history} onPrepared={prepared} onClose={close} />
      )}
      {dialog === 'commit' && <CommitDialog history={history} onClose={close} />}
    </>
  );
}

/** The open dialog; a merge with no conflict goes straight to the commit, one with conflicts to its review. */
function useBranchDialog() {
  const [dialog, setDialog] = useState<BranchDialog>(null);
  const prepared = (noConflict: boolean, proposalId: string | null): void => {
    if (noConflict) setDialog('commit');
    else {
      setDialog(null);
      if (proposalId !== null) openMergeReview(openProject.value, proposalId);
    }
  };
  return { dialog, setDialog, prepared };
}

export function HistoryBranchBar({ history }: { readonly history: GitHistory }) {
  const { dialog, setDialog, prepared } = useBranchDialog();
  const branch = history.branch.value;
  const blocked = history.branchActionsBlocked.value;
  return (
    <div
      class="history-branch-bar"
      data-merge-in-progress={blocked ? '' : undefined}
      data-history-branch={branch?.name ?? 'detached'}
      data-history-head={branch?.hash ?? ''}
    >
      <BranchInfo history={history} />
      {blocked && <MergeBadge />}
      <div class="history-branch-actions">
        <IconButton
          icon="refresh"
          label={t('history.refresh')}
          disabled={history.refreshing.value}
          data-history-refresh
          onClick={() => void history.refresh({ force: true })}
        />
        {history.canWrite.value && (
          <WriteActions
            blocked={blocked}
            onNew={() => setDialog('new')}
            onMerge={() => setDialog('merge')}
          />
        )}
      </div>
      <BranchDialogs
        history={history}
        dialog={dialog}
        prepared={prepared}
        close={() => setDialog(null)}
      />
    </div>
  );
}
