import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import {
  type Catalog,
  type CatalogDocument,
  type CatalogEntry,
  type CatalogPattern,
  type FormatRunner,
  type CatalogSearchMatch,
  type Project,
  appliesInAllows,
  findEntry,
  rankPatterns,
  searchCatalog,
} from '../../model';
import type { LibraryDesign } from '../../model/design/audit';
import { designCountOf, designFindingsOf } from './LibraryDesignFindings';
import type { LibraryReport } from '../../model/library';
import type { TokenSelection } from '../../model/components/tokens';
import type { AppLibraryIssue } from '../../storage/specPackage';
import { Button, IconButton, TextField } from '../controls';
import { ContainerMark } from '../ContainerMark';
import { TypeNoticeBadge } from '../NoticeBadge';
import { Dialog } from '../Dialog';
import { LibraryIssueList } from '../LibraryIssueList';
import { CatalogPage } from './CatalogPage';
import type { PlaygroundHost } from './Playground';
import { DesignRulesPage } from './DesignRulesPage';
import { FormatsPage } from './FormatsPage';
import { catalogModeAxes, catalogModeKey, normalizeCatalogMode } from './catalogMode';
import { LibraryDocumentPage } from './LibraryDocumentPage';
import type { NewPatternScreenArgs } from '../../store/project';
import type { NewScreenOutcome } from './NewPatternScreenDialog';
import { PatternPage } from './PatternPage';
import {
  type CatalogImages,
  type CatalogRenderer,
  defaultCatalogRenderer,
} from './renderer';

// Catalog of a library: validation at the top, list of components by layer (with search)
// and the component page. `split`: list and page side by side (home screen); `list`: only the
// list, and the page opens in a dialog (narrow editor window). Presentation only.

export interface CatalogViewProps {
  readonly catalog: Catalog;
  /** Id of the specialization (key of the image cache and of the destination `mapping://<specId>/<typeId>`). */
  readonly specId: string;
  readonly version: number;
  readonly fontsEpoch?: number;
  /** The library's package images (absent = every package image is the placeholder). */
  readonly images?: CatalogImages;
  /** Open project: with it the code `path` becomes a repository link. */
  readonly project?: Project | null;
  /** The session's people and person, for the Playground (the editor's window only). */
  readonly playgroundHost?: PlaygroundHost;
  readonly layout: 'split' | 'list';
  readonly onAddToScreen?: (typeId: string) => void;
  /** Reason Add is disabled (becomes the `title`). */
  readonly addDisabledReason?: string;
  /** "New screen" of a pattern page (the editor's Catalog window only); absent, the page has no such button. */
  readonly onNewScreen?: (args: NewPatternScreenArgs) => NewScreenOutcome;
  /** Reason "New screen" is disabled (becomes the `title`). */
  readonly newScreenDisabledReason?: string;
  readonly initialTypeId?: string;
  /** Where the drawing mode starts (axis → entry); an axis or entry the library does not declare is ignored. Never written back. */
  readonly initialMode?: TokenSelection;
  /** Measurer, rasterizer and cache; the default uses Konva (tests inject a fake). */
  readonly renderer?: CatalogRenderer;
  /**
   * Runs the plugins of the library's formats (the sandbox's runner): the "File formats" page draws the
   * examples with it; without it the examples are not drawn.
   */
  readonly formatRunner?: FormatRunner;
  /** Problems found after the validation (the formats' checks, which run a plugin): counted in the validation line. */
  readonly extraIssues?: readonly AppLibraryIssue[];
  /** The validation report to show (default `catalog.report`); the proofs grow it while they run. */
  readonly report?: LibraryReport;
  /** The drawing proofs are still running: the line says so and never says "valid". */
  readonly validating?: boolean;
  /** The drawing proofs stopped on an error: the package is not reported as valid. */
  readonly proofsFailed?: boolean;
  /**
   * The library's design audit (stage #5441, C2): counted on the validation line and shown as a "Design" section on
   * the page of each type that has findings. Only the Catalog opened from the home screen gives it.
   */
  readonly design?: LibraryDesign | null;
  /**
   * The effective classes (set id → class id) of the container in view, in the editor's window: the screen
   * patterns that do not apply in them are listed apart, under "For other classes". Absent or empty = one group.
   */
  readonly containerClasses?: Readonly<Record<string, string>>;
}

const ISSUES_COLLAPSE_AT = 6;
const NO_ISSUES: readonly AppLibraryIssue[] = [];
/** The `data-type-id` of the list item that opens the formats page (no type has this id: `:` is not allowed). */
const FORMATS_ID = 'formats:';
/** The `data-type-id` of the list item that opens the design rules page (same reason). */
const DESIGN_ID = 'design:';
/** The `data-type-id` prefix of a screen pattern's list item (no type id has a `:`). */
const PATTERN_PREFIX = 'pattern:';

/** Resolves `mapping://<specId>/<typeId>` (or `mapping://<typeId>`); `null` if it does not match. */
export function resolveCatalogLink(
  catalog: Catalog,
  specId: string,
  href: string,
): string | null {
  const match = /^mapping:\/\/([^?#]*)/.exec(href);
  if (match?.[1] === undefined) return null;
  let parts: string[];
  try {
    parts = match[1]
      .split('/')
      .filter((p) => p !== '')
      .map((p) => decodeURIComponent(p));
  } catch {
    return null;
  }
  if (parts.length === 0 || parts.length > 2) return null;
  if (parts.length === 2 && parts[0] !== specId) return null;
  const typeId = parts[parts.length - 1];
  return typeId !== undefined && findEntry(catalog, typeId) !== undefined ? typeId : null;
}

function matches(entry: CatalogEntry, query: string): boolean {
  if (query === '') return true;
  const haystack = `${entry.type.name} ${entry.type.id} ${entry.type.description ?? ''}`;
  return haystack.toLowerCase().includes(query);
}

/** The patterns the list shows: all of them, or the ones `rankPatterns` keeps for the text, in its order. */
function listedPatterns(
  catalog: Catalog,
  query: string,
  specId: string,
): readonly CatalogPattern[] {
  if (catalog.patterns.length === 0 || query.trim() === '') return catalog.patterns;
  const candidates = catalog.patterns.map((p) => ({
    specId,
    pattern: p.pattern,
    document: p.docText ?? undefined,
  }));
  const ranked = rankPatterns(candidates, [], { query, limit: candidates.length });
  return ranked.patterns.flatMap((r) =>
    catalog.patterns.filter((p) => p.pattern.id === r.item.pattern.id),
  );
}

/** One list item of a screen pattern: the documented loose `.catalog-entry` button. */
function PatternEntry({
  pattern,
  current,
  onSelect,
}: {
  readonly pattern: CatalogPattern;
  readonly current: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <li>
      {/* Exception to Button: list option of catalog screen patterns (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
      <button
        type="button"
        class="catalog-entry"
        data-type-id={`${PATTERN_PREFIX}${pattern.pattern.id}`}
        aria-current={current ? 'true' : undefined}
        onClick={onSelect}
      >
        <span class="catalog-entry-name">{pattern.pattern.name}</span>
      </button>
    </li>
  );
}

/** The "Screen patterns" group: the patterns that apply in the classes in view, then "For other classes". */
function PatternGroup({
  patterns,
  classes,
  currentId,
  onSelect,
}: {
  readonly patterns: readonly CatalogPattern[];
  readonly classes: Readonly<Record<string, string>> | undefined;
  readonly currentId: string | null;
  readonly onSelect: (id: string) => void;
}) {
  if (patterns.length === 0) return null;
  const fits = (p: CatalogPattern) => appliesInAllows(p.pattern.appliesIn, classes);
  const here = patterns.filter(fits);
  const apart = patterns.filter((p) => !fits(p));
  const entries = (list: readonly CatalogPattern[]) => (
    <ul class="catalog-entries">
      {list.map((p) => (
        <PatternEntry
          key={p.pattern.id}
          pattern={p}
          current={p.pattern.id === currentId}
          onSelect={() => onSelect(p.pattern.id)}
        />
      ))}
    </ul>
  );
  return (
    <section class="catalog-layer" aria-label={t('catalog.patterns')}>
      <h3 class="catalog-layer-name">{t('catalog.patterns')}</h3>
      {here.length > 0 && entries(here)}
      {apart.length > 0 && (
        <section
          class="catalog-layer catalog-layer-apart"
          aria-label={t('catalog.patterns.other')}
        >
          <h4 class="catalog-layer-name">{t('catalog.patterns.other')}</h4>
          {entries(apart)}
        </section>
      )}
    </section>
  );
}

function matchesDocument(document: CatalogDocument, query: string): boolean {
  return `${document.name} ${document.id}`.toLowerCase().includes(query);
}

/** One ranked result: the entry, its layer's name and the first reason the search gave for it. */
interface RankedResult {
  readonly entry: CatalogEntry;
  readonly layerName: string;
  readonly match: CatalogSearchMatch;
}

/** The ranked matches as list items, in rank order (a match with no entry in the catalog is left out). */
function rankedResults(
  catalog: Catalog,
  matches: readonly CatalogSearchMatch[],
): RankedResult[] {
  const layerNames = new Map(catalog.layers.map((layer) => [layer.id, layer.name]));
  return matches.flatMap((match) => {
    const entry = findEntry(catalog, match.typeId);
    return entry === undefined
      ? []
      : [{ entry, layerName: layerNames.get(entry.layerId) ?? '', match }];
  });
}

/** The reason line of a result: "<place>: <words>", the place translated. */
function whyLine(match: CatalogSearchMatch): string {
  return t('catalog.view.why', {
    place: t(`catalog.view.in.${match.why.in}` as TranslationKey),
    words: match.why.words,
  });
}

/** The line's sentence: the counts while checking or with problems, else "valid" (never after a failed proof). */
function validationText(args: {
  readonly errors: number;
  readonly warnings: number;
  readonly issueCount: number;
  readonly validating: boolean;
  readonly proofsFailed: boolean;
}): string {
  if (args.validating || args.issueCount > 0)
    return args.issueCount > 0
      ? t('catalog.view.summary', { errors: args.errors, warnings: args.warnings })
      : '';
  return args.proofsFailed ? t('catalog.view.proofsFailed') : t('catalog.view.valid');
}

interface ValidationLineProps {
  readonly errors: number;
  readonly warnings: number;
  readonly issueCount: number;
  readonly validating: boolean;
  readonly proofsFailed: boolean;
  /** How many design findings the library audit found; `0` says nothing. */
  readonly designCount: number;
  readonly issuesShown: boolean;
  readonly toggle: () => void;
}

/** The validation line: "valid" only when the proofs are over; while they run, the problems known so far. */
function ValidationLine({
  errors,
  warnings,
  issueCount,
  validating,
  proofsFailed,
  designCount,
  issuesShown,
  toggle,
}: ValidationLineProps) {
  return (
    <p
      class={errors > 0 ? 'catalog-validation-bad' : 'muted'}
      role={errors > 0 ? 'alert' : undefined}
    >
      {validationText({ errors, warnings, issueCount, validating, proofsFailed })}
      {issueCount > 0 && (
        <>
          {' '}
          <Button size="sm" variant="ghost" aria-expanded={issuesShown} onClick={toggle}>
            {issuesShown ? t('catalog.view.hideIssues') : t('catalog.view.showIssues')}
          </Button>
        </>
      )}
      {designCount > 0 && <> {t('catalog.view.designCount', { count: designCount })}</>}
      {validating && (
        <>
          {' '}
          <span role="status">{t('catalog.view.validating')}</span>
        </>
      )}
    </p>
  );
}

export function CatalogView({
  catalog,
  specId,
  version,
  fontsEpoch = 0,
  images,
  project = null,
  playgroundHost,
  layout,
  onAddToScreen,
  addDisabledReason,
  onNewScreen,
  newScreenDisabledReason,
  initialTypeId,
  initialMode,
  renderer,
  formatRunner,
  extraIssues = NO_ISSUES,
  report = catalog.report,
  validating = false,
  proofsFailed = false,
  design,
  containerClasses,
}: CatalogViewProps) {
  const engine = renderer ?? defaultCatalogRenderer();
  const initial =
    initialTypeId !== undefined && findEntry(catalog, initialTypeId) !== undefined
      ? initialTypeId
      : null;
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initial);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [formatsOpen, setFormatsOpen] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [patternId, setPatternId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(layout === 'list' && initial !== null);
  // Maximized dialog (list layout): never stored; every closing goes back to the normal size.
  const [maximized, setMaximized] = useState(false);
  const closeDialog = () => {
    setDialogOpen(false);
    setMaximized(false);
  };
  const [issuesOpen, setIssuesOpen] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The drawing mode of the Gallery and the Playground, a token selection: kept while the catalog is open
  // (across components), never stored; it starts from `initialMode`, else the library's default entries.
  const [mode, setMode] = useState<TokenSelection | undefined>(initialMode);
  const listRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const dialogContentRef = useRef<HTMLDivElement>(null);
  const [navigation, setNavigation] = useState(0);

  const needle = query.trim().toLowerCase();
  // The search by purpose (B2): with text and a ranking, the "Results" section in rank order; with
  // nothing ranked, today's filter by name, id and description.
  const results = useMemo(() => {
    const answer = searchCatalog(catalog, query);
    return answer.mode === 'ranked' ? rankedResults(catalog, answer.matches) : null;
  }, [catalog, query]);
  const layers = useMemo(
    () =>
      results !== null
        ? []
        : catalog.layers
            .map((layer) => ({
              ...layer,
              entries: layer.entries.filter((entry) => matches(entry, needle)),
            }))
            .filter((layer) => layer.entries.length > 0),
    [catalog, needle, results],
  );
  const documents = useMemo(
    () => catalog.documents.filter((d) => matchesDocument(d, needle)),
    [catalog, needle],
  );
  const patterns = useMemo(
    () => listedPatterns(catalog, query, specId),
    [catalog, query, specId],
  );
  const selectedPattern =
    patternId === null
      ? undefined
      : catalog.patterns.find((p) => p.pattern.id === patternId);
  const selectedDocument =
    documentId === null ? undefined : catalog.documents.find((d) => d.id === documentId);
  const firstEntry = catalog.layers.find((l) => l.entries.length > 0)?.entries[0];
  const selected =
    (selectedId === null ? undefined : findEntry(catalog, selectedId)) ??
    (layout === 'split' ? firstEntry : undefined);

  const issues = useMemo(
    () => (extraIssues.length === 0 ? report.issues : [...report.issues, ...extraIssues]),
    [report, extraIssues],
  );
  const errors = useMemo(
    () => [...report.errors, ...extraIssues.filter((i) => i.severity === 'error')],
    [report, extraIssues],
  );
  const warnings = useMemo(
    () => [...report.warnings, ...extraIssues.filter((i) => i.severity !== 'error')],
    [report, extraIssues],
  );
  const dialogShown =
    layout === 'list' &&
    dialogOpen &&
    (formatsOpen ||
      designOpen ||
      (selectedPattern ?? selectedDocument ?? selected) !== undefined);
  // The dialog can stop rendering without `closeDialog` (the selection left the catalog): the next one is normal.
  useEffect(() => {
    if (!dialogShown) setMaximized(false);
  }, [dialogShown]);
  const issueCount = errors.length + warnings.length;
  const issuesShown = issuesOpen ?? issueCount < ISSUES_COLLAPSE_AT;

  const open = () => {
    setNavigation((n) => n + 1);
    if (layout === 'list') {
      openerRef.current = document.activeElement as HTMLElement | null;
      setDialogOpen(true);
    }
  };

  const selectDocument = (id: string) => {
    setNotice(null);
    setPatternId(null);
    setFormatsOpen(false);
    setDesignOpen(false);
    setDocumentId(id);
    open();
  };

  const selectFormats = () => {
    setNotice(null);
    setPatternId(null);
    setDocumentId(null);
    setDesignOpen(false);
    setFormatsOpen(true);
    open();
  };

  const selectDesign = () => {
    setNotice(null);
    setPatternId(null);
    setDocumentId(null);
    setFormatsOpen(false);
    setDesignOpen(true);
    open();
  };

  const selectPattern = (id: string) => {
    setNotice(null);
    setDocumentId(null);
    setFormatsOpen(false);
    setDesignOpen(false);
    setPatternId(id);
    open();
  };

  const select = (typeId: string) => {
    setNotice(null);
    setPatternId(null);
    setDocumentId(null);
    setFormatsOpen(false);
    setDesignOpen(false);
    setSelectedId(typeId);
    open();
  };

  // The sticky notice and the sticky "On this page" index share the top of the dialog body: the
  // index sits below the notice (its height, margin included, goes in `--catalog-notice-offset`).
  useEffect(() => {
    const content = dialogContentRef.current;
    const note = content?.querySelector<HTMLElement>('[data-catalog-notice]');
    if (!content || !note) return;
    const sync = () => {
      const margin = Number.parseFloat(getComputedStyle(note).marginBottom) || 0;
      content.style.setProperty(
        '--catalog-notice-offset',
        `${note.getBoundingClientRect().height + margin}px`,
      );
    };
    sync();
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(sync) : null;
    observer?.observe(note);
    return () => {
      observer?.disconnect();
      content.style.removeProperty('--catalog-notice-offset');
    };
  }, [notice, dialogShown, maximized]);

  // Navigating to a component opens the page at the top (full screen and dialog).
  useEffect(() => {
    if (navigation === 0) return;
    if (detailRef.current !== null) detailRef.current.scrollTop = 0;
    // In the dialog, the scroller is an ancestor of the content: resets all up to the dialog itself.
    for (
      let el = dialogContentRef.current?.parentElement;
      el && el.getAttribute('role') !== 'dialog';
      el = el.parentElement
    ) {
      el.scrollTop = 0;
    }
  }, [navigation]);

  const onLink = (href: string) => {
    const typeId = resolveCatalogLink(catalog, specId, href);
    if (typeId === null) {
      setNotice(t('catalog.view.unknownLink', { link: href }));
      return;
    }
    select(typeId);
  };

  // Arrows move focus between list items (Enter/Space activate the button).
  const onListKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [
      ...(listRef.current?.querySelectorAll<HTMLButtonElement>('button[data-type-id]') ??
        []),
    ];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const next = items[at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (next === undefined) return;
    e.preventDefault();
    next.focus();
  };

  const modeAxes = useMemo(() => catalogModeAxes(catalog), [catalog]);
  const patternMode = useMemo(
    () => normalizeCatalogMode(modeAxes, mode),
    [modeAxes, mode],
  );
  const page = designOpen ? (
    <DesignRulesPage catalog={catalog} onOpenDocument={selectDocument} />
  ) : formatsOpen ? (
    <FormatsPage
      catalog={catalog}
      specId={specId}
      version={version}
      renderer={engine}
      fontsEpoch={fontsEpoch}
      images={images}
      run={formatRunner}
    />
  ) : selectedPattern !== undefined ? (
    <PatternPage
      catalog={catalog}
      pattern={selectedPattern}
      specId={specId}
      version={version}
      renderer={engine}
      fontsEpoch={fontsEpoch}
      images={images}
      mode={Object.keys(patternMode).length === 0 ? undefined : patternMode}
      modeKey={catalogModeKey(patternMode)}
      onLink={onLink}
      project={project}
      {...(onNewScreen === undefined
        ? {}
        : {
            onNewScreen: (args: NewPatternScreenArgs) => {
              const outcome = onNewScreen(args);
              // The list layout's page dialog would cover the screen just created.
              if (outcome.ok && layout === 'list') closeDialog();
              return outcome;
            },
          })}
      {...(newScreenDisabledReason === undefined ? {} : { newScreenDisabledReason })}
    />
  ) : selectedDocument !== undefined ? (
    <LibraryDocumentPage document={selectedDocument} onLink={onLink} />
  ) : (
    selected !== undefined && (
      <CatalogPage
        catalog={catalog}
        entry={selected}
        specId={specId}
        version={version}
        renderer={engine}
        fontsEpoch={fontsEpoch}
        {...(images === undefined ? {} : { images })}
        {...(mode === undefined ? {} : { mode })}
        onModeChange={setMode}
        index={layout === 'list' && maximized}
        project={project}
        {...(playgroundHost === undefined ? {} : { playgroundHost })}
        designFindings={designFindingsOf(design, selected.type.id)}
        onLink={onLink}
        {...(onAddToScreen === undefined ? {} : { onAddToScreen })}
        {...(addDisabledReason === undefined ? {} : { addDisabledReason })}
      />
    )
  );

  return (
    <div class={layout === 'list' ? 'catalog catalog-list-layout' : 'catalog'}>
      <section
        class="catalog-validation"
        aria-label={t('catalog.view.validation')}
        data-validating={validating ? 'true' : 'false'}
      >
        <ValidationLine
          errors={errors.length}
          warnings={warnings.length}
          issueCount={issueCount}
          validating={validating}
          proofsFailed={proofsFailed}
          designCount={designCountOf(design)}
          issuesShown={issuesShown}
          toggle={() => setIssuesOpen(!issuesShown)}
        />
        {errors.length > 0 && <p class="muted">{t('catalog.view.hasErrors')}</p>}
        {issuesShown && <LibraryIssueList issues={issues} />}
      </section>

      <div class="catalog-body">
        <nav class="catalog-list" aria-label={t('catalog.view.components')}>
          <TextField
            type="search"
            aria-label={t('catalog.view.search')}
            placeholder={t('catalog.view.search')}
            value={query}
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
          <div class="catalog-list-scroll" ref={listRef} onKeyDown={onListKeyDown}>
            {documents.length > 0 && (
              <section class="catalog-layer" aria-label={t('catalog.documents')}>
                <h3 class="catalog-layer-name">{t('catalog.documents')}</h3>
                <ul class="catalog-entries">
                  {documents.map((document) => (
                    <li key={document.id}>
                      {/* Exception to Button: list option of catalog documents (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
                      <button
                        type="button"
                        class="catalog-entry"
                        data-type-id={`doc:${document.id}`}
                        aria-current={
                          !formatsOpen && !designOpen && document.id === documentId
                            ? 'true'
                            : undefined
                        }
                        onClick={() => selectDocument(document.id)}
                      >
                        <span class="catalog-entry-name">{document.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <PatternGroup
              patterns={patterns}
              classes={containerClasses}
              currentId={
                formatsOpen || designOpen || selectedPattern === undefined
                  ? null
                  : selectedPattern.pattern.id
              }
              onSelect={selectPattern}
            />
            {results !== null && results.length > 0 && (
              <section class="catalog-layer" aria-label={t('catalog.view.results')}>
                <h3 class="catalog-layer-name">{t('catalog.view.results')}</h3>
                <ul class="catalog-entries">
                  {results.map(({ entry, layerName, match }) => (
                    <li key={entry.type.id}>
                      {/* Exception to Button: list option of catalog types (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
                      <button
                        type="button"
                        class="catalog-entry"
                        data-type-id={entry.type.id}
                        aria-current={
                          !formatsOpen &&
                          !designOpen &&
                          selectedDocument === undefined &&
                          selectedPattern === undefined &&
                          selected?.type.id === entry.type.id
                            ? 'true'
                            : undefined
                        }
                        onClick={() => select(entry.type.id)}
                      >
                        <span class="catalog-entry-name">{entry.type.name}</span>
                        <span class="catalog-entry-layer">{layerName}</span>
                        {entry.container && <ContainerMark />}
                        <TypeNoticeBadge type={entry.type} />
                        <span class="catalog-entry-why">{whyLine(match)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(results?.length ?? 0) > 0 ||
            (layers.length === 0 &&
              (documents.length > 0 || patterns.length > 0)) ? null : layers.length ===
              0 ? (
              <p class="muted">
                {catalog.layers.length === 0
                  ? t('catalog.view.empty')
                  : t('catalog.view.noMatch')}
              </p>
            ) : (
              layers.map((layer) => (
                <section key={layer.id} class="catalog-layer" aria-label={layer.name}>
                  <h3 class="catalog-layer-name">{layer.name}</h3>
                  <ul class="catalog-entries">
                    {layer.entries.map((entry) => {
                      return (
                        <li key={entry.type.id}>
                          {/* Exception to Button: list option of catalog types (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
                          <button
                            type="button"
                            class="catalog-entry"
                            data-type-id={entry.type.id}
                            aria-current={
                              !formatsOpen &&
                              !designOpen &&
                              selectedDocument === undefined &&
                              selectedPattern === undefined &&
                              selected?.type.id === entry.type.id
                                ? 'true'
                                : undefined
                            }
                            onClick={() => select(entry.type.id)}
                          >
                            <span class="catalog-entry-name">{entry.type.name}</span>
                            {entry.container && <ContainerMark />}
                            <TypeNoticeBadge type={entry.type} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))
            )}
            {catalog.spec !== null && needle === '' && (
              <section class="catalog-layer" aria-label={t('catalog.design')}>
                <ul class="catalog-entries">
                  <li>
                    {/* Exception to Button: list option of the design rules page (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
                    <button
                      type="button"
                      class="catalog-entry"
                      data-type-id={DESIGN_ID}
                      aria-current={designOpen ? 'true' : undefined}
                      onClick={selectDesign}
                    >
                      <span class="catalog-entry-name">{t('catalog.design')}</span>
                    </button>
                  </li>
                </ul>
              </section>
            )}
            {catalog.formats.length > 0 && needle === '' && (
              <section class="catalog-layer" aria-label={t('catalog.formats')}>
                <ul class="catalog-entries">
                  <li>
                    {/* Exception to Button: list option of the formats page (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
                    <button
                      type="button"
                      class="catalog-entry"
                      data-type-id={FORMATS_ID}
                      aria-current={formatsOpen ? 'true' : undefined}
                      onClick={selectFormats}
                    >
                      <span class="catalog-entry-name">{t('catalog.formats')}</span>
                    </button>
                  </li>
                </ul>
              </section>
            )}
          </div>
        </nav>

        {layout === 'split' && (
          <div class="catalog-detail" ref={detailRef}>
            {notice !== null && (
              <p class="catalog-notice muted" role="status" data-catalog-notice>
                {notice}
              </p>
            )}
            {page || <p class="muted">{t('catalog.view.pick')}</p>}
          </div>
        )}
      </div>

      {dialogShown && (
        <Dialog
          title={
            designOpen
              ? t('catalog.design')
              : formatsOpen
                ? t('catalog.formats')
                : (selectedPattern?.pattern.name ??
                  selectedDocument?.name ??
                  selected?.type.name ??
                  '')
          }
          size={maximized ? 'max' : 'lg'}
          returnFocus={() => openerRef.current}
          onCancel={closeDialog}
          headerActions={
            <IconButton
              icon={maximized ? 'minimize' : 'maximize'}
              label={maximized ? t('catalog.view.restore') : t('catalog.view.maximize')}
              onClick={() => setMaximized(!maximized)}
            />
          }
          actions={<Button onClick={closeDialog}>{t('catalog.view.close')}</Button>}
        >
          <div class="catalog-dialog-content" ref={dialogContentRef}>
            {notice !== null && (
              <p class="catalog-notice muted" role="status" data-catalog-notice>
                {notice}
              </p>
            )}
            {page}
          </div>
        </Dialog>
      )}
    </div>
  );
}
