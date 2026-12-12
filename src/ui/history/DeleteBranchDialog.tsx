import { useEffect, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { commitSubject, shortHash } from '../../storage/git/history';
import { hasUnreached, type DeletePlan } from '../../storage/git/branchDelete';
import type { DeleteOutcome, GitHistory } from '../../store/gitHistory';
import { writeClipboardText } from '../../utils/clipboard';
import { Button, Choice } from '../controls';
import { Dialog } from '../Dialog';
import { deleteRefusalText, remoteDeleteCommand } from './branchText';
import { Command } from './MergeInTerminalDialog';

// The delete dialogs (stage #5063, BR5, decisions 8 to 10 and 25). The picker plans first
// (`history.planDelete`, which needs no permission) and hands the outcome to `DeleteFlow` as `initial`.
// A branch other branches reach gets the plain confirmation (Cancel focused); one with commits only it
// reaches gets the danger notice: the commits, the tip hash with Copy and a **Delete anyway** checkbox
// that enables **Delete**. `deleteBranch` is called from the Delete click, so the write permission
// prompt has its user activation. Published for the script: `data-delete-branch-dialog` (with
// `data-delete-unreached`, the count of commits only the branch reaches), `data-delete-anyway`.

const LISTED = 10;
const ignore = (): void => undefined;

export function useSubjects(
  history: GitHistory,
  hashes: readonly string[],
): ReadonlyMap<string, string> {
  const [subjects, setSubjects] = useState<ReadonlyMap<string, string>>(new Map());
  const key = hashes.join(',');
  useEffect(() => {
    let alive = true;
    void (async () => {
      const repo = history.repo();
      if (repo === null) return;
      const found = new Map<string, string>();
      for (const hash of hashes) {
        try {
          const commit = await repo.readCommit(hash);
          if (commit !== null) found.set(hash, commitSubject(commit.message));
        } catch {
          // A commit the app cannot read keeps its hash only.
        }
      }
      if (alive) setSubjects(found);
    })();
    return () => {
      alive = false;
    };
    // `hashes` follows `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, key]);
  return subjects;
}

function CopyTip({ hash }: { readonly hash: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      data-delete-copy-tip
      onClick={() => {
        void writeClipboardText(hash).then(setDone, () => setDone(false));
      }}
    >
      {done ? t('history.delete.tipCopied') : t('history.delete.copyTip')}
    </Button>
  );
}

function moreText(plan: DeletePlan): string | null {
  const { commits, capped, cut } = plan.unreached;
  if (capped || cut) return t('history.delete.moreUnknown');
  const extra = commits.length - LISTED;
  return extra > 0 ? t('history.delete.more', { count: extra }) : null;
}

function Unreached({
  history,
  plan,
}: {
  readonly history: GitHistory;
  readonly plan: DeletePlan;
}) {
  const shown = plan.unreached.commits.slice(0, LISTED);
  const subjects = useSubjects(history, shown);
  const more = moreText(plan);
  return (
    <>
      <p>{t('history.delete.danger', { name: plan.name })}</p>
      <p class="muted">{t('history.delete.commits', { name: plan.name })}</p>
      <ul class="commit-files" role="list">
        {shown.map((hash) => (
          <li key={hash} class="commit-file" data-delete-commit={hash}>
            <code>{shortHash(hash)}</code> {subjects.get(hash) ?? ''}
          </li>
        ))}
      </ul>
      {more !== null && <p class="muted perspective-hint">{more}</p>}
      <p class="muted">{t('history.delete.tip', { name: plan.name })}</p>
      <div class="merge-command">
        <pre class="merge-code" data-delete-tip>
          {plan.tip}
        </pre>
        <CopyTip hash={plan.tip} />
      </div>
    </>
  );
}

function Failure({
  text,
  command,
}: {
  readonly text: string;
  readonly command?: string | null;
}) {
  return (
    <>
      <p class="field-error" role="alert" data-delete-failure>
        {text}
      </p>
      {command != null && (
        <>
          <p class="muted">{t('history.delete.refusal.copy')}</p>
          <Command command={command} />
        </>
      )}
    </>
  );
}

/** The text a `deleteBranch` outcome that did not delete says, with the terminal command when one helps. */
function failureOf(
  outcome: DeleteOutcome,
  name: string,
): { readonly text: string; readonly command: string | null } | null {
  switch (outcome.status) {
    case 'deleted':
    case 'plan':
      return null;
    case 'refused': {
      const found = deleteRefusalText(outcome.refusal, name);
      return { text: found.reason, command: found.command };
    }
    case 'unreached':
      return { text: t('history.delete.fail.changed'), command: null };
    case 'missing':
      return { text: t('history.delete.fail.missing'), command: null };
    case 'permission':
      return { text: t('history.switch.fail.permission'), command: null };
    case 'error':
      return { text: t('history.delete.fail.error'), command: null };
  }
}

function ConfirmDialog({
  history,
  plan,
  onClose,
}: {
  readonly history: GitHistory;
  readonly plan: DeletePlan;
  readonly onClose: () => void;
}) {
  const danger = hasUnreached(plan);
  const [anyway, setAnyway] = useState(false);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof failureOf>>(null);
  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  const run = (): void => {
    if (running || (danger && !anyway)) return;
    setRunning(true);
    setFailure(null);
    const settle = (outcome: DeleteOutcome): void => {
      setRunning(false);
      if (outcome.status === 'deleted') onClose();
      else setFailure(failureOf(outcome, plan.name));
    };
    void history
      .deleteBranch(plan.name, anyway, plan.tip)
      .then(settle, () => settle({ status: 'error' }));
  };
  return (
    <Dialog
      title={t('history.delete.title', { name: plan.name })}
      onCancel={running ? ignore : onClose}
      actions={
        <>
          <Button autofocus disabled={running} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={running || (danger && !anyway)}
            data-delete-confirm
            onClick={run}
          >
            {t('history.delete.confirm')}
          </Button>
        </>
      }
    >
      <div
        class="switch-dialog"
        data-delete-branch-dialog={danger ? 'danger' : 'plain'}
        data-delete-unreached={plan.unreached.commits.length}
      >
        {danger ? (
          <Unreached history={history} plan={plan} />
        ) : (
          <p>{t('history.delete.plain', { name: plan.name })}</p>
        )}
        {danger && (
          <Choice
            data-delete-anyway
            label={t('history.delete.anyway')}
            checked={anyway}
            disabled={running}
            onChange={(e) => setAnyway(e.currentTarget.checked)}
          />
        )}
        <p class="muted">{t('history.delete.remote')}</p>
        <Command command={remoteDeleteCommand(plan.name, plan.remote)} />
        {failure !== null && <Failure text={failure.text} command={failure.command} />}
      </div>
    </Dialog>
  );
}

function RefusalDialog({
  name,
  outcome,
  onClose,
}: {
  readonly name: string;
  readonly outcome: DeleteOutcome;
  readonly onClose: () => void;
}) {
  const failure = failureOf(outcome, name) ?? {
    text: t('history.delete.fail.error'),
    command: null,
  };
  return (
    <Dialog
      title={t('history.delete.refusal.title', { branch: name })}
      onCancel={onClose}
      actions={
        <Button variant="primary" autofocus onClick={onClose}>
          {t('common.close')}
        </Button>
      }
    >
      <div class="switch-dialog" data-delete-branch-dialog="refused">
        <Failure text={failure.text} command={failure.command} />
      </div>
    </Dialog>
  );
}

/**
 * The delete dialog for `outcome`, the answer of `history.planDelete`: the confirmation for a `plan`,
 * why it refuses for anything else. Calls `onClose` when the delete ended or the person gave up.
 */
export function DeleteFlow({
  history,
  name,
  initial,
  onClose,
}: {
  readonly history: GitHistory;
  readonly name: string;
  readonly initial: DeleteOutcome;
  readonly onClose: () => void;
}) {
  if (initial.status === 'plan') {
    return <ConfirmDialog history={history} plan={initial.plan} onClose={onClose} />;
  }
  return <RefusalDialog name={name} outcome={initial} onClose={onClose} />;
}
