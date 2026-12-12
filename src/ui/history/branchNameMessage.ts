import { t, type TranslationKey } from '../../i18n';
import type { BranchNameError, BranchNameRule } from '../../storage/git/branches';

// The inline message of a broken branch-name rule, shared by the dialogs that ask for a branch
// name (stage #5063, BR4). The keys are New branch's (`history.newBranch.rule.*`). Pure.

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

/** The inline message of a broken rule; `empty` is silent (`null`). */
export function branchNameMessage(error: BranchNameError): string | null {
  if (error.rule === 'empty') return null;
  return t(RULE_KEYS[error.rule], { char: error.char ?? '', other: error.other ?? '' });
}
