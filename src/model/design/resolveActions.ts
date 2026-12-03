import type { SpecAnnotationType, SpecField } from '../spec';
import type { SpecDesign, SpecDesignAction } from '../specDesign';
import { emphasisOf, isEmphasisField, roleOfName } from '../vocabulary';
import type { DesignSpec, PrimaryAction, ResolvedActions } from './resolveTypes';

// `actions.primary` (stage #3585, decision 16): which types are the primary action, and the field values
// that make them one. The first step that gives a result wins; the inference never guesses.

/** `where` as lists: a text means that option, a list means any of its options. */
function normalized(action: SpecDesignAction): PrimaryAction {
  const entries = Object.entries(action.where ?? {}).map(
    ([key, value]) => [key, Array.isArray(value) ? [...value] : [value]] as const,
  );
  return entries.length === 0
    ? { type: action.type }
    : { type: action.type, where: Object.fromEntries(entries) };
}

function declaredActions(design: SpecDesign | undefined): ResolvedActions | undefined {
  const declared = design?.actions?.primary;
  if (declared === undefined || declared.length === 0) return undefined;
  return { source: 'declared', primary: declared.map(normalized) };
}

/** The role of a type: the declared one, else what its id reads as, else what its name reads as. */
function roleOfType(type: SpecAnnotationType): string | undefined {
  return type.accessibility?.role ?? roleOfName(type.id) ?? roleOfName(type.name);
}

interface EnumField {
  readonly key: string;
  readonly options: readonly string[];
}

/** The top-level enum fields: the ones whose key reads as an emphasis field first, then the others. */
function enumFields(fields: readonly SpecField[]): EnumField[] {
  const keyed: EnumField[] = [];
  const others: EnumField[] = [];
  for (const field of fields) {
    if (field.type !== 'enum') continue;
    const entry = { key: field.key, options: field.options ?? [] };
    (isEmphasisField(field.key) ? keyed : others).push(entry);
  }
  return [...keyed, ...others];
}

/** Has an option that reads as high emphasis and one that reads as medium or low. */
function highOptions(field: EnumField): readonly string[] {
  const levels = field.options.map((option) => emphasisOf(option));
  if (!levels.some((level) => level === 'medium' || level === 'low')) return [];
  return field.options.filter((_, index) => levels[index] === 'high');
}

function primaryOf(type: SpecAnnotationType): PrimaryAction | undefined {
  for (const field of enumFields(type.fields)) {
    const high = highOptions(field);
    if (high.length > 0) return { type: type.id, where: { [field.key]: high } };
  }
  return undefined;
}

function typeActions(spec: DesignSpec): ResolvedActions | undefined {
  const primary: PrimaryAction[] = [];
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      if (roleOfType(type) !== 'button') continue;
      const action = primaryOf(type);
      if (action !== undefined) primary.push(action);
    }
  }
  return primary.length > 0 ? { source: 'types', primary } : undefined;
}

export function resolveActions(spec: DesignSpec): ResolvedActions {
  return (
    declaredActions(spec.design) ??
    typeActions(spec) ?? { source: 'unknown', primary: [] }
  );
}
