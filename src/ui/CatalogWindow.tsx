import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { FormatRunner } from '../model';
import { CatalogView } from './catalog/CatalogView';
import { catalogModeAxes, initialCatalogMode } from './catalog/catalogMode';
import { Button, Select, Tabs, type TabItem } from './controls';
import { useEditor } from './EditorContext';
import { LibraryPalette } from './LibraryPalette';
import { ToolWindow } from './ToolWindow';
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
        <div role="tabpanel">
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

function CatalogComponents({ onOpenSpecs, formatRunner }: CatalogWindowProps) {
  const { session, review, ui } = useEditor();
  const { add, disabledReason, error } = useAddComponent();
  const [specId, setSpecId] = useState<string | null>(null);
  // The key changes with the applied versions; the stamp, when the files may have changed.
  const key = session.catalogs.key.value;
  const stamp = session.catalogs.stamp.value;
  useEffect(() => {
    session.catalogs.request();
  }, [session, key, stamp]);

  const entries = session.catalogs.entries.value;
  const project = review.derived.shownProject.value;
  const view = ui.viewDrawingMode.peek();
  if (key === '' || (entries !== null && entries.length === 0)) {
    return (
      <div class="library-empty">
        <p class="muted">{t('library.empty')}</p>
        <Button onClick={onOpenSpecs}>{t('library.openSpecs')}</Button>
      </div>
    );
  }
  if (entries === null) return <p class="muted">{t('catalog.window.loading')}</p>;

  const current = entries.find((e) => e.specId === specId) ?? entries[0];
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
        initialMode={initialCatalogMode(catalogModeAxes(current.catalog), project, view)}
        layout="list"
        {...(formatRunner === undefined ? {} : { formatRunner })}
        onAddToScreen={(typeId) => add(current.specId, typeId)}
        {...(disabledReason === undefined ? {} : { addDisabledReason: disabledReason })}
      />
    </>
  );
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
