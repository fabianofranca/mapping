import { t } from '../../i18n';
import { projectIndex, type DesignFinding, type Project } from '../../model';
import type { ProposalDesignEntry } from '../../store/designAudit';
import { Button } from '../controls/Button';
import {
  basisWord,
  citesRule,
  findingHint,
  findingMessage,
  ruleSentence,
  severityWord,
} from '../designFindingText';
import { Section } from '../DetailsSection';
import { useEditor } from '../EditorContext';
import { Icon } from '../icons';
import { imageLabel, markingLabel } from '../labels';
import { useReviewNavigate } from './useReview';

// The review's "Design" group (stage #3637, phase A4, decisions 7 to 9 and 11): the design findings the proposal
// introduces, one entry per container it changes. Collapsed by default, and the audit runs only while it is open:
// the section does not mount its content collapsed, so nothing here is read until then. Read-only: a finding's only
// action is selecting its first marking, as a click on its row does.

function FindingRow({
  finding,
  after,
  description,
}: {
  readonly finding: DesignFinding;
  readonly after: Project;
  readonly description: string;
}) {
  const navigate = useReviewNavigate();
  const first = finding.markings[0];
  const marking =
    first === undefined ? undefined : projectIndex(after).markings.get(first);
  const name = marking ? markingLabel(after, marking) : null;
  const cited = description !== '' && citesRule(description, finding.rule);
  return (
    <li class={`review-design-finding review-design-${finding.severity}`}>
      <span class="review-design-head">
        <Icon name={finding.severity === 'must' ? 'warning' : 'info'} />
        <b class="review-design-severity">{severityWord(finding.severity)}</b>
        {cited && <span class="muted">{t('review.design.cited')}</span>}
      </span>
      {first !== undefined && name !== null ? (
        <Button
          size="sm"
          class="button-link review-design-message"
          aria-label={t('review.design.select', {
            message: findingMessage(finding),
            name,
          })}
          onClick={() => navigate({ level: 'item', id: first })}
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

function ContainerEntry({
  entry,
  after,
  description,
}: {
  readonly entry: ProposalDesignEntry;
  readonly after: Project;
  readonly description: string;
}) {
  const container = projectIndex(after).containers.get(entry.containerId);
  const name = container ? imageLabel(container) : entry.containerId;
  return (
    <div class="review-design-container">
      <h4 class="review-design-container-title">
        {t('review.design.container', { name })}
      </h4>
      <ul class="review-design-list" aria-label={t('review.design.container', { name })}>
        {entry.fresh.map((f, i) => (
          <FindingRow key={i} finding={f} after={after} description={description} />
        ))}
      </ul>
      <p class="muted review-design-counts">
        {t('review.design.counts', { existing: entry.existing, skipped: entry.skipped })}
      </p>
    </div>
  );
}

/** The group's body. Reads the audit, so it is mounted only while the section is open. */
function DesignBody() {
  const { design, review } = useEditor();
  const { entries } = design.proposalDesign();
  const after = review.derived.preview.value?.project;
  const description = review.derived.proposal.value?.description ?? '';
  if (entries.length === 0 || !after) {
    return <p class="muted review-design-none">{t('review.design.none')}</p>;
  }
  return (
    <div class="review-design">
      {entries.map((e) => (
        <ContainerEntry
          key={e.containerId}
          entry={e}
          after={after}
          description={description}
        />
      ))}
    </div>
  );
}

/** The proposal's Design group, below the description (decision 7). */
export function ReviewDesign() {
  return (
    <Section section={{ kind: 'design' }} title={t('review.design.title')}>
      <DesignBody />
    </Section>
  );
}
