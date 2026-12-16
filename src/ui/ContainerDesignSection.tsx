import { t } from '../i18n';
import { inPlanOrder, type ProjectContainer } from '../model';
import { selectItems } from '../store/ui';
import { DesignFindingRow } from './DesignFindingRow';
import { DesignLibraryEntries } from './DesignLibraryEntries';
import { Section } from './DetailsSection';
import { findingMessage } from './designFindingText';
import { useEditor } from './EditorContext';
import { messageText } from './modelMessage';

// A container's "Design" section in Details (stage #3637, phase A5, decisions 8, 10 and 11): the design findings and
// the skipped checks of the screen as it is, outside the review. Collapsed by default; `Section` does not mount its
// body collapsed, so the audit runs only while it is open (and the store memoizes it by project version). Read-only:
// a finding's only action is selecting its markings.

/** The body: reads the audit, so it is mounted only while the section is open. */
function DesignBody({ containerId }: { containerId: string }) {
  const { design, ui } = useEditor();
  const audit = design.containerDesign(containerId);
  if (!audit) return null;
  const findings = inPlanOrder(audit.findings.map((finding) => ({ finding })));
  // With no component instance every check is skipped for the same reason: one line says it.
  const lone = audit.skipped.find((s) => s.reason === 'no-instances');
  return (
    <div class="review-design">
      {findings.length === 0 && (audit.library.entries ?? []).length === 0 && (
        <p class="muted review-design-hint">{t('container.design.none')}</p>
      )}
      <ul class="review-design-list">
        {findings.map(({ finding }, i) => (
          <DesignFindingRow
            key={i}
            finding={finding}
            label={
              finding.markings.length === 0
                ? undefined
                : t('review.design.select', {
                    message: findingMessage(finding),
                    name: finding.markings.join(', '),
                  })
            }
            onSelect={() =>
              selectItems(
                ui,
                finding.markings.map((id) => ({ kind: 'marking', id })),
              )
            }
          />
        ))}
      </ul>
      <DesignLibraryEntries entries={audit.library.entries} />
      <ul class="review-design-list">
        {(lone ? [lone] : audit.skipped).map((skip, i) => (
          <li key={i} class="muted review-design-hint">
            {messageText(skip.messageText)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ContainerDesignSection({ image }: { readonly image: ProjectContainer }) {
  return (
    <Section section={{ kind: 'design' }} title={t('review.design.title')}>
      <DesignBody containerId={image.id} />
    </Section>
  );
}
