// The check of the merge review's edited value (stage #5731, decision 57): an incompatible value never enters a
// decision. A missing required value passes: it is a pending item, as in Details.
import { getAnnotationIssues, type AnnotationIssueCode } from './issues';
import { ENTRIES_FIELD_PREFIX, VALUES_FIELD_PREFIX, type Change } from './proposal';
import { projectIndex } from './projectIndex';
import { isRecord } from './isRecord';
import type { JsonValue, Project, TypedValues } from './types';

const INCOMPATIBLE = [
  'invalid-value',
  'unknown-option',
  'unknown-tag',
  'broken-ref',
  'ref-not-accepted',
  'column-type',
] as const satisfies readonly AnnotationIssueCode[];

export type MergeEditProblem = (typeof INCOMPATIBLE)[number] | 'empty-name';

const isIncompatible = (
  code: AnnotationIssueCode,
): code is (typeof INCOMPATIBLE)[number] =>
  (INCOMPATIBLE as readonly string[]).includes(code);

const isPair = (value: JsonValue): boolean =>
  isRecord(value) && typeof value.key === 'string' && typeof value.value === 'string';

/** The problem of the value of the typed field `key`, written on the annotation in memory. */
function fieldProblem(
  p: Project,
  annotationId: string,
  key: string,
  value: JsonValue,
): MergeEditProblem | null {
  const annotation = projectIndex(p).annotations.get(annotationId);
  if (!annotation?.values) return 'invalid-value';
  const written = {
    ...annotation,
    values: { ...annotation.values, [key]: value } as TypedValues,
  };
  const annotations = p.annotations.map((a) => (a === annotation ? written : a));
  // An issue inside an object is keyed by its path (`box.width`).
  const codes = getAnnotationIssues({ ...p, annotations }, annotationId)
    .filter((i) => i.key === key || i.key?.startsWith(`${key}.`))
    .map((i) => i.code);
  return codes.find(isIncompatible) ?? null;
}

/** Why `value` cannot be the edited value of an editable change (`isMergeEditable`); `null` when it can. */
export function mergeEditProblem(
  p: Project,
  change: Change,
  value: JsonValue,
): MergeEditProblem | null {
  const field = change.field ?? '';
  if (field === 'name') {
    if (typeof value !== 'string') return 'invalid-value';
    return value.trim() === '' ? 'empty-name' : null;
  }
  if (field.startsWith(ENTRIES_FIELD_PREFIX)) {
    return isPair(value) ? null : 'invalid-value';
  }
  const key = field.slice(VALUES_FIELD_PREFIX.length);
  return fieldProblem(p, change.entityId, key, value);
}
