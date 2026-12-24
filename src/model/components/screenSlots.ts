// What `$slot.<name>` reads in a screen (the embeddable viewer's): the values each instance receives from the slots of
// its ancestors, as `slotOffersFor` gives them to a project's markings. Pure.

import { sizeKey } from './expressions';
import type { ComponentFile, FieldValues } from './componentFormat';
import {
  extendProvided,
  NO_PROVIDED,
  scopedOffersOf,
  scopedSlots,
  slotFieldValues,
  slotOffersOf,
  slotReads,
  type ProvidedValues,
} from './provided';
import type { Instance } from './screen';
import { applyTokens } from './tokens';

export interface ScreenSlotSources {
  readonly componentOf: (typeId: string) => ComponentFile | undefined;
  /** The slot (by `slotKey`) of `child` in `parent`, as the screen's drawing assigns it. */
  readonly slotOfChild: (child: Instance, parent: Instance) => string | undefined;
}

const NO_VALUES: FieldValues = Object.freeze({});

function scopedOffer(
  component: ComponentFile,
  values: FieldValues,
  child: Instance,
  parent: Instance,
  sources: ScreenSlotSources,
): ProvidedValues | undefined {
  // Like the editor's drawing, a `screen` component assigns no slot.
  if (component.screen || scopedSlots(component).length === 0) return undefined;
  const key = sources.slotOfChild(child, parent);
  return key === undefined ? undefined : scopedOffersOf(component, values, key);
}

/** What `child` gets from `parent`, which itself received `inherited`. */
function offeredTo(
  child: Instance,
  parent: Instance,
  inherited: ProvidedValues,
  sources: ScreenSlotSources,
): ProvidedValues {
  const file = sources.componentOf(parent.typeId);
  if (file === undefined) return inherited;
  const tokens = file.resolvedTokens;
  const component = tokens === undefined ? file : applyTokens(file, tokens);
  const values: FieldValues = {
    ...(parent.values as FieldValues),
    ...slotFieldValues(component, inherited),
    [sizeKey('width')]: parent.box.width,
    [sizeKey('height')]: parent.box.height,
  };
  return extendProvided(
    extendProvided(inherited, slotOffersOf(component, values)),
    scopedOffer(component, values, child, parent, sources),
  );
}

/** The reserved `$slot.*` values of each instance that reads any (by instance id); the others have no entry. */
export function screenSlotValues(
  instances: readonly Instance[],
  sources: ScreenSlotSources,
): ReadonlyMap<string, FieldValues> {
  const out = new Map<string, FieldValues>();
  const reads = (i: Instance): ComponentFile | undefined => {
    const component = sources.componentOf(i.typeId);
    return component && slotReads(component).length > 0 ? component : undefined;
  };
  if (!instances.some((i) => reads(i) !== undefined)) return out;
  const byId = new Map(instances.map((i) => [i.id, i]));
  const scopes = new Map<string, ProvidedValues>();
  const scopeOf = (instance: Instance): ProvidedValues => {
    const hit = scopes.get(instance.id);
    if (hit !== undefined) return hit;
    scopes.set(instance.id, NO_PROVIDED); // ends a cycle of parents
    const parent = byId.get(instance.parentId ?? '');
    const scope =
      parent === undefined
        ? NO_PROVIDED
        : offeredTo(instance, parent, scopeOf(parent), sources);
    scopes.set(instance.id, scope);
    return scope;
  };
  for (const instance of instances) {
    const component = reads(instance);
    if (component === undefined) continue;
    const values = slotFieldValues(component, scopeOf(instance));
    out.set(instance.id, Object.keys(values).length === 0 ? NO_VALUES : values);
  }
  return out;
}
