import type { SpecField } from '../../spec';
import { projectIndex, typeKey } from '../../projectIndex';
import { defaultFieldValue } from '../../typed';
import type { Annotation } from '../../types';
import type { PrimaryAction } from '../resolveTypes';
import type { CheckInput } from './checks';
import { resolvedDesignOf } from './inputs';
import type { DesignFinding, DesignSkip } from './types';

// The primary-action check of the design audit (stage #3587, decision 13): `primary-action-count`. The primary
// actions are the annotations of the audited markings that match one entry of the library's `actions.primary`
// (the type, and every key of `where` among its listed options, a field with no value reading its default). More
// than `max` of them on a screen is one finding that lists them all. When the library neither declares the actions
// nor lets them be inferred the check is skipped with `unknown-input`, never guessed. Pure, no browser API.

const RULE = 'hierarchy.one-primary-action';
const INPUT = 'actions.primary';

/** Is the list of primary actions known (declared or inferred)? */
function actionsKnown(input: CheckInput): boolean {
  const { actions } = resolvedDesignOf(input);
  return actions.source !== 'unknown' && actions.primary.length > 0;
}

/** The skip of `primary-action-count` when the library's primary actions are `unknown`; `undefined` otherwise. */
export function primaryActionsSkip(input: CheckInput): DesignSkip | undefined {
  if (actionsKnown(input)) return undefined;
  return {
    check: 'primary-action-count',
    rule: RULE,
    reason: 'unknown-input',
    inputs: [INPUT],
    message:
      'The primary actions of the library are unknown: it declares no `design.actions.primary` and none can be inferred from its types. ' +
      'Declare `design.actions.primary` in the specialization; `get_design_guidance` with `draft: true` writes it.',
  };
}

/** The value of a field on an annotation, as text; the field's default when the annotation has none. */
function fieldValue(
  annotation: Annotation,
  fields: readonly SpecField[],
  key: string,
): string | undefined {
  const own = annotation.values?.[key];
  const field = fields.find((f) => f.key === key);
  const value = own ?? (field === undefined ? undefined : defaultFieldValue(field));
  return typeof value === 'string' ? value : undefined;
}

/** Does the annotation of the library match one entry of the primary actions? */
function matches(
  annotation: Annotation,
  fields: readonly SpecField[],
  entry: PrimaryAction,
): boolean {
  if (annotation.type?.typeId !== entry.type) return false;
  return Object.entries(entry.where ?? {}).every(([key, options]) => {
    const value = fieldValue(annotation, fields, key);
    return value !== undefined && options.includes(value);
  });
}

/** The text that names a matching annotation in the message: its type and the fields that made it primary. */
function describe(annotation: Annotation, entry: PrimaryAction): string {
  const where = Object.entries(entry.where ?? {}).map(
    ([key]) => `${key} ${String(annotation.values?.[key] ?? 'default')}`,
  );
  const type = annotation.type?.typeId ?? '';
  return where.length === 0 ? type : `${type} (${where.join(', ')})`;
}

/** The matching entry of the primary actions for an annotation of the library, if any. */
function entryOf(
  input: CheckInput,
  annotation: Annotation,
  primary: readonly PrimaryAction[],
): PrimaryAction | undefined {
  if (annotation.type === null || annotation.type.specId !== input.library?.id)
    return undefined;
  const { types } = projectIndex(input.project);
  const fields =
    types.get(typeKey(annotation.type.specId, annotation.type.typeId))?.type.fields ?? [];
  return primary.find((e) => matches(annotation, fields, e));
}

/** The primary actions of the audited markings: the markings that hold one and one text per matching annotation. */
function primariesOf(
  input: CheckInput,
  primary: readonly PrimaryAction[],
): { readonly markings: readonly string[]; readonly described: readonly string[] } {
  const { annotationsByMarking } = projectIndex(input.project);
  const markings = new Set<string>();
  const described: string[] = [];
  for (const marking of input.subjects) {
    for (const annotation of annotationsByMarking.get(marking.id) ?? []) {
      const entry = entryOf(input, annotation, primary);
      if (entry === undefined) continue;
      markings.add(marking.id);
      described.push(describe(annotation, entry));
    }
  }
  return { markings: [...markings], described };
}

/** `primary-action-count`: more primary actions on the screen than the rule allows. */
export function primaryActionCount(input: CheckInput): readonly DesignFinding[] {
  const active = input.rules[RULE];
  if (active === undefined || input.library === null || !actionsKnown(input)) return [];
  const { actions } = resolvedDesignOf(input);
  const { markings, described } = primariesOf(input, actions.primary);
  const max = active.params.max ?? 1;
  if (described.length <= max) return [];
  return [
    {
      check: 'primary-action-count',
      rule: RULE,
      severity: active.rule.severity,
      markings,
      measured: { count: described.length },
      expected: { max },
      basis: actions.source,
      ...(active.changed === undefined ? {} : { changed: active.changed }),
      message: `The screen has ${described.length} primary actions, more than the ${max} the rule allows: ${described.join('; ')}.`,
      hint: 'Keep one primary action and give the others a lower emphasis (a secondary or ghost style).',
    },
  ];
}
