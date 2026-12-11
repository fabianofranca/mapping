import { t, type TranslationKey } from '../../i18n';
import type { GitWriteReason, GitWriteRefusal } from '../../storage/git/errors';
import type { SwitchSummary } from '../../store/banners';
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
  'tracking-refspec': 'history.switch.refusal.refspec',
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
