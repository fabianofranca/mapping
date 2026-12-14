import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { EditorPanelProps } from '../../app/EditorPanel';
import { t } from '../../i18n';
import {
  fieldOf,
  typeOfAnnotation,
  type Annotation,
  type Project,
  type SpecField,
  type TableRow,
} from '../../model';
import {
  schemaOfField,
  subTableColumns,
  tableAtDepth,
  type TableLocation,
} from '../../store/tableNavigation';
import {
  clampTableLocation,
  clearTableFocus,
  follow,
  followSelection,
  setTableLocation,
  tableFocus,
  tableLocation,
  tableView,
} from '../../store/tableWindow';
import type { Selection } from '../../store/ui';
import { DetailsExtensionContext } from '../DetailsExtension';
import { useEditor } from '../EditorContext';
import { annotationLabel, arrowText, markingLabel } from '../labels';
import { OpenMarkContext } from '../review/ChangeMark';
import { OpenFieldsContext } from '../review/FieldChange';
import { useReviewItemExtension, useShownReviewItem } from '../review/reviewItem';
import { ToolWindow } from '../ToolWindow';
import { BoundTable, styledTableRows, type NestedLevel } from './BoundTable';
import { ObjectPane } from './ObjectPane';
import { findTableCell } from './tableFocus';
import { TableNavigator, type TableTable } from './TableNavigator';
import { TableWindowActions } from './TableWindowActions';

// The Table window (TW3, decisions 9, 10 and 18 of #4118): the table the location points to, kept
// on the selection while it follows it. Every level is the shared `BoundTable`: level 1 over the field,
// the deeper ones over a nested `table` column, with the same actions (decision 25 of #4119).

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

interface Shown {
  readonly annotation: Annotation;
  readonly fields: readonly TableFieldDef[];
}

function shownOf(project: Project, annotationId: string, fieldKey: string): Shown | null {
  const annotation = project.annotations.find((a) => a.id === annotationId);
  const type = annotation ? typeOfAnnotation(project, annotation)?.type : undefined;
  if (!annotation || !type || fieldOf(type, fieldKey)?.type !== 'table') return null;
  const fields = type.fields.filter((f): f is TableFieldDef => f.type === 'table');
  return { annotation, fields };
}

/**
 * What a level's `BoundTable` binds to: the spec table that level shows and, below the first, the row and column
 * that hold it (the location's step above it) and the sub-table columns from the field down (the widths' key).
 * `null` when the location no longer names a nested `table` column.
 */
function levelBinding(
  fields: readonly TableFieldDef[],
  location: TableLocation,
  rows: readonly TableRow[],
  index: number,
): { readonly field: TableFieldDef; readonly level?: NestedLevel } | null {
  const root = fields.find((f) => f.key === location.fieldKey);
  const field = root ? tableAtDepth(root, location.steps, index) : null;
  if (!root || !field) return null;
  const step = location.steps[index - 1];
  if (index === 0) return { field };
  if (!step) return null;
  return {
    field,
    level: {
      rootKey: root.key,
      parent: { rowId: step.rowId, column: step.column },
      rows,
      path: location.steps.slice(0, index).map((s) => s.column),
    },
  };
}

/**
 * The tables of the shown annotation (a `table` field each, with the rows it shows, the style's while a linked table
 * follows it) and whether the open one follows its style (read-only at every level below it too).
 */
function tablesOf(
  project: Project,
  shown: Shown | null,
  location: TableLocation | null,
): { readonly tables: TableTable[]; readonly followsStyle: boolean } {
  if (!shown) return { tables: [], followsStyle: false };
  const styled = (f: TableFieldDef) => styledTableRows(project, shown.annotation, f);
  const open = shown.fields.find((f) => f.key === location?.fieldKey);
  return {
    tables: shown.fields.map((f) => ({
      schema: schemaOfField(f),
      rows: styled(f).rows,
    })),
    followsStyle: open ? styled(open).followsStyle : false,
  };
}

function ownerName(project: Project, annotation: Annotation): string {
  const marking = project.markings.find((m) => m.id === annotation.markingId);
  if (marking) return markingLabel(project, marking);
  const arrow = project.arrows.find((a) => a.id === annotation.markingId);
  return arrow ? arrowText(project, arrow) : annotationLabel(annotation);
}

function emptyText(selection: Selection, gone: boolean): string {
  if (gone) return t('tableWindow.emptyGone');
  return selection && selection.kind !== 'image'
    ? t('tableWindow.emptyNoTable')
    : t('tableWindow.emptyNoSelection');
}

/** Keeps the location on the selection and on the project (undo, external reload). */
function useLocationSync(project: Project | null, selection: Selection): void {
  const following = follow.value;
  useEffect(() => {
    if (!project) return;
    const location = tableLocation.peek();
    // A location whose table is gone stays, so the window can say so.
    if (location && shownOf(project, location.annotationId, location.fieldKey))
      clampTableLocation(project);
    followSelection(project, selection);
  }, [project, selection, following]);
}

/**
 * A pending focus request (`revealTableRow`, decision 14 of #4118): once the window draws the row,
 * its cell takes the focus. The request is consumed in the commit that draws it, so it never
 * outlives the row.
 */
function useFocusRequest(root: RefObject<HTMLDivElement | null>): void {
  const request = tableFocus.value;
  const location = tableLocation.value;
  useLayoutEffect(() => {
    if (request === null || !root.current) return;
    if (location?.rowId) {
      findTableCell(
        root.current,
        location.fieldKey,
        location.rowId,
        request.column,
      )?.focus();
    }
    clearTableFocus();
  });
}

/**
 * What the window shows: the project in view and the selection it follows. In a review (TW5) it
 * follows the item the Details show, read-only, over that item's project, with the review's marks.
 */
function useSource() {
  const { ui, review } = useEditor();
  const reviewing = review.proposalId.value !== null;
  const reviewed = useShownReviewItem();
  const item = reviewing ? reviewed : null;
  const { ext, openMark, openFields } = useReviewItemExtension(item);
  const project = item?.project ?? review.derived.shownProject.value;
  const selection: Selection = item
    ? { kind: item.arrow ? 'arrow' : item.kind, id: item.id }
    : ui.selection.value;
  return { project, selection, ext, openMark, openFields, reviewing };
}

export function TableWindow({ panel }: { readonly panel: EditorPanelProps }) {
  const { store } = useEditor();
  const { project, selection, ext, openMark, openFields, reviewing } = useSource();
  const location = tableLocation.value;
  const body = useRef<HTMLDivElement>(null);
  useLocationSync(project, selection);
  useFocusRequest(body);
  if (!project) return null;

  const readOnly = store.locked.value || panel.busy || reviewing;
  const shown = location
    ? shownOf(project, location.annotationId, location.fieldKey)
    : null;
  const { tables, followsStyle } = tablesOf(project, shown, location);
  const showView = tables.some((x) => subTableColumns(x.schema).length > 0);
  // Not in the header: beside the eight tabs it has room for the close button only at 900 px.
  const actions = <TableWindowActions showView={showView} />;

  return (
    <ToolWindow id="table">
      <DetailsExtensionContext.Provider value={ext}>
        <OpenMarkContext.Provider value={openMark}>
          <OpenFieldsContext.Provider value={openFields}>
            <div class="table-window" ref={body}>
              {location && shown ? (
                <TableNavigator
                  annotationName={ownerName(project, shown.annotation)}
                  tables={tables}
                  location={location}
                  view={tableView.value}
                  onLocation={setTableLocation}
                  actions={actions}
                  bindLevel={(level, index) => {
                    const bound = levelBinding(shown.fields, location, level.rows, index);
                    if (!bound) return null;
                    const levelReadOnly = readOnly || (index > 0 && followsStyle);
                    return {
                      aside: (ctx, rowId) => {
                        const row = level.rows.find((r) => r._id === rowId);
                        return row ? (
                          <ObjectPane
                            key={row._id}
                            project={project}
                            annotation={shown.annotation}
                            readOnly={levelReadOnly}
                            onGoToAnnotation={panel.onGoToAnnotation}
                            rootKey={location.fieldKey}
                            table={bound.field}
                            row={row}
                            subTables={ctx.subTables}
                          />
                        ) : null;
                      },
                      render: (ctx) => (
                        <BoundTable
                          field={bound.field}
                          {...(bound.level ? { level: bound.level } : {})}
                          annotation={shown.annotation}
                          project={project}
                          readOnly={levelReadOnly}
                          onGoToAnnotation={panel.onGoToAnnotation}
                          subTables={ctx.subTables}
                          chrome="pane"
                        />
                      ),
                    };
                  }}
                />
              ) : (
                <>
                  <div class="table-bar table-bar-end">{actions}</div>
                  <p class="table-window-empty">
                    {emptyText(selection, location !== null)}
                  </p>
                </>
              )}
            </div>
          </OpenFieldsContext.Provider>
        </OpenMarkContext.Provider>
      </DetailsExtensionContext.Provider>
    </ToolWindow>
  );
}
