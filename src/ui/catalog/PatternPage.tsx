import { t } from '../../i18n';
import {
  type Catalog,
  type CatalogPattern,
  type SpecContainerClassSet,
  catalogSurface,
} from '../../model';
import type { TokenSelection } from '../../model/components/tokens';
import { messageText } from '../modelMessage';
import { Markdown } from '../markdown/Markdown';
import { type CatalogImages, type CatalogRenderer } from './renderer';
import { PreviewImage } from './PreviewImage';
import {
  usePatternImages,
  type PatternImageItem,
  type PatternImages,
} from './patternImages';

// The page of a screen pattern (stage #3658, A3, decision 18): its name, `<specId>/<patternId>`, the library's own
// text (description, when to use, when not, aliases, where it applies), the drawing of its tree and of each state,
// and its document. Presentation only; the drawings come from `usePatternImages` (only this page's trees are drawn).

export interface PatternPageProps {
  readonly catalog: Catalog;
  readonly pattern: CatalogPattern;
  readonly specId: string;
  readonly version: number;
  readonly renderer: CatalogRenderer;
  readonly fontsEpoch: number;
  readonly images: CatalogImages | undefined;
  /** The drawing mode (absent = the default entry of every axis) and its image cache key. */
  readonly mode: TokenSelection | undefined;
  readonly modeKey: string;
  readonly onLink?: (href: string) => void;
}

/** One line per set the pattern names: "<set name>: <class names>", the ids where the library does not declare them. */
function appliesInLines(
  pattern: CatalogPattern,
  sets: readonly SpecContainerClassSet[],
): string[] {
  return Object.entries(pattern.pattern.appliesIn ?? {}).map(([setId, classIds]) => {
    const set = sets.find((s) => s.id === setId);
    const names = classIds.map((id) => set?.classes.find((c) => c.id === id)?.name ?? id);
    return `${set?.name ?? setId}: ${names.join(', ')}`;
  });
}

function TextPart({
  label,
  children,
}: {
  label: string;
  children: preact.ComponentChild;
}) {
  return (
    <p>
      <strong>{label}</strong>
      <br />
      {children}
    </p>
  );
}

function Drawing({
  item,
  surface,
}: {
  readonly item: PatternImageItem;
  readonly surface: string | undefined;
}) {
  const name = item.name ?? t('catalog.pattern.drawing');
  return (
    <li class="catalog-gallery-item">
      {item.problem !== null ? (
        <p class="field-error" role="alert">
          {t('catalog.pattern.treeProblem', { problem: item.problem })}
        </p>
      ) : item.image !== null ? (
        <PreviewImage
          url={item.image.url}
          width={item.image.width}
          height={item.image.height}
          title={name}
          surface={surface}
        />
      ) : (
        <div
          class="catalog-image-frame catalog-image-frame-empty"
          aria-busy={item.pending ? 'true' : undefined}
        >
          <span class="muted catalog-gallery-missing">
            {item.pending
              ? t('catalog.gallery.drawing')
              : t('catalog.gallery.unavailable')}
          </span>
        </div>
      )}
      <p class="catalog-gallery-name">{name}</p>
    </li>
  );
}

function PatternUsage({
  pattern,
  sets,
}: {
  readonly pattern: CatalogPattern;
  readonly sets: readonly SpecContainerClassSet[];
}) {
  const { pattern: entry } = pattern;
  const applies = appliesInLines(pattern, sets);
  const aliases = entry.aliases ?? [];
  if (
    entry.when === undefined &&
    entry.whenNot === undefined &&
    aliases.length === 0 &&
    applies.length === 0
  )
    return null;
  return (
    <div class="usage-block" role="group" aria-label={t('catalog.usage.title')}>
      {entry.when !== undefined && (
        <TextPart label={t('catalog.usage.when')}>{entry.when}</TextPart>
      )}
      {entry.whenNot !== undefined && (
        <TextPart label={t('catalog.usage.whenNot')}>{entry.whenNot}</TextPart>
      )}
      {aliases.length > 0 && (
        <TextPart label={t('catalog.usage.aliases')}>{aliases.join(', ')}</TextPart>
      )}
      {applies.length > 0 && (
        <div>
          <strong>{t('catalog.pattern.appliesIn')}</strong>
          <ul class="catalog-pattern-applies">
            {applies.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The pattern's own problem (the file did not load), else the drawing's; `null` when it loads. */
function problemOf(
  pattern: CatalogPattern,
  preview: PatternImages['preview'],
): string | null {
  if (pattern.problem !== undefined) return messageText(pattern.problem);
  return preview.ok ? null : preview.problem;
}

function PatternHeader({
  pattern,
  specId,
  problem,
}: {
  readonly pattern: CatalogPattern;
  readonly specId: string;
  readonly problem: string | null;
}) {
  const { pattern: entry } = pattern;
  return (
    <header class="catalog-page-header">
      <h2 class="catalog-page-name">{entry.name}</h2>
      <p class="muted catalog-page-meta">
        <code>{`${specId}/${entry.id}`}</code>
      </p>
      {entry.description !== undefined && <p>{entry.description}</p>}
      {problem !== null && (
        <p class="field-error" role="alert">
          {t('catalog.pattern.problem', { problem })}
        </p>
      )}
    </header>
  );
}

function PatternDocument({
  text,
  onLink,
}: {
  readonly text: string | null;
  readonly onLink?: (href: string) => void;
}) {
  if (text === null) return null;
  return (
    <section class="catalog-section">
      <h3>{t('catalog.page.document')}</h3>
      <Markdown catalog text={text} {...(onLink === undefined ? {} : { onLink })} />
    </section>
  );
}

export function PatternPage({
  catalog,
  pattern,
  specId,
  version,
  renderer,
  fontsEpoch,
  images,
  mode,
  modeKey,
  onLink,
}: PatternPageProps) {
  const drawn = usePatternImages({
    catalog,
    pattern,
    specId,
    version,
    renderer,
    fontsEpoch,
    imagesEpoch: renderer.imagesEpoch.value + (images?.epoch ?? 0),
    imageSource: images?.source,
    mode,
    modeKey,
  });
  const surface = catalogSurface(catalog, mode);
  const problem = problemOf(pattern, drawn.preview);
  return (
    <article class="catalog-page" aria-label={pattern.pattern.name}>
      <PatternHeader pattern={pattern} specId={specId} problem={problem} />
      <PatternUsage pattern={pattern} sets={catalog.spec?.containerClasses ?? []} />
      {drawn.items.length > 0 && (
        <section class="catalog-section" aria-label={t('catalog.pattern.drawing')}>
          <ul class="catalog-gallery">
            {drawn.items.map((item) => (
              <Drawing key={item.key} item={item} surface={surface} />
            ))}
          </ul>
        </section>
      )}
      <PatternDocument
        text={pattern.docText}
        {...(onLink === undefined ? {} : { onLink })}
      />
    </article>
  );
}
