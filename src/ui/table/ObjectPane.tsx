import { useId, useState } from 'preact/hooks';
import { t } from '../../i18n';
import {
  fieldLabel,
  tableRows,
  typeOfAnnotation,
  type JsonValue,
  type SpecColumn,
  type SpecField,
  type TableRow,
} from '../../model';
import { isRecord } from '../../model/isRecord';
import { getIn, pathText } from '../../model/objectPath';
import { conditionHolds } from '../../model/specFieldDisplay';
import { rowObjectSection } from '../../store/tableWindow';
import { isSectionCollapsed, toggleSection } from '../../store/ui';
import { Button } from '../controls';
import { useEditor } from '../EditorContext';
import { useFieldActions, useFieldIssues } from '../fieldActions';
import { SimpleEditor, StringEditor, type FieldContext } from '../FieldEditors';
import { FieldGroup, HiddenFieldsLine } from '../FieldGroups';
import { useIconSetOf } from '../IconPickerField';
import { Icon } from '../icons';
import { Property, PropertyGrid } from '../PropertyGrid';
import { RefCell } from '../RefCell';
import { issueMessage } from '../typedText';
import type { SubTableCell } from './TableGrid';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;
type ObjectColumn = Extract<SpecColumn, { type: 'object' }>;

// The side pane of the Table window (stage #4557, OB7, decision 28): the selected row's `object` columns, one section
// each with the field-group look of Details (OB6). An inner field is edited in place and written to its path in the
// row (`price.amount`, one undo entry); an inner `visibleWhen` hides fields behind a "<n> hidden fields · Show" line; a
// pending subfield marks the field and the section; a table inside an object is a summary that opens the next level.

export interface ObjectPaneProps extends FieldContext {
  /** Key of the top-level `table` field whose tree holds the row (what the actions take). */
  readonly rootKey: string;
  /** The table the row belongs to. */
  readonly table: TableFieldDef;
  readonly row: TableRow;
  /** The tables inside the row's objects, keyed by their dotted path from the row: each opens the next level. */
  readonly subTables: readonly SubTableCell[];
}

/** The `object` columns of a table: what the pane shows. */
export function objectColumnsOf(table: TableFieldDef): ObjectColumn[] {
  return table.columns.filter((c): c is ObjectColumn => c.type === 'object');
}

interface InnerProps extends ObjectPaneProps {
  readonly field: SpecColumn;
  /** The keys from the row's object column down to this field (its own key last). */
  readonly path: readonly string[];
}

/** A pending item of this row at the path or below it. */
function isInside(column: string | undefined, key: string): boolean {
  return column !== undefined && (column === key || column.startsWith(`${key}.`));
}

function focusKeyOf(props: ObjectPaneProps, path: readonly string[]): string {
  return `${props.rootKey}:${props.row._id}:${pathText(path)}`;
}

function rowName(props: ObjectPaneProps): string {
  const label = props.table.rowLabel;
  const value = label === undefined ? undefined : props.row[label];
  return typeof value === 'string' && value !== '' ? value : props.row._id;
}

/** A `table` inside an object: its label, the row count and the button that opens it as the next level. */
function InnerTable({ field, path, row, subTables }: InnerProps) {
  const key = pathText(path);
  const cell = subTables.find((s) => s.key === key);
  const count = cell?.count(row) ?? tableRows(getIn(row, path)).length;
  return (
    <Property label={fieldLabel(field)} focusKey={undefined}>
      <Button
        size="sm"
        class="button-link"
        disabled={cell === undefined}
        onClick={() => cell?.open(row)}
      >
        {count === 1 ? t('typed.rowsOne') : t('typed.rowsMany', { count })}
        <Icon name="chevronRight" />
      </Button>
    </Property>
  );
}

/** A simple or `ref` inner field: its editor, the pending reason below it, the write to the row's path. */
function InnerValue(props: InnerProps) {
  const { field, path, project, annotation, readOnly, rootKey, row } = props;
  const actions = useFieldActions();
  const id = useId();
  const issues = useFieldIssues(annotation.id);
  const iconSet = useIconSetOf(annotation.type?.specId);
  const key = pathText(path);
  const issue = issues.find(
    (i) => i.key === rootKey && i.rowId === row._id && i.column === key,
  );
  const label = fieldLabel(field);
  const value = getIn(row, path);
  const set = (next: JsonValue) =>
    actions.setTableCell(annotation.id, rootKey, row._id, path, next);
  const Editor = field.type === 'string' ? StringEditor : SimpleEditor;
  return (
    <Property
      label={label}
      for={id}
      required={field.type !== 'table' && field.type !== 'object' && field.required}
      hint={field.description}
      focusKey={focusKeyOf(props, path)}
      issue={issue ? issueMessage(project, annotation, issue) : null}
    >
      {field.type === 'ref' ? (
        <RefCell
          project={project}
          annotation={annotation}
          tableKey={rootKey}
          rowId={row._id}
          column={{ ...field, key }}
          value={value}
          label={label}
          readOnly={readOnly}
          invalid={issue !== undefined}
          onSet={set}
          onGoToAnnotation={props.onGoToAnnotation}
        />
      ) : (
        field.type !== 'table' &&
        field.type !== 'object' && (
          <Editor
            id={id}
            field={field}
            value={value}
            label={label}
            readOnly={readOnly}
            invalid={issue !== undefined}
            iconSet={iconSet}
            iconPacks={project.iconPacks}
            onSet={set}
          />
        )
      )}
    </Property>
  );
}

/** The inner fields to list: those whose condition holds, plus any with a pending item of the row. */
function listedFields(
  field: ObjectColumn,
  record: Readonly<Record<string, unknown>>,
  hasIssue: (inner: SpecColumn) => boolean,
): { readonly visible: readonly SpecColumn[]; readonly hidden: number } {
  const visible = field.fields.filter(
    (inner) => conditionHolds(inner.visibleWhen, record, field.fields) || hasIssue(inner),
  );
  return { visible, hidden: field.fields.length - visible.length };
}

function recordAt(
  row: TableRow,
  path: readonly string[],
): Readonly<Record<string, unknown>> {
  const value = getIn(row, path);
  return isRecord(value) ? value : {};
}

/** One object (a column of the row, or an object inside it): a collapsible section with its inner fields. */
function ObjectSection(props: InnerProps & { readonly field: ObjectColumn }) {
  const { field, path, annotation, project, rootKey, row } = props;
  const { ui } = useEditor();
  const issues = useFieldIssues(annotation.id);
  const [showAll, setShowAll] = useState(false);
  const resolved = typeOfAnnotation(project, annotation);
  const key = pathText(path);
  const mine = issues.filter((i) => i.rowId === row._id && i.key === rootKey);
  const pending = mine.some((i) => isInside(i.column, key) && i.code !== 'unknown-field');
  const { visible, hidden } = listedFields(field, recordAt(row, path), (inner) =>
    mine.some((i) => isInside(i.column, pathText([...path, inner.key]))),
  );
  const listed = showAll ? field.fields : visible;
  const section = rowObjectSection(
    resolved?.spec.id ?? '',
    resolved?.type.id ?? '',
    rootKey,
    key,
  );
  const label = fieldLabel(field);
  return (
    <FieldGroup
      name={label}
      description={field.description}
      collapsed={isSectionCollapsed(ui, section)}
      onToggle={() => toggleSection(ui, section)}
      object={{ nested: path.length > 1, focusKey: focusKeyOf(props, path) }}
      pending={pending ? t('typed.object.pending') : null}
    >
      {listed.map((inner) => (
        <PaneField key={inner.key} {...props} field={inner} path={[...path, inner.key]} />
      ))}
      {hidden > 0 && (
        <HiddenFieldsLine
          count={hidden}
          shown={showAll}
          onToggle={() => setShowAll((on) => !on)}
        />
      )}
    </FieldGroup>
  );
}

function PaneField(props: InnerProps) {
  const { field } = props;
  if (field.type === 'object') return <ObjectSection {...props} field={field} />;
  if (field.type === 'table') return <InnerTable {...props} />;
  return <InnerValue {...props} />;
}

/**
 * The pane of a row: one section per `object` column. `null` when the table has none (the pane is not drawn then and
 * the grid keeps the whole width).
 */
export function ObjectPane(props: ObjectPaneProps) {
  const columns = objectColumnsOf(props.table);
  if (columns.length === 0) return null;
  return (
    <aside
      class="table-aside"
      data-table-aside=""
      aria-label={t('tableWindow.objectPane', { row: rowName(props) })}
    >
      <PropertyGrid>
        {columns.map((column) => (
          <PaneField key={column.key} {...props} field={column} path={[column.key]} />
        ))}
      </PropertyGrid>
    </aside>
  );
}
