import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { EditorPanelProps } from '../../app/EditorPanel';
import { t } from '../../i18n';
import {
  fieldOf,
  tableRows,
  typeOfAnnotation,
  type Annotation,
  type Project,
  type SpecField,
} from '../../model';
import { schemaOfField, subTableColumns } from '../../store/tableNavigation';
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
import { useReviewItemExtension, useShownReviewItem } from '../review/reviewItem';
import { ToolWindow } from '../ToolWindow';
import { BoundTable } from './BoundTable';
import { findTableCell } from './tableFocus';
import { TableNavigator, type TableTable } from './TableNavigator';
import { TableWindowActions } from './TableWindowActions';

// The Table window (TW3, decisions 9, 10 and 18 of #4118): the table the location points to, kept
// on the selection while it follows it. Level 1 is the shared `BoundTable`; deeper levels are
// read-only until #4119.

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
  const { ext, openMark } = useReviewItemExtension(item);
  const project = item?.project ?? review.derived.shownProject.value;
  const selection: Selection = item
    ? { kind: item.arrow ? 'arrow' : item.kind, id: item.id }
    : ui.selection.value;
  return { project, selection, ext, openMark, reviewing };
}

export function TableWindow({ panel }: { readonly panel: EditorPanelProps }) {
  const { store } = useEditor();
  const { project, selection, ext, openMark, reviewing } = useSource();
  const location = tableLocation.value;
  const body = useRef<HTMLDivElement>(null);
  useLocationSync(project, selection);
  useFocusRequest(body);
  if (!project) return null;

  const readOnly = store.locked.value || panel.busy || reviewing;
  const shown = location
    ? shownOf(project, location.annotationId, location.fieldKey)
    : null;
  const tables: TableTable[] =
    shown?.fields.map((f) => ({
      schema: schemaOfField(f),
      rows: tableRows(shown.annotation.values?.[f.key]),
    })) ?? [];
  const showView = tables.some((x) => subTableColumns(x.schema).length > 0);
  // Not in the header: beside the eight tabs it has room for the close button only at 900 px.
  const actions = <TableWindowActions showView={showView} />;

  return (
    <ToolWindow id="table">
      <DetailsExtensionContext.Provider value={ext}>
        <OpenMarkContext.Provider value={openMark}>
          <div class="table-window" ref={body}>
            {location && shown ? (
              <TableNavigator
                annotationName={ownerName(project, shown.annotation)}
                tables={tables}
                location={location}
                view={tableView.value}
                onLocation={setTableLocation}
                actions={actions}
                bindLevel={(_level, index) => {
                  if (index !== 0) return null;
                  const field = shown.fields.find((f) => f.key === location.fieldKey);
                  if (!field) return null;
                  return {
                    render: (ctx) => (
                      <BoundTable
                        field={field}
                        annotation={shown.annotation}
                        project={project}
                        readOnly={readOnly}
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
        </OpenMarkContext.Provider>
      </DetailsExtensionContext.Provider>
    </ToolWindow>
  );
}
