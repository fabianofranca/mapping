import { findEntry, type Catalog, type CatalogEntry } from './catalog';
import { typeProfile, type TypeProfile } from './typeProfile';

// What the "When to use" block of the component page shows (stage #3658, B1, decision 22): the type's
// `usage` (when, when not, other names, related types) and its profile (role, kind, emphasis, each with
// where it came from). Pure, no browser API.

/** A related type: its id and, when the library has the entry, its name (`null` otherwise). */
export interface CatalogUsageRelated {
  readonly id: string;
  readonly name: string | null;
}

export interface CatalogUsage {
  readonly when?: string;
  readonly whenNot?: string;
  readonly aliases: readonly string[];
  readonly related: readonly CatalogUsageRelated[];
  readonly profile: TypeProfile;
}

function hasProfile(profile: TypeProfile): boolean {
  return [profile.role, profile.kind, profile.emphasis].some(
    (part) => part !== undefined,
  );
}

function present<K extends string>(key: K, value: string | undefined) {
  return value === undefined ? {} : ({ [key]: value } as { [P in K]: string });
}

/** `null` when the type has neither `usage` nor a profile. */
export function catalogUsage(catalog: Catalog, entry: CatalogEntry): CatalogUsage | null {
  const usage = entry.type.usage;
  const profile = typeProfile(entry.type);
  if (usage === undefined && !hasProfile(profile)) return null;
  return {
    ...present('when', usage?.when),
    ...present('whenNot', usage?.whenNot),
    aliases: usage?.aliases ?? [],
    related: (usage?.related ?? []).map((id) => ({
      id,
      name: findEntry(catalog, id)?.type.name ?? null,
    })),
    profile,
  };
}
