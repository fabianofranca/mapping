import { addAnnotation } from './annotations';
import { addLayer } from './layers';
import { pruneHiddenLayers } from './perspectiveReconcile';
import type { Layer, Project } from './types';

/** Ids of the layers that hold at least one annotation. */
function layersInUse(p: Project): Set<string> {
  const used = new Set<string>();
  for (const a of p.annotations) used.add(a.layerId);
  return used;
}

/**
 * Whether an empty layer of `after` goes away: it is free and, in `before`, it had an annotation, did not
 * exist or was a specialization layer. A free layer that was already empty before the operation stays.
 */
function isEmptied(
  layer: Layer,
  beforeLayers: ReadonlyMap<string, Layer>,
  beforeUsed: ReadonlySet<string>,
): boolean {
  if (layer.spec !== null) return false;
  const old = beforeLayers.get(layer.id);
  return old === undefined || old.spec !== null || beforeUsed.has(layer.id);
}

/**
 * Removes from `after` each free layer left with no annotation by the operation that took `before` to
 * `after` (its last annotation or the marking carrying it removed, a layer created without annotation, a
 * specialization converted to free layers or a library update whose layer disappeared). A specialization
 * layer is never removed and a free layer that was already empty in `before` stays. Nothing else changes
 * (the annotations already left); the perspectives' `hiddenLayers` lose the removed ids. With nothing to
 * remove it returns `after` itself.
 */
export function dropEmptiedLayers(before: Project, after: Project): Project {
  if (after === before || after.layers.length === 0) return after;
  const used = layersInUse(after);
  const empty = after.layers.filter((l) => !used.has(l.id));
  if (empty.length === 0) return after;
  const beforeLayers = new Map(before.layers.map((l) => [l.id, l]));
  const beforeUsed = layersInUse(before);
  const doomed = new Set(
    empty.filter((l) => isEmptied(l, beforeLayers, beforeUsed)).map((l) => l.id),
  );
  if (doomed.size === 0) return after;
  return pruneHiddenLayers({
    ...after,
    layers: after.layers.filter((l) => !doomed.has(l.id)),
  });
}

/** Arguments of `addLayerWithAnnotation`. */
export interface NewLayerWithAnnotationArgs {
  readonly layerId: string;
  readonly name: string;
  readonly color: string;
  readonly annotationId: string;
  /** The marking or the arrow that receives the annotation. */
  readonly ownerId: string;
}

/**
 * Adds a free layer at the end and a free annotation in it (no name, no pairs) on the owner, a marking or
 * an arrow. The name (trimmed) must not be empty (`invalid-name`) and the color is `#RRGGBB`
 * (`invalid-color`).
 */
export function addLayerWithAnnotation(
  p: Project,
  args: NewLayerWithAnnotationArgs,
): Project {
  const withLayer = addLayer(p, { id: args.layerId, name: args.name, color: args.color });
  return addAnnotation(withLayer, {
    id: args.annotationId,
    markingId: args.ownerId,
    layerId: args.layerId,
  });
}
