import { useEffect, useId, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import type { GitWriteRefusal } from '../../storage/git/errors';
import { shortHash } from '../../storage/git/history';
import type {
  CommitFile,
  CommitMergePlan,
  CommitOutcome,
  CommitPlan,
  GitHistory,
} from '../../store/gitHistory';
import { showToast } from '../../store/ui';
import { Button, TextArea, TextField } from '../controls';
import { Dialog } from '../Dialog';
import { useOptionalEditor } from '../EditorContext';

// Commit (stage #4763, GW3, decision 17): the message, the author with the source of its prefill, the
// files the commit takes (the project's first, then the ones staged outside, collapsed), the note
// and the `commit.gpgsign` warning. It stays open on a failure. It publishes `data-commit-dialog`
// on the dialog's form and `data-commit-file` on each file row for the tests and the tester. While a
// merge is in progress it is the merge commit (stage #4763, GW5, decision 29): both parents, the
// message from `MERGE_MSG` with the conflicts line, and **Not now** instead of Cancel; it publishes
// `data-commit-merge` on the form and `data-commit-parent` on each parent.

const SOURCE_KEYS = {
  config: 'history.commit.source.config',
  last: 'history.commit.source.last',
  profile: 'history.commit.source.profile',
} as const satisfies Record<string, TranslationKey>;

const CHANGE_KEYS = {
  added: 'history.commit.change.added',
  modified: 'history.commit.change.modified',
  deleted: 'history.commit.change.deleted',
} as const satisfies Record<CommitFile['change'], TranslationKey>;

/** Refusal reasons that have their own sentence; the rest name the reason. */
const OWN_REASONS = new Set([
  'detached-head',
  'unmerged',
  'merge-in-progress',
  'merge-proposal-open',
  'missing-index',
  'nothing-to-commit',
  'non-utf8-path',
]);

function reasonMessage(reason: string, path: string | undefined): string {
  if (reason === 'unmerged' && path !== undefined) {
    return t('history.commit.fail.unmergedPath', { path });
  }
  if (reason === 'line-endings' && path !== undefined) {
    return t('history.commit.fail.lineEndings', { path });
  }
  if (OWN_REASONS.has(reason)) {
    return t(`history.commit.fail.${reason}` as TranslationKey);
  }
  return path === undefined
    ? t('history.commit.fail.unsupported', { reason })
    : t('history.commit.fail.path', { path, reason });
}

/** Why a commit did not happen, in the user's words, with what to do. */
export function commitRefusalMessage(refusal: GitWriteRefusal): string {
  switch (refusal.kind) {
    case 'locked':
      return t('history.commit.fail.locked', { file: refusal.file });
    case 'ref-moved':
      return t('history.commit.fail.ref-moved');
    case 'index-changed':
      return t('history.commit.fail.index-changed');
    case 'unsupported-write':
      return reasonMessage(refusal.reason, refusal.path);
  }
}

function failureMessage(outcome: CommitOutcome): string | null {
  switch (outcome.status) {
    case 'permission':
      return t('history.commit.fail.permission');
    case 'refused':
      return commitRefusalMessage(outcome.refusal);
    case 'invalid':
      return t(`history.commit.invalid.${outcome.field}` as TranslationKey);
    case 'error':
      return t('history.commit.fail.error');
    default:
      return null;
  }
}

type PlanState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | {
      readonly status: 'plan';
      readonly plan: CommitPlan;
    };

interface Form {
  readonly plan: PlanState;
  readonly message: string;
  readonly setMessage: (value: string) => void;
  readonly name: string;
  readonly setName: (value: string) => void;
  readonly email: string;
  readonly setEmail: (value: string) => void;
  readonly running: boolean;
  readonly canCommit: boolean;
  readonly failure: string | null;
  readonly submit: (e: Event) => void;
}

/** The plan, read when the dialog opens (the flush and the dry run of the staging). */
function usePlan(history: GitHistory, onPlan: (plan: CommitPlan) => void): PlanState {
  const [plan, setPlan] = useState<PlanState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    void history.commitPlan().then(
      (result) => {
        if (!live) return;
        if (result.status === 'plan') {
          onPlan(result.plan);
          setPlan({ status: 'plan', plan: result.plan });
        } else setPlan({ status: 'error' });
      },
      () => live && setPlan({ status: 'error' }),
    );
    return () => {
      live = false;
    };
    // The plan is read once per opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history]);
  return plan;
}

/** `MERGE_MSG` without its comments, then the line that says what the review decided (decision 29). */
function mergeMessage(merge: CommitMergePlan): string {
  const base = merge.message.trimEnd();
  const r = merge.resolved;
  if (r === null || r.total === 0) return base;
  const key =
    r.edited > 0
      ? 'history.commit.mergeResolvedEdited'
      : r.total === 1
        ? 'history.commit.mergeResolvedOne'
        : 'history.commit.mergeResolved';
  return `${base}\n\n${t(key, { count: r.total, theirs: r.theirs, ours: r.ours, edited: r.edited })}`;
}

export type CommittedOutcome = Extract<CommitOutcome, { status: 'committed' }>;

function createdText(outcome: CommittedOutcome): string {
  const key = outcome.merge ? 'history.commit.mergeCreated' : 'history.commit.created';
  return t(key, { hash: shortHash(outcome.hash) });
}

function useCommit(
  history: GitHistory,
  onClose: () => void,
  onCommitted?: (outcome: CommittedOutcome) => void,
): Form {
  const ui = useOptionalEditor()?.ui;
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const plan = usePlan(history, (read) => {
    setName(read.author.name);
    setEmail(read.author.email);
    if (read.merge) setMessage(mergeMessage(read.merge));
  });
  const ready = plan.status === 'plan' && plan.plan.refusal === null;
  // A merge commit is allowed with no changed file (its tree can equal HEAD's).
  const canCommit =
    ready &&
    !running &&
    plan.status === 'plan' &&
    (plan.plan.merge != null || plan.plan.files.length > 0);

  const finish = (outcome: CommitOutcome): void => {
    setRunning(false);
    if (outcome.status === 'committed') {
      onClose();
      if (ui) showToast(ui, createdText(outcome));
      onCommitted?.(outcome);
      return;
    }
    setFailure(failureMessage(outcome));
  };

  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  const submit = (e: Event): void => {
    e.preventDefault();
    if (!canCommit) return;
    setRunning(true);
    setFailure(null);
    void history
      .commit({
        message,
        author: { name, email },
        ...(plan.status === 'plan' ? { expectedHead: plan.plan.head } : {}),
      })
      .then(finish, () => finish({ status: 'error' }));
  };
  return {
    plan,
    message,
    setMessage,
    name,
    setName,
    email,
    setEmail,
    running,
    canCommit,
    failure,
    submit,
  };
}

function FileRow({ file }: { readonly file: CommitFile }) {
  return (
    <li class="commit-file" data-commit-file={file.path} data-commit-change={file.change}>
      <span class="commit-file-path" title={file.path}>
        {file.path}
      </span>
      <span class="muted commit-file-change">{t(CHANGE_KEYS[file.change])}</span>
    </li>
  );
}

function OutsideGroup({ files }: { readonly files: readonly CommitFile[] }) {
  const [open, setOpen] = useState(false);
  if (files.length === 0) return null;
  const label =
    files.length === 1
      ? t('history.commit.outsideOne')
      : t('history.commit.outside', { count: files.length });
  return (
    <div class="commit-outside" data-commit-outside>
      <Button
        size="sm"
        variant="ghost"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      {open && (
        <>
          <p class="muted perspective-hint">{t('history.commit.outsideHint')}</p>
          <ul class="commit-files" role="list">
            {files.map((file) => (
              <FileRow key={file.path} file={file} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Files({ plan }: { readonly plan: CommitPlan }) {
  const inside = plan.files.filter((file) => !file.outside);
  const outside = plan.files.filter((file) => file.outside);
  if (plan.files.length === 0) {
    return <p class="muted perspective-hint">{t('history.commit.noFiles')}</p>;
  }
  return (
    <>
      <ul class="commit-files" role="list">
        {inside.map((file) => (
          <FileRow key={file.path} file={file} />
        ))}
      </ul>
      <OutsideGroup files={outside} />
    </>
  );
}

function AuthorRow({ form, id }: { readonly form: Form; readonly id: string }) {
  const source =
    form.plan.status === 'plan' ? form.plan.plan.author.source : ('none' as const);
  return (
    <div class="perspective-row">
      <span class="perspective-row-label">{t('history.commit.author')}</span>
      <div class="perspective-row-field commit-author">
        <TextField
          id={`${id}-name`}
          aria-label={t('history.commit.name')}
          placeholder={t('history.commit.name')}
          value={form.name}
          onInput={(e) => form.setName(e.currentTarget.value)}
        />
        <TextField
          id={`${id}-email`}
          aria-label={t('history.commit.email')}
          placeholder={t('history.commit.email')}
          value={form.email}
          onInput={(e) => form.setEmail(e.currentTarget.value)}
        />
        {source !== 'none' && (
          <p class="muted perspective-hint" data-commit-author-source={source}>
            {t(SOURCE_KEYS[source])}
          </p>
        )}
      </div>
    </div>
  );
}

function Parents({ merge }: { readonly merge: CommitMergePlan }) {
  const [ours, theirs] = merge.parents;
  return (
    <div class="perspective-row">
      <span class="perspective-row-label">{t('history.commit.parents')}</span>
      <div class="perspective-row-field commit-parents">
        <span data-commit-parent={ours}>
          {t('history.commit.parentOurs', { hash: shortHash(ours) })}
        </span>
        <span data-commit-parent={theirs}>
          {t('history.commit.parentTheirs', { hash: shortHash(theirs) })}
        </span>
      </div>
    </div>
  );
}

function PlanNotes({ plan }: { readonly plan: CommitPlan }) {
  return (
    <>
      <p class="muted perspective-hint">{t('history.commit.note')}</p>
      {plan.merge?.fastForward && (
        <p class="muted perspective-hint" data-commit-fast-forward>
          {t('history.merge.fastForward')}
        </p>
      )}
      {plan.gpgSign && (
        <p class="field-error" role="status" data-commit-gpgsign>
          {t('history.commit.gpgsign')}
        </p>
      )}
      {plan.refusal !== null &&
        plan.refusal.kind === 'unsupported-write' &&
        plan.refusal.reason !== 'nothing-to-commit' && (
          <p class="field-error" role="alert" data-commit-refusal>
            {commitRefusalMessage(plan.refusal)}
          </p>
        )}
    </>
  );
}

function Body({ form, id }: { readonly form: Form; readonly id: string }) {
  const { plan } = form;
  if (plan.status === 'loading') {
    return <p class="muted perspective-hint">{t('history.commit.loading')}</p>;
  }
  if (plan.status === 'error') {
    return (
      <p class="field-error" role="alert">
        {t('history.commit.fail.error')}
      </p>
    );
  }
  return (
    <>
      {plan.plan.branch !== null && (
        <p class="muted perspective-hint">
          {t('history.commit.branch', { branch: plan.plan.branch })}
        </p>
      )}
      {plan.plan.merge && <Parents merge={plan.plan.merge} />}
      <div class="perspective-row">
        <label class="perspective-row-label" for={`${id}-message`}>
          {t('history.commit.message')}
        </label>
        <div class="perspective-row-field">
          <TextArea
            id={`${id}-message`}
            rows={4}
            value={form.message}
            data-commit-message
            onInput={form.setMessage}
          />
          <p class="muted perspective-hint">{t('history.commit.messageHint')}</p>
        </div>
      </div>
      <AuthorRow form={form} id={id} />
      <div class="perspective-row">
        <span class="perspective-row-label">{t('history.commit.files')}</span>
        <div class="perspective-row-field">
          <Files plan={plan.plan} />
        </div>
      </div>
      <PlanNotes plan={plan.plan} />
    </>
  );
}

const ignore = (): void => undefined;

/** The plan is the merge commit's (a merge is in progress). */
const isMergeCommit = (plan: PlanState): boolean =>
  plan.status === 'plan' && Boolean(plan.plan.merge);

export function CommitDialog({
  history,
  onClose,
  onCommitted,
}: {
  readonly history: GitHistory;
  readonly onClose: () => void;
  /** Called once after a successful commit, right after the dialog closes itself. */
  readonly onCommitted?: (outcome: CommittedOutcome) => void;
}) {
  const id = useId();
  const form = useCommit(history, onClose, onCommitted);
  const filled = [form.message, form.name, form.email].every((v) => v.trim() !== '');
  const merge = isMergeCommit(form.plan);
  return (
    <Dialog
      title={t(merge ? 'history.commit.mergeTitle' : 'history.commit.title')}
      onCancel={form.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={form.running} data-commit-cancel onClick={onClose}>
            {t(merge ? 'history.commit.mergeNotNow' : 'common.cancel')}
          </Button>
          <Button
            type="submit"
            form={`${id}-form`}
            variant="primary"
            disabled={!form.canCommit || !filled}
          >
            {t('history.commit.submit')}
          </Button>
        </>
      }
    >
      <form
        id={`${id}-form`}
        class="perspective-form"
        noValidate
        data-commit-dialog
        data-commit-merge={merge ? '' : undefined}
        onSubmit={form.submit}
      >
        <Body form={form} id={id} />
        {form.failure !== null && (
          <p class="field-error" role="alert" data-commit-failure>
            {form.failure}
          </p>
        )}
      </form>
    </Dialog>
  );
}
