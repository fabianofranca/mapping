import {
  fieldLabel,
  getBacklinks,
  refsBrokenBy,
  removeTableRow,
  resolvedValues,
  tableRows,
  typeOfAnnotation,
  type Annotation,
  type Project,
  type SpecField,
  type TableRow,
} from '../../model';
import { useCiteMenuItems } from '../CiteMenuItems';
import { useEditor } from '../EditorContext';
import { BacklinkList, type FieldContext } from '../FieldEditors';
import { useIconSetOf } from '../IconPickerField';
import { linkedCellTargets, type LinkedTargets } from '../linkedRef';
import { RefCell, refCellText } from '../RefCell';
import { FieldStyleNote } from '../StyleField';
import { issueMessage } from '../typedText';
import { useIssuesOf } from '../useIssues';
import { TableEditor } from './TableEditor';
import type { SubTableCell, TableGridProps } from './TableGrid';

type TableFieldDef = Extract<SpecField, { type: 'table' }>;

export interface BoundTableProps extends FieldContext {
  readonly field: TableFieldDef;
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
): { readonly rows: readonly TableRow[]; readonly followsStyle: boolean } {
  const resolved = typeOfAnnotation(project, annotation);
  const values = resolved
    ? resolvedValues(project, annotation, resolved.type)[field.key]
    : undefined;
  const followsStyle = values?.from === 'style';
  return {
    rows: tableRows(followsStyle ? values.value : annotation.values?.[field.key]),
    followsStyle,
  };
}

/** The row's ⋯ menu target: Copy reference, Cite and Comment. */
function rowTarget(annotation: Annotation, key: string, row: TableRow) {
  return { kind: 'row', annotationId: annotation.id, key, rowId: row._id } as const;
}

type LinkedCell = NonNullable<TableGridProps['linkedCell']>;

/**
 * A `table` field bound to an annotation of the project: connects `TableEditor` to the store
 * actions, the pending items, the received references and the cite menu. Shared by the Details
 * (`TableField`) and the Table window.
 */
export function BoundTable({
  field,
  subTables,
  chrome = 'field',
  ...ctx
}: BoundTableProps) {
  const { actions } = useEditor();
  const citeItems = useCiteMenuItems();
  const { project, annotation, readOnly } = ctx;
  const iconSet = useIconSetOf(annotation.type?.specId);
  const { rows, followsStyle } = styledTableRows(project, annotation, field);
  const backlinks = getBacklinks(project, annotation.id);
  const issues = useIssuesOf(annotation.id).filter(
    (i) => i.key === field.key && i.rowId !== undefined,
  );
  const resolved = typeOfAnnotation(project, annotation);
  // The targets of each column with `linkedRef`, computed once per render.
  const targetsByColumn = new Map<string, LinkedTargets>();

  const linkedCell: LinkedCell = (row, column) => {
    const linkedKey = column.type === 'string' ? column.linkedRef : undefined;
    if (linkedKey === undefined) return undefined;
    let targets = targetsByColumn.get(column.key);
    if (!targets) {
      targets = linkedCellTargets(project, annotation, field.key, linkedKey);
      targetsByColumn.set(column.key, targets);
    }
    const found = targets;
    return {
      items: found.items,
      onSetLinked: (text, itemId) => {
        const ref = found.find(itemId);
        return ref
          ? actions.setTableCells(annotation.id, field.key, row._id, {
              [column.key]: text,
              [linkedKey]: { ...ref },
            })
          : actions.setTableCell(annotation.id, field.key, row._id, column.key, text);
      },
    };
  };

  return (
    <TableEditor
      field={field}
      rows={rows}
      readOnly={readOnly || followsStyle}
      chrome={chrome}
      styleNote={
        resolved && (
          <FieldStyleNote
            project={project}
            annotation={annotation}
            type={resolved.type}
            fieldKey={field.key}
            fieldLabel={fieldLabel(field)}
            readOnly={readOnly}
          />
        )
      }
      {...(subTables ? { subTables } : {})}
      widthKey={
        resolved ? { specId: resolved.spec.id, typeId: resolved.type.id } : undefined
      }
      cellText={(row, column) =>
        column.type === 'ref' ? refCellText(project, row[column.key]) : undefined
      }
      onAddRow={() => actions.addTableRow(annotation.id, field.key).ok}
      onSetCell={(rowId, column, value) =>
        actions.setTableCell(annotation.id, field.key, rowId, column, value)
      }
      onMoveRow={(rowId, to) => actions.moveTableRow(annotation.id, field.key, rowId, to)}
      onRemoveRow={(rowId) => actions.removeTableRow(annotation.id, field.key, rowId)}
      brokenByRemoving={(row) =>
        refsBrokenBy(project, (p) => removeTableRow(p, annotation.id, field.key, row._id))
      }
      cellIssue={(row, column) => {
        const issue = issues.find((i) => i.rowId === row._id && i.column === column);
        return issue ? issueMessage(project, annotation, issue) : undefined;
      }}
      rowNote={(row) => {
        const received = backlinks.filter(
          (b) => 'rowId' in b.ref && b.ref.key === field.key && b.ref.rowId === row._id,
        );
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
      rowMenuItems={(row) => {
        const target = rowTarget(annotation, field.key, row);
        return citeItems(target, target);
      }}
      linkedCell={linkedCell}
      renderRefCell={({ row, column, label, invalid, title }) => (
        <RefCell
          project={project}
          annotation={annotation}
          tableKey={field.key}
          rowId={row._id}
          column={column}
          value={row[column.key]}
          label={label}
          readOnly={readOnly}
          invalid={invalid}
          title={title}
          onSet={(next) =>
            actions.setTableCell(annotation.id, field.key, row._id, column.key, next)
          }
          onGoToAnnotation={ctx.onGoToAnnotation}
        />
      )}
    />
  );
}
