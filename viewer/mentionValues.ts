// The mentions of the viewer's instances (stage #4537, decision 8 and the owner's P3): each instance's values pass through
// `mentionDrawingValues` with an empty lookup, so a `mentions` field draws a chip with the email and its initials.
// There is no `people` option: the viewer knows no profile, and a field without `mentions` keeps its text.
import { mentionDrawingValues } from '../src/model/componentValues';
import type { FieldValues } from '../src/model/components/componentFormat';
import type { Library } from '../src/model/components/library';
import type { Screen } from '../src/model/components/screen';
import type { SpecAnnotationType } from '../src/model/spec';

const NO_PEOPLE: ReadonlyMap<string, string> = new Map();

/** The values function for a library, or `undefined` when no type has a `mentions` field. */
export function mentionValuesOf(
  library: Library | undefined,
): ((typeId: string, values: FieldValues) => FieldValues) | undefined {
  const types = new Map(
    (library?.types ?? [])
      .filter((type) => type.fields.some((f) => f.mentions === true))
      .map((type) => [type.id, type]),
  );
  if (types.size === 0) return undefined;
  return (typeId, values) => {
    const type = types.get(typeId);
    if (!type) return values;
    // The part of the specialization's type the mentions read: each field's key, type and `mentions`.
    const asSpec = { fields: type.fields } as unknown as SpecAnnotationType;
    return mentionDrawingValues(asSpec, values, NO_PEOPLE);
  };
}

/** The screen with its instances' values passed through `values`; the same object when nothing changes. */
export function screenWithMentions(
  screen: Screen | undefined,
  values: ((typeId: string, values: FieldValues) => FieldValues) | undefined,
): Screen | undefined {
  if (!screen || !values) return screen;
  let changed = false;
  const instances = screen.instances.map((instance) => {
    const next = values(instance.typeId, instance.values);
    if (sameValues(next, instance.values)) return instance;
    changed = true;
    return { ...instance, values: next };
  });
  return changed ? { ...screen, instances } : screen;
}

/** Do the two values hold the same keys with the same values (a list by identity)? */
function sameValues(a: FieldValues, b: FieldValues): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => Object.is(a[k], b[k]))
  );
}
