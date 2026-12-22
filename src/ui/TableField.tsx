import type { ComponentChildren } from 'preact';
import { t } from '../i18n';
import {
  fieldLabel,
  isCustomColumnsField,
  isSectionRow,
  tableColumnsOf,
  typeOfAnnotation,
  walkTableTree,
  type Annotation,
  type Project,
  type SpecField,
  type TableRow,
} from '../model';
import { fieldLocation, tableLocation } from '../store/tableWindow';
import { isToolWindowOpen } from '../store/toolWindows';
import { Button, HelpTip } from './controls';
import { classes } from './controls/classes';
import {
  drawnValue,
  useDetailsExtension,
  type DetailsExtension,
} from './DetailsExtension';
import { useEditor } from './EditorContext';
import type { FieldContext } from './FieldEditors';
import { Icon } from './icons';
import { styledTableRows } from './table/BoundTable';
import { rowCountText } from './table/ColumnMenu';
import { openTableAt } from './table/tableFocus';
import { FieldStyleNote } from './StyleField';
import { issueMessage } from './typedText';
import { useIssuesOf } from './useIssues';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/** The row names the summary lists; the rest is "and N more". */
export const SUMMARY_ROWS = 8;

/**
 * What the summary lists: a custom-columns table names a row by its first resolved column (decision 18 of #5100) and
 * counts its section rows apart; any other table lists its rows as they are.
 */
function summaryOf(
  project: Project,
  annotation: Annotation,
  field: TableFieldDef,
  all: readonly TableRow[],
) {
  if (!isCustomColumnsField(project, annotation, field.key)) {
    return { rows: all, named: field, count: undefined };
  }
  const first = tableColumnsOf(project, annotation, field.key).columns[0]?.id;
  return {
    rows: all.filter((r) => !isSectionRow(r)),
    named: first === undefined ? field : { ...field, rowLabel: first },
    count: field.sections === true ? rowCountText(all, true) : undefined,
  };
}

/** The row's name: its `rowLabel` value, or "Row n". */
function rowName(field: TableFieldDef, row: TableRow, index: number): string {
  const name = field.rowLabel ? row[field.rowLabel] : null;
  if (typeof name === 'number') return String(name);
  return typeof name === 'string' && name !== ''
    ? name
    : t('typed.row', { n: index + 1 });
}

/** Each row of the field's tree (any level) with the top-level row that holds it, so a pending item below shows on it. */
function topRowOf(
  field: TableFieldDef,
  rows: readonly TableRow[],
): ReadonlyMap<string, string> {
  const owner = new Map<string, string>();
  for (const top of rows) {
    for (const entry of walkTableTree([top], field)) owner.set(entry.row._id, top._id);
  }
  return owner;
}

export function countText(count: number): string {
  if (count === 0) return t('typed.rowsNone');
  return count === 1 ? t('typed.rowsOne') : t('typed.rowsMany', { count });
}

/** Whether the Table window is open on this very field. */
function isShown(annotationId: string, fieldKey: string): boolean {
  const location = tableLocation.value;
  return (
    location !== null &&
    location.annotationId === annotationId &&
    location.fieldKey === fieldKey &&
    isToolWindowOpen('table')
  );
}

interface SummaryProps {
  readonly field: TableFieldDef;
  readonly rows: readonly TableRow[];
  readonly open: (rowId: string | null) => void;
  /** The count as the table words it ("N rows · M sections" in a table with sections); default: the rows' count. */
  readonly count?: string;
}

/** The label row: label, help, review mark, the count and **Edit table** (**Open table** in a review). */
function SummaryHead({
  field,
  rows,
  open,
  count,
  annotationId,
}: SummaryProps & { readonly annotationId: string }) {
  const ext = useDetailsExtension();
  // In a review the window opens read only (decision 87).
  const reviewing = useEditor().review.proposalId.value !== null;
  const label = fieldLabel(field);
  return (
    <div class="table-field-head">
      <span class="props-label">
        {label}
        {field.required && (
          <span
            class="required"
            title={t('typed.required')}
            aria-label={t('typed.required')}
          >
            {t('typed.requiredMark')}
          </span>
        )}
      </span>
      {field.description && <HelpTip name={label} text={field.description} />}
      {ext?.mark(annotationId, `values.${field.key}`)}
      {!ext?.value(annotationId, `values.${field.key}`) && (
        <span class="table-field-count">{count ?? countText(rows.length)}</span>
      )}
      <Button size="sm" class="button-link" onClick={() => open(null)}>
        {t(reviewing ? 'tableWindow.open' : 'tableWindow.edit')}
      </Button>
    </div>
  );
}

interface SummaryRowProps {
  readonly name: string;
  readonly rowId: string;
  readonly added: string | null;
  readonly reasons: readonly string[];
  readonly open: (rowId: string | null) => void;
}

/** One row name: a button that opens the window at the row, with its badge and warning. */
function SummaryRow({ name, rowId, added, reasons, open }: SummaryRowProps) {
  const reason = reasons.join('; ');
  return (
    <li class="table-summary-item" data-row-id={rowId}>
      {added !== null && (
        <span class="grid-row-added" role="img" aria-label={added} title={added}>
          <Icon name="plus" />
        </span>
      )}
      <Button
        size="sm"
        class="button-link table-summary-row"
        aria-label={t('tableWindow.openRow', { row: name })}
        onClick={() => open(rowId)}
      >
        {name}
      </Button>
      {reason !== '' && (
        <span class="table-summary-warning" role="img" aria-label={reason} title={reason}>
          <Icon name="warning" />
        </span>
      )}
    </li>
  );
}

/** "and N more": opens the window at the field; a pending item on a hidden row shows here. */
function MoreRow({
  count,
  reasons,
  open,
}: {
  readonly count: number;
  readonly reasons: readonly string[];
  readonly open: (rowId: string | null) => void;
}) {
  if (count <= 0) return null;
  const reason = reasons.join('; ');
  return (
    <li class="table-summary-item">
      <Button size="sm" class="button-link" onClick={() => open(null)}>
        {t('tableWindow.moreRows', { count })}
      </Button>
      {reason !== '' && (
        <span class="table-summary-warning" role="img" aria-label={reason} title={reason}>
          <Icon name="warning" />
        </span>
      )}
    </li>
  );
}

/** The row names; in a merge conflict, the value that will be used takes their place (stage #5731, decision 67). */
function ValueOrRows({
  ext,
  annotationId,
  fieldKey,
  children,
}: {
  readonly ext: DetailsExtension | null;
  readonly annotationId: string;
  readonly fieldKey: string;
  readonly children: ComponentChildren;
}) {
  return <>{drawnValue(ext, annotationId, `values.${fieldKey}`, children)}</>;
}

/**
 * `table` field of the Details (decision 13 of #4118): a summary, no cell editing. The label row
 * (label, help, review mark), the row count and **Edit table**; the row names, each a button that
 * opens the Table window at that row; and, in the review, the "New row" badge and the removed-rows
 * note. Every edit happens in the Table window (`BoundTable`).
 */
export function TableField({
  field,
  ...ctx
}: FieldContext & { readonly field: TableFieldDef }) {
  const editor = useEditor();
  const ext = useDetailsExtension();
  const { project, annotation } = ctx;
  const { rows: all } = styledTableRows(project, annotation, field);
  const { rows, named, count } = summaryOf(project, annotation, field, all);
  const resolvedType = typeOfAnnotation(project, annotation)?.type;
  const issues = useIssuesOf(annotation.id).filter(
    (i) => i.key === field.key && i.rowId !== undefined,
  );
  const extra = ext?.tableRows(annotation.id, field.key) ?? null;
  const open = (rowId: string | null) =>
    openTableAt(
      editor,
      project,
      { ...fieldLocation(annotation.id, field.key), rowId },
      null,
    );
  const shown = rows.slice(0, SUMMARY_ROWS);
  const more = rows.length - shown.length;
  const hidden = new Set(rows.slice(SUMMARY_ROWS).map((r) => r._id));
  // A pending item on a row below a top-level row shows on that row (decision 25 of #4119).
  const owner = topRowOf(field, rows);
  const topOf = (rowId: string | undefined): string => owner.get(rowId ?? '') ?? '';
  return (
    <div
      class={classes(
        'props-wide table-field table-summary',
        isShown(annotation.id, field.key) && 'is-shown',
      )}
      data-focus={field.key}
      data-field={field.key}
    >
      <SummaryHead
        field={field}
        rows={rows}
        open={open}
        count={count}
        annotationId={annotation.id}
      />
      {ext?.below(annotation.id, `values.${field.key}`)}
      <ValueOrRows ext={ext} annotationId={annotation.id} fieldKey={field.key}>
        {rows.length > 0 && (
          <ul class="table-summary-rows">
            {shown.map((row, index) => (
              <SummaryRow
                key={row._id}
                name={rowName(named, row, index)}
                rowId={row._id}
                added={extra?.added.has(row._id) ? extra.addedLabel : null}
                reasons={issues
                  .filter((i) => topOf(i.rowId) === row._id)
                  .map((i) => issueMessage(project, annotation, i))}
                open={open}
              />
            ))}
            <MoreRow
              count={more}
              reasons={issues
                .filter((i) => hidden.has(topOf(i.rowId)))
                .map((i) => issueMessage(project, annotation, i))}
              open={open}
            />
          </ul>
        )}
      </ValueOrRows>
      {resolvedType && (
        <FieldStyleNote
          project={project}
          annotation={annotation}
          type={resolvedType}
          fieldKey={field.key}
          fieldLabel={fieldLabel(field)}
          readOnly={ctx.readOnly}
        />
      )}
      {extra?.note && <p class="muted table-field-note">{extra.note}</p>}
    </div>
  );
}

export type { RefCellContext } from './table/TableGrid';
export { TableEditor, type TableEditorProps } from './table/TableEditor';
