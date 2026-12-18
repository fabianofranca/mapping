import { t } from '../../i18n';
import type { LibraryDesign, LibraryDesignFinding } from '../../model/design/audit';

// The "Design" section of a component page opened from the home screen (stage #5441, C2, decision 29): what the
// library's audit found drawing the type alone, one entry per cause with its rule, severity, measured and expected
// values, and the cases and modes that have it. Ids, rules and values are code and are shown as they are.

export interface LibraryDesignFindingsProps {
  readonly findings: readonly LibraryDesignFinding[];
}

function valuesText(values: Readonly<Record<string, unknown>>): string {
  return Object.entries(values)
    .map(
      ([key, value]) =>
        `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
    )
    .join(', ');
}

export function LibraryDesignFindings({ findings }: LibraryDesignFindingsProps) {
  return (
    <ul class="catalog-design-findings">
      {findings.map((finding) => (
        <li
          key={`${finding.check}|${finding.rule}|${valuesText(finding.measured)}`}
          class="catalog-design-finding"
          data-severity={finding.severity}
        >
          <p class="catalog-design-head">
            <code>{finding.rule}</code>{' '}
            <span class="catalog-design-severity">
              {t(`catalog.libraryDesign.severity.${finding.severity}`)}
            </span>
          </p>
          <dl class="catalog-design-facts">
            <dt>{t('catalog.libraryDesign.measured')}</dt>
            <dd>
              <code>{valuesText(finding.measured)}</code>
            </dd>
            <dt>{t('catalog.libraryDesign.expected')}</dt>
            <dd>
              <code>{valuesText(finding.expected)}</code>
            </dd>
            <dt>{t('catalog.libraryDesign.cases')}</dt>
            <dd>
              <code>{finding.cases.join(', ')}</code>
            </dd>
            {finding.modes.length > 0 && (
              <>
                <dt>{t('catalog.libraryDesign.modes')}</dt>
                <dd>
                  <code>{finding.modes.join(', ')}</code>
                </dd>
              </>
            )}
          </dl>
          <p class="muted">{finding.hint}</p>
        </li>
      ))}
    </ul>
  );
}

/** The findings of one type; none without the audit (the project's Catalog window never gives it). */
export function designFindingsOf(
  design: LibraryDesign | null | undefined,
  typeId: string,
): readonly LibraryDesignFinding[] {
  return design?.findings.filter((f) => f.type === typeId) ?? [];
}

/** How many findings the whole library audit has, for the validation line. */
export function designCountOf(design: LibraryDesign | null | undefined): number {
  return design?.findings.length ?? 0;
}
