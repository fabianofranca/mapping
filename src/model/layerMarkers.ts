import type { ComponentCatalog } from './componentCatalog';
import { layerIconRef } from './layerIcon';
import { projectIndex } from './projectIndex';
import type { LayerIconRef, Project } from './types';

// The layer marker data (stage #5127, LM5, decision 30). Pure: for each marking, the layers with a resolved icon that
// have annotations on it, in the project's layer order. Only markings count: an annotation on an arrow gives nothing
// (decision 21). Memoized by the project version (and the catalog the icons were resolved with), so pan and zoom never
// recompute it.

/** One layer's marker on one marking: the layer, its icon, how many items it has there and their ids. */
export interface LayerMarkerEntry {
  readonly layerId: string;
  readonly icon: LayerIconRef;
  readonly count: number;
  readonly annotationIds: readonly string[];
}

export type LayerMarkerMap = ReadonlyMap<string, readonly LayerMarkerEntry[]>;

const cache = new WeakMap<Project, { catalog: ComponentCatalog; map: LayerMarkerMap }>();

/** The markers by marking id; a marking with none is absent. Linear in the annotations. */
export function layerMarkers(p: Project, catalog: ComponentCatalog): LayerMarkerMap {
  const hit = cache.get(p);
  if (hit !== undefined && hit.catalog === catalog) return hit.map;
  const icons = new Map<string, LayerIconRef>();
  for (const layer of p.layers) {
    const icon = layerIconRef(p, catalog, layer);
    if (icon !== null) icons.set(layer.id, icon);
  }
  const map = icons.size === 0 ? new Map() : build(p, icons);
  cache.set(p, { catalog, map });
  return map;
}

function build(p: Project, icons: ReadonlyMap<string, LayerIconRef>): LayerMarkerMap {
  const { markings } = projectIndex(p);
  const byMarking = new Map<string, Map<string, string[]>>();
  for (const a of p.annotations) {
    if (!icons.has(a.layerId) || !markings.has(a.markingId)) continue;
    let layers = byMarking.get(a.markingId);
    if (layers === undefined) byMarking.set(a.markingId, (layers = new Map()));
    const ids = layers.get(a.layerId);
    if (ids === undefined) layers.set(a.layerId, [a.id]);
    else ids.push(a.id);
  }
  const order = new Map(p.layers.map((l, i) => [l.id, i]));
  const out = new Map<string, readonly LayerMarkerEntry[]>();
  for (const [markingId, layers] of byMarking) {
    const entries: LayerMarkerEntry[] = [];
    for (const [layerId, annotationIds] of layers) {
      const icon = icons.get(layerId);
      if (icon !== undefined) {
        entries.push({ layerId, icon, count: annotationIds.length, annotationIds });
      }
    }
    entries.sort((a, b) => (order.get(a.layerId) ?? 0) - (order.get(b.layerId) ?? 0));
    out.set(markingId, entries);
  }
  return out;
}
