import { t } from '../i18n';
import type { DesignFinding } from '../model';
import { Button } from './controls/Button';
import {
  basisWord,
  findingHint,
  findingMessage,
  ruleSentence,
  severityWord,
} from './designFindingText';
import { Icon } from './icons';

// One design finding as a list row (stage #3637, decision 9): the severity, the message, the hint and the rule with
// its basis. Shared by the review's Design group and a container's Design section; each says what a click selects.

export interface FindingSelect {
  /** The accessible name of the message button. */
  readonly label: string;
  readonly onSelect: () => void;
}

export function DesignFindingRow({
  finding,
  cited = false,
  select,
}: {
  readonly finding: DesignFinding;
  /** The proposal's description cites the rule (the review only). */
  readonly cited?: boolean;
  /** The click on the message; without it the message is plain text (a finding of the whole container). */
  readonly select?: FindingSelect;
}) {
  return (
    <li class={`review-design-finding review-design-${finding.severity}`}>
      <span class="review-design-head">
        <Icon name={finding.severity === 'must' ? 'warning' : 'info'} />
        <b class="review-design-severity">{severityWord(finding.severity)}</b>
        {cited && <span class="muted">{t('review.design.cited')}</span>}
      </span>
      {select ? (
        <Button
          size="sm"
          class="button-link review-design-message"
          aria-label={select.label}
          onClick={select.onSelect}
        >
          {findingMessage(finding)}
        </Button>
      ) : (
        <span class="review-design-message">{findingMessage(finding)}</span>
      )}
      <span class="muted review-design-hint">{findingHint(finding)}</span>
      <span class="muted review-design-rule">
        {t('review.design.rule', {
          id: finding.rule,
          sentence: ruleSentence(finding.rule),
        })}
        {finding.basis !== undefined &&
          ` · ${t('review.design.basis', { basis: basisWord(finding.basis) })}`}
      </span>
    </li>
  );
}
