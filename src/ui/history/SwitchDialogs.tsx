import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import { branchNameError } from '../../storage/git/branches';
import { shortHash } from '../../storage/git/history';
import type { SwitchPlan, UncommittedChange } from '../../storage/git/switchPlan';
import type { GitHistory } from '../../store/gitHistory';
import type {
  DetachedCommits,
  SwitchChoice,
  SwitchOutcome,
  SwitchTargetRef,
} from '../../store/gitSwitch';
import { Button, Choice, TextField } from '../controls';
import { Dialog } from '../Dialog';
import { useOptionalEditor } from '../EditorContext';
import { branchNameMessage } from './branchNameMessage';
import { refusalText, switchFailureText } from './branchText';
import { CommitDialog } from './CommitDialog';
import { useSubjects } from './DeleteBranchDialog';
import { Command, shellWord } from './MergeInTerminalDialog';

// The switch dialogs (stage #5063, BR4, decisions 3, 5, 7 and 10). The caller (the picker, the notice's
// Back) makes the first `switchBranch` call from its own click, because the write permission prompt
// needs the click's user activation, and hands the outcome to `SwitchFlow` as `initial`. The flow shows
// the dialog that outcome asks for and calls `switchBranch` again from each dialog button, so every
// call is made from a click too. It publishes `data-switch-dialog` on each dialog's body and
// `data-switch-choice` on each choice of the uncommitted changes dialog.

/** `switchBranch` has finished, whatever it did: the flow ends. */
const FINAL = new Set<SwitchOutcome['status']>(['switched', 'closed', 'current']);
/** The outcomes that ask something or refuse: each has its dialog. */
const DIALOG = new Set<SwitchOutcome['status']>([
  'changes',
  'detached',
  'project-missing',
  'refused',
]);

const ignore = (): void => undefined;

/** The branch as the person names it: `feature`, or `origin/fix` for a remote-tracking one. */
export function targetLabel(target: SwitchTargetRef): string {
  return target.kind === 'local' ? target.name : `${target.remote}/${target.name}`;
}

interface Run {
  readonly stage: SwitchOutcome;
  readonly running: boolean;
  readonly failure: string | null;
  /** Calls `switchBranch` again, adding `delta` to what the person already decided. */
  readonly run: (delta: SwitchChoice) => void;
}

function useSwitchRun(
  history: GitHistory,
  target: SwitchTargetRef,
  initial: SwitchOutcome,
  onClose: () => void,
): Run {
  const [stage, setStage] = useState<SwitchOutcome>(initial);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(switchFailureText(initial));
  const decided = useRef<SwitchChoice>({});

  const settle = (outcome: SwitchOutcome, choice: SwitchChoice): void => {
    setRunning(false);
    if (FINAL.has(outcome.status)) {
      onClose();
      return;
    }
    if (DIALOG.has(outcome.status)) {
      decided.current = choice;
      setFailure(null);
      setStage(outcome);
      return;
    }
    setFailure(switchFailureText(outcome) ?? t('history.switch.fail.error'));
  };

  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  const run = (delta: SwitchChoice): void => {
    const choice = { ...decided.current, ...delta };
    setRunning(true);
    setFailure(null);
    void history.switchBranch(target, choice).then(
      (outcome) => settle(outcome, choice),
      () => settle({ status: 'error' }, choice),
    );
  };
  return { stage, running, failure, run };
}

interface DialogProps {
  readonly history: GitHistory;
  readonly target: SwitchTargetRef;
  readonly flow: Run;
  readonly onClose: () => void;
}

function Failure({ text }: { readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p class="field-error" role="alert" data-switch-failure>
      {text}
    </p>
  );
}

// ------------------------------------------------------------------------ uncommitted changes

type ChangesChoice = 'commit' | 'take-along' | 'discard';

interface CommitState {
  /** The paths the app's Commit takes inside the project; `null` until the plan is read. */
  readonly inside: ReadonlySet<string> | null;
  /** Something the app's Commit commits changed (a project file, or something staged). */
  readonly canCommit: boolean;
}

/** What the app's Commit would commit, to tell the project's files from the rest and enable Commit first. */
function useCommitState(history: GitHistory): CommitState {
  const [state, setState] = useState<CommitState>({ inside: null, canCommit: false });
  useEffect(() => {
    let live = true;
    void history.commitPlan().then(
      (result) => {
        if (!live) return;
        if (result.status !== 'plan')
          return setState({ inside: new Set(), canCommit: false });
        const { files, refusal } = result.plan;
        setState({
          inside: new Set(files.filter((f) => !f.outside).map((f) => f.path)),
          canCommit: refusal === null && files.length > 0,
        });
      },
      () => live && setState({ inside: new Set(), canCommit: false }),
    );
    return () => {
      live = false;
    };
  }, [history]);
  return state;
}

function ChangedFile({ change }: { readonly change: UncommittedChange }) {
  return (
    <li class="commit-file" data-switch-file={change.path}>
      <span class="commit-file-path" title={change.path}>
        {change.path}
      </span>
    </li>
  );
}

function Outside({ files }: { readonly files: readonly UncommittedChange[] }) {
  const [open, setOpen] = useState(false);
  if (files.length === 0) return null;
  const label =
    files.length === 1
      ? t('history.commit.outsideOne')
      : t('history.commit.outside', { count: files.length });
  return (
    <div class="commit-outside" data-switch-outside>
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      {open && (
        <ul class="commit-files" role="list">
          {files.map((c) => (
            <ChangedFile key={c.path} change={c} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChangedFiles({
  changes,
  inside,
}: {
  readonly changes: readonly UncommittedChange[];
  readonly inside: ReadonlySet<string> | null;
}) {
  const mine = changes.filter((c) => inside === null || inside.has(c.path));
  const rest = changes.filter((c) => inside !== null && !inside.has(c.path));
  return (
    <>
      <ul class="commit-files" role="list">
        {mine.map((c) => (
          <ChangedFile key={c.path} change={c} />
        ))}
      </ul>
      <Outside files={rest} />
    </>
  );
}

function takeAlongReason(
  plan: SwitchPlan,
  target: SwitchTargetRef,
): { readonly text: string; readonly command: string } | null {
  if (plan.choices.takeAlong) return null;
  const branch = targetLabel(target);
  return {
    text: t('history.switch.takeAlong.disabled', {
      path: plan.blocking[0]?.path ?? '',
      branch,
    }),
    command: `git switch --merge ${shellWord(target.name)}`,
  };
}

function ChoiceExtra({
  kind,
  plan,
  target,
  commit,
}: {
  readonly kind: ChangesChoice;
  readonly plan: SwitchPlan;
  readonly target: SwitchTargetRef;
  readonly commit: CommitState;
}) {
  if (kind === 'commit' && commit.inside !== null && !commit.canCommit) {
    return <p class="muted perspective-hint">{t('history.switch.commit.disabled')}</p>;
  }
  if (kind === 'discard' && plan.choices.discard) {
    const count = plan.uncommitted.length;
    return (
      <p class="field-error" data-switch-discard-warning>
        {count === 1
          ? t('history.switch.discard.warningOne')
          : t('history.switch.discard.warning', { count })}
      </p>
    );
  }
  const reason = kind === 'take-along' ? takeAlongReason(plan, target) : null;
  if (reason === null) return null;
  return (
    <>
      <p class="muted perspective-hint">{reason.text}</p>
      <p class="muted perspective-hint">{t('history.switch.takeAlong.command')}</p>
      <Command command={reason.command} />
    </>
  );
}

const CHOICE_LABELS = {
  commit: 'history.switch.choice.commit',
  'take-along': 'history.switch.choice.takeAlong',
  discard: 'history.switch.choice.discard',
} as const;

const ACTION_LABELS = {
  commit: 'history.switch.action.commit',
  'take-along': 'history.switch.action.takeAlong',
  discard: 'history.switch.action.discard',
} as const;

function choiceEnabled(
  kind: ChangesChoice,
  plan: SwitchPlan,
  commit: CommitState,
): boolean {
  if (kind === 'commit') return commit.canCommit;
  return kind === 'take-along' ? plan.choices.takeAlong : plan.choices.discard;
}

function ChangesBody({
  plan,
  target,
  commit,
  selected,
  setSelected,
}: {
  readonly plan: SwitchPlan;
  readonly target: SwitchTargetRef;
  readonly commit: CommitState;
  readonly selected: ChangesChoice;
  readonly setSelected: (value: ChangesChoice) => void;
}) {
  return (
    <div class="switch-dialog" data-switch-dialog="changes">
      <p>{t('history.switch.changes.intro')}</p>
      <ChangedFiles changes={plan.uncommitted} inside={commit.inside} />
      <div class="switch-choices" role="radiogroup">
        {(['commit', 'take-along', 'discard'] as const).map((kind) => (
          <div class="switch-choice" key={kind}>
            <Choice
              type="radio"
              name="switch-choice"
              data-switch-choice={kind}
              label={t(CHOICE_LABELS[kind])}
              checked={selected === kind}
              disabled={!choiceEnabled(kind, plan, commit) && selected !== kind}
              onChange={() => setSelected(kind)}
            />
            <ChoiceExtra kind={kind} plan={plan} target={target} commit={commit} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ChangesDialog({
  plan,
  history,
  target,
  flow,
  onClose,
}: DialogProps & { readonly plan: SwitchPlan }) {
  const [selected, setSelected] = useState<ChangesChoice>('commit');
  const [committing, setCommitting] = useState(false);
  const commit = useCommitState(history);
  const allowed = choiceEnabled(selected, plan, commit);
  const act = (): void => {
    if (selected === 'commit') setCommitting(true);
    else flow.run({ changes: selected });
  };
  return (
    <>
      <Dialog
        title={t('history.switch.changes.title', { branch: targetLabel(target) })}
        size="md"
        onCancel={flow.running ? ignore : onClose}
        actions={
          <>
            <Button disabled={flow.running} onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button
              variant={selected === 'discard' ? 'danger' : 'primary'}
              disabled={flow.running || !allowed}
              onClick={act}
            >
              {t(ACTION_LABELS[selected])}
            </Button>
          </>
        }
      >
        <ChangesBody
          plan={plan}
          target={target}
          commit={commit}
          selected={selected}
          setSelected={setSelected}
        />
        <Failure text={flow.failure} />
      </Dialog>
      {committing && (
        <CommitDialog
          history={history}
          onClose={() => setCommitting(false)}
          onCommitted={() => flow.run({})}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------------------------- the rest

function MissingDialog({ target, flow, onClose }: DialogProps) {
  const project =
    useOptionalEditor()?.store.project.peek()?.project.name ??
    t('history.switch.missing.thisProject');
  const branch = targetLabel(target);
  return (
    <Dialog
      title={t('history.switch.missing.title', { branch })}
      onCancel={flow.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={flow.running} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={flow.running}
            onClick={() => flow.run({ acceptMissingProject: true })}
          >
            {t('history.switch.missing.confirm')}
          </Button>
        </>
      }
    >
      <div class="switch-dialog" data-switch-dialog="project-missing">
        <p>{t('history.switch.missing.body', { project, branch })}</p>
        <Failure text={flow.failure} />
      </div>
    </Dialog>
  );
}

const LISTED = 10;

function moreText(commits: DetachedCommits): string | null {
  if (commits.more) return t('history.switch.detached.moreUnknown');
  const extra = commits.hashes.length - LISTED;
  return extra > 0 ? t('history.switch.detached.more', { count: extra }) : null;
}

function DetachedBody({
  history,
  commits,
  name,
  setName,
  message,
}: {
  readonly history: GitHistory;
  readonly commits: DetachedCommits;
  readonly name: string;
  readonly setName: (value: string) => void;
  readonly message: string | null;
}) {
  const more = moreText(commits);
  const shown = commits.hashes.slice(0, LISTED);
  const subjects = useSubjects(history, shown);
  return (
    <div class="switch-dialog" data-switch-dialog="detached">
      <p>{t('history.switch.detached.body')}</p>
      <ul class="commit-files" role="list">
        {shown.map((hash) => (
          <li key={hash} class="commit-file" data-switch-commit={hash}>
            <code>{shortHash(hash)}</code> {subjects.get(hash) ?? ''}
          </li>
        ))}
      </ul>
      {more !== null && <p class="muted perspective-hint">{more}</p>}
      <TextField
        aria-label={t('history.switch.detached.name')}
        placeholder={t('history.switch.detached.name')}
        value={name}
        invalid={message !== null}
        onInput={(e) => setName(e.currentTarget.value)}
      />
      {message !== null && (
        <p class="field-error" role="alert" data-switch-name-error>
          {message}
        </p>
      )}
    </div>
  );
}

function DetachedDialog({
  commits,
  history,
  flow,
  onClose,
}: DialogProps & { readonly commits: DetachedCommits }) {
  const [name, setName] = useState('');
  const error = branchNameError(
    name,
    history.branches.value.local.map((b) => b.name),
  );
  const message = error === null ? null : branchNameMessage(error);
  return (
    <Dialog
      title={t('history.switch.detached.title')}
      size="md"
      onCancel={flow.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={flow.running} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={flow.running} onClick={() => flow.run({ detached: 'drop' })}>
            {t('history.switch.detached.drop')}
          </Button>
          <Button
            variant="primary"
            disabled={flow.running || error !== null}
            onClick={() => flow.run({ detached: { keepAs: name } })}
          >
            {t('history.switch.detached.create')}
          </Button>
        </>
      }
    >
      <DetachedBody
        history={history}
        commits={commits}
        name={name}
        setName={setName}
        message={message}
      />
      <Failure text={flow.failure} />
    </Dialog>
  );
}

function RefusalDialog({
  stage,
  target,
  flow,
  onClose,
}: DialogProps & { readonly stage: Extract<SwitchOutcome, { status: 'refused' }> }) {
  const { reason, command } = refusalText(stage.refusal, target);
  return (
    <Dialog
      title={t('history.switch.refusal.title', { branch: targetLabel(target) })}
      size="md"
      onCancel={onClose}
      actions={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div class="switch-dialog" data-switch-dialog="refusal">
        <p>{reason}</p>
        {command !== null && (
          <>
            <p class="muted perspective-hint">{t('history.switch.refusal.copy')}</p>
            <Command command={command} />
          </>
        )}
        <Failure text={flow.failure} />
      </div>
    </Dialog>
  );
}

/** The outcomes that only say why nothing happened (`busy`, `permission`, `error`, `invalid`): retry or close. */
function FailureDialog({ target, flow, onClose }: DialogProps) {
  return (
    <Dialog
      title={t('history.switch.refusal.title', { branch: targetLabel(target) })}
      onCancel={flow.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={flow.running} onClick={onClose}>
            {t('common.close')}
          </Button>
          <Button variant="primary" disabled={flow.running} onClick={() => flow.run({})}>
            {t('history.switch.retry')}
          </Button>
        </>
      }
    >
      <div class="switch-dialog" data-switch-dialog="failure">
        <Failure text={flow.failure} />
      </div>
    </Dialog>
  );
}

function StageDialog(props: DialogProps) {
  const { stage } = props.flow;
  switch (stage.status) {
    case 'changes':
      return <ChangesDialog {...props} plan={stage.plan} />;
    case 'project-missing':
      return <MissingDialog {...props} />;
    case 'detached':
      return <DetachedDialog {...props} commits={stage.commits} />;
    case 'refused':
      return <RefusalDialog {...props} stage={stage} />;
    default:
      return <FailureDialog {...props} />;
  }
}

/**
 * The dialogs of a switch. `initial` is the first outcome of `history.switchBranch(target, {})`, which the
 * caller ran from its click (`changes`, `detached`, `project-missing`, `refused`, or a failure); the flow
 * shows its dialog, runs `switchBranch` again from the dialog's buttons and calls `onClose` when the switch
 * ended (`switched`, `closed`, `current`) or the person gave up.
 */
export function SwitchFlow({
  history,
  target,
  initial,
  onClose,
}: {
  readonly history: GitHistory;
  readonly target: SwitchTargetRef;
  readonly initial: SwitchOutcome;
  readonly onClose: () => void;
}) {
  const flow = useSwitchRun(history, target, initial, onClose);
  return <StageDialog history={history} target={target} flow={flow} onClose={onClose} />;
}
