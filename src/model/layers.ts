import { fail } from './errors';
import { HEX_COLOR_RE } from './hexColor';
import { annotationWithLinked } from './links';
import { findById, updateById } from './project';
import { countBrokenRefs } from './refs';
import { applyNatureChanges } from './structure';
import { layerIconSchema } from './schema';
import type { Layer, LayerIconRef, Project } from './types';

/** Color of the first layer of a new project. */
export const DEFAULT_LAYER_COLOR = '#D32F2F';

/**
 * Palette of color suggestions for layers (the color can also be free).
 * Mirrors the theme's `layer-01`…`layer-10` tokens (`src/theme/tokens.ts`;
 * `tests/theme/layerPalette.test.ts` checks it). Uppercase, as `nextLayerColor` compares.
 * Only applies to new layers: existing ones keep the color saved in the project.
 */
export const LAYER_PALETTE: readonly string[] = [
  DEFAULT_LAYER_COLOR,
  '#1E88E5',
  '#2E7D32',
  '#E65100',
  '#7E57C2',
  '#A07800',
  '#00838F',
  '#D81B60',
  '#8D6E63',
  '#607D8B',
];

/** First palette color not yet used by a layer (starts over when all are in use). */
export function nextLayerColor(p: Project): string {
  const used = new Set(p.layers.map((l) => l.color.toUpperCase()));
  return (
    LAYER_PALETTE.find((c) => !used.has(c)) ??
    (LAYER_PALETTE[p.layers.length % LAYER_PALETTE.length] as string)
  );
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') fail('invalid-name');
  return trimmed;
}

function checkColor(color: string): string {
  if (!HEX_COLOR_RE.test(color)) fail('invalid-color');
  return color.toUpperCase();
}

function checkIcon(icon: LayerIconRef): LayerIconRef {
  const parsed = layerIconSchema.safeParse(icon);
  if (!parsed.success) fail('invalid-icon');
  return icon;
}

/** Creates a free layer. Specialization layers come from `applySpecialization`. */
export function addLayer(p: Project, layer: Omit<Layer, 'spec'>): Project {
  if (p.layers.some((l) => l.id === layer.id)) fail('duplicate-id', layer.id);
  const created: Layer = {
    id: layer.id,
    name: checkName(layer.name),
    color: checkColor(layer.color),
    ...(layer.icon === undefined ? {} : { icon: checkIcon(layer.icon) }),
    spec: null,
  };
  return { ...p, layers: [...p.layers, created] };
}

/** Specialization layers cannot be renamed or deleted individually. */
function checkFreeLayer(p: Project, layerId: string): void {
  if (findById(p.layers, layerId).spec) fail('spec-layer', layerId);
}

export function renameLayer(p: Project, layerId: string, name: string): Project {
  checkFreeLayer(p, layerId);
  const trimmed = checkName(name);
  return {
    ...p,
    layers: updateById(p.layers, layerId, (l) => ({ ...l, name: trimmed })),
  };
}

export function setLayerColor(p: Project, layerId: string, color: string): Project {
  const checked = checkColor(color);
  return {
    ...p,
    layers: updateById(p.layers, layerId, (l) => ({ ...l, color: checked })),
  };
}

/**
 * Sets (or, with `null`, removes) the icon of a free layer (v33, stage #5127, decision 22). A specialization layer
 * fails with `spec-layer` (its icon comes from the specialization); a reference that does not fit the shape fails
 * with `invalid-icon`. It does not check that the source exists: a missing one only resolves to no marker.
 */
export function setLayerIcon(
  p: Project,
  layerId: string,
  icon: LayerIconRef | null,
): Project {
  checkFreeLayer(p, layerId);
  const checked = icon === null ? null : checkIcon(icon);
  return {
    ...p,
    layers: updateById(p.layers, layerId, (l) => {
      const { icon: _old, ...rest } = l;
      void _old;
      return checked === null ? rest : { ...rest, icon: checked };
    }),
  };
}

/** Annotations of the layer plus the ones linked to them (recursively), even in other layers. */
function doomedByLayer(p: Project, layerId: string): Set<string> {
  const doomed = new Set<string>();
  for (const a of p.annotations) {
    if (a.layerId !== layerId) continue;
    for (const id of annotationWithLinked(p, a.id)) doomed.add(id);
  }
  return doomed;
}

/**
 * The project without the doomed annotations. A marking that loses its component annotation changes nature
 * (stage #3087, decision 7): its children lose the slot, as with any removal of an annotation.
 */
function withoutAnnotations(p: Project, doomed: ReadonlySet<string>): Project {
  return applyNatureChanges(p, {
    ...p,
    annotations: p.annotations.filter((a) => !doomed.has(a.id)),
  });
}

/**
 * Effect of deleting the layer: `annotations` is the total and `byLayer` the count per
 * layer (includes the layer itself and the others reached by the link).
 */
export function layerDeletionImpact(
  p: Project,
  layerId: string,
): { annotations: number; byLayer: ReadonlyMap<string, number>; brokenRefs: number } {
  findById(p.layers, layerId);
  const doomed = doomedByLayer(p, layerId);
  const byLayer = new Map<string, number>();
  for (const a of p.annotations) {
    if (doomed.has(a.id)) byLayer.set(a.layerId, (byLayer.get(a.layerId) ?? 0) + 1);
  }
  // The same result `removeLayer` gives, so the count never drifts from what the deletion does.
  const after = withoutAnnotations(p, doomed);
  return { annotations: doomed.size, byLayer, brokenRefs: countBrokenRefs(p, after) };
}

/** Deletes the layer, its annotations and the ones linked to them in other layers. */
export function removeLayer(p: Project, layerId: string): Project {
  checkFreeLayer(p, layerId);
  const without = withoutAnnotations(p, doomedByLayer(p, layerId));
  return { ...without, layers: p.layers.filter((l) => l.id !== layerId) };
}
