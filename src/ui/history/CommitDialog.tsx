import { useEffect, useId, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import type { GitWriteRefusal } from '../../storage/git/errors';
import { shortHash } from '../../storage/git/history';
import type {
  CommitFile,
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
// on the dialog's form and `data-commit-file` on each file row for the tests and the tester.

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
  'missing-index',
  'nothing-to-commit',
  'non-utf8-path',
]);

function reasonMessage(reason: string, path: string | undefined): string {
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
function usePlan(
  history: GitHistory,
  onAuthor: (name: string, email: string) => void,
): PlanState {
  const [plan, setPlan] = useState<PlanState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    void history.commitPlan().then(
      (result) => {
        if (!live) return;
        if (result.status === 'plan') {
          onAuthor(result.plan.author.name, result.plan.author.email);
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

function useCommit(history: GitHistory, onClose: () => void): Form {
  const ui = useOptionalEditor()?.ui;
  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const plan = usePlan(history, (n, e) => {
    setName(n);
    setEmail(e);
  });
  const ready = plan.status === 'plan' && plan.plan.refusal === null;
  const canCommit =
    ready && !running && plan.status === 'plan' && plan.plan.files.length > 0;

  const finish = (outcome: CommitOutcome): void => {
    setRunning(false);
    if (outcome.status === 'committed') {
      onClose();
      if (ui) {
        showToast(ui, t('history.commit.created', { hash: shortHash(outcome.hash) }));
      }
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
      .commit({ message, author: { name, email } })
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

function PlanNotes({ plan }: { readonly plan: CommitPlan }) {
  return (
    <>
      <p class="muted perspective-hint">{t('history.commit.note')}</p>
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

export function CommitDialog({
  history,
  onClose,
}: {
  readonly history: GitHistory;
  readonly onClose: () => void;
}) {
  const id = useId();
  const form = useCommit(history, onClose);
  const filled =
    form.message.trim() !== '' && form.name.trim() !== '' && form.email.trim() !== '';
  return (
    <Dialog
      title={t('history.commit.title')}
      onCancel={form.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={form.running} onClick={onClose}>
            {t('common.cancel')}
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
