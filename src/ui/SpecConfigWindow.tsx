import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  findEntry,
  projectIndex,
  styleState,
  styleableFields,
  typeKey,
  type AnnotationTypeRef,
  type Project,
  type ResolvedType,
  type Style,
} from '../model';
import { fold } from '../model/fold';
import { Button, Select, Tabs, TextField } from './controls';
import { defaultCatalogRenderer, type CatalogRenderer } from './catalog/renderer';
import { Dialog } from './Dialog';
import { useEditor } from './EditorContext';
import { IconPacksPane } from './IconPacksPane';
import { useIconSetOf } from './IconPickerField';
import { StyleEditor } from './StyleEditor';
import { StylePreview } from './StylePreview';
import { TagsPane } from './TagsPane';

// The configuration window of one library (stage #4147, TS8, decision 31): the Styles tab (the styles of each type that
// has a field a style can set: new, rename, duplicate, delete with the count, values, "From the library", the styles
// whose type is gone), the Icons tab (the project's icon packs) and the Tags tab (stage #5100, C4: the tags of the sets
// the library's fields cite). Every change is a store action, one undo entry.

type Tab = 'styles' | 'icons' | 'tags';

interface SpecConfigWindowProps {
  readonly project: Project;
  readonly specId: string;
  /** Opens the Styles tab on this type (from "Configure styles…" in Details). */
  readonly typeId?: string;
  /** Opens on this tab (the Details Tags field's "Configure tags…" asks for `tags`). */
  readonly tab?: Tab;
  /** The tag set the Tags tab shows first. */
  readonly tagSet?: string;
  readonly readOnly: boolean;
  /** The renderer of the previews; the production one when absent. */
  readonly renderer?: CatalogRenderer;
  readonly onClose: () => void;
}

/** The types of the library that have a field a style can set, in the library's order. */
function styledTypes(project: Project, specId: string): ResolvedType[] {
  return [...projectIndex(project).types.values()].filter(
    (r) => r.spec.id === specId && styleableFields(r.type).length > 0,
  );
}

/** The first name `<base> <n>` (n from 1) no style of the type has, ignoring case. */
function freeName(styles: readonly Style[], make: (n: number) => string): string {
  const taken = new Set(styles.map((s) => fold(s.name.trim())));
  for (let n = 1; ; n++) {
    const name = make(n);
    if (!taken.has(fold(name))) return name;
  }
}

export function SpecConfigWindow({
  project,
  specId,
  typeId,
  tab: initialTab = 'styles',
  tagSet,
  readOnly,
  renderer,
  onClose,
}: SpecConfigWindowProps) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const types = styledTypes(project, specId);
  const specName = types[0]?.spec.name ?? specId;
  return (
    <Dialog
      title={t('styleWin.title', { name: specName })}
      size="lg"
      onCancel={onClose}
      actions={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <Tabs
        label={t('styleWin.tabs')}
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'styles', label: t('styleWin.tabStyles') },
          { id: 'icons', label: t('styleWin.tabIcons') },
          { id: 'tags', label: t('styleWin.tabTags') },
        ]}
      />
      {tab === 'styles' && (
        <StylesTab
          project={project}
          specId={specId}
          types={types}
          typeId={typeId}
          readOnly={readOnly}
          renderer={renderer}
        />
      )}
      {tab === 'icons' && <IconPacksPane project={project} readOnly={readOnly} />}
      {tab === 'tags' && (
        <TagsPane
          project={project}
          specId={specId}
          readOnly={readOnly}
          {...(tagSet === undefined ? {} : { tagSet })}
        />
      )}
    </Dialog>
  );
}

interface StylesTabProps {
  readonly project: Project;
  readonly specId: string;
  readonly types: readonly ResolvedType[];
  readonly typeId: string | undefined;
  readonly readOnly: boolean;
  readonly renderer: CatalogRenderer | undefined;
}

function StylesTab({
  project,
  specId,
  types,
  typeId,
  readOnly,
  renderer,
}: StylesTabProps) {
  const { actions } = useEditor();
  const [picked, setPicked] = useState(typeId);
  const [selected, setSelected] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Style | null>(null);
  const current = types.find((r) => r.type.id === picked) ?? types[0];
  if (current === undefined) return <p class="muted">{t('styleWin.noTypes')}</p>;
  const ref: AnnotationTypeRef = { specId, typeId: current.type.id };
  const styles =
    projectIndex(project).stylesByType.get(typeKey(specId, ref.typeId)) ?? [];
  const style = styles.find((s) => s.id === selected) ?? styles[0];
  const orphans = (project.styles ?? []).filter(
    (s) => s.type.specId === specId && styleState(project, s).orphan,
  );

  const create = () => {
    const name = freeName(styles, (n) => t('styleWin.newName', { n }));
    const made = actions.createStyle(ref, name);
    if (made.ok) setSelected(made.value);
  };
  const duplicate = (source: Style) => {
    const name = freeName(styles, (n) =>
      n === 1
        ? t('styleWin.copyName', { name: source.name })
        : t('styleWin.copyNameN', { name: source.name, n }),
    );
    const made = actions.duplicateStyle(source.id, name);
    if (made.ok) setSelected(made.value);
  };
  const addFromLibrary = (name: string) => {
    const made = actions.addStyleFromLibrary(ref, name);
    if (made.ok) setSelected(made.value);
  };

  return (
    <div class="style-window">
      <div class="style-window-bar">
        <Select
          label={t('styleWin.type')}
          size="sm"
          value={current.type.id}
          onChange={(e) => {
            setPicked(e.currentTarget.value);
            setSelected(null);
          }}
        >
          {types.map((r) => (
            <option key={r.type.id} value={r.type.id}>
              {r.type.name}
            </option>
          ))}
        </Select>
        <Button disabled={readOnly} onClick={create}>
          {t('styleWin.new')}
        </Button>
      </div>
      <div class="style-window-body">
        <StyleList
          project={project}
          styles={styles}
          current={style}
          onSelect={setSelected}
        />
        {style === undefined ? (
          <p class="muted">{t('styleWin.empty')}</p>
        ) : (
          <StyleDetail
            key={style.id}
            project={project}
            style={style}
            resolved={current}
            readOnly={readOnly}
            renderer={renderer}
            onDuplicate={() => duplicate(style)}
            onDelete={() => setDeleting(style)}
          />
        )}
      </div>
      <LibraryOffer
        project={project}
        resolved={current}
        styles={styles}
        readOnly={readOnly}
        onAdd={addFromLibrary}
      />
      <OrphanStyles styles={orphans} readOnly={readOnly} onDelete={setDeleting} />
      {deleting !== null && (
        <DeleteStyleDialog
          project={project}
          style={deleting}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            actions.deleteStyle(deleting.id);
            setDeleting(null);
          }}
        />
      )}
    </div>
  );
}

/** "n markings" / "1 marking" / "Not used". */
function usersText(count: number): string {
  if (count === 0) return t('styleWin.usersNone');
  return count === 1 ? t('styleWin.usersOne') : t('styleWin.users', { count });
}

interface StyleListProps {
  readonly project: Project;
  readonly styles: readonly Style[];
  readonly current: Style | undefined;
  readonly onSelect: (id: string) => void;
}

/** The styles of the type: a button each, with the number of markings that use it and a flag for invalid values. */
function StyleList({ project, styles, current, onSelect }: StyleListProps) {
  const users = projectIndex(project).usersByStyle;
  return (
    <ul class="style-list" aria-label={t('styleWin.list')}>
      {styles.map((s) => (
        <li key={s.id}>
          <Button
            class="style-list-item"
            aria-pressed={s.id === current?.id}
            onClick={() => onSelect(s.id)}
          >
            <span class="style-list-name">{s.name}</span>
            <span class="muted">{usersText(users.get(s.id)?.length ?? 0)}</span>
            {styleState(project, s).invalidValues.length > 0 && (
              <span class="style-flag">{t('styleWin.invalidFlag')}</span>
            )}
          </Button>
        </li>
      ))}
    </ul>
  );
}

interface StyleDetailProps {
  readonly project: Project;
  readonly style: Style;
  readonly resolved: ResolvedType;
  readonly readOnly: boolean;
  readonly renderer: CatalogRenderer | undefined;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
}

/** The selected style: name, Duplicate, Delete, the preview and the values. */
function StyleDetail({
  project,
  style,
  resolved,
  readOnly,
  renderer,
  onDuplicate,
  onDelete,
}: StyleDetailProps) {
  const { actions, session } = useEditor();
  const [problem, setProblem] = useState<string | null>(null);
  const iconSet = useIconSetOf(resolved.spec.id);
  // The catalogs are built on demand (the preview needs the component's entry).
  useEffect(() => {
    session.catalogs.request();
  }, [session, session.catalogs.key.value, session.catalogs.stamp.value]);
  const catalog = session.catalogs.entries.value?.find(
    (e) => e.specId === resolved.spec.id,
  )?.catalog;
  const entry = catalog === undefined ? undefined : findEntry(catalog, resolved.type.id);
  return (
    <div class="style-detail">
      <div class="style-detail-head">
        <TextField
          label={t('styleWin.name')}
          size="sm"
          value={style.name}
          disabled={readOnly}
          invalid={problem !== null}
          onCommit={(text) => {
            const ok = actions.renameStyle(style.id, text).ok;
            setProblem(ok ? null : t('styleWin.nameTaken'));
            return ok;
          }}
        />
        <Button disabled={readOnly} onClick={onDuplicate}>
          {t('styleWin.duplicate')}
        </Button>
        <Button variant="danger" disabled={readOnly} onClick={onDelete}>
          {t('styleWin.delete')}
        </Button>
      </div>
      {problem !== null && (
        <p class="style-field-invalid" role="note">
          {problem}
        </p>
      )}
      {entry?.component != null && (
        <StylePreview
          entry={entry}
          style={style}
          renderer={renderer ?? defaultCatalogRenderer()}
        />
      )}
      <h3 class="style-values-title">{t('styleWin.values')}</h3>
      <StyleEditor
        project={project}
        style={style}
        type={resolved.type}
        readOnly={readOnly}
        iconSet={iconSet}
      />
    </div>
  );
}

interface LibraryOfferProps {
  readonly project: Project;
  readonly resolved: ResolvedType;
  readonly styles: readonly Style[];
  readonly readOnly: boolean;
  readonly onAdd: (name: string) => void;
}

/** "From the library": the example styles of the type that the project does not have (compared ignoring case). */
function LibraryOffer({ resolved, styles, readOnly, onAdd }: LibraryOfferProps) {
  const examples = resolved.type.styles ?? [];
  if (examples.length === 0) return null;
  const have = new Set(styles.map((s) => fold(s.name.trim())));
  const offered = examples.filter((e) => !have.has(fold(e.name.trim())));
  return (
    <div class="style-library" role="group" aria-label={t('styleWin.library')}>
      <h3 class="style-values-title">{t('styleWin.library')}</h3>
      {offered.length === 0 && <p class="muted">{t('styleWin.libraryNone')}</p>}
      {offered.map((example) => (
        <Button
          key={example.name}
          disabled={readOnly}
          title={example.description}
          onClick={() => onAdd(example.name)}
        >
          {t('styleWin.libraryAdd', { name: example.name })}
        </Button>
      ))}
    </div>
  );
}

interface OrphanStylesProps {
  readonly styles: readonly Style[];
  readonly readOnly: boolean;
  readonly onDelete: (style: Style) => void;
}

/** The styles of this library whose type no applied library declares: kept and inert, only deletable. */
function OrphanStyles({ styles, readOnly, onDelete }: OrphanStylesProps) {
  if (styles.length === 0) return null;
  return (
    <div class="style-orphans" role="group" aria-label={t('styleWin.orphans')}>
      <h3 class="style-values-title">{t('styleWin.orphans')}</h3>
      <p class="muted">{t('styleWin.orphanHint')}</p>
      <ul>
        {styles.map((s) => (
          <li key={s.id} class="style-orphan">
            <span class="wrap-anywhere">
              {s.name} <span class="muted">({s.type.typeId})</span>
            </span>
            <Button
              size="sm"
              disabled={readOnly}
              aria-label={t('styleWin.deleteNamed', { name: s.name })}
              onClick={() => onDelete(s)}
            >
              {t('styleWin.delete')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface DeleteStyleDialogProps {
  readonly project: Project;
  readonly style: Style;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/** The confirmation of a delete: says how many markings use the style (they keep their look, decision 20). */
function DeleteStyleDialog({
  project,
  style,
  onCancel,
  onConfirm,
}: DeleteStyleDialogProps) {
  const count = projectIndex(project).usersByStyle.get(style.id)?.length ?? 0;
  let body = t('styleWin.deleteBody', { name: style.name, count });
  if (count === 0) body = t('styleWin.deleteBodyNone', { name: style.name });
  else if (count === 1) body = t('styleWin.deleteBodyOne', { name: style.name });
  return (
    <Dialog
      title={t('styleWin.deleteTitle')}
      alert
      onCancel={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm}>
            {t('common.delete')}
          </Button>
        </>
      }
    >
      <p>{body}</p>
    </Dialog>
  );
}
