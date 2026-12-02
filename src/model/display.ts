import type { Layer, Project } from './types';

// Which layers annotate each marking and how markings appear. Pure functions: the canvas only
// applies the result.

/** A layer with an annotation of its own on the marking. */
export interface LayerDot {
  readonly layer: Layer;
}

/**
 * Layers with an annotation of their own on each marking, in `layers` order. Markings with
 * none do not appear on the map. Arrows (v13) come in like markings, by their id.
 */
export function layerDotsByMarking(
  p: Project,
  layers: readonly Layer[],
): Map<string, LayerDot[]> {
  const order = new Map(layers.map((l, i) => [l.id, i]));
  const own = new Map<string, Set<number>>();
  for (const a of p.annotations) {
    const index = order.get(a.layerId);
    if (index === undefined) continue;
    const set = own.get(a.markingId) ?? new Set<number>();
    set.add(index);
    own.set(a.markingId, set);
  }

  const result = new Map<string, LayerDot[]>();
  for (const owner of [...p.markings, ...p.arrows]) {
    const ownSet = own.get(owner.id);
    if (!ownSet) continue;
    const indexes = [...ownSet].sort((a, b) => a - b);
    result.set(
      owner.id,
      indexes.map((i) => ({ layer: layers[i] as Layer })),
    );
  }
  return result;
}

/**
 * `full`: drawn normally. `hidden`: does not appear nor receive touch; it only comes from View
 * mode.
 */
export type MarkingVisibility = 'full' | 'hidden';

/**
 * Visibility of each marking outside View mode: every marking is `full`, with or without
 * annotations (stage #3180: the "Markings without annotation" option left).
 */
export function markingVisibility(p: Project): Map<string, MarkingVisibility> {
  const result = new Map<string, MarkingVisibility>();
  for (const m of p.markings) result.set(m.id, 'full');
  return result;
}
