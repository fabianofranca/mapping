import { computed, type ReadonlySignal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { t } from '../i18n';
import { effectiveContainerClasses, type FormatRunner, type Project } from '../model';
import type { LibraryReport } from '../model/library';
import type { ProjectCatalog } from '../store/projectCatalogs';
import { CatalogView } from './catalog/CatalogView';
import { catalogModeAxes, initialCatalogMode } from './catalog/catalogMode';
import type { NewPatternScreenArgs, NewPatternScreenResult } from '../store/project';
import type { NewScreenOutcome } from './catalog/NewPatternScreenDialog';
import { Button, Select, Tabs, type TabItem } from './controls';
import { useEditor, type EditorContextValue } from './EditorContext';
import { LibraryPalette } from './LibraryPalette';
import { ToolWindow } from './ToolWindow';
import { componentTarget } from './componentTarget';
import { useAddComponent } from './useAddComponent';

// Catalog window (stage Library, B5), on the left: the Components tab shows the catalog
// of the packages applied to the project (list; the component page opens in a dialog) and the
// Palette tab is the B3 palette. The catalogs are only read and built when the window is open.

type CatalogTab = 'components' | 'palette';

interface CatalogWindowProps {
  /** Opens the Specializations dialog (shortcut from the empty state). */
  readonly onOpenSpecs: () => void;
  /** The executor of the formats' plugins: the "File formats" page draws the examples with it. */
  readonly formatRunner?: FormatRunner;
}

export function CatalogWindow({ onOpenSpecs, formatRunner }: CatalogWindowProps) {
  const [tab, setTab] = useState<CatalogTab>('components');
  const tabs: readonly TabItem<CatalogTab>[] = [
    { id: 'components', label: t('catalog.window.components') },
    { id: 'palette', label: t('catalog.window.palette') },
  ];
  return (
    <ToolWindow id="catalog">
      <div class="catalog-window">
        <Tabs
          tabs={tabs}
          value={tab}
          onChange={setTab}
          label={t('catalog.window.tabs')}
        />
        <div role="tabpanel" class="catalog-window-panel" data-tab={tab}>
          {tab === 'components' ? (
            <CatalogComponents
              onOpenSpecs={onOpenSpecs}
              {...(formatRunner === undefined ? {} : { formatRunner })}
            />
          ) : (
            <LibraryPalette onOpenSpecs={onOpenSpecs} />
          )}
        </div>
      </div>
    </ToolWindow>
  );
}

/**
 * The project in view, held while a canvas gesture is active: the catalog reads no geometry, and each
 * preview frame would otherwise remake the Playground's copy of the project and redraw it.
 */
function useBetweenGestures<T>(
  shown: ReadonlySignal<T>,
  gestureActive: ReadonlySignal<boolean>,
): T {
  const held = useMemo(() => {
    let last: { readonly value: T } | null = null;
    return computed(() => {
      if (gestureActive.value && last !== null) return last.value;
      last = { value: shown.value };
      return last.value;
    });
  }, [shown, gestureActive]);
  return held.value;
}

function CatalogComponents({ onOpenSpecs, formatRunner }: CatalogWindowProps) {
  const editor = useEditor();
  const { session, review, ui } = editor;
  const { add, disabledReason, error } = useAddComponent();
  const [specId, setSpecId] = useState<string | null>(null);
  // The key changes with the applied versions; the stamp, when the files may have changed.
  const key = session.catalogs.key.value;
  const stamp = session.catalogs.stamp.value;
  useEffect(() => {
    session.catalogs.request();
  }, [session, key, stamp]);

  const entries = session.catalogs.entries.value;
  const current = shownEntry(entries, specId);
  useProveShown(current);
  const project = useBetweenGestures(
    review.derived.shownProject,
    editor.store.gestureActive,
  );
  const view = ui.viewDrawingMode.peek();
  const classes = useContainerClasses(editor, project);
  const newScreen = useNewScreen(editor);
  const playgroundHost = useMemo(
    () => ({
      people: session.peopleLookup,
      author: () => session.who.effective.peek(),
    }),
    [session],
  );
  if (key === '' || (entries !== null && entries.length === 0)) {
    return (
      <div class="library-empty">
        <p class="muted">{t('library.empty')}</p>
        <Button onClick={onOpenSpecs}>{t('library.openSpecs')}</Button>
      </div>
    );
  }
  if (entries === null) return <p class="muted">{t('catalog.window.loading')}</p>;

  if (!current) return null;
  return (
    <>
      <SpecChooser entries={entries} value={current.specId} onChange={setSpecId} />
      {error && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
      <CatalogView
        key={`${current.specId}@${current.version}`}
        catalog={current.catalog}
        specId={current.specId}
        version={current.version}
        fontsEpoch={session.components.fontsEpoch.value}
        images={{
          source: session.components.images,
          epoch: session.components.imagesEpoch.value,
        }}
        project={project}
        playgroundHost={playgroundHost}
        initialMode={initialCatalogMode(catalogModeAxes(current.catalog), project, view)}
        layout="list"
        {...(classes === undefined ? {} : { containerClasses: classes })}
        {...proofProps(current)}
        {...(formatRunner === undefined ? {} : { formatRunner })}
        onAddToScreen={(typeId) => add(current.specId, typeId)}
        {...(disabledReason === undefined ? {} : { addDisabledReason: disabledReason })}
        {...newScreen}
      />
    </>
  );
}

/**
 * "New screen" from a pattern (stage #3658, A4): the store action, then the created screen becomes selected and is
 * brought into view. A refusal or a problem of the model comes back as the text the dialog shows; the reason the button
 * is disabled is the one `importFormat` refuses for (read-only, in review, an "Only me" perspective open).
 */
function useNewScreen(editor: EditorContextValue): {
  readonly onNewScreen: (args: NewPatternScreenArgs) => NewScreenOutcome;
  readonly newScreenDisabledReason?: string;
} {
  const { actions, canvas, ui, store, session } = editor;
  const reason = store.readOnly.value
    ? t('library.readOnly')
    : store.reviewing.value
      ? t('review.readOnly')
      : session.perspective.id.value !== null
        ? t('catalog.pattern.newScreen.principalOnly')
        : undefined;
  const newScreen = (args: NewPatternScreenArgs): NewScreenOutcome => {
    const result = actions.newScreenFromPattern(args);
    if (!result.ok) return { ok: false, message: newScreenError(result) };
    const [main] = result.value.containerIds;
    if (main !== undefined) {
      ui.selection.value = { kind: 'image', id: main };
      canvas.current?.centerSelection();
    }
    return { ok: true };
  };
  return {
    onNewScreen: newScreen,
    ...(reason === undefined ? {} : { newScreenDisabledReason: reason }),
  };
}

function newScreenError(
  result: Extract<NewPatternScreenResult, { readonly ok: false }>,
): string {
  if (result.error === 'pattern-screen') {
    const [first] = result.problems;
    const problem =
      first === undefined
        ? ''
        : first.node === undefined
          ? first.message
          : `${first.node}: ${first.message}`;
    return t('catalog.pattern.newScreen.problem', { problem });
  }
  if (result.error === 'principal-only')
    return t('catalog.pattern.newScreen.principalOnly');
  if (result.error === 'read-only') return t('library.readOnly');
  if (result.error === 'reviewing') return t('review.readOnly');
  return t('catalog.pattern.newScreen.problem', { problem: result.error });
}

/**
 * The effective classes of the container in view (the selection first, as "Add"): they sort the screen patterns.
 * `undefined` without a project, a container in view or any class.
 */
function useContainerClasses(
  editor: EditorContextValue,
  project: Project | null,
): Readonly<Record<string, string>> | undefined {
  const inView = componentTarget(editor)?.containerId ?? null;
  if (project === null || inView === null) return undefined;
  const classes = effectiveContainerClasses(project, inView);
  return Object.keys(classes).length === 0 ? undefined : classes;
}

/** The entry on show: the chosen one, else the first. */
function shownEntry(
  entries: readonly ProjectCatalog[] | null,
  specId: string | null,
): ProjectCatalog | undefined {
  return entries?.find((e) => e.specId === specId) ?? entries?.[0];
}

/**
 * The proofs of the library on show start (or resume) when it appears, when the user switches to
 * another and when a rebuilt entry replaces the old one (`prove` is idempotent).
 */
function useProveShown(current: ProjectCatalog | undefined): void {
  const { session } = useEditor();
  const specId = current?.specId;
  const catalog = current?.catalog;
  useEffect(() => {
    if (specId !== undefined) session.catalogs.prove(specId);
  }, [session, specId, catalog]);
}

/** The validation props of the view: the report known so far and whether the proofs still run. */
function proofProps(entry: ProjectCatalog): {
  report: LibraryReport;
  validating: boolean;
  proofsFailed: boolean;
} {
  const { status, report } = entry.proofs.value;
  return {
    report,
    validating: status === 'pending' || status === 'running',
    proofsFailed: status === 'failed',
  };
}

/** The specialization selector, only when the project has more than one. */
function SpecChooser({
  entries,
  value,
  onChange,
}: {
  entries: readonly { specId: string; name: string }[];
  value: string;
  onChange: (specId: string) => void;
}) {
  if (entries.length < 2) return null;
  return (
    <Select
      label={t('catalog.window.spec')}
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
    >
      {entries.map((e) => (
        <option key={e.specId} value={e.specId}>
          {e.name}
        </option>
      ))}
    </Select>
  );
}
