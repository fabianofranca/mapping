import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  type Catalog,
  type CatalogCodeVariants,
  type CatalogDocExternal,
  type CatalogEntry,
  type CatalogField,
  type ModelMessage,
  rawMessage,
  type Project,
  catalogPageLayout,
  catalogUsage,
  type CatalogSectionId,
  catalogSurface,
  codeLink,
  exampleDrawing,
  sortNotices,
} from '../../model';
import type { TokenSelection } from '../../model/components/tokens';
import { docFolderAccess, type DocFolderAccess } from '../../storage/docRepoFolders';
import type { PackageImages } from '../../storage/packageImages';
import { ContainerMark } from '../ContainerMark';
import { Button } from '../controls';
import { DrawingModeMenu } from '../DrawingModeMenu';
import { messageText } from '../modelMessage';
import { NoticeBlock, NoticeLines } from '../NoticeBadge';
import { Markdown } from '../markdown/Markdown';
import type { ExampleImage } from '../../canvas/components/exampleImages';
import {
  catalogEntryOf,
  catalogModeAxes,
  catalogModeKey,
  catalogModeText,
  normalizeCatalogMode,
} from './catalogMode';
import { ExternalDoc } from './ExternalDoc';
import { Playground, type PlaygroundHost } from './Playground';
import { PreviewImage } from './PreviewImage';
import { drawWarningText } from './drawWarnings';
import { CatalogPageIndex } from './CatalogPageIndex';
import type { LibraryDesignFinding } from '../../model/design/audit';
import { LibraryDesignFindings } from './LibraryDesignFindings';
import { UsageBlock } from './UsageBlock';
import {
  type CatalogImages,
  type CatalogRenderer,
  packageImageOptions,
} from './renderer';

// Page of a Catalog component: header, document, properties, code per
// platform, sources, gallery and playground. Presentation only: nothing here writes or reads disk.

export interface CatalogPageProps {
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly specId: string;
  readonly version: number;
  readonly renderer: CatalogRenderer;
  readonly fontsEpoch?: number;
  readonly images?: CatalogImages;
  /** The drawing mode as a token selection (absent = the default entry of every axis); the Mode menu shows when `onModeChange` is given. */
  readonly mode?: TokenSelection;
  readonly onModeChange?: (mode: TokenSelection) => void;
  readonly project?: Project | null;
  /** The host session's data the Playground draws with (absent on the home screen). */
  readonly playgroundHost?: PlaygroundHost;
  readonly onLink?: (href: string) => void;
  readonly onAddToScreen?: (typeId: string) => void;
  readonly addDisabledReason?: string;
  /** Access to the folders of the documents repositories (tests inject a fake). */
  readonly docAccess?: DocFolderAccess;
  /** Shows the "On this page" index (the maximized dialog) beside the sections. */
  readonly index?: boolean;
  /**
   * What the library's design audit found drawing this type alone (stage #5441, C2): the "Design" section shows only
   * with findings, and only on the Catalog opened from the home screen (the project's window never gives it).
   */
  readonly designFindings?: readonly LibraryDesignFinding[];
}

const NO_FINDINGS: readonly LibraryDesignFinding[] = [];

const TYPE_LABEL = {
  string: 'catalog.page.type.string',
  number: 'catalog.page.type.number',
  date: 'catalog.page.type.date',
  enum: 'catalog.page.type.enum',
  color: 'catalog.page.type.color',
  icon: 'catalog.page.type.icon',
  person: 'catalog.page.type.person',
  tagSet: 'catalog.page.type.tagSet',
  table: 'catalog.page.type.table',
  object: 'catalog.page.type.object',
  ref: 'catalog.page.type.ref',
} as const;

interface FieldRow {
  readonly field: CatalogField;
  readonly depth: number;
}

function flatten(fields: readonly CatalogField[], depth = 0): FieldRow[] {
  return fields.flatMap((field) => [
    { field, depth },
    ...flatten(field.columns ?? field.fields ?? [], depth + 1),
  ]);
}

function PropertiesTable({ fields }: { readonly fields: readonly CatalogField[] }) {
  const rows = flatten(fields);
  return (
    <div class="catalog-table-wrap">
      <table class="catalog-table catalog-props">
        <thead>
          <tr>
            <th scope="col">{t('catalog.page.col.key')}</th>
            <th scope="col">{t('catalog.page.col.label')}</th>
            <th scope="col">{t('catalog.page.col.type')}</th>
            <th scope="col">{t('catalog.page.col.required')}</th>
            <th scope="col">{t('catalog.page.col.options')}</th>
            <th scope="col">{t('catalog.page.col.default')}</th>
            <th scope="col">{t('catalog.page.col.description')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ field, depth }, i) => (
            <tr key={i} data-depth={depth}>
              <th scope="row" class="catalog-prop-key">
                <code style={{ paddingInlineStart: `calc(var(--space-3) * ${depth})` }}>
                  {field.key}
                </code>
              </th>
              <td>{field.label === field.key ? '' : field.label}</td>
              <td>{t(TYPE_LABEL[field.type])}</td>
              <td>{field.required ? t('catalog.page.yes') : ''}</td>
              <td>
                {field.options?.join(', ')}
                {field.accepts?.tags !== undefined && field.accepts.tags.join(', ')}
                {field.accepts?.free === true && t('catalog.page.refFree')}
              </td>
              <td>{field.default === undefined ? '' : String(field.default)}</td>
              <td>
                {field.description}
                <NoticeLines notices={field.notices} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Path of a repository file: a link when the specialization's `repo` gives the URL. */
function CodePath({
  path,
  href,
}: {
  readonly path: string;
  readonly href: string | null;
}) {
  return href !== null ? (
    <a href={href} target="_blank" rel="noreferrer noopener">
      <code>{path}</code>
    </a>
  ) : (
    <code class="muted">{path}</code>
  );
}

/** Variant value → symbol (and file) table, below the `code` base. */
function VariantsTable({
  variants,
  specId,
  platformId,
  project,
}: {
  readonly variants: CatalogCodeVariants;
  readonly specId: string;
  readonly platformId: string;
  readonly project: Project | null;
}) {
  return (
    <div class="catalog-table-wrap">
      <table class="catalog-table" data-variants={platformId}>
        <caption class="catalog-variants-caption">
          {t('catalog.page.codeVariants', { field: variants.fieldLabel })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t('catalog.page.variantValue')}</th>
            <th scope="col">{t('catalog.page.variantSymbol')}</th>
          </tr>
        </thead>
        <tbody>
          {variants.cases.map((kase) => (
            <tr key={kase.value}>
              <th scope="row">
                <code>{kase.value}</code>
              </th>
              <td>
                <code>{kase.symbol}</code>
                {kase.path !== undefined && (
                  <>
                    {' '}
                    <CodePath
                      path={kase.path}
                      href={
                        project !== null
                          ? codeLink(project, {
                              specId,
                              platform: platformId,
                              path: kase.path,
                            })
                          : null
                      }
                    />
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CodeSection({
  entry,
  specId,
  project,
}: {
  readonly entry: CatalogEntry;
  readonly specId: string;
  readonly project: Project | null;
}) {
  return (
    <ul class="catalog-code-list">
      {entry.code.map((code) => {
        const href =
          project !== null && code.path !== undefined
            ? codeLink(project, {
                specId,
                platform: code.platform.id,
                path: code.path,
              })
            : null;
        return (
          <li key={code.platform.id} class="catalog-code">
            <h4 class="catalog-code-platform">
              {code.platform.name}
              {code.platform.language !== undefined && (
                <span class="muted"> ({code.platform.language})</span>
              )}
            </h4>
            <p>
              <code>{code.symbol}</code>
              {code.path !== undefined && (
                <>
                  {' '}
                  <CodePath path={code.path} href={href} />
                </>
              )}
            </p>
            {code.params !== undefined && (
              <dl
                class="catalog-kv catalog-kv-params"
                aria-label={t('catalog.page.codeParams')}
              >
                {Object.entries(code.params).map(([key, value]) => (
                  <div key={key}>
                    <dt>
                      <code>{key}</code>
                      <span class="catalog-kv-arrow" aria-hidden="true">
                        {t('catalog.page.codeParamsArrow')}
                      </span>
                    </dt>
                    <dd>
                      <code>{value}</code>
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {code.values !== undefined && (
              <dl class="catalog-kv" aria-label={t('catalog.page.codeValues')}>
                {Object.entries(code.values).map(([field, map]) => (
                  <div key={field}>
                    <dt>
                      <code>{field}</code>
                    </dt>
                    <dd>
                      {Object.entries(map).map(([from, to]) => (
                        <span key={from} class="catalog-value-pair">
                          <code>{from}</code> → <code>{to}</code>
                        </span>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {code.notes !== undefined && (
              <div class="muted">
                <Markdown text={code.notes} />
              </div>
            )}
            {code.variants !== undefined && (
              <VariantsTable
                variants={code.variants}
                specId={specId}
                platformId={code.platform.id}
                project={project}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function SourcesSection({ entry }: { readonly entry: CatalogEntry }) {
  return (
    <ul class="catalog-sources">
      {entry.sources.map((group) => (
        <li key={group.system}>
          <h4 class="catalog-code-platform">{group.system}</h4>
          <ul>
            {group.items.map((item, i) => (
              <li key={i}>
                {item.name ?? item.id ?? group.system}
                {item.id !== undefined && item.name !== undefined && (
                  <>
                    {' '}
                    <code>{item.id}</code>
                  </>
                )}
                {item.slot !== undefined && (
                  <span class="muted">
                    {' '}
                    {t('catalog.page.sourceSlot', { slot: item.slot })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

interface GalleryItem {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
  readonly image: ExampleImage | null;
  readonly warnings: readonly ModelMessage[];
}

/** The Gallery's Mode menu: one list per library axis of 2 or more entries (decision 21 of #4347). */
function ModeMenu({
  axes,
  mode,
  onChange,
}: {
  readonly axes: ReadonlyMap<string, readonly string[]>;
  readonly mode: TokenSelection;
  readonly onChange: (mode: TokenSelection) => void;
}) {
  const value = catalogModeText(axes, mode);
  return (
    <DrawingModeMenu
      axes={axes}
      effective={(axis) => catalogEntryOf(axes, mode, axis)}
      onPick={(axis, entry) =>
        onChange(normalizeCatalogMode(axes, { ...mode, [axis]: entry }))
      }
      prefix={t('catalog.mode.prefix')}
      value={value}
      buttonLabel={t('catalog.mode.button', { value })}
      listLabel={t('catalog.mode.label')}
    />
  );
}

interface GallerySlot {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
  readonly example: CatalogEntry['examples'][number] | undefined;
}

/** What a Gallery item depends on: the cache key's inputs and the drawing's. */
interface GalleryContext {
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly specId: string;
  readonly version: number;
  readonly renderer: CatalogRenderer;
  readonly fontsEpoch: number;
  readonly imagesEpoch: number;
  readonly imageSource: PackageImages | undefined;
  readonly mode: TokenSelection | undefined;
  /** The mode's image cache key (decision 21 of #4347). */
  readonly modeKey: string;
}

/** The items of an entry, in order: the preview (a component) and then each example. */
function gallerySlots(entry: CatalogEntry): GallerySlot[] {
  const slots: GallerySlot[] = [];
  if (entry.component !== null) {
    slots.push({
      key: 'preview',
      name: t('catalog.gallery.preview'),
      example: undefined,
    });
  }
  entry.examples.forEach((example, i) => {
    slots.push({
      key: `ex-${i}`,
      name: example.name,
      ...(example.description === undefined ? {} : { description: example.description }),
      example,
    });
  });
  return slots;
}

function slotBase(slot: GallerySlot) {
  return {
    key: slot.key,
    name: slot.name,
    ...(slot.description === undefined ? {} : { description: slot.description }),
  };
}

/** The scene of an item and its cache key; `null` when the example has no drawing. */
function galleryScene(ctx: GalleryContext, slot: GallerySlot) {
  const drawing = exampleDrawing(
    ctx.catalog,
    ctx.entry,
    slot.example,
    ctx.renderer.measure,
    undefined,
    ctx.mode,
  );
  if (drawing === null) return null;
  const cacheKey = {
    specId: ctx.specId,
    version: ctx.version,
    typeId: ctx.entry.type.id,
    example: slot.example?.name ?? 'preview',
    width: drawing.root.width,
    height: drawing.root.height,
    mode: ctx.modeKey,
    fontsEpoch: ctx.fontsEpoch,
    imagesEpoch: ctx.imagesEpoch,
  };
  return { drawing, cacheKey };
}

function galleryItemOf(
  ctx: GalleryContext,
  slot: GallerySlot,
  scene: NonNullable<ReturnType<typeof galleryScene>>,
  image: ExampleImage | null,
): GalleryItem {
  const renderWarnings = ctx.renderer.cache
    .warnings(scene.cacheKey)
    .map((w) => rawMessage(drawWarningText(w)));
  return {
    ...slotBase(slot),
    image,
    warnings: [...scene.drawing.warnings, ...renderWarnings],
  };
}

/** The item as the cache holds it (no drawing); `null` while its image is not cached yet. */
function peekGalleryItem(ctx: GalleryContext, slot: GallerySlot): GalleryItem | null {
  const scene = galleryScene(ctx, slot);
  if (scene === null) return { ...slotBase(slot), image: null, warnings: [] };
  const image = ctx.renderer.cache.peek(scene.cacheKey);
  return image === null ? null : galleryItemOf(ctx, slot, scene, image);
}

/** The item, rasterized now when the cache does not hold it. */
function drawGalleryItem(ctx: GalleryContext, slot: GallerySlot): GalleryItem {
  const scene = galleryScene(ctx, slot);
  if (scene === null) return { ...slotBase(slot), image: null, warnings: [] };
  let image: ExampleImage | null;
  try {
    image = ctx.renderer.cache.get(
      scene.cacheKey,
      () => scene.drawing.root,
      packageImageOptions(ctx.specId, ctx.imageSource),
    );
  } catch {
    image = null;
  }
  return galleryItemOf(ctx, slot, scene, image);
}

interface GalleryProgress {
  readonly base: readonly (GalleryItem | null)[];
  readonly items: readonly (GalleryItem | null)[];
}

/**
 * The Gallery's items, `null` where the image is still to be drawn (decision 7 of #4339): the cached
 * ones come at once and the rest is drawn one per frame, in order. Any change of the inputs cancels
 * the pending frame and starts over.
 */
function useGalleryItems(ctx: GalleryContext): {
  slots: GallerySlot[];
  items: readonly (GalleryItem | null)[];
} {
  const { catalog, entry, specId, version, renderer, fontsEpoch, imagesEpoch } = ctx;
  const { imageSource, mode, modeKey } = ctx;
  const { slots, initial } = useMemo(() => {
    const list = gallerySlots(entry);
    return { slots: list, initial: list.map((slot) => peekGalleryItem(ctx, slot)) };
    // `ctx` is made of exactly these inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    catalog,
    entry,
    specId,
    version,
    renderer,
    fontsEpoch,
    imagesEpoch,
    imageSource,
    mode,
    modeKey,
  ]);
  const [progress, setProgress] = useState<GalleryProgress>({
    base: initial,
    items: initial,
  });
  useEffect(() => {
    if (!initial.includes(null)) return undefined;
    let items = initial;
    let stopped = false;
    let cancel = () => undefined as void;
    const step = () => {
      const index = items.indexOf(null);
      const slot = slots[index];
      if (stopped || slot === undefined) return;
      items = items.map((item, i) => (i === index ? drawGalleryItem(ctx, slot) : item));
      setProgress({ base: initial, items });
      if (items.includes(null)) cancel = renderer.frame(step);
    };
    cancel = renderer.frame(step);
    return () => {
      stopped = true;
      cancel();
    };
    // Same inputs as the memo above: `initial` changes with them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  return { slots, items: progress.base === initial ? progress.items : initial };
}

function Gallery({
  catalog,
  entry,
  specId,
  version,
  renderer,
  fontsEpoch,
  images,
  mode,
  modeKey,
}: {
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly specId: string;
  readonly version: number;
  readonly renderer: CatalogRenderer;
  readonly fontsEpoch: number;
  readonly images: CatalogImages | undefined;
  /** The drawing mode (absent = the default entry of every axis) and its image cache key (decision 21). */
  readonly mode: TokenSelection | undefined;
  readonly modeKey: string;
}) {
  const surface = catalogSurface(catalog, mode);
  // A remote image that finishes loading (or the consent that changes) or a package image that
  // finishes decoding invalidates the entry: both epochs only rise, so their sum never repeats.
  const imagesEpoch = renderer.imagesEpoch.value + (images?.epoch ?? 0);
  const { slots, items } = useGalleryItems({
    catalog,
    entry,
    specId,
    version,
    renderer,
    fontsEpoch,
    imagesEpoch,
    imageSource: images?.source,
    mode,
    modeKey,
  });

  return (
    <ul class="catalog-gallery">
      {slots.map((slot, i) => (
        <GalleryCell
          key={slot.key}
          slot={slot}
          item={items[i] ?? null}
          surface={surface}
        />
      ))}
    </ul>
  );
}

function GalleryCell({
  slot,
  item,
  surface,
}: {
  readonly slot: GallerySlot;
  readonly item: GalleryItem | null;
  readonly surface: ReturnType<typeof catalogSurface>;
}) {
  return (
    <li class="catalog-gallery-item">
      {item === null ? (
        <div class="catalog-image-frame catalog-image-frame-empty" aria-busy="true">
          <span class="muted catalog-gallery-missing">
            {t('catalog.gallery.drawing')}
          </span>
        </div>
      ) : item.image !== null ? (
        <PreviewImage
          url={item.image.url}
          width={item.image.width}
          height={item.image.height}
          title={item.name}
          surface={surface}
        />
      ) : (
        <div class="catalog-image-frame catalog-image-frame-empty">
          <span class="muted catalog-gallery-missing">
            {t('catalog.gallery.unavailable')}
          </span>
        </div>
      )}
      <p class="catalog-gallery-name">{slot.name}</p>
      {slot.description !== undefined && <p class="muted">{slot.description}</p>}
      {item !== null && item.warnings.length > 0 && (
        <ul class="catalog-warnings">
          {item.warnings.map((warning, i) => (
            <li key={i}>{messageText(warning)}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

export interface DocumentBodyProps {
  readonly external: CatalogDocExternal | null;
  readonly text: string | null;
  /** Message when there is neither an external reference nor text. */
  readonly emptyKey: 'catalog.documentPage.noText';
  readonly access: DocFolderAccess;
  readonly onLink?: (href: string) => void;
}

/** Text of a document (type or library): external reference, package markdown or the empty message. */
export function DocumentBody({
  external,
  text,
  emptyKey,
  access,
  onLink,
}: DocumentBodyProps) {
  if (external !== null) {
    return (
      <ExternalDoc
        key={`${external.repo}|${external.path}`}
        external={external}
        access={access}
        {...(onLink === undefined ? {} : { onLink })}
      />
    );
  }
  if (text !== null)
    return <Markdown catalog text={text} {...(onLink === undefined ? {} : { onLink })} />;
  return <p class="muted">{t(emptyKey)}</p>;
}

export function CatalogPage({
  catalog,
  entry,
  specId,
  version,
  renderer,
  fontsEpoch = 0,
  images,
  mode,
  onModeChange,
  project = null,
  playgroundHost,
  onLink,
  onAddToScreen,
  addDisabledReason,
  docAccess = docFolderAccess,
  index = false,
  designFindings = NO_FINDINGS,
}: CatalogPageProps) {
  const uid = useId();
  const pageRef = useRef<HTMLElement>(null);
  const layer = catalog.layers.find((l) => l.id === entry.layerId);
  const section = (name: string) => `${uid}-${name}`;
  const modeAxes = useMemo(() => catalogModeAxes(catalog), [catalog]);
  // What the library does not declare (another library was opened) is the default; the empty selection is `undefined`.
  const selection = useMemo(() => normalizeCatalogMode(modeAxes, mode), [modeAxes, mode]);
  const activeMode = Object.keys(selection).length === 0 ? undefined : selection;
  const modeKey = catalogModeKey(selection);
  const layout = catalogPageLayout(catalog.spec ?? {}, entry);
  // The Mode selector sits in the first shown section that draws: Gallery or Playground.
  const modeIn = layout.sections.find((id) => id === 'gallery' || id === 'playground');
  const modeMenu =
    modeAxes.size > 0 && onModeChange !== undefined ? (
      <ModeMenu axes={modeAxes} mode={selection} onChange={onModeChange} />
    ) : null;
  const heading = (id: CatalogSectionId, title: string) => (
    <div class="catalog-gallery-heading">
      <h3 id={section(id)} tabIndex={-1}>
        {title}
      </h3>
      {modeIn === id && modeMenu}
    </div>
  );
  const body: Record<CatalogSectionId, () => preact.ComponentChild> = {
    doc: () => (
      <DocumentBody
        external={entry.docExternal}
        text={entry.docText}
        emptyKey="catalog.documentPage.noText"
        access={docAccess}
        {...(onLink === undefined ? {} : { onLink })}
      />
    ),
    // Empty notes never get here: `catalogPageLayout` drops the section.
    notes: () => (
      <Markdown
        catalog
        text={entry.notesText ?? ''}
        {...(onLink === undefined ? {} : { onLink })}
      />
    ),
    props: () => <PropertiesTable fields={entry.fields} />,
    code: () => <CodeSection entry={entry} specId={specId} project={project} />,
    sources: () => <SourcesSection entry={entry} />,
    gallery: () => (
      <Gallery
        catalog={catalog}
        entry={entry}
        specId={specId}
        version={version}
        renderer={renderer}
        fontsEpoch={fontsEpoch}
        images={images}
        mode={activeMode}
        modeKey={modeKey}
      />
    ),
    playground: () => (
      <Playground
        key={entry.type.id}
        catalog={catalog}
        entry={entry}
        renderer={renderer}
        fontsEpoch={fontsEpoch}
        specId={specId}
        project={project}
        {...playgroundHost}
        {...(activeMode === undefined ? {} : { mode: activeMode })}
        {...(images === undefined ? {} : { images })}
      />
    ),
  };
  const titles: Record<CatalogSectionId, string> = {
    doc: t('catalog.page.document'),
    notes: layout.notesTitle ?? '',
    props: t('catalog.page.properties'),
    code: t('catalog.page.code'),
    sources: t('catalog.page.sources'),
    gallery: t('catalog.gallery.title'),
    playground: t('catalog.playground.title'),
  };
  // A section with no title (only the free section can have none) is named by an `aria-label` and draws no heading.
  const sectionName = (id: CatalogSectionId) =>
    titles[id] === ''
      ? { 'aria-label': t('catalog.page.notesLabel') }
      : { 'aria-labelledby': section(id) };
  const sectionHeading = (id: CatalogSectionId) => {
    if (titles[id] === '') return null;
    if (id === 'gallery' || id === 'playground') return heading(id, titles[id]);
    return (
      <h3 id={section(id)} tabIndex={-1}>
        {titles[id]}
      </h3>
    );
  };
  // The free section has no default title: with none, an index entry would have no text, so it is left out.
  const indexEntries = layout.sections
    .filter((id) => titles[id] !== '')
    .map((id) => ({ id, title: titles[id] }));
  const showIndex = index && indexEntries.length > 0;
  const usage = catalogUsage(catalog, entry);
  return (
    <article
      class={showIndex ? 'catalog-page catalog-page-indexed' : 'catalog-page'}
      aria-label={entry.type.name}
      ref={pageRef}
    >
      {showIndex && (
        <CatalogPageIndex
          entries={indexEntries}
          headingId={section}
          rows={
            layout.sections.length +
            (usage === null ? 1 : 2) +
            (designFindings.length > 0 ? 1 : 0)
          }
          page={pageRef}
        />
      )}
      <header class="catalog-page-header">
        <div class="catalog-page-title">
          <h2 class="catalog-page-name">{entry.type.name}</h2>
          {entry.container && <ContainerMark />}
          {onAddToScreen !== undefined && (
            <Button
              variant="primary"
              disabled={addDisabledReason !== undefined || entry.component === null}
              title={addDisabledReason}
              onClick={() => onAddToScreen(entry.type.id)}
            >
              {entry.type.floating === true
                ? t('library.addToCanvas')
                : t('catalog.page.addToContainer')}
            </Button>
          )}
        </div>
        {layout.header.id && (
          <p class="muted catalog-page-meta">
            <code>{entry.type.id}</code>
            {layer !== undefined && <> · {layer.name}</>}
          </p>
        )}
        {layout.header.description && entry.type.description !== undefined && (
          <p>{entry.type.description}</p>
        )}
        {layout.header.notices &&
          sortNotices(entry.type.notices ?? []).map((notice, index) => (
            <NoticeBlock key={`${notice.kind}-${index}`} notice={notice} />
          ))}
        {entry.componentProblem !== undefined && (
          <p class="field-error" role="alert">
            {t('catalog.page.componentProblem', {
              problem: messageText(entry.componentProblem),
            })}
          </p>
        )}
      </header>

      {usage !== null && <UsageBlock usage={usage} onLink={onLink} />}

      {layout.sections.map((id) => (
        <section key={id} class="catalog-section" {...sectionName(id)}>
          {sectionHeading(id)}
          {body[id]()}
        </section>
      ))}

      {designFindings.length > 0 && (
        <section class="catalog-section" aria-labelledby={section('design')}>
          <h3 id={section('design')} tabIndex={-1}>
            {t('catalog.libraryDesign.title')}
          </h3>
          <LibraryDesignFindings findings={designFindings} />
        </section>
      )}
    </article>
  );
}
