import { t } from '../../i18n';
import type { CatalogUsage, TypeProfile, TypeProfileEmphasis } from '../../model';

// The "When to use" block of the component page (stage #3658, B1, decision 23): the type's `usage`
// and the profile the search reads. Not a section: it sits under the header, whatever `catalogPage`
// says. Ids (role, kind, field, options) are code and are not translated; the library's text is as written.

export interface UsageBlockProps {
  readonly usage: CatalogUsage;
  /** Opens a related type's page (the same navigation as a `mapping://` link). */
  readonly onLink?: (href: string) => void;
}

function sourceLabel(source: 'declared' | 'inferred'): string {
  return t(source === 'declared' ? 'catalog.usage.declared' : 'catalog.usage.inferred');
}

function Source({ source }: { readonly source: 'declared' | 'inferred' }) {
  return <span class="muted"> ({sourceLabel(source)})</span>;
}

function Codes({ ids }: { readonly ids: readonly string[] }) {
  return (
    <>
      {ids.map((id, index) => (
        <>
          {index > 0 && ', '}
          <code key={id}>{id}</code>
        </>
      ))}
    </>
  );
}

function EmphasisValue({ emphasis }: { readonly emphasis: TypeProfileEmphasis }) {
  if ('level' in emphasis) {
    return (
      <>
        <code>{emphasis.level}</code>
        <Source source={emphasis.source} />
      </>
    );
  }
  const levels = [
    ['high', emphasis.high],
    ['medium', emphasis.medium],
    ['low', emphasis.low],
  ] as const;
  return (
    <>
      <code>{emphasis.field}</code>:{' '}
      {levels
        .filter(([, options]) => options.length > 0)
        .map(([level, options], index) => (
          <>
            {index > 0 && '; '}
            <code key={level}>{level}</code> = <Codes ids={options} />
          </>
        ))}
      <Source source={emphasis.source} />
    </>
  );
}

function ProfileLine({ profile }: { readonly profile: TypeProfile }) {
  return (
    <>
      {profile.role !== undefined && (
        <span class="usage-block-part">
          {t('catalog.usage.role')} <code>{profile.role.id}</code>
          <Source source={profile.role.source} />
        </span>
      )}
      {profile.kind !== undefined && (
        <span class="usage-block-part">
          {t('catalog.usage.kind')} <code>{profile.kind.id}</code>
          <Source source={profile.kind.source} />
        </span>
      )}
      {profile.emphasis !== undefined && (
        <span class="usage-block-part">
          {t('catalog.usage.emphasis')} <EmphasisValue emphasis={profile.emphasis} />
        </span>
      )}
    </>
  );
}

function hasProfile(profile: TypeProfile): boolean {
  return (
    profile.role !== undefined ||
    profile.kind !== undefined ||
    profile.emphasis !== undefined
  );
}

export function UsageBlock({ usage, onLink }: UsageBlockProps) {
  return (
    <div class="usage-block" role="group" aria-label={t('catalog.usage.title')}>
      {usage.when !== undefined && (
        <p>
          <strong>{t('catalog.usage.when')}</strong>
          <br />
          {usage.when}
        </p>
      )}
      {usage.whenNot !== undefined && (
        <p>
          <strong>{t('catalog.usage.whenNot')}</strong>
          <br />
          {usage.whenNot}
        </p>
      )}
      {usage.aliases.length > 0 && (
        <p>
          <strong>{t('catalog.usage.aliases')}</strong>
          <br />
          {usage.aliases.join(', ')}
        </p>
      )}
      {usage.related.length > 0 && (
        <p>
          <strong>{t('catalog.usage.related')}</strong>
          <br />
          {usage.related.map((related, index) => (
            <span key={related.id}>
              {index > 0 && ', '}
              {related.name === null || onLink === undefined ? (
                (related.name ?? related.id)
              ) : (
                <a
                  href={`mapping://${encodeURIComponent(related.id)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    onLink(`mapping://${encodeURIComponent(related.id)}`);
                  }}
                >
                  {related.name}
                </a>
              )}
            </span>
          ))}
        </p>
      )}
      {hasProfile(usage.profile) && (
        <p>
          <strong>{t('catalog.usage.profile')}</strong>
          <br />
          <ProfileLine profile={usage.profile} />
        </p>
      )}
    </div>
  );
}
