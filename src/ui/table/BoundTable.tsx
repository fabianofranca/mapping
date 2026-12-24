import {
  fieldLabel,
  getBacklinks,
  isCustomColumnsField,
  objectCellSummary,
  refsBrokenBy,
  removeTableRow,
  resolvedValues,
  tableColumnsOf,
  tableRows,
  typeOfAnnotation,
  type Annotation,
  type Project,
  type ResolvedColumn,
  type RowParent,
  type SpecColumn,
  type SpecField,
  type TableRow,
} from '../../model';
import type { TableWidthScope } from '../../store/tableColumns';
import { useCiteMenuItems } from '../CiteMenuItems';
import { useDraft, useFieldActions, useFieldIssues } from '../fieldActions';
import { BacklinkList, type FieldContext } from '../FieldEditors';
import { useIconSetOf } from '../IconPickerField';
import { linkedCellTargets, type LinkedTargets } from '../linkedRef';
import { RefCell, refCellText } from '../RefCell';
import { FieldStyleNote } from '../StyleField';
import { displayTexts, issueMessage } from '../typedText';
import { t } from '../../i18n';
import { customTableField, type ColumnControls } from './ColumnMenu';
import { TableEditor } from './TableEditor';
import type { ObjectCellContext, SubTableCell, TableGridProps } from './TableGrid';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

/**
 * A level below the first (decision 25 of #4119): the nested table the window shows, with the rows of that level,
 * the row and column that hold it and the sub-table columns from the field down to it (the widths' key).
 */
export interface NestedLevel {
  /** Key of the top-level `table` field whose tree holds the rows. */
  readonly rootKey: string;
  /** Absent on a table inside an object of the field (the Catalog Playground). */
  readonly parent?: RowParent;
  readonly rows: readonly TableRow[];
  readonly path: readonly string[];
}

export interface BoundTableProps extends FieldContext {
  /** The table shown: a `table` field, or, with `level`, the nested `table` column of that level. */
  readonly field: TableFieldDef;
  /** Set for a level below the first; absent on the field's own table. */
  readonly level?: NestedLevel;
  /** Cells that open a sub-table of the row (the Table window). */
  readonly subTables?: readonly SubTableCell[];
  /** `field` (default): the Details' head; `pane`: the Table window's slim toolbar. */
  readonly chrome?: 'field' | 'pane';
}

/**
 * The rows a table field shows: the annotation's own, or the style's while a linked table follows it
 * (decision 15). Those are not the annotation's, so the table is read-only until the annotation overrides it
 * (a detach or a reset).
 */
export function styledTableRows(
  project: Project,
  annotation: Annotation,
  field: TableFieldDef,
  /** A conflict's draft: its own rows, even when none is left (the style never takes them over). */
  own = false,
): { readonly rows: readonly TableRow[]; readonly followsStyle: boolean } {
  const resolved = typeOfAnnotation(project, annotation);
  const values = resolved
    ? resolvedValues(project, annotation, resolved.type)[field.key]
    : undefined;
  const followsStyle = !own && values?.from === 'style';
  return {
    rows: tableRows(followsStyle ? values.value : annotation.values?.[field.key]),
    followsStyle,
  };
}

/**
 * What edits the columns and sections of a `customColumns` table of the annotation (stage #5100, A4): each call is
 * one store action over the annotation's own list (a styled annotation that changes a column writes its own, decision 16).
 */
function columnControlsOf(
  annotationId: string,
  field: TableFieldDef,
  columns: readonly ResolvedColumn[],
  actions: Actions,
  locked: boolean,
): ColumnControls {
  const holder = { annotationId } as const;
  return {
    columns,
    locked,
    sections: field.sections === true,
    onAdd: () => actions.addColumn(holder, field.key),
    onRename: (id, name) => actions.renameColumn(holder, field.key, id, name),
    onType: (id, type) => actions.retypeColumn(holder, field.key, id, type),
    onMove: (id, index) => actions.moveColumn(holder, field.key, id, index),
    onRemove: (id) => actions.removeColumn(holder, field.key, id),
    onSectionTitle: (rowId, title) =>
      actions.setSectionTitle(annotationId, field.key, rowId, title),
  };
}

/** The resolved columns of a `customColumns` table and what draws and edits them (none for any other table). */
function customProps(
  project: Project,
  annotation: Annotation,
  field: TableFieldDef,
  actions: Actions,
  chrome: 'field' | 'pane',
  nested: boolean,
  locked: boolean,
) {
  if (nested || !isCustomColumnsField(project, annotation, field.key)) return undefined;
  const columns = tableColumnsOf(project, annotation, field.key).columns;
  return {
    field: customTableField(field, columns),
    props: {
      columnControls: columnControlsOf(annotation.id, field, columns, actions, locked),
      editColumns: chrome === 'pane',
      onAddSection: (afterRowId?: string) => {
        const added = actions.addSection(
          annotation.id,
          field.key,
          t('typed.sectionNewTitle'),
          afterRowId,
        );
        return added.ok ? added.value : undefined;
      },
    },
  };
}

/** The style's mark over the table (the top level of the project's own table only). */
function TableStyleNote({
  hidden,
  project,
  annotation,
  resolved,
  field,
  readOnly,
}: {
  readonly hidden: boolean;
  readonly project: Project;
  readonly annotation: Annotation;
  readonly resolved: ReturnType<typeof typeOfAnnotation>;
  readonly field: TableFieldDef;
  readonly readOnly: boolean;
}) {
  if (hidden || !resolved) return null;
  return (
    <FieldStyleNote
      project={project}
      annotation={annotation}
      type={resolved.type}
      fieldKey={field.key}
      fieldLabel={fieldLabel(field)}
      readOnly={readOnly}
    />
  );
}

/** The row's ⋯ menu items and the style mark are about the project's own table: none on a conflict's draft. */
function useProjectExtras(draft: boolean) {
  const citeItems = useCiteMenuItems();
  return {
    rowMenuItems: draft
      ? undefined
      : (annotation: Annotation, key: string) => (row: TableRow) => {
          const target = rowTarget(annotation, key, row);
          return citeItems(target, target);
        },
  };
}

/** The row's ⋯ menu target: Copy reference, Cite and Comment. */
function rowTarget(annotation: Annotation, key: string, row: TableRow) {
  return { kind: 'row', annotationId: annotation.id, key, rowId: row._id } as const;
}

/** The read-only cell of an `object` column: its one-line summary, in the alert color while a subfield is wrong. */
function ObjectSummaryCell({
  project,
  cell,
}: {
  readonly project: Project;
  readonly cell: ObjectCellContext;
}) {
  const { text, alert } = objectCellSummary(
    project,
    cell.column,
    cell.row[cell.column.key],
    displayTexts(),
  );
  return (
    <span
      class={alert ? 'grid-object-summary is-alert' : 'grid-object-summary'}
      title={text}
      aria-label={`${cell.label}: ${text}`}
    >
      {text}
    </span>
  );
}

type LinkedCell = NonNullable<TableGridProps['linkedCell']>;
type Actions = ReturnType<typeof useFieldActions>;

/** The top-level field's key and, below the first level, the row and column that hold the table (what the actions take). */
function scopeOf(field: TableFieldDef, level: NestedLevel | undefined) {
  return { rootKey: level?.rootKey ?? field.key, parent: level?.parent };
}

/** The props that tell the editor and the grid the table is nested (none on the field's own table). */
function nestedProps(level: NestedLevel | undefined) {
  if (!level) return {};
  const { rootKey, parent } = level;
  return parent ? { rootKey, parent } : { rootKey };
}

/** What the widths of the columns are saved under: the type and, below the first level, the sub-table path. */
function widthKeyOf(
  resolved: ReturnType<typeof typeOfAnnotation>,
  level: NestedLevel | undefined,
): TableWidthScope | undefined {
  if (!resolved) return undefined;
  const scope = { specId: resolved.spec.id, typeId: resolved.type.id };
  return level ? { ...scope, path: level.path } : scope;
}

/**
 * `linkedRef` of a `string` column: its targets (computed once per column) and the joint write of the text and the
 * linked `ref` cell, by the top-level key (the row is found in its tree).
 */
function linkedCellOf(
  project: Project,
  annotation: Annotation,
  rootKey: string,
  actions: Actions,
): LinkedCell {
  const targetsByColumn = new Map<string, LinkedTargets>();
  return (row, column) => {
    const linkedKey = column.type === 'string' ? column.linkedRef : undefined;
    if (linkedKey === undefined) return undefined;
    const found =
      targetsByColumn.get(column.key) ??
      linkedCellTargets(project, annotation, rootKey, linkedKey, row._id);
    targetsByColumn.set(column.key, found);
    return {
      items: found.items,
      onSetLinked: (text, itemId) => {
        const ref = found.find(itemId);
        return ref
          ? actions.setTableCells(annotation.id, rootKey, row._id, {
              [column.key]: text,
              [linkedKey]: { ...ref },
            })
          : actions.setTableCell(annotation.id, rootKey, row._id, column.key, text);
      },
    };
  };
}

/** The references the row receives, below it (the backlinks of the row, at any level of the field's tree). */
function receivedBy(
  backlinks: ReturnType<typeof getBacklinks>,
  rootKey: string,
  row: TableRow,
) {
  return backlinks.filter(
    (b) => 'rowId' in b.ref && b.ref.key === rootKey && b.ref.rowId === row._id,
  );
}

/** The rows to draw: a nested level's own, else the field's (a style-bound table follows its style). */
function rowsOf(
  project: Project,
  annotation: Annotation,
  field: TableFieldDef,
  level: BoundTableProps['level'],
  draft: boolean,
): { rows: readonly TableRow[]; followsStyle: boolean } {
  return level
    ? { rows: level.rows, followsStyle: false }
    : styledTableRows(project, annotation, field, draft);
}

/** The text of an object or ref cell (its summary), for the search and the accessible name. */
function cellTextOf(
  project: Project,
  row: TableRow,
  column: SpecColumn,
): string | undefined {
  if (column.type === 'object')
    return objectCellSummary(project, column, row[column.key], displayTexts()).text;
  return column.type === 'ref' ? refCellText(project, row[column.key]) : undefined;
}

/**
 * A `table` field (or a nested level of it, `level`) bound to an annotation of the project: connects `TableEditor` to
 * the store actions, the pending items, the received references and the cite menu. Shared by the Details
 * (`TableField`) and the Table window.
 */
export function BoundTable({
  field,
  level,
  subTables,
  chrome = 'field',
  ...ctx
}: BoundTableProps) {
  const actions = useFieldActions();
  // A conflict's draft (decision 85): the same table, written to the draft.
  const draft = useDraft() !== null;
  const { rowMenuItems } = useProjectExtras(draft);
  const { project, annotation, readOnly } = ctx;
  const iconSet = useIconSetOf(annotation.type?.specId);
  // Every action and read goes by the top-level field's key: a row is found in its tree at any level.
  const { rootKey, parent } = scopeOf(field, level);
  const { rows, followsStyle } = rowsOf(project, annotation, field, level, draft);
  const backlinks = getBacklinks(project, annotation.id);
  const issues = useFieldIssues(annotation.id).filter(
    (i) => i.key === rootKey && i.rowId !== undefined,
  );
  const resolved = typeOfAnnotation(project, annotation);
  // A `customColumns` table draws the columns it resolves to (its own, its style's or the declared ones).
  const custom = customProps(project, annotation, field, actions, chrome, !!level, draft);

  return (
    <TableEditor
      field={custom?.field ?? field}
      {...custom?.props}
      {...nestedProps(level)}
      rows={rows}
      readOnly={readOnly || followsStyle}
      chrome={chrome}
      styleNote={
        <TableStyleNote
          hidden={level !== undefined || draft}
          project={project}
          annotation={annotation}
          resolved={resolved}
          field={field}
          readOnly={readOnly}
        />
      }
      {...(subTables ? { subTables } : {})}
      widthKey={widthKeyOf(resolved, level)}
      cellText={(row, column) => cellTextOf(project, row, column)}
      renderObjectCell={(cell) => <ObjectSummaryCell project={project} cell={cell} />}
      onAddRow={() => actions.addTableRow(annotation.id, rootKey, parent).ok}
      onSetCell={(rowId, column, value) =>
        (custom ? actions.setColumnCell : actions.setTableCell)(
          annotation.id,
          rootKey,
          rowId,
          column,
          value,
        )
      }
      onMoveRow={(rowId, to) => actions.moveTableRow(annotation.id, rootKey, rowId, to)}
      onRemoveRow={(rowId) => actions.removeTableRow(annotation.id, rootKey, rowId)}
      brokenByRemoving={(row) =>
        // The sub-rows go with the row: the count covers the references to them too.
        refsBrokenBy(project, (p) => removeTableRow(p, annotation.id, rootKey, row._id))
      }
      cellIssue={(row, column) => {
        const issue = issues.find((i) => i.rowId === row._id && i.column === column);
        return issue ? issueMessage(project, annotation, issue) : undefined;
      }}
      rowNote={(row) => {
        const received = receivedBy(backlinks, rootKey, row);
        return (
          received.length > 0 && (
            <BacklinkList
              project={project}
              backlinks={received}
              onGoToAnnotation={ctx.onGoToAnnotation}
            />
          )
        );
      }}
      annotationId={annotation.id}
      iconSet={iconSet}
      iconPacks={project.iconPacks}
      {...(rowMenuItems ? { rowMenuItems: rowMenuItems(annotation, rootKey) } : {})}
      linkedCell={linkedCellOf(project, annotation, rootKey, actions)}
      renderRefCell={({ row, column, label, invalid, title }) => (
        <RefCell
          project={project}
          annotation={annotation}
          tableKey={rootKey}
          rowId={row._id}
          column={column}
          value={row[column.key]}
          label={label}
          readOnly={readOnly}
          invalid={invalid}
          title={title}
          onSet={(next) =>
            actions.setTableCell(annotation.id, rootKey, row._id, column.key, next)
          }
          onGoToAnnotation={ctx.onGoToAnnotation}
        />
      )}
    />
  );
}
