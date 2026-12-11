import { t } from '../../i18n';
import { shortHash } from '../../storage/git/history';
import type { GitHistory } from '../../store/gitHistory';
import { Button, IconButton } from '../controls';
import { Icon } from '../icons';
import { Flag } from '../review/Flag';
import { BranchPickerHost, useBranchPicker } from './BranchPicker';
import { BranchDialogs, useBranchDialog } from './useBranchDialog';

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

function BranchInfo({
  history,
  picker,
}: {
  readonly history: GitHistory;
  readonly picker: ReturnType<typeof useBranchPicker>;
}) {
  const branch = history.branch.value;
  const name = branch?.name ?? null;
  const hash = branch?.hash ?? null;
  return (
    <div class="history-branch-info">
      <span class="history-branch-name">
        <Button
          variant="ghost"
          size="sm"
          buttonRef={picker.anchorRef}
          title={t('history.picker.open', { name: branchTitle(name, hash) })}
          {...picker.triggerProps}
        >
          <Icon name="branch" />
          <strong>{branchTitle(name, hash)}</strong>
        </Button>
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
  busy,
  onNew,
  onMerge,
}: {
  readonly blocked: boolean;
  /** A switch is writing the folder. */
  readonly busy: boolean;
  readonly onNew: () => void;
  readonly onMerge: () => void;
}) {
  const title = blocked ? t('history.branch.blocked') : undefined;
  return (
    <>
      <Button size="sm" disabled={blocked || busy} title={title} onClick={onNew}>
        <Icon name="branch" />
        {t('history.branch.new')}
      </Button>
      <Button
        size="sm"
        disabled={blocked || busy}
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

/** The progress line of a switch (decision 18): which branch and how many files are written. */
function SwitchProgressLine({ history }: { readonly history: GitHistory }) {
  const progress = history.switching.value;
  if (progress === null) return null;
  return (
    <span class="muted history-switch-progress" role="status" data-switch-progress>
      {t('history.picker.progress', {
        branch: progress.branch,
        done: progress.done,
        total: progress.total,
      })}
    </span>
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

export function HistoryBranchBar({ history }: { readonly history: GitHistory }) {
  const { dialog, open, close, prepared } = useBranchDialog();
  const branch = history.branch.value;
  const switching = history.switching.value !== null;
  const blocked = history.branchActionsBlocked.value;
  const picker = useBranchPicker();
  return (
    <div
      class="history-branch-bar"
      data-merge-in-progress={blocked ? '' : undefined}
      data-history-branch={branch?.name ?? 'detached'}
      data-history-head={branch?.hash ?? ''}
    >
      <BranchInfo history={history} picker={picker} />
      <SwitchProgressLine history={history} />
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
            busy={switching}
            onNew={() => open('new')}
            onMerge={() => open('merge')}
          />
        )}
      </div>
      <BranchPickerHost
        history={history}
        open={picker.open}
        onClose={picker.close}
        anchorRef={picker.anchorRef}
      />
      <BranchDialogs
        history={history}
        dialog={dialog}
        prepared={prepared}
        close={close}
      />
    </div>
  );
}
