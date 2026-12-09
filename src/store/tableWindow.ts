import { batch, signal } from '@preact/signals';
import {
  annotationsOf,
  fieldOf,
  projectIndex,
  tableRows,
  typeOfAnnotation,
  type Annotation,
  type Project,
} from '../model';
import { readSetting, writeSetting } from '../utils/safeStorage';
import {
  clampLocation,
  locationOfRow,
  schemaOfField,
  type TableLocation,
  type TableView,
} from './tableNavigation';
import { expandSections, type DetailsSection, type EditorUi, type Selection } from './ui';

// UI state of the Table window (decisions 9 and 10 of #4118): where it is, whether it follows the
// selection and the view. The location is never in `mapping.json` nor in the undo history and is
// not persisted; the view is stored in `mapping.tableWindow`.

const VIEW_KEY = 'mapping.tableWindow';

function readView(): TableView {
  const text = readSetting(VIEW_KEY);
  if (text === null) return 'two';
  try {
    const parsed: unknown = JSON.parse(text);
    const view =
      parsed !== null && typeof parsed === 'object'
        ? (parsed as { view?: unknown }).view
        : null;
    return view === 'columns' ? 'columns' : 'two';
  } catch {
    // Corrupted value: the default applies.
    return 'two';
  }
}

export const tableLocation = signal<TableLocation | null>(null);

/** On at every load: it is not stored. */
export const follow = signal(true);

export const tableView = signal<TableView>(readView());

export function setTableLocation(location: TableLocation | null): void {
  tableLocation.value = location;
}

export function setFollow(on: boolean): void {
  follow.value = on;
}

export function setTableView(view: TableView): void {
  tableView.value = view;
  writeSetting(VIEW_KEY, JSON.stringify({ view }));
}

function firstTableField(project: Project, annotation: Annotation): string | null {
  const type = typeOfAnnotation(project, annotation)?.type;
  return type?.fields.find((f) => f.type === 'table')?.key ?? null;
}

/**
 * The first table of an item: the first typed annotation with a `table` field, in the Details
 * card order (the project's layers, then `annotationsOf`), at its first `table` field (the type's
 * field order), level 1 with no row. `null` when there is none.
 */
export function firstTableLocation(
  project: Project,
  itemId: string,
): TableLocation | null {
  for (const layer of project.layers) {
    for (const annotation of annotationsOf(project, itemId, layer.id)) {
      const fieldKey = firstTableField(project, annotation);
      if (fieldKey !== null)
        return { annotationId: annotation.id, fieldKey, steps: [], rowId: null };
    }
  }
  return null;
}

/**
 * The location after the primary selection changes: the shown annotation stays when it belongs
 * to the new item, else the item's first table; `null` for a container, nothing selected or an
 * item with no `table` field.
 */
export function locationForSelection(
  project: Project,
  selection: Selection,
  current: TableLocation | null,
): TableLocation | null {
  if (!selection || selection.kind === 'image') return null;
  const shown = current
    ? project.annotations.find((a) => a.id === current.annotationId)
    : undefined;
  if (current && shown?.markingId === selection.id) return current;
  return firstTableLocation(project, selection.id);
}

/** Applies `locationForSelection` while the window follows the selection. */
export function followSelection(project: Project, selection: Selection): void {
  if (!follow.value) return;
  tableLocation.value = locationForSelection(project, selection, tableLocation.value);
}

/**
 * After a project change (undo, external reload): the steps and the row that left are cut. A
 * location whose annotation or field is gone becomes `null` (the window then says so).
 */
export function clampTableLocation(project: Project): void {
  const location = tableLocation.value;
  if (!location) return;
  const annotation = project.annotations.find((a) => a.id === location.annotationId);
  const type = annotation ? typeOfAnnotation(project, annotation)?.type : undefined;
  const field = type ? fieldOf(type, location.fieldKey) : null;
  if (!annotation || field?.type !== 'table') {
    tableLocation.value = null;
    return;
  }
  const rows = tableRows(annotation.values?.[location.fieldKey]);
  const next = clampLocation(location, schemaOfField(field), rows);
  if (next !== location) tableLocation.value = next;
}

/**
 * The collapse key of an object section in the Table window's side pane (stage #4557, OB7): per specialization, type,
 * top-level table and path from the row (`price.meta`), as the Details' sections are per type and field.
 */
export function rowObjectSection(
  specId: string,
  typeId: string,
  rootKey: string,
  path: string,
): DetailsSection {
  return { kind: 'fieldGroup', id: `${specId}/${typeId}/row-object:${rootKey}:${path}` };
}

/** The sections a focus column opens: every object above the subfield, from the row's object column down. */
function sectionsOfColumn(
  project: Project,
  annotation: Annotation,
  rootKey: string,
  column: string,
): DetailsSection[] {
  const resolved = typeOfAnnotation(project, annotation);
  if (!resolved) return [];
  const steps = column.split('.');
  return steps.map((_, i) =>
    rowObjectSection(
      resolved.spec.id,
      resolved.type.id,
      rootKey,
      steps.slice(0, i + 1).join('.'),
    ),
  );
}

/** A request for the window to move focus to a row's cell once it draws the row. */
export interface TableFocus {
  /** The column whose cell takes the focus; `null`: the row's first cell. */
  readonly column: string | null;
}

/** The pending focus request; the Table window consumes it (`TableWindow`). Never persisted. */
export const tableFocus = signal<TableFocus | null>(null);

export function clearTableFocus(): void {
  if (tableFocus.value !== null) tableFocus.value = null;
}

/** The location of a `table` field of an annotation, level 1 with no row. */
export function fieldLocation(annotationId: string, fieldKey: string): TableLocation {
  return { annotationId, fieldKey, steps: [], rowId: null };
}

/**
 * The location of a row of a `table` field's tree at any level (decision 25 of #4119): the rows above it are the
 * steps, so pending-item links, citation chips and conversations land on a nested row. A row that is gone gives
 * the field's level 1 with the row selected.
 */
export function rowLocation(
  project: Project,
  annotationId: string,
  fieldKey: string,
  rowId: string,
): TableLocation {
  const annotation = projectIndex(project).annotations.get(annotationId);
  const type = annotation ? typeOfAnnotation(project, annotation)?.type : undefined;
  const field = type ? fieldOf(type, fieldKey) : null;
  return locationOfRow(
    annotationId,
    fieldKey,
    field?.type === 'table' ? field : null,
    annotation?.values?.[fieldKey],
    rowId,
  );
}

/**
 * Whether `key` is a `table` field of the annotation, so the Table window can show it (decision
 * 14 of #4118: a link to anything else keeps going to the Details).
 */
export function isTableField(
  project: Project,
  annotationId: string,
  key: string,
): boolean {
  const annotation = projectIndex(project).annotations.get(annotationId);
  const type = annotation ? typeOfAnnotation(project, annotation)?.type : undefined;
  return type !== undefined && fieldOf(type, key)?.type === 'table';
}

/**
 * An explicit way into the Table window (decision 14 of #4118): selects the item that owns the
 * annotation and sets the location, even with follow off. With `focus`, the window also moves
 * focus to the cell of the row once it draws it. It does not open the window: the UI callers
 * open it with `showAndFocusToolWindow('table', target)`. `false` when the annotation is gone.
 */
export function revealTableRow(
  ui: EditorUi,
  project: Project,
  location: TableLocation,
  focus: TableFocus | null,
): boolean {
  const annotation = projectIndex(project).annotations.get(location.annotationId);
  if (!annotation) return false;
  const onArrow = projectIndex(project).arrows.has(annotation.markingId);
  batch(() => {
    // A subfield inside a row (`price.amount`): its sections of the side pane open, so the field can take the focus.
    if (focus?.column?.includes('.') && location.rowId !== null)
      expandSections(
        ui,
        sectionsOfColumn(project, annotation, location.fieldKey, focus.column),
      );
    ui.selection.value = {
      kind: onArrow ? 'arrow' : 'marking',
      id: annotation.markingId,
    };
    tableLocation.value = location;
    tableFocus.value = location.rowId === null ? null : focus;
  });
  return true;
}
