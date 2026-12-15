import { t, type TranslationKey } from '../../i18n';
import type { GitWriteReason, GitWriteRefusal } from '../../storage/git/errors';
import type { SwitchSummary } from '../../store/banners';
import type { UndoOutcome } from '../../store/gitBranchDelete';
import type { SwitchOutcome, SwitchTargetRef } from '../../store/gitSwitch';
import { commitSummary } from './commitSummary';
import { shellWord } from './MergeInTerminalDialog';

// The words of a branch switch (stage #5063, BR4, decisions 2, 10 and 24): why a switch refused with
// the terminal command that does it, what it changed, and why it did not run. Pure.

/** The reasons that have their own sentence; any other names the reason. */
const REASON_KEYS: Partial<Record<GitWriteReason, TranslationKey>> = {
  'merge-in-progress': 'history.switch.refusal.mergeInProgress',
  'in-the-way': 'history.switch.refusal.inTheWay',
  'checked-out-elsewhere': 'history.switch.refusal.elsewhere',
  filter: 'history.switch.refusal.filter',
  'working-tree-encoding': 'history.switch.refusal.filter',
  symlink: 'history.switch.refusal.symlink',
  submodule: 'history.switch.refusal.submodule',
  executable: 'history.switch.refusal.executable',
  'sparse-checkout': 'history.switch.refusal.sparse',
  'sparse-index': 'history.switch.refusal.sparse',
  'skip-worktree': 'history.switch.refusal.sparse',
  'config-write': 'history.switch.refusal.configWrite',
  'file-folder': 'history.switch.refusal.fileFolder',
};

/** What the person types to do this switch: `git switch <name>`, or `--track <remote>/<name>`. */
function switchCommand(target: SwitchTargetRef): string {
  return target.kind === 'local'
    ? `git switch ${shellWord(target.name)}`
    : `git switch --track ${shellWord(`${target.remote}/${target.name}`)}`;
}

function withPath(text: string, path: string | undefined): string {
  return path === undefined || path === '' ? text : `${text} ${path}`;
}

function unsupportedText(reason: GitWriteReason, path: string | undefined): string {
  // `repoState.ts` reports a lock that exists before any write as a reason: same sentence as a lock found at write time.
  if (reason === 'index-lock') {
    return t('history.switch.refusal.locked', { file: 'index.lock' });
  }
  const key = REASON_KEYS[reason];
  return key === undefined
    ? withPath(t('history.switch.refusal.other', { reason }), path)
    : withPath(t(key), path);
}

/** Why a switch refused, in the user's words, with the terminal command that does it (`null`: nothing to run). */
export function refusalText(
  refusal: GitWriteRefusal,
  target: SwitchTargetRef,
): { readonly reason: string; readonly command: string | null } {
  switch (refusal.kind) {
    case 'locked':
      return {
        reason: t('history.switch.refusal.locked', { file: refusal.file }),
        command: switchCommand(target),
      };
    case 'ref-moved':
    case 'index-changed':
      return { reason: t('history.switch.refusal.moved'), command: null };
    case 'unsupported-write':
      return {
        reason: unsupportedText(refusal.reason, refusal.path),
        command: switchCommand(target),
      };
  }
}

/** "2 created, 1 changed" (the History rows' words), or "The project did not change". */
export function summaryText(summary: SwitchSummary): string {
  const total =
    summary.created +
    summary.removed +
    summary.moved +
    summary.changed +
    summary.replaced;
  return total === 0 ? t('history.switch.summary.none') : commitSummary(summary);
}

/** Why a switch did not run, for the outcomes that leave the person where they were; `null` for the rest. */
export function switchFailureText(outcome: SwitchOutcome): string | null {
  switch (outcome.status) {
    case 'busy':
      return t('history.switch.fail.busy');
    case 'permission':
      return t('history.switch.fail.permission');
    case 'error':
      return t('history.switch.fail.error');
    case 'invalid':
      return t('history.switch.fail.invalid', { name: outcome.name });
    case 'commit-failed':
      return t('history.switch.fail.commit');
    default:
      return null;
  }
}

/** What the person types to delete this branch: `git branch -D <name>`. */
export function deleteCommand(name: string): string {
  return `git branch -D ${shellWord(name)}`;
}

/** The command that deletes the branch on its remote (decision 9): the one it tracks, else `origin`. */
export function remoteDeleteCommand(name: string, remote: string | null): string {
  return `git push ${shellWord(remote ?? 'origin')} --delete ${shellWord(name)}`;
}

/** Why a delete refused, with the terminal command that does it (decision 10); `command` is `null` when none helps. */
export function deleteRefusalText(
  refusal: GitWriteRefusal,
  name: string,
): { readonly reason: string; readonly command: string | null } {
  const command = deleteCommand(name);
  switch (refusal.kind) {
    case 'locked':
      return {
        reason: t('history.switch.refusal.locked', { file: refusal.file }),
        command,
      };
    case 'ref-moved':
    case 'index-changed':
      return { reason: t('history.delete.fail.changed'), command: null };
    case 'unsupported-write':
      switch (refusal.reason) {
        case 'current-branch':
          return { reason: t('history.delete.refusal.current'), command: null };
        case 'checked-out-elsewhere':
          return { reason: t('history.switch.refusal.elsewhere'), command };
        case 'merge-in-progress':
          return { reason: t('history.switch.refusal.mergeInProgress'), command };
        case 'config-write':
          return { reason: t('history.delete.refusal.configWrite'), command };
        default:
          return {
            reason: t('history.delete.refusal.other', { reason: refusal.reason }),
            command,
          };
      }
  }
}

/** Why Undo did not bring the branch back (`invalid`, a name taken meanwhile, has its own sentence in the notice). */
export function undoFailureText(outcome: UndoOutcome): string {
  switch (outcome.status) {
    case 'refused':
      return outcome.refusal.kind === 'locked'
        ? t('history.switch.refusal.locked', { file: outcome.refusal.file })
        : t('history.delete.undoFail.error');
    case 'permission':
      return t('history.switch.fail.permission');
    default:
      return t('history.delete.undoFail.error');
  }
}
