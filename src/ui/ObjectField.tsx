import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { t } from '../i18n';
import {
  fieldLabel,
  resolvedPlain,
  tableRows,
  typeOfAnnotation,
  type JsonValue,
  type SpecField,
} from '../model';
import { getIn, pathText } from '../model/objectPath';
import { shownAt } from '../model/specFieldDisplay';
import { styleOf } from '../model/styleResolve';
import { isSectionCollapsed, toggleSection } from '../store/ui';
import { ActionMenu } from './ActionMenu';
import { useCiteMenuItems } from './CiteMenuItems';
import {
  drawnValue,
  hasContent,
  useChangedOnly,
  useDetailsExtension,
} from './DetailsExtension';
import { useEditor } from './EditorContext';
import type { FieldContext } from './FieldEditors';
import { FieldGroup, HiddenFieldsLine } from './FieldGroups';
import { Icon } from './icons';
import { issueMessage } from './typedText';
import type { useIssuesOf } from './useIssues';
import { useDraft, useFieldIssues } from './fieldActions';
import { countText } from './TableField';

type ObjectFieldDef = Extract<SpecField, { type: 'object' }>;
type TableFieldDef = Extract<SpecField, { type: 'table' }>;

// The object section of Details (stage #4557, OB6, decision 25): a collapsible section with the field-group look,
// titled by the field's label, its inner fields edited in place through `renderInner` (the Details' `TypedField` at
// the inner path), a nested object as a nested section, an inner table as a summary, the inner `visibleWhen` hiding
// fields with a "<n> hidden fields · Show" line per section, and a pending mark on the header. The collapse state lasts
// the session, with no undo (as the groups).

interface ObjectFieldProps extends FieldContext {
  readonly field: ObjectFieldDef;
  /** The keys from the top-level field down to this object (its own key last). */
  readonly path: readonly string[];
  /** One inner field, drawn by the caller at its path. */
  readonly renderInner: (field: SpecField, path: readonly string[]) => ComponentChildren;
}

/** A pending item at the object or below it (an inner field, or a row of a table inside it). */
function isInside(issueKey: string, key: string): boolean {
  return issueKey === key || issueKey.startsWith(`${key}.`);
}

/** The collapse key of an object's section: the specialization, the type and the field's path. */
function sectionOf(resolved: ReturnType<typeof typeOfAnnotation>, key: string) {
  return {
    kind: 'fieldGroup',
    id: `${resolved?.spec.id ?? ''}/${resolved?.type.id ?? ''}/object:${key}`,
  } as const;
}

/** Whether a pending item sits at the object or below it (an unknown field is not pending). */
function hasPendingInside(issues: ReturnType<typeof useIssuesOf>, key: string): boolean {
  return issues.some(
    (i) => i.key !== undefined && isInside(i.key, key) && i.code !== 'unknown-field',
  );
}

/** The inner fields to list: the shown ones, plus a hidden one with a pending item, a review mark or text of its own. */
function useVisibleInner(
  field: ObjectFieldDef,
  path: readonly string[],
  project: FieldContext['project'],
  annotation: FieldContext['annotation'],
): { readonly visible: readonly SpecField[]; readonly hidden: number } {
  const ext = useDetailsExtension();
  const issues = useFieldIssues(annotation.id);
  const resolved = typeOfAnnotation(project, annotation);
  // The stored values, the style's where a linked field follows it: the inner conditions read the siblings' meaning.
  const values = resolved ? resolvedPlain(project, annotation, resolved.type) : {};
  const shown = (inner: SpecField) =>
    resolved != null &&
    shownAt(
      resolved.type,
      [...path, inner.key],
      values,
      styleOf(project, annotation) !== undefined,
    );
  const keep = (inner: SpecField) => {
    const innerKey = pathText([...path, inner.key]);
    const at = `values.${innerKey}`;
    return (
      issues.some((i) => i.key === innerKey || i.key?.startsWith(`${innerKey}.`)) ||
      hasContent(ext?.mark(annotation.id, at)) ||
      hasContent(ext?.below(annotation.id, at))
    );
  };
  const visible = field.fields.filter((inner) => shown(inner) || keep(inner));
  return { visible, hidden: field.fields.length - visible.length };
}

/** The ⋯ menu of the section (none in the review: its label column belongs to the change marker). */
function ObjectMenu({
  annotationId,
  fieldKey,
  label,
}: {
  readonly annotationId: string;
  readonly fieldKey: string;
  readonly label: string;
}) {
  const citeItems = useCiteMenuItems();
  const target = { kind: 'field', annotationId, key: fieldKey } as const;
  return (
    <ActionMenu
      label={t('cite.fieldActions', { name: label })}
      items={citeItems(target, target)}
    />
  );
}

/** The inner fields of an object, with the line that shows the hidden ones: the section's body. */
export function ObjectBody({
  field,
  path,
  renderInner,
  project,
  annotation,
}: ObjectFieldProps) {
  // "Show" lists every hidden subfield of the section until the selection changes (local state, per annotation).
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const showAll = showAllFor === annotation.id;
  const { visible, hidden } = useVisibleInner(field, path, project, annotation);
  const only = useChangedOnly();
  // "Only changed" keeps the subfields that differ, and drops the hidden-fields line.
  const listed = (showAll ? field.fields : visible).filter((inner) =>
    only.field(annotation.id, `values.${pathText([...path, inner.key])}`),
  );
  return (
    <>
      {listed.map((inner) => renderInner(inner, [...path, inner.key]))}
      {hidden > 0 && !only.on && (
        <HiddenFieldsLine
          count={hidden}
          shown={showAll}
          onToggle={() =>
            setShowAllFor((id) => (id === annotation.id ? null : annotation.id))
          }
        />
      )}
    </>
  );
}

export function ObjectField(props: ObjectFieldProps) {
  const { field, path, project, annotation } = props;
  const { ui } = useEditor();
  const ext = useDetailsExtension();
  const draft = useDraft();
  const issues = useFieldIssues(annotation.id);
  const resolved = typeOfAnnotation(project, annotation);
  const key = pathText(path);
  const label = fieldLabel(field);
  const section = sectionOf(resolved, key);
  const pending = hasPendingInside(issues, key);
  return (
    <FieldGroup
      name={label}
      description={field.description}
      collapsed={isSectionCollapsed(ui, section)}
      onToggle={() => toggleSection(ui, section)}
      object={{ nested: path.length > 1, fieldKey: key }}
      pending={pending ? t('typed.object.pending') : null}
      menu={
        (ext ?? draft) ? undefined : (
          <ObjectMenu annotationId={annotation.id} fieldKey={key} label={label} />
        )
      }
      mark={ext?.mark(annotation.id, `values.${key}`)}
    >
      {ext?.below(annotation.id, `values.${key}`)}
      {drawnValue(ext, annotation.id, `values.${key}`, <ObjectBody {...props} />)}
    </FieldGroup>
  );
}

interface InnerTableProps extends FieldContext {
  readonly field: TableFieldDef;
  readonly path: readonly string[];
}

/** The name of a row of an inner table: its `rowLabel` value, or "Row n". */
function rowName(
  field: TableFieldDef,
  row: Readonly<Record<string, unknown>>,
  index: number,
) {
  const name = field.rowLabel ? row[field.rowLabel] : null;
  return typeof name === 'string' && name !== ''
    ? name
    : t('typed.row', { n: index + 1 });
}

/**
 * A `table` inside an object (decision 25): its label, the row count and the row names. Opening the Table window at
 * that path is the window's own navigation (OB7), so the summary only reads here.
 */
export function InnerTableSummary({ field, path, project, annotation }: InnerTableProps) {
  const issues = useFieldIssues(annotation.id);
  const key = pathText(path);
  // The meaning of the top value (the style's where the object follows it), as the sibling fields read it.
  const resolved = typeOfAnnotation(project, annotation);
  const values = resolved ? resolvedPlain(project, annotation, resolved.type) : {};
  const rows = tableRows(
    getIn(values[path[0] ?? ''] as JsonValue | undefined, path.slice(1)),
  );
  const reasons = issues
    .filter((i) => i.key === key && i.rowId !== undefined)
    .map((i) => issueMessage(project, annotation, i));
  const label = fieldLabel(field);
  return (
    <div class="props-wide table-field table-summary" data-focus={key} data-field={key}>
      <div class="table-field-head">
        <span class="props-label">{label}</span>
        <span class="table-field-count">{countText(rows.length)}</span>
        {reasons.length > 0 && (
          <span
            class="table-summary-warning"
            role="img"
            aria-label={reasons.join('; ')}
            title={reasons.join('; ')}
          >
            <Icon name="warning" />
          </span>
        )}
      </div>
      {rows.length > 0 && (
        <ul class="table-summary-rows">
          {rows.map((row, index) => (
            <li class="table-summary-item" key={row._id} data-row-id={row._id}>
              {rowName(field, row, index)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
