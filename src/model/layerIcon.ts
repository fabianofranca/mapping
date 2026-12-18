import { parseIconsText, type IconSet } from './components/icons';
import type { ComponentCatalog, SpecComponents } from './componentCatalog';
import { getSpecialization } from './specLookup';
import type { Layer, LayerIconRef, Project } from './types';

// The layer icon resolver (stage #5127, LM1, decision 20). Pure: no DOM, no disk reads. A layer with a resolvable icon
// has a marker. A free layer's icon is stored in the project (`Layer.icon`); a specialization layer's is read from the
// applied specialization (`SpecLayer.icon`, a name of its own set), so the project copy stores none.

/** A place the layer icon picker offers: an applied specialization's set or a project pack's, with the set read. */
export type LayerIconSource =
  | { readonly spec: string; readonly name: string; readonly set: IconSet }
  | { readonly pack: string; readonly name: string; readonly set: IconSet };

const parsedSets = new WeakMap<SpecComponents, IconSet | null>();

/** The icon set the catalog read for the specialization; `null` when it declares none or the file is invalid. */
function specIconSet(catalog: ComponentCatalog, specId: string): IconSet | null {
  const entry = catalog.get(specId);
  if (entry === undefined || entry.iconsText === undefined) return null;
  const cached = parsedSets.get(entry);
  if (cached !== undefined) return cached;
  const parsed = parseIconsText(entry.iconsText);
  const set = parsed.ok ? parsed.set : null;
  parsedSets.set(entry, set);
  return set;
}

/** The icon set of the project pack; `null` when the file is missing or invalid. */
function packIconSet(p: Project, packId: string): IconSet | null {
  return p.iconPacks?.find((k) => k.id === packId)?.icons ?? null;
}

const has = (set: IconSet | null, name: string): boolean =>
  set !== null && Object.hasOwn(set.icons, name);

/** Whether the stored reference points at an icon that exists now (an applied set or a pack, with that name). */
function resolves(p: Project, catalog: ComponentCatalog, icon: LayerIconRef): boolean {
  if ('spec' in icon) {
    return getSpecialization(p, icon.spec) !== null
      ? has(specIconSet(catalog, icon.spec), icon.name)
      : false;
  }
  return has(packIconSet(p, icon.pack), icon.name);
}

/**
 * The effective icon of the layer, or `null` (no marker): a free layer's stored `icon` when its source is still there
 * and has the name, a specialization layer's `icon` from its applied specialization (as `{ spec, name }`). A removed
 * source or a missing name gives `null` while the stored reference stays (it comes back if the source returns).
 */
export function layerIconRef(
  p: Project,
  catalog: ComponentCatalog,
  layer: Layer,
): LayerIconRef | null {
  if (layer.spec === null) {
    return layer.icon !== undefined && resolves(p, catalog, layer.icon)
      ? layer.icon
      : null;
  }
  const spec = getSpecialization(p, layer.spec.specId)?.spec ?? null;
  const name = spec?.layers.find((l) => l.id === layer.spec?.layerId)?.icon;
  if (name === undefined) return null;
  return has(specIconSet(catalog, layer.spec.specId), name)
    ? { spec: layer.spec.specId, name }
    : null;
}

/**
 * The sources the layer icon picker offers: each applied specialization with a usable icon set, in the project's
 * order, then each usable pack, in order. (`name` of a source is the specialization's or the pack's own name.)
 */
export function layerIconSources(
  p: Project,
  catalog: ComponentCatalog,
): readonly LayerIconSource[] {
  const out: LayerIconSource[] = [];
  for (const s of p.specializations) {
    const set = specIconSet(catalog, s.id);
    if (set !== null && s.spec !== null) {
      out.push({ spec: s.id, name: s.spec.name, set });
    }
  }
  for (const k of p.iconPacks ?? []) {
    if (k.icons !== null) out.push({ pack: k.id, name: k.name, set: k.icons });
  }
  return out;
}
