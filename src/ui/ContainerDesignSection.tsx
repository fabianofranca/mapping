import { t } from '../i18n';
import { inPlanOrder, type DesignAudit, type ProjectContainer } from '../model';
import { selectItems } from '../store/ui';
import { DesignFindingRow } from './DesignFindingRow';
import { Section } from './DetailsSection';
import { findingMessage } from './designFindingText';
import { useEditor } from './EditorContext';
import { messageText } from './modelMessage';

// A container's "Design" section in Details (stage #3637, phase A5, decisions 8, 10 and 11): the design findings and
// the skipped checks of the screen as it is, outside the review. Collapsed by default; `Section` does not mount its
// body collapsed, so the audit runs only while it is open (and the store memoizes it by project version). Read-only:
// a finding's only action is selecting its markings.

function Findings({ audit }: { audit: DesignAudit }) {
  const { ui } = useEditor();
  const ordered = inPlanOrder(audit.findings.map((finding) => ({ finding }))).map(
    (n) => n.finding,
  );
  if (ordered.length === 0) {
    return <p class="muted container-design-none">{t('container.design.none')}</p>;
  }
  return (
    <ul class="review-design-list" aria-label={t('container.design.findings')}>
      {ordered.map((finding, i) => (
        <DesignFindingRow
          key={i}
          finding={finding}
          select={
            finding.markings.length === 0
              ? undefined
              : {
                  label: t('container.design.select', {
                    message: findingMessage(finding),
                    count: finding.markings.length,
                  }),
                  onSelect: () =>
                    selectItems(
                      ui,
                      finding.markings.map((id) => ({ kind: 'marking', id })),
                    ),
                }
          }
        />
      ))}
    </ul>
  );
}

function Skips({ audit }: { audit: DesignAudit }) {
  if (audit.skipped.length === 0) return null;
  // With no component instance every check is skipped for the same reason: one line says it.
  if (audit.skipped.some((s) => s.reason === 'no-instances')) {
    return <p class="muted container-design-skip">{t('container.design.noInstances')}</p>;
  }
  return (
    <div class="container-design-skips">
      <h4 class="review-design-container-title">{t('container.design.skipped')}</h4>
      <ul class="review-design-list" aria-label={t('container.design.skipped')}>
        {audit.skipped.map((skip, i) => (
          <li key={i} class="muted review-design-hint">
            {messageText(skip.messageText)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The body: reads the audit, so it is mounted only while the section is open. */
function DesignBody({ containerId }: { containerId: string }) {
  const { design } = useEditor();
  const audit = design.containerDesign(containerId);
  if (!audit) return null;
  return (
    <div class="review-design">
      <Findings audit={audit} />
      <Skips audit={audit} />
    </div>
  );
}

export function ContainerDesignSection({ image }: { readonly image: ProjectContainer }) {
  return (
    <Section section={{ kind: 'design' }} title={t('container.design.title')}>
      <DesignBody containerId={image.id} />
    </Section>
  );
}
