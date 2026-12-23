import { computed, type ReadonlySignal } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import {
  fieldLabel,
  normalizeEmail,
  peopleDirectory,
  projectIndex,
  resolvedValues,
  styleOf,
  tableRows,
  typeOfAnnotation,
  type Catalog,
  type CatalogEntry,
  type ComponentCatalog,
  type JsonValue,
  type PeopleLookup,
  type Person,
  type SpecField,
  type Thread,
} from '../../model';
import { getIn, pathText } from '../../model/objectPath';
import { samplePeople } from '../../store/scratchSamples';
import type { ScratchProject } from '../../store/scratchProject';
import {
  schemaOfField,
  tableAtDepth,
  type TableLevel,
  type TableLocation,
} from '../../store/tableNavigation';
import { createEditorUi, isSectionCollapsed, toggleSection } from '../../store/ui';
import { HelpTip } from '../controls';
import { detailsFieldDisplay } from '../detailsFields';
import {
  createScratchContextValue,
  EditorContext,
  useEditor,
  useOptionalEditor,
} from '../EditorContext';
import { FieldDisplayItems } from '../FieldGroups';
import { PropertyGrid } from '../PropertyGrid';
import { StyleField } from '../StyleField';
import { BoundTable, type NestedLevel } from '../table/BoundTable';
import { ObjectPane } from '../table/ObjectPane';
import { TableNavigator, type LevelBinding } from '../table/TableNavigator';
import { TypedField } from '../TypedFields';

// The Playground's field list (decisions 17, 48 to 51 of #5789): the controls of Details over the scratch project. The
// one difference in the list is a table, edited in place with the parts of the Table window.

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

const noNavigation = () => undefined;

export interface PlaygroundPeople {
  readonly list: ReadonlySignal<readonly Person[]>;
  readonly threads: ReadonlySignal<readonly Thread[]>;
  readonly photoUrl: (id: string) => string | null;
  /** The names the drawing reads: the host's, or else the listed people's. */
  readonly names: ReadonlySignal<PeopleLookup>;
  /** The samples are in use: the project has no people of its own. */
  readonly sampled: ReadonlySignal<boolean>;
}

/**
 * The people of the Playground: the editor's (the Playground inside a project) when it knows anyone, else two samples.
 * Call it outside the scratch provider.
 */
export function usePlaygroundPeople(
  host: ReadonlySignal<PeopleLookup> | undefined,
): PlaygroundPeople {
  const session = useOptionalEditor()?.session;
  const [samples] = useState(() => samplePeople(new Date().toISOString()));
  return useMemo(() => {
    const sampled = computed(() => {
      if (session === undefined) return true;
      const known = peopleDirectory(
        session.people.list.value,
        session.threads.list.value,
      );
      return known.profiles.length === 0 && known.authors.length === 0;
    });
    const list = computed(() =>
      session === undefined || sampled.value ? samples : session.people.list.value,
    );
    const threads = computed(() =>
      session === undefined || sampled.value ? [] : session.threads.list.value,
    );
    const names = computed<PeopleLookup>(() => {
      const given = host?.value;
      if (given !== undefined && given.size > 0) return given;
      return new Map(list.value.map((p) => [normalizeEmail(p.email), p.name]));
    });
    const photoUrl = (id: string) => session?.people.photoUrl(id) ?? null;
    return { list, threads, photoUrl, names, sampled };
  }, [session, host, samples]);
}

/** The library's icons, as the icon controls read them. */
function iconCatalog(catalog: Catalog): ComponentCatalog {
  const icons = catalog.library?.icons;
  const spec = catalog.spec;
  if (icons === undefined || spec === null) return new Map();
  const entry = { iconsText: JSON.stringify(icons) };
  return new Map([[spec.id, entry]]) as unknown as ComponentCatalog;
}

/** The rows of a table at `path` of the annotation, the style's while the top field follows it. */
function useTableRows(path: readonly string[]) {
  const { review } = useEditor();
  const project = review.derived.shownProject.value!;
  return (annotationId: string) => {
    const annotation = projectIndex(project).annotations.get(annotationId)!;
    const [head = '', ...inside] = path;
    const type = typeOfAnnotation(project, annotation)?.type;
    const resolved = type && resolvedValues(project, annotation, type)[head];
    const followsStyle = resolved?.from === 'style';
    const top = followsStyle ? resolved.value : annotation.values?.[head];
    return {
      project,
      annotation,
      followsStyle,
      typeName: type?.name ?? '',
      rows: tableRows(getIn(top, inside) as JsonValue | undefined),
    };
  };
}

/** What a level's table binds to below the field's own; `undefined` on the field's own table. */
function nestedLevel(
  path: readonly string[],
  location: TableLocation,
  level: TableLevel,
  index: number,
): NestedLevel | undefined {
  if (index === 0 && path.length === 1) return undefined;
  const steps = location.steps.slice(0, index);
  const step = steps.at(-1);
  return {
    rootKey: location.fieldKey,
    rows: level.rows,
    path: [...path.slice(1), ...steps.map((s) => s.column)],
    ...(step ? { parent: { rowId: step.rowId, column: step.column } } : {}),
  };
}

interface TableProps {
  readonly scratch: ScratchProject;
  readonly field: TableFieldDef;
  /** The keys from the top-level field down through objects to the table. */
  readonly path: readonly string[];
}

/** A table in place: the Table window's navigator (sub-tables and the row's object pane), without the window. */
function PlaygroundTable({ scratch, field, path }: TableProps) {
  const key = pathText(path);
  const { annotationId } = scratch;
  const [location, setLocation] = useState<TableLocation>(() => ({
    annotationId,
    fieldKey: key,
    steps: [],
    rowId: null,
  }));
  const { project, annotation, followsStyle, typeName, rows } =
    useTableRows(path)(annotationId);
  const keyed = { ...field, key, label: fieldLabel(field) };
  const bind = (level: TableLevel, index: number): LevelBinding | null => {
    const table = tableAtDepth(keyed, location.steps, index);
    if (table === null) return null;
    const nested = nestedLevel(path, location, level, index);
    const ctx = { project, annotation, onGoToAnnotation: noNavigation };
    // A table following its style is read-only at every level (the field's own one says so itself).
    const readOnly = followsStyle;
    return {
      aside: (pane, rowId) => {
        const row = level.rows.find((r) => r._id === rowId);
        return row ? (
          <ObjectPane
            key={row._id}
            {...ctx}
            readOnly={readOnly}
            rootKey={key}
            table={table}
            row={row}
            subTables={pane.subTables}
          />
        ) : null;
      },
      render: (pane) => (
        <BoundTable
          {...ctx}
          field={table}
          {...(nested ? { level: nested } : {})}
          readOnly={readOnly}
          subTables={pane.subTables}
          chrome="pane"
        />
      ),
    };
  };
  return (
    <div class="props-wide catalog-playground-table" data-playground-table={key}>
      <TableNavigator
        annotationName={typeName}
        tables={[{ schema: schemaOfField(keyed), rows }]}
        location={location}
        view="two"
        onLocation={setLocation}
        actions={
          field.description && (
            <HelpTip name={fieldLabel(field)} text={field.description} />
          )
        }
        bindLevel={bind}
      />
    </div>
  );
}

/** The list, as Details lists a typed annotation, without the fields the component's size reads. */
function FieldList({
  annotationId,
  sizeFields,
}: {
  readonly annotationId: string;
  readonly sizeFields: ReadonlySet<string>;
}) {
  const { review, ui } = useEditor();
  const project = review.derived.shownProject.value!;
  const annotation = projectIndex(project).annotations.get(annotationId);
  const resolved = annotation && typeOfAnnotation(project, annotation);
  if (!annotation || !resolved) return null;
  const { spec, type } = resolved;
  const ctx = { project, annotation, readOnly: false, onGoToAnnotation: noNavigation };
  const { items } = detailsFieldDisplay(
    type,
    annotation.values ?? {},
    new Set(),
    styleOf(project, annotation) !== undefined,
    sizeFields,
  );
  const section = (groupId: string) =>
    ({ kind: 'fieldGroup', id: `${spec.id}/${type.id}/${groupId}` }) as const;
  return (
    <PropertyGrid>
      <StyleField project={project} annotation={annotation} readOnly={false} />
      <FieldDisplayItems
        items={items}
        isCollapsed={(id) => isSectionCollapsed(ui, section(id))}
        onToggle={(id) => toggleSection(ui, section(id))}
        renderField={(field) => <TypedField key={field.key} field={field} {...ctx} />}
      />
    </PropertyGrid>
  );
}

interface PlaygroundFieldsProps {
  readonly scratch: ScratchProject;
  readonly catalog: Catalog;
  readonly entry: CatalogEntry;
  readonly people: PlaygroundPeople;
  /** A real project is behind the scratch one. */
  readonly hasProject: boolean;
  /** The fields the Width and Height inputs write, left out of the list. */
  readonly sizeFields: ReadonlySet<string>;
}

export function PlaygroundFields({
  scratch,
  catalog,
  entry,
  people,
  hasProject,
  sizeFields,
}: PlaygroundFieldsProps) {
  const [ui] = useState(createEditorUi);
  const value = useMemo(
    () =>
      createScratchContextValue({
        scratch,
        ui,
        catalog: iconCatalog(catalog),
        people,
        threads: people.threads,
        hasProject,
        renderTable: (field, path) => (
          <PlaygroundTable
            key={`${entry.type.id}:${pathText(path)}`}
            scratch={scratch}
            field={field}
            path={path}
          />
        ),
      }),
    [scratch, ui, catalog, entry, people, hasProject],
  );
  return (
    <EditorContext.Provider value={value}>
      <FieldList annotationId={scratch.annotationId} sizeFields={sizeFields} />
    </EditorContext.Provider>
  );
}
