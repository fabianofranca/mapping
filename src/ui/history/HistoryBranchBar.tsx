import { useState } from 'preact/hooks';
import { t } from '../../i18n';
import { shortHash } from '../../storage/git/history';
import type { GitHistory } from '../../store/gitHistory';
import { Button, IconButton } from '../controls';
import { Icon } from '../icons';
import { MergeBranchDialog } from './MergeBranchDialog';
import { NewBranchDialog } from './NewBranchDialog';

// The branch strip of the History window (stage #4763, GW2): the branch `HEAD` is on, Refresh and
// the write actions. It publishes `data-history-branch` (the branch's short name, or `detached`)
// and `data-history-head` (the full hash of the commit) for the tests and the tester.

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
  onNew,
  onMerge,
}: {
  readonly onNew: () => void;
  readonly onMerge: () => void;
}) {
  return (
    <>
      <Button size="sm" onClick={onNew}>
        <Icon name="branch" />
        {t('history.branch.new')}
      </Button>
      <Button size="sm" data-history-merge onClick={onMerge}>
        <Icon name="merge" />
        {t('history.branch.merge')}
      </Button>
    </>
  );
}

export function HistoryBranchBar({ history }: { readonly history: GitHistory }) {
  const [dialog, setDialog] = useState<'new' | 'merge' | null>(null);
  const branch = history.branch.value;
  return (
    <div
      class="history-branch-bar"
      data-history-branch={branch?.name ?? 'detached'}
      data-history-head={branch?.hash ?? ''}
    >
      <BranchInfo history={history} />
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
            onNew={() => setDialog('new')}
            onMerge={() => setDialog('merge')}
          />
        )}
      </div>
      {dialog === 'new' && (
        <NewBranchDialog history={history} onClose={() => setDialog(null)} />
      )}
      {dialog === 'merge' && (
        <MergeBranchDialog history={history} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
