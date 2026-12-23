import { useId } from 'preact/hooks';
import { t } from '../i18n';
import {
  countRows,
  fieldLabel,
  typeOfAnnotation,
  type SpecField,
  type TableRow,
} from '../model';
import { fieldLocation, tableLocation } from '../store/tableWindow';
import { isToolWindowOpen } from '../store/toolWindows';
import { Button } from './controls';
import { classes } from './controls/classes';
import { useDetailsExtension, type TableRowCounts } from './DetailsExtension';
import { useEditor } from './EditorContext';
import type { FieldContext } from './FieldEditors';
import { Icon } from './icons';
import { Property } from './PropertyGrid';
import { styledTableRows } from './table/BoundTable';
import { rowCountText } from './table/ColumnMenu';
import { openTableAt } from './table/tableFocus';
import { FieldStyleNote } from './StyleField';
import { issueMessage } from './typedText';
import { useIssuesOf } from './useIssues';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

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

/** "3 rows" and "No rows"; the sections are counted apart only when there are any (decision 37 of #5789). */
function controlCount(rows: readonly TableRow[]): string {
  const { rows: data, sections } = countRows(rows);
  return sections > 0 ? rowCountText(rows, true) : countText(data);
}

/** The line under the control in a review: top-level rows, only the counts that are not zero (decision 39). */
function reviewLine(counts: TableRowCounts): string {
  const parts = [
    counts.added > 0 && plural('review.panel.tableNew', counts.added),
    counts.removed > 0 && plural('review.panel.tableLeaves', counts.removed),
    counts.changed > 0 && plural('review.panel.tableChanged', counts.changed),
  ];
  return parts.filter((part) => part !== false).join(' · ');
}

function plural(
  key: 'review.panel.tableNew' | 'review.panel.tableLeaves' | 'review.panel.tableChanged',
  count: number,
): string {
  return count === 1 ? t(`${key}One`) : t(`${key}Many`, { count });
}

interface TableControlProps {
  readonly id: string;
  readonly name: string;
  readonly count: string;
  readonly reasons: readonly string[];
  readonly shown: boolean;
  readonly open: () => void;
}

/** One button with the look of a field: the count, the warning when there is one and the table icon. */
function TableControl({ id, name, count, reasons, shown, open }: TableControlProps) {
  const reasonId = useId();
  const reason = reasons.join('; ');
  return (
    <>
      <Button
        id={id}
        size="sm"
        class={classes('table-control', shown && 'is-shown')}
        aria-label={name}
        aria-describedby={reason === '' ? undefined : reasonId}
        onClick={open}
      >
        <span class="table-control-count">{count}</span>
        {reason !== '' && (
          <span class="table-summary-warning" title={reason}>
            <Icon name="warning" />
          </span>
        )}
        <Icon name="table" />
      </Button>
      {reason !== '' && (
        <span id={reasonId} class="visually-hidden">
          {reason}
        </span>
      )}
    </>
  );
}

/**
 * `table` field of the Details (decisions 12, 13 and 37 to 40 of #5789): drawn like the other fields, with one
 * control that opens the Table window, where every edit happens (`BoundTable`). In a merge conflict (or a value that
 * came in directly) the value's box takes the control's place (stage #5731, decision 67).
 */
export function TableField({
  field,
  ...ctx
}: FieldContext & { readonly field: TableFieldDef }) {
  const editor = useEditor();
  const ext = useDetailsExtension();
  const id = useId();
  const { project, annotation } = ctx;
  const { rows } = styledTableRows(project, annotation, field);
  const resolvedType = typeOfAnnotation(project, annotation)?.type;
  const reasons = useIssuesOf(annotation.id)
    .filter((i) => i.key === field.key && i.rowId !== undefined)
    .map((i) => issueMessage(project, annotation, i));
  const counts = ext?.tableRows(annotation.id, field.key)?.counts;
  const line = counts ? reviewLine(counts) : '';
  // In a review the window opens read only (decision 87 of #5731).
  const readOnly = ctx.readOnly || editor.review.proposalId.value !== null;
  const label = fieldLabel(field);
  const count = controlCount(rows);
  const path = `values.${field.key}`;
  const open = () =>
    openTableAt(editor, project, fieldLocation(annotation.id, field.key), null);
  // A merge conflict (or a value that came in directly) draws its own box; the table still opens (decision 40).
  const box = ext?.value(annotation.id, path);
  const control = (
    <TableControl
      id={id}
      name={t(readOnly ? 'tableWindow.controlOpen' : 'tableWindow.controlEdit', {
        field: label,
        count,
      })}
      count={count}
      reasons={reasons}
      shown={isShown(annotation.id, field.key)}
      open={open}
    />
  );
  return (
    <Property
      label={label}
      for={id}
      required={field.required}
      hint={field.description}
      focusKey={field.key}
      fieldKey={field.key}
      mark={ext?.mark(annotation.id, path)}
      below={ext?.below(annotation.id, path)}
    >
      {box ? (
        <>
          {box}
          <Button size="sm" class="button-link" onClick={open}>
            {t('tableWindow.open')}
          </Button>
        </>
      ) : (
        control
      )}
      {line !== '' && <small class="muted table-field-note">{line}</small>}
      {resolvedType && (
        <FieldStyleNote
          project={project}
          annotation={annotation}
          type={resolvedType}
          fieldKey={field.key}
          fieldLabel={label}
          readOnly={ctx.readOnly}
        />
      )}
    </Property>
  );
}

export type { RefCellContext } from './table/TableGrid';
export { TableEditor, type TableEditorProps } from './table/TableEditor';
