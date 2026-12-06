import { useId, useMemo } from 'preact/hooks';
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
  catalogSurface,
  codeLink,
  exampleDrawing,
  sortNotices,
} from '../../model';
import type { TokenSelection } from '../../model/components/tokens';
import { docFolderAccess, type DocFolderAccess } from '../../storage/docRepoFolders';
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
import { Playground } from './Playground';
import { PreviewImage } from './PreviewImage';
import { drawWarningText } from './drawWarnings';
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
  readonly onLink?: (href: string) => void;
  readonly onAddToScreen?: (typeId: string) => void;
  readonly addDisabledReason?: string;
  /** Access to the folders of the documents repositories (tests inject a fake). */
  readonly docAccess?: DocFolderAccess;
}

const TYPE_LABEL = {
  string: 'catalog.page.type.string',
  number: 'catalog.page.type.number',
  date: 'catalog.page.type.date',
  enum: 'catalog.page.type.enum',
  color: 'catalog.page.type.color',
  icon: 'catalog.page.type.icon',
  table: 'catalog.page.type.table',
  ref: 'catalog.page.type.ref',
} as const;

interface FieldRow {
  readonly field: CatalogField;
  readonly depth: number;
}

function flatten(fields: readonly CatalogField[], depth = 0): FieldRow[] {
  return fields.flatMap((field) => [
    { field, depth },
    ...flatten(field.columns ?? [], depth + 1),
  ]);
}

function PropertiesTable({ fields }: { readonly fields: readonly CatalogField[] }) {
  const rows = flatten(fields);
  if (rows.length === 0) return <p class="muted">{t('catalog.page.noFields')}</p>;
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
              <td>{field.label}</td>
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
  if (entry.code.length === 0) return <p class="muted">{t('catalog.page.noCode')}</p>;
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
  if (entry.sources.length === 0)
    return <p class="muted">{t('catalog.page.noSources')}</p>;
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
  const imageSource = images?.source;
  const items = useMemo((): GalleryItem[] => {
    const make = (
      key: string,
      name: string,
      description: string | undefined,
      example: (typeof entry.examples)[number] | undefined,
    ): GalleryItem => {
      const drawing = exampleDrawing(
        catalog,
        entry,
        example,
        renderer.measure,
        undefined,
        mode,
      );
      const base = { key, name, ...(description === undefined ? {} : { description }) };
      if (drawing === null) return { ...base, image: null, warnings: [] };
      let image: ExampleImage | null;
      const cacheKey = {
        specId,
        version,
        typeId: entry.type.id,
        example: example?.name ?? 'preview',
        width: drawing.root.width,
        height: drawing.root.height,
        mode: modeKey,
        fontsEpoch,
        imagesEpoch,
      };
      try {
        image = renderer.cache.get(
          cacheKey,
          () => drawing.root,
          packageImageOptions(specId, imageSource),
        );
      } catch {
        image = null;
      }
      const renderWarnings = renderer.cache
        .warnings(cacheKey)
        .map((w) => rawMessage(drawWarningText(w)));
      return { ...base, image, warnings: [...drawing.warnings, ...renderWarnings] };
    };
    const list: GalleryItem[] = [];
    if (entry.component !== null) {
      list.push(make('preview', t('catalog.gallery.preview'), undefined, undefined));
    }
    entry.examples.forEach((example, i) => {
      list.push(make(`ex-${i}`, example.name, example.description, example));
    });
    return list;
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

  if (items.length === 0) return <p class="muted">{t('catalog.gallery.empty')}</p>;
  return (
    <ul class="catalog-gallery">
      {items.map((item) => (
        <li key={item.key} class="catalog-gallery-item">
          {item.image !== null ? (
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
          <p class="catalog-gallery-name">{item.name}</p>
          {item.description !== undefined && <p class="muted">{item.description}</p>}
          {item.warnings.length > 0 && (
            <ul class="catalog-warnings">
              {item.warnings.map((warning, i) => (
                <li key={i}>{messageText(warning)}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface DocumentBodyProps {
  readonly external: CatalogDocExternal | null;
  readonly text: string | null;
  /** Message when there is neither an external reference nor text. */
  readonly emptyKey: 'catalog.page.noDoc' | 'catalog.documentPage.noText';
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
    return <Markdown text={text} {...(onLink === undefined ? {} : { onLink })} />;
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
  onLink,
  onAddToScreen,
  addDisabledReason,
  docAccess = docFolderAccess,
}: CatalogPageProps) {
  const uid = useId();
  const layer = catalog.layers.find((l) => l.id === entry.layerId);
  const section = (name: string) => `${uid}-${name}`;
  const modeAxes = useMemo(() => catalogModeAxes(catalog), [catalog]);
  // What the library does not declare (another library was opened) is the default; the empty selection is `undefined`.
  const selection = useMemo(() => normalizeCatalogMode(modeAxes, mode), [modeAxes, mode]);
  const activeMode = Object.keys(selection).length === 0 ? undefined : selection;
  const modeKey = catalogModeKey(selection);
  return (
    <article class="catalog-page" aria-label={entry.type.name}>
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
        <p class="muted catalog-page-meta">
          <code>{entry.type.id}</code>
          {layer !== undefined && <> · {layer.name}</>}
        </p>
        {entry.type.description !== undefined && <p>{entry.type.description}</p>}
        {sortNotices(entry.type.notices ?? []).map((notice, index) => (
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

      <section aria-labelledby={section('doc')} class="catalog-section">
        <h3 id={section('doc')}>{t('catalog.page.document')}</h3>
        <DocumentBody
          external={entry.docExternal}
          text={entry.docText}
          emptyKey="catalog.page.noDoc"
          access={docAccess}
          {...(onLink === undefined ? {} : { onLink })}
        />
      </section>

      <section aria-labelledby={section('props')} class="catalog-section">
        <h3 id={section('props')}>{t('catalog.page.properties')}</h3>
        <PropertiesTable fields={entry.fields} />
      </section>

      <section aria-labelledby={section('code')} class="catalog-section">
        <h3 id={section('code')}>{t('catalog.page.code')}</h3>
        <CodeSection entry={entry} specId={specId} project={project} />
      </section>

      <section aria-labelledby={section('sources')} class="catalog-section">
        <h3 id={section('sources')}>{t('catalog.page.sources')}</h3>
        <SourcesSection entry={entry} />
      </section>

      <section aria-labelledby={section('gallery')} class="catalog-section">
        <div class="catalog-gallery-heading">
          <h3 id={section('gallery')}>{t('catalog.gallery.title')}</h3>
          {modeAxes.size > 0 && onModeChange !== undefined && (
            <ModeMenu axes={modeAxes} mode={selection} onChange={onModeChange} />
          )}
        </div>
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
      </section>

      <section aria-labelledby={section('playground')} class="catalog-section">
        <h3 id={section('playground')}>{t('catalog.playground.title')}</h3>
        <Playground
          key={entry.type.id}
          catalog={catalog}
          entry={entry}
          renderer={renderer}
          fontsEpoch={fontsEpoch}
          specId={specId}
          {...(activeMode === undefined ? {} : { mode: activeMode })}
          {...(images === undefined ? {} : { images })}
        />
      </section>
    </article>
  );
}
