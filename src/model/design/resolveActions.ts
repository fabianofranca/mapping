import type { SpecAnnotationType } from '../spec';
import type { SpecDesign, SpecDesignAction } from '../specDesign';
import { typeProfile } from '../typeProfile';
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

/** The primary action of a type with the button role, read from its profile (decision 8 of #3588). */
function primaryOf(type: SpecAnnotationType): PrimaryAction | undefined {
  const { role, emphasis } = typeProfile(type);
  if (role?.id !== 'button' || emphasis === undefined) return undefined;
  if ('level' in emphasis)
    return emphasis.level === 'high' ? { type: type.id } : undefined;
  return emphasis.high.length > 0
    ? { type: type.id, where: { [emphasis.field]: [...emphasis.high] } }
    : undefined;
}

function typeActions(spec: DesignSpec): ResolvedActions | undefined {
  const primary: PrimaryAction[] = [];
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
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
