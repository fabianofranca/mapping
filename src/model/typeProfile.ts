import type { AccessibilityRole } from './specAccessibility';
import type { SpecAnnotationType, SpecField } from './spec';
import type { SpecUsageLevel } from './specUsage';
import { emphasisOf, isEmphasisField, nameReading, type NameReading } from './vocabulary';

// The profile of a type (stage #3588, decision 7): what a type is, for the component search and for
// the design values (`resolveDesign`'s primary actions read it too, decision 8). Pure, no browser API.

export type ProfileRole = Exclude<AccessibilityRole, 'none'>;

export interface TypeProfileRole {
  readonly id: ProfileRole;
  readonly source: 'declared' | 'inferred';
}

export interface TypeProfileKind {
  readonly id: string;
  readonly source: 'inferred';
}

/** The emphasis as a level of the whole type. */
export interface TypeProfileLevel {
  readonly level: SpecUsageLevel;
  readonly source: 'declared';
}

/** The emphasis carried by the options of one enum field; a level the key leaves out is an empty list. */
export interface TypeProfileByField {
  readonly field: string;
  readonly high: readonly string[];
  readonly medium: readonly string[];
  readonly low: readonly string[];
  readonly source: 'declared' | 'inferred';
}

export type TypeProfileEmphasis = TypeProfileLevel | TypeProfileByField;

export interface TypeProfile {
  readonly role?: TypeProfileRole;
  readonly kind?: TypeProfileKind;
  readonly emphasis?: TypeProfileEmphasis;
}

/** The reading of the id, else of the name; the name is read only when the id gives no reading at all. */
function readingOf(type: SpecAnnotationType): NameReading | undefined {
  return nameReading(type.id) ?? nameReading(type.name);
}

function roleOf(
  type: SpecAnnotationType,
  reading: NameReading | undefined,
): TypeProfileRole | undefined {
  const declared = type.accessibility?.role;
  if (declared !== undefined) {
    return declared === 'none' ? undefined : { id: declared, source: 'declared' };
  }
  return reading?.kind === 'role' ? { id: reading.id, source: 'inferred' } : undefined;
}

function kindOf(reading: NameReading | undefined): TypeProfileKind | undefined {
  return reading?.kind === 'component'
    ? { id: reading.id, source: 'inferred' }
    : undefined;
}

function declaredEmphasis(type: SpecAnnotationType): TypeProfileEmphasis | undefined {
  const emphasis = type.usage?.emphasis;
  if (emphasis === undefined) return undefined;
  if (typeof emphasis === 'string') return { level: emphasis, source: 'declared' };
  return {
    field: emphasis.field,
    high: [...(emphasis.high ?? [])],
    medium: [...(emphasis.medium ?? [])],
    low: [...(emphasis.low ?? [])],
    source: 'declared',
  };
}

interface EnumField {
  readonly key: string;
  readonly options: readonly string[];
  /** Whether the key reads as an emphasis field (`variant`, `style`, `kind`…). */
  readonly keyed: boolean;
}

/** The top-level enum fields: the ones whose key reads as an emphasis field first, then the others. */
function enumFields(fields: readonly SpecField[]): EnumField[] {
  const keyed: EnumField[] = [];
  const others: EnumField[] = [];
  for (const field of fields) {
    if (field.type !== 'enum') continue;
    const entry = {
      key: field.key,
      options: field.options ?? [],
      keyed: isEmphasisField(field.key),
    };
    (entry.keyed ? keyed : others).push(entry);
  }
  return [...keyed, ...others];
}

/** The options of a field by level, when one reads as high and one as medium or low (decision 16 of #3585). */
function byField(field: EnumField): TypeProfileByField | undefined {
  const { options } = field;
  const levels = options.map((option) => emphasisOf(option));
  // Decision 29 of #5128: a field the key does not name as emphasis counts only when every option reads as a level
  // (icon-name and color-role enums never do).
  if (!field.keyed && levels.some((level) => level === undefined)) return undefined;
  if (!levels.includes('high')) return undefined;
  if (!levels.some((level) => level === 'medium' || level === 'low')) return undefined;
  const at = (wanted: SpecUsageLevel) =>
    options.filter((_, index) => levels[index] === wanted);
  return {
    field: field.key,
    high: at('high'),
    medium: at('medium'),
    low: at('low'),
    source: 'inferred',
  };
}

function inferredEmphasis(type: SpecAnnotationType): TypeProfileByField | undefined {
  for (const field of enumFields(type.fields)) {
    const found = byField(field);
    if (found !== undefined) return found;
  }
  return undefined;
}

function build(type: SpecAnnotationType): TypeProfile {
  const reading = readingOf(type);
  const role = roleOf(type, reading);
  const kind = kindOf(reading);
  const emphasis = declaredEmphasis(type) ?? inferredEmphasis(type);
  return {
    ...(role === undefined ? {} : { role }),
    ...(kind === undefined ? {} : { kind }),
    ...(emphasis === undefined ? {} : { emphasis }),
  };
}

const profiles = new WeakMap<SpecAnnotationType, TypeProfile>();

/**
 * What a type is: its role (declared, else inferred from its id and name), its component kind
 * (inferred) and its emphasis (declared in `usage`, else inferred from its enum fields). Memoized by
 * the type object, so a search or a design read over the same parsed specialization computes each
 * profile once.
 */
export function typeProfile(type: SpecAnnotationType): TypeProfile {
  const known = profiles.get(type);
  if (known !== undefined) return known;
  const profile = build(type);
  profiles.set(type, profile);
  return profile;
}
