import { useId, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import {
  branchNameError,
  type BranchNameError,
  type BranchNameRule,
} from '../../storage/git/branches';
import type { GitWriteRefusal } from '../../storage/git/errors';
import { commitSubject, shortHash, type HistoryEntry } from '../../storage/git/history';
import type {
  GitHistory,
  NewBranchOutcome,
  NewBranchRequest,
} from '../../store/gitHistory';
import { showToast } from '../../store/ui';
import { Button, Choice, Select, TextField } from '../controls';
import { Dialog } from '../Dialog';
import { useOptionalEditor } from '../EditorContext';

// New branch (stage #4763, GW2): the name with live validation, where the branch starts, whether to
// switch to it, and the outcome of `GitHistory.createBranch`. The dialog stays open on a failure.

type From = 'current' | 'commit' | 'branch';

/** A branch whose tip the dialog starts from ("New branch from here…"). */
export interface FromBranch {
  /** The full ref: `refs/heads/x` or `refs/remotes/origin/x`. */
  readonly ref: string;
  /** What the option shows: the branch's display name. */
  readonly name: string;
}

const RULE_KEYS: Record<Exclude<BranchNameRule, 'empty'>, TranslationKey> = {
  space: 'history.newBranch.rule.space',
  control: 'history.newBranch.rule.control',
  'forbidden-char': 'history.newBranch.rule.forbidden-char',
  'double-dot': 'history.newBranch.rule.double-dot',
  'at-brace': 'history.newBranch.rule.at-brace',
  'double-slash': 'history.newBranch.rule.double-slash',
  'at-alone': 'history.newBranch.rule.at-alone',
  'component-dot': 'history.newBranch.rule.component-dot',
  'component-lock': 'history.newBranch.rule.component-lock',
  'leading-dash': 'history.newBranch.rule.leading-dash',
  'leading-slash': 'history.newBranch.rule.leading-slash',
  'trailing-slash': 'history.newBranch.rule.trailing-slash',
  'trailing-dot': 'history.newBranch.rule.trailing-dot',
  head: 'history.newBranch.rule.head',
  exists: 'history.newBranch.rule.exists',
  clash: 'history.newBranch.rule.clash',
};

/** The inline message of a broken rule; `empty` is silent. */
function ruleMessage(error: BranchNameError): string | null {
  if (error.rule === 'empty') return null;
  return t(RULE_KEYS[error.rule], { char: error.char ?? '', other: error.other ?? '' });
}

/** Why a refused write did not happen, in the user's words. */
function refusalMessage(refusal: GitWriteRefusal): string {
  switch (refusal.kind) {
    case 'locked':
      return t('history.newBranch.fail.locked', { file: refusal.file });
    case 'ref-moved':
      return t('history.newBranch.fail.ref-moved');
    case 'index-changed':
      return t('history.newBranch.fail.index-changed');
    case 'unsupported-write':
      return t('history.newBranch.fail.unsupported', { reason: refusal.reason });
  }
}

function failureMessage(outcome: NewBranchOutcome): string | null {
  switch (outcome.status) {
    case 'permission':
      return t('history.newBranch.fail.permission');
    case 'refused':
      return refusalMessage(outcome.refusal);
    case 'error':
      return t('history.newBranch.fail.error');
    default:
      return null;
  }
}

/** `subject · author · a7`. */
function commitLabel(entry: HistoryEntry): string {
  return t('history.newBranch.currentCommit', {
    subject: commitSubject(entry.commit.message),
    author: entry.commit.author.name,
    hash: shortHash(entry.hash),
  });
}

/** A commit start needs a commit to be listed. */
function startReady(from: From, commit: string): boolean {
  return from !== 'commit' || commit !== '';
}

function startOf(
  from: From,
  hash: string,
  branch?: FromBranch,
): NewBranchRequest['from'] {
  if (from === 'branch' && branch) return { kind: 'branch', ref: branch.ref };
  return from === 'commit' ? { kind: 'commit', hash } : { kind: 'current' };
}

function requestOf(
  name: string,
  from: From,
  hash: string,
  switchTo: boolean,
  branch?: FromBranch,
): NewBranchRequest {
  return {
    name,
    from: startOf(from, hash, branch),
    switchTo: from === 'current' && switchTo,
  };
}

interface Form {
  readonly name: string;
  readonly setName: (value: string) => void;
  readonly from: From;
  readonly setFrom: (value: From) => void;
  readonly commit: string;
  readonly setCommit: (value: string) => void;
  readonly switchTo: boolean;
  readonly setSwitchTo: (value: boolean) => void;
  readonly canCreate: boolean;
  readonly running: boolean;
  readonly message: string | null;
  readonly failure: string | null;
  readonly create: (e: Event) => void;
}

const ignore = (): void => undefined;

/** The dialog's state and its Create action. */
function useNewBranch(
  history: GitHistory,
  onClose: () => void,
  branch?: FromBranch,
): Form {
  const ui = useOptionalEditor()?.ui;
  const [name, setName] = useState('');
  const [from, setFrom] = useState<From>(branch ? 'branch' : 'current');
  const [chosen, setCommit] = useState('');
  const [switchTo, setSwitchTo] = useState(true);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [serverError, setServerError] = useState<BranchNameError | null>(null);

  // The commit follows the rows (they reload): the chosen one while it is listed, else the first.
  const rows = history.rows.value;
  const commit = rows.some((r) => r.hash === chosen) ? chosen : (rows[0]?.hash ?? '');
  const nameError = branchNameError(
    name,
    history.branches.value.local.map((b) => b.name),
  );
  const shown = serverError ?? nameError;
  const canCreate = nameError === null && !running && startReady(from, commit);

  const finish = (outcome: NewBranchOutcome): void => {
    setRunning(false);
    if (outcome.status === 'created') {
      onClose();
      if (ui) showToast(ui, t('history.newBranch.created', { name: outcome.name }));
      return;
    }
    if (outcome.status === 'invalid') setServerError(outcome.error);
    setFailure(failureMessage(outcome));
  };

  // The permission prompt needs the click's user activation: nothing is awaited before the call.
  const create = (e: Event): void => {
    e.preventDefault();
    if (!canCreate) return;
    setRunning(true);
    setFailure(null);
    setServerError(null);
    void history
      .createBranch(requestOf(name, from, commit, switchTo, branch))
      .then(finish, () => finish({ status: 'error' }));
  };

  return {
    name,
    setName: (value) => {
      setName(value);
      setServerError(null);
    },
    from,
    setFrom,
    commit,
    setCommit,
    switchTo,
    setSwitchTo,
    canCreate,
    running,
    message: shown === null ? null : ruleMessage(shown),
    failure,
    create,
  };
}

function NameRow({ form, id }: { readonly form: Form; readonly id: string }) {
  return (
    <div class="perspective-row">
      <label class="perspective-row-label" for={id}>
        {t('history.newBranch.name')}
      </label>
      <div class="perspective-row-field">
        <TextField
          id={id}
          value={form.name}
          invalid={form.message !== null}
          onInput={(e) => form.setName(e.currentTarget.value)}
        />
        <p class="muted perspective-hint">{t('history.newBranch.hint')}</p>
        {form.message !== null && (
          <p class="field-error" role="alert" data-new-branch-error>
            {form.message}
          </p>
        )}
      </div>
    </div>
  );
}

function FromRow({
  form,
  id,
  history,
  branch,
}: {
  readonly form: Form;
  readonly id: string;
  readonly history: GitHistory;
  readonly branch?: FromBranch;
}) {
  const rows = history.rows.value;
  const head = history.branch.value?.hash ?? null;
  const headRow = rows.find((row) => row.hash === head) ?? rows[0];
  const other = form.from === 'commit';
  const current = form.from === 'current';
  return (
    <div class="perspective-row">
      <label class="perspective-row-label" for={id}>
        {t('history.newBranch.from')}
      </label>
      <div class="perspective-row-field">
        <Select
          id={id}
          value={form.from}
          data-new-branch-from
          onChange={(e) => form.setFrom(e.currentTarget.value as From)}
        >
          {branch && (
            <option value="branch">
              {t('history.newBranch.fromBranch', { name: branch.name })}
            </option>
          )}
          <option value="current">{t('history.newBranch.fromCurrent')}</option>
          <option value="commit">{t('history.newBranch.fromOther')}</option>
        </Select>
        {current && headRow && (
          <p class="muted perspective-hint">{commitLabel(headRow)}</p>
        )}
        {other && (
          <Select
            aria-label={t('history.newBranch.commit')}
            value={form.commit}
            data-new-branch-commit
            onChange={(e) => form.setCommit(e.currentTarget.value)}
          >
            {rows.map((row) => (
              <option key={row.hash} value={row.hash}>
                {commitLabel(row)}
              </option>
            ))}
          </Select>
        )}
      </div>
    </div>
  );
}

export function NewBranchDialog({
  history,
  onClose,
  from,
}: {
  readonly history: GitHistory;
  readonly onClose: () => void;
  /** Starts at this branch's tip (New branch from here…, decision 19). */
  readonly from?: FromBranch;
}) {
  const ids = useId();
  const form = useNewBranch(history, onClose, from);
  const other = form.from !== 'current';
  return (
    <Dialog
      title={t('history.newBranch.title')}
      onCancel={form.running ? ignore : onClose}
      actions={
        <>
          <Button disabled={form.running} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            form={`${ids}-form`}
            variant="primary"
            disabled={!form.canCreate}
          >
            {t('history.newBranch.create')}
          </Button>
        </>
      }
    >
      <form
        id={`${ids}-form`}
        class="perspective-form"
        noValidate
        data-new-branch
        onSubmit={form.create}
      >
        <NameRow form={form} id={`${ids}-name`} />
        <FromRow
          form={form}
          id={`${ids}-from`}
          history={history}
          {...(from ? { branch: from } : {})}
        />
        <Choice
          label={t('history.newBranch.switch')}
          checked={!other && form.switchTo}
          disabled={other}
          onChange={(e) => form.setSwitchTo(e.currentTarget.checked)}
        />
        {other && (
          <p class="muted perspective-hint">
            {t('history.newBranch.switchOther', {
              name: form.name || t('history.newBranch.namePlaceholder'),
            })}
          </p>
        )}
        <p class="muted perspective-hint">{t('history.newBranch.note')}</p>
        {form.failure !== null && (
          <p class="field-error" role="alert" data-new-branch-failure>
            {form.failure}
          </p>
        )}
      </form>
    </Dialog>
  );
}
