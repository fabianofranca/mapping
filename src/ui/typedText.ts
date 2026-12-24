// Texts of the typed annotations (titles, values, pending items), always via `t()`.
import { t, type TranslationKey } from '../i18n';
import {
  annotationShortLabel,
  annotationTitle,
  fieldLabel,
  findTableRow,
  mentionDisplay,
  ownerRolesOf,
  ownerTypesOf,
  personNames,
  projectIndex,
  resolvedPlain,
  rowPathText,
  tableRows,
  typeOfAnnotation,
  typedDisplayLines,
  type Annotation,
  type AnnotationIssue,
  type DisplayLine,
  type DisplayTexts,
  type LabelTexts,
  type PeopleLookup,
  type Project,
  type SpecField,
} from '../model';
import { columnAtPath, toPath } from '../model/objectPath';
import { shownPeople } from '../store/peopleLookup';
import { annotationLabel } from './labels';
import { takesMentions } from './people/personOptions';

export function labelTexts(): LabelTexts {
  return { untitled: t('annotation.untitled'), broken: t('ref.broken') };
}

/** State of the reference button for the accessible name. */
export type RefButtonState =
  | { readonly kind: 'empty' }
  | { readonly kind: 'broken' }
  | { readonly kind: 'value'; readonly value: string; readonly layer?: string };

/**
 * Accessible name of the reference button: starts with the text it shows (WCAG 2.5.3) and
 * ends with the field ("User.name: Target", "Choose: Target", "Broken reference: Target").
 */
export function refButtonName(field: string, state: RefButtonState): string {
  if (state.kind === 'empty') return t('ref.fieldEmpty', { field });
  if (state.kind === 'broken') return t('ref.fieldBroken', { field });
  return state.layer
    ? t('ref.fieldValueLayer', { value: state.value, layer: state.layer, field })
    : t('ref.fieldValue', { value: state.value, field });
}

export function displayTexts(): DisplayTexts {
  return {
    ...labelTexts(),
    empty: t('typed.empty'),
    rows: (count) => (count === 1 ? t('typed.rowsOne') : t('typed.rowsMany', { count })),
    yesNo: (value) => t(value ? 'review.value.yes' : 'review.value.no'),
  };
}

/** `true` when the annotation's type has a field that takes mentions: its titles may carry `@[email]`. */
function hasMentionsField(p: Project, a: Annotation): boolean {
  return typeOfAnnotation(p, a)?.type.fields.some(takesMentions) ?? false;
}

/**
 * The model's title of the annotation (stored text) as the app shows it: a type with a `mentions` field draws each
 * mention as `@Name`, the email when the person is not in the project (decision 18 of stage #4149). `people` defaults
 * to the open project's lookup.
 */
export function annotationTitleShown(
  p: Project,
  a: Annotation,
  people: PeopleLookup = shownPeople.value,
): string | null {
  const title = annotationTitle(p, a);
  return title !== null && hasMentionsField(p, a) ? mentionDisplay(title, people) : title;
}

/**
 * Displayed name of the annotation: for a typed one, "Button · Buy" (or just "Button"); for a
 * free one, the name or the first pair. A mention shows as `@Name`.
 */
export function annotationDisplayName(
  p: Project,
  a: Annotation,
  people: PeopleLookup = shownPeople.value,
): string {
  return a.type ? (annotationTitleShown(p, a, people) ?? '') : annotationLabel(a);
}

/** Short label of whoever makes a reference, e.g. "Input input_name". */
export function annotationSourceLabel(
  p: Project,
  a: Annotation,
  people: PeopleLookup = shownPeople.value,
): string {
  const label = annotationShortLabel(p, a, labelTexts());
  return hasMentionsField(p, a) ? mentionDisplay(label, people) : label;
}

/** The text of a `person` or `mentions` value line as the app shows it: the names, or the text with `@Name`. */
function peopleLine(
  field: SpecField,
  value: unknown,
  people: PeopleLookup,
): string | null {
  if (field.type === 'person') return personNames(value, people) || null;
  return takesMentions(field) && typeof value === 'string'
    ? mentionDisplay(value, people)
    : null;
}

/** The lines of the annotation's values (`typedDisplayLines`), a `person` field by its names and a mention as `@Name`. */
export function displayLines(
  p: Project,
  a: Annotation,
  tables: 'summary' | 'full',
  people: PeopleLookup = shownPeople.value,
): DisplayLine[] {
  const lines = typedDisplayLines(p, a, { tables, texts: displayTexts() });
  const type = typeOfAnnotation(p, a)?.type;
  if (
    type === undefined ||
    !type.fields.some((f) => f.type === 'person' || takesMentions(f))
  )
    return lines;
  const values = resolvedPlain(p, a, type);
  return lines.map((line) => {
    if (line.kind !== 'value') return line;
    const field = type.fields.find((f) => f.key === line.key);
    const text = field === undefined ? null : peopleLine(field, values[line.key], people);
    return text === null || line.text === '' ? line : { ...line, text };
  });
}

/** Names of the types that can be owners, e.g. "Button or Image". */
export function ownerTypeNames(p: Project, a: Pick<Annotation, 'type'>): string {
  if (!a.type) return '';
  return ownerTypesOf(p, a.type)
    .map((type) => type.name)
    .join(t('typed.ownersJoin'));
}

/** The values of the texts of `slot-not-accepted`, `slot-full`, `slot-hidden` and `slot-missing`: the slot, the owner's type, the child's type and the max. */
function slotParams(p: Project, a: Annotation, issue: AnnotationIssue) {
  return {
    slot: issue.slot?.name ?? '',
    owner: issue.owner ?? '',
    type: typeOfAnnotation(p, a)?.type.name ?? '',
    max: issue.max ?? 0,
  };
}

/** The values of the text of `outside-container-class`: the set, the class and the classes meant for. */
function containerClassParams(issue: AnnotationIssue) {
  return {
    set: issue.set?.name ?? '',
    class: issue.class?.name ?? '',
    allowed: (issue.allowed ?? []).map((c) => c.name).join(t('typed.ownersJoin')),
  };
}

/** Position (1-based) of the table row of the issue, 0 when the row is gone. */
function issueRow(a: Annotation, issue: AnnotationIssue): number {
  if (issue.key === undefined || issue.rowId === undefined) return 0;
  return tableRows(a.values?.[issue.key]).findIndex((r) => r._id === issue.rowId) + 1;
}

/** The text of `accessible-label-missing` of a part (the part's name and, in a table, the row); it names itself. */
function partLabelText(a: Annotation, issue: AnnotationIssue): string | null {
  if (issue.part === undefined) return null;
  const row = issueRow(a, issue);
  // A row that is gone (a stale audit) names no position.
  return row === 0
    ? t('issue.accessible-label-missing-part', { part: issue.part.name })
    : t('issue.accessible-label-missing-part-row', { part: issue.part.name, row });
}

/** Only the reason for the pending item (below the field itself, whose name is already beside it). */
export function issueReason(p: Project, a: Annotation, issue: AnnotationIssue): string {
  if (issue.code === 'accessible-label-missing') {
    const own = partLabelText(a, issue);
    if (own !== null) return own;
  }
  const owner =
    a.parentAnnotationId === null
      ? null
      : projectIndex(p).annotations.get(a.parentAnnotationId);
  const offered = owner ? ownerRolesOf(p, owner) : null;
  return t(`issue.${issue.code}` satisfies TranslationKey, {
    owners: ownerTypeNames(p, a),
    label: offered?.label ?? t('typed.roleLabel'),
    roles: (offered?.roles ?? []).map((r) => r.name).join(t('typed.ownersJoin')),
    ...slotParams(p, a, issue),
    ...containerClassParams(issue),
  });
}

/** Reason for the pending item, with the field (and the table row/column) involved. */
export function issueMessage(p: Project, a: Annotation, issue: AnnotationIssue): string {
  const reason = issueReason(p, a, issue);
  if (!issue.key) return reason;
  const type = typeOfAnnotation(p, a)?.type;
  // A subfield of an object has a dotted key (`variant.url`): it is named by its own label.
  const field = type ? columnAtPath(type.fields, toPath(issue.key)) : null;
  if (issue.code === 'accessible-label-missing') {
    // A part names itself (and its row); the type's label names the field.
    return (
      partLabelText(a, issue) ??
      t('issue.accessible-label-missing-field', {
        field: field ? fieldLabel(field) : issue.key,
      })
    );
  }
  let where = field ? fieldLabel(field) : issue.key;
  if (issue.rowId !== undefined) {
    // The row at any level of the field's tree: a nested row's cell is named by the rows above it.
    const found = findTableRow(
      a.values?.[issue.key],
      field?.type === 'table' ? field : null,
      issue.rowId,
    );
    const column = found?.table?.columns.find((c) => c.key === issue.column);
    where = t('issue.cell', {
      field: found?.parent
        ? `${where}${t('marking.pathSeparator')}${rowPathText(found.parent)}`
        : where,
      row: (found?.index ?? -1) + 1,
      column: column ? fieldLabel(column) : (issue.column ?? ''),
    });
  }
  return t('issue.line', { where, reason });
}

/**
 * One-line summary of the annotation (collapsed header): "Review — status: pending".
 * For a free one with no name, the first pair is already the name.
 */
export function annotationSummary(
  p: Project,
  a: Annotation,
  people: PeopleLookup = shownPeople.value,
): string {
  const name = annotationDisplayName(p, a, people);
  const values = a.type
    ? displayLines(p, a, 'summary', people).map((line) =>
        line.kind === 'value' ? `${line.label}: ${line.text}` : line.label,
      )
    : (a.name === null ? a.entries.slice(1) : a.entries).map(
        (e) => `${e.key}: ${e.value}`,
      );
  if (values.length === 0) return name;
  return t('details.summary', {
    name,
    values: values.slice(0, 3).join(t('details.summarySeparator')),
  });
}

/**
 * Link target of a pending item (`data-focus` of the field in the Details): the owner, the role, the table
 * cell or the field; `null` when the pending item does not point to a field.
 */
export function issueFocusKey(issue: AnnotationIssue): string | null {
  if (issue.code === 'missing-owner' || issue.code === 'owner-not-allowed')
    return 'owner';
  if (issue.code === 'missing-role' || issue.code === 'unknown-role') return 'role';
  if (issue.code === 'unknown-field' || !issue.key) return null;
  if (issue.rowId !== undefined)
    return `${issue.key}:${issue.rowId}:${issue.column ?? ''}`;
  return issue.key;
}
