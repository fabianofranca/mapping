import { useMemo, useRef } from 'preact/hooks';
import { t } from '../i18n';
import type { AuditRow, Project } from '../model';
import type { AnnotationLocation } from '../store/ui';
import { AnnotationTitle } from './AnnotationSummary';
import { useEditor } from './EditorContext';
import { LayerCell, MarkingCell, markingPathLabel } from './listCells';
import { arrowText } from './labels';
import { auditFindingKey, auditFindingText } from './accessibilityText';
import { useRowsWindow } from './useRowsWindow';
import { rowCounts, rowSegments, WindowedBodies, type RowAttrs } from './WindowedBodies';
import { groupedRows, type DataRow, type FlatRow } from './windowedRows';

interface NoticesViewProps {
  /** Goes to the annotation (shows the layer, selects the marking and scrolls the panel to it). */
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}

/** The one group of the table: the Accessibility section, with its warnings. */
const ACCESSIBILITY_GROUP = 'accessibility';
type NoticeFlatRow = FlatRow<readonly AuditRow[], AuditRow>;

const noticeRowsOf = (rows: readonly AuditRow[]): readonly DataRow<AuditRow>[] =>
  rows.map((row) => ({ key: auditFindingKey(row.finding), data: row }));

/** The warning's row: marking, layer, annotation and the warning's text. */
function NoticeRow({
  project,
  row,
  attrs,
  onGoToAnnotation,
}: {
  readonly project: Project;
  readonly row: AuditRow;
  readonly attrs: RowAttrs;
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}) {
  const { annotation, path, layer, arrow, finding } = row;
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
          name={t('notices.accessibility.go', {
            name: arrow ? arrowText(project, arrow) : label,
          })}
          arrow={arrow !== undefined}
        />
      </td>
      <td class="list-cell list-cell-layer" data-label={t('list.col.layer')}>
        <LayerCell layer={layer} />
      </td>
      <td class="list-cell notices-cell" data-label={t('list.col.annotation')}>
        <AnnotationTitle
          project={project}
          annotation={annotation}
          class="list-annotation-name"
        />
      </td>
      <td class="list-cell" data-label={t('notices.col.warning')}>
        {auditFindingText(project, finding)}
      </td>
    </tr>
  );
}

/**
 * The Accessibility section (stage #1127) as flat rows: its header with the count, then a row per warning.
 * Up to `ROWS_WINDOW_FROM` rows every row is drawn; above, only the ones in view (stage #4262).
 */
function NoticesTable({
  project,
  audit,
  onGoToAnnotation,
}: {
  readonly project: Project;
  readonly audit: readonly AuditRow[];
  readonly onGoToAnnotation: (annotation: AnnotationLocation) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const rows = useMemo(
    () => groupedRows([audit], () => ACCESSIBILITY_GROUP, noticeRowsOf),
    [audit],
  );
  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  const win = useRowsWindow(scroller, table, keys);
  const segments = rowSegments(rows, win);

  const renderRow = (row: NoticeFlatRow, attrs: RowAttrs) =>
    row.header ? (
      <tr class="notices-group-row" {...attrs}>
        <th scope="colgroup" colSpan={4}>
          <span class="notices-group-head">
            <strong class="notices-place">{t('notices.accessibility.title')}</strong>
            <span class="notices-count muted">
              {t('notices.accessibility.count', { count: row.data.length })}
            </span>
          </span>
        </th>
      </tr>
    ) : (
      <NoticeRow
        project={project}
        row={row.data}
        attrs={attrs}
        onGoToAnnotation={onGoToAnnotation}
      />
    );

  return (
    <div class="list-scroll" ref={scroller}>
      <table
        class="list-table list-table-fixed notices-table"
        aria-label={t('notices.title')}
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
            <th scope="col" title={t('notices.col.warning')}>
              {t('notices.col.warning')}
            </th>
          </tr>
        </thead>
        <WindowedBodies rows={rows} segments={segments} renderRow={renderRow} />
      </table>
    </div>
  );
}

/**
 * Notices window (stage #486, AV3; stage #2085): only the Accessibility section, the audit's warnings
 * with one row per warning. Choosing a row goes to the annotation.
 */
export function NoticesView({ onGoToAnnotation }: NoticesViewProps) {
  const { review, derived } = useEditor();
  // The project in view (in the Proposed view, the preview).
  const project = review.derived.shownProject.value;
  const audit = derived.auditList.value;
  if (!project) return null;

  return (
    <div class="list-view">
      {audit.length === 0 ? (
        <p class="muted list-message">{t('notices.empty')}</p>
      ) : (
        <NoticesTable
          project={project}
          audit={audit}
          onGoToAnnotation={onGoToAnnotation}
        />
      )}
    </div>
  );
}
