import { useMemo, useRef } from 'preact/hooks';
import { t } from '../i18n';
import type { IncompleteImage, Project } from '../model';
import type { AnnotationLocation } from '../store/ui';
import { AnnotationTitle } from './AnnotationSummary';
import { Button } from './controls';
import { useEditor } from './EditorContext';
import { fitAllMarkings, markingsToFit } from './fit';
import { LayerCell, MarkingCell, markingPathLabel } from './listCells';
import { arrowText, imageLabel } from './labels';
import { issueMessage } from './typedText';
import { usePrincipalOnly } from './PerspectivesSection';
import { useRowsWindow } from './useRowsWindow';
import { rowCounts, rowSegments, WindowedBodies, type RowAttrs } from './WindowedBodies';
import { groupedRows, type DataRow, type FlatRow } from './windowedRows';

interface IncompleteViewProps {
  /** Goes to the annotation (selects the marking and scrolls the panel to it). */
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}

type IncompleteGroup = IncompleteImage;
type IncompleteItem = IncompleteImage['items'][number];
type IncompleteFlatRow = FlatRow<IncompleteGroup, IncompleteItem>;

const groupKeyOf = (group: IncompleteGroup) => group.image?.id ?? 'canvas';
const itemRowsOf = (group: IncompleteGroup): readonly DataRow<IncompleteItem>[] =>
  group.items.map((item) => ({ key: item.annotation.id, data: item }));

/** The pending item's row: marking, layer, annotation and reasons. */
function IncompleteItemRow({
  project,
  item,
  attrs,
  onGoToAnnotation,
}: {
  readonly project: Project;
  readonly item: IncompleteItem;
  readonly attrs: RowAttrs;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}) {
  const { annotation, path, layer, issues, arrow } = item;
  // Arrow annotation: the origin and the arrow ("Origin › → Target").
  const label = markingPathLabel(project, path, arrow);
  return (
    <tr
      class="list-row list-row-first"
      onClick={() => onGoToAnnotation(annotation)}
      {...attrs}
    >
      <td class="list-cell list-cell-marking" data-label={t('list.col.marking')}>
        <MarkingCell
          label={label}
          name={t('incomplete.go', { name: arrow ? arrowText(project, arrow) : label })}
          arrow={arrow !== undefined}
        />
        {/* Narrow bottom window: the Layer column is hidden and the layer goes here. */}
        <div class="incomplete-layer-line">
          <LayerCell layer={layer} />
        </div>
      </td>
      <td class="list-cell list-cell-layer" data-label={t('list.col.layer')}>
        <LayerCell layer={layer} />
      </td>
      <td class="list-cell" data-label={t('list.col.annotation')}>
        <AnnotationTitle
          project={project}
          annotation={annotation}
          class="list-annotation-name"
        />
      </td>
      <td class="list-cell" data-label={t('incomplete.col.reasons')}>
        <ul class="incomplete-reasons">
          {issues.map((issue, i) => (
            <li key={i}>{issueMessage(project, annotation, issue)}</li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

interface IncompleteTableProps extends IncompleteViewProps {
  readonly project: Project;
  readonly list: readonly IncompleteImage[];
}

/**
 * The table, as flat rows: a header row per image and a row per pending item. Up to `ROWS_WINDOW_FROM` rows
 * every row is drawn; above, only the ones in view (stage #4262).
 */
function IncompleteTable({ project, list, onGoToAnnotation }: IncompleteTableProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const rows = useMemo(() => groupedRows(list, groupKeyOf, itemRowsOf), [list]);
  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  const win = useRowsWindow(scroller, table, keys);
  const segments = rowSegments(rows, win);

  const renderRow = (row: IncompleteFlatRow, attrs: RowAttrs) =>
    row.header ? (
      <tr class="list-image-row" {...attrs}>
        <th scope="colgroup" colSpan={4}>
          {row.data.image ? imageLabel(row.data.image) : t('canvas.name')}
        </th>
      </tr>
    ) : (
      <IncompleteItemRow
        project={project}
        item={row.data}
        attrs={attrs}
        onGoToAnnotation={onGoToAnnotation}
      />
    );

  return (
    <div class="list-scroll" ref={scroller}>
      <table
        class="list-table list-table-fixed incomplete-table"
        aria-label={t('incomplete.title')}
        ref={table}
        {...rowCounts(rows, segments)}
      >
        <thead>
          <tr>
            <th scope="col" class="list-col-marking" title={t('list.col.marking')}>
              {t('list.col.marking')}
            </th>
            <th scope="col" class="list-col-layer" title={t('list.col.layer')}>
              {t('list.col.layer')}
            </th>
            <th scope="col" class="list-col-annotation" title={t('list.col.annotation')}>
              {t('list.col.annotation')}
            </th>
            <th scope="col" title={t('incomplete.col.reasons')}>
              {t('incomplete.col.reasons')}
            </th>
          </tr>
        </thead>
        <WindowedBodies rows={rows} segments={segments} renderRow={renderRow} />
      </table>
    </div>
  );
}

/**
 * Incomplete window (B5): the project's pending items grouped by image, each with
 * the marking, the layer and the reasons. Choosing one goes to the annotation.
 */
export function IncompleteView({ onGoToAnnotation }: IncompleteViewProps) {
  const editor = useEditor();
  const { review, ui, derived, store } = editor;
  const fitBlocked = usePrincipalOnly('fit');
  // The project in view, the same as `derived.incompleteList` (in the Proposed view, the preview).
  const project = review.derived.shownProject.value;
  const list = derived.incompleteList.value;
  if (!project) return null;
  // "Fit all to materialization": shown while some marking has the pending item (stage #3136, decision 20).
  // Edit-only (stage #3181, decision 21): in View the header has no Fit all.
  const toFit = ui.editing.value ? markingsToFit(editor) : [];

  return (
    <div class="list-view">
      <div class="list-filters">
        {toFit.length > 0 && (
          <Button
            title={t(fitBlocked ? 'perspective.principalOnly' : 'fit.allHint')}
            disabled={store.locked.value || fitBlocked}
            onClick={() => fitAllMarkings(editor)}
          >
            {t('fit.all')}
          </Button>
        )}
      </div>

      {list.length === 0 ? (
        <p class="muted list-message">{t('incomplete.empty')}</p>
      ) : (
        <IncompleteTable
          project={project}
          list={list}
          onGoToAnnotation={onGoToAnnotation}
        />
      )}
    </div>
  );
}
