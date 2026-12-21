// The text of a design finding in the interface language (stage #3637, decisions 4, 5 and 9), shared by the
// review's Design group and a container's Design section: the message and the hint come from the model messages
// the finding carries, the rule sentence from `design.rule.<id>` and the basis from the Catalog's `source` words.
import { t, type TranslationKey } from '../i18n';
import { designRule, type DesignFinding } from '../model';
import { messageText } from './modelMessage';

/** The finding's sentence with the numbers, in the interface language. */
export function findingMessage(finding: DesignFinding): string {
  return messageText(finding.messageText);
}

/** How to fix it, in the interface language. */
export function findingHint(finding: DesignFinding): string {
  return messageText(finding.hintText);
}

/** The one-sentence text of a rule in the interface language; the id itself for a rule the index does not have. */
export function ruleSentence(ruleId: string): string {
  return designRule(ruleId) ? t(`design.rule.${ruleId}` as TranslationKey) : ruleId;
}

/** The `source` word of the library value a finding read (`declared`, `tokens`, `components`, `types`, `default`). */
export function basisWord(basis: string): string {
  return t(`catalog.design.source.${basis}` as TranslationKey);
}

/** The severity in words (`must`, `should`). */
export function severityWord(severity: DesignFinding['severity']): string {
  return t(`catalog.design.severity.${severity}` as TranslationKey);
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Does the text cite the rule id as a whole word (decision 9)? A rule id has dots and hyphens, so a word boundary is
 * "not a letter, digit, dot or hyphen before; not a letter, digit or hyphen, nor a dot followed by one, after".
 */
export function citesRule(description: string, ruleId: string): boolean {
  return new RegExp(`(?<![\\w.-])${escape(ruleId)}(?![\\w-]|\\.\\w)`).test(description);
}

/** "1 already there · 1 check skipped": the counts line of a container in the review's Design group, singular at 1. */
export const designCountsText = (existing: number, skipped: number): string =>
  `${existing === 1 ? t('review.design.existingOne') : t('review.design.existing', { existing })} · ${
    skipped === 1
      ? t('review.design.skippedOne')
      : t('review.design.skipped', { skipped })
  }`;
