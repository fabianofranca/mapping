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
      <Button size="sm" disabled={blocked} title={title} data-history-merge onClick={onMerge}>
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

export function HistoryBranchBar({ history }: { readonly history: GitHistory }) {
  const [dialog, setDialog] = useState<BranchDialog>(null);
  const branch = history.branch.value;
  const blocked = history.branchActionsBlocked.value;
  // Prepare merge: a merge with no conflict goes straight to the commit; one with conflicts opens its review.
  const prepared = (noConflict: boolean, proposalId: string | null): void => {
    if (noConflict) setDialog('commit');
    else {
      setDialog(null);
      if (proposalId !== null) openMergeReview(openProject.value, proposalId);
    }
  };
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
      {dialog === 'new' && (
        <NewBranchDialog history={history} onClose={() => setDialog(null)} />
      )}
      {dialog === 'merge' && (
        <MergeBranchDialog
          history={history}
          onPrepared={prepared}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'commit' && (
        <CommitDialog history={history} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
