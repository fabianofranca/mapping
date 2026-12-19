import { isRecord } from './isRecord';
import type { Change } from './proposal';
import { layerIconSchema } from './schema';
import type { Layer, LayerSpecRef } from './types';

// The layer icon in a proposal (stage #5127, LM1, decision 18; formatVersion 22, `PROPOSAL_LAYER_ICONS_FORMAT_VERSION`):
// the `icon` field of a `layer` change (`{ spec | pack, name }`, `null` removes it) and the `icon` in the whole value of
// a created or removed layer. Only 22 represents them (an earlier reader refuses the file: "layer icons only exist in
// formatVersion 22 or later"). This module only imports types from the other proposal modules.

const hasIcon = (value: unknown): boolean => isRecord(value) && value.icon != null;

/** Does any change carry a layer icon (formatVersion 22)? */
export function usesLayerIcons(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'layer' &&
      (c.field === 'icon' ||
        (c.kind === 'create' && hasIcon(c.to)) ||
        (c.kind === 'remove' && hasIcon(c.from))),
  );
}

/** The layer with the icon of a change's `to` (`null` removes the key). A value that is not an icon does not fit. */
export function layerWithIcon(layer: Layer, to: unknown): Layer | null {
  const { icon: _old, ...rest } = layer;
  void _old;
  if (to === null) return rest;
  // A specialization layer stores no icon (it is read from the specialization).
  if (layer.spec !== null) return null;
  const parsed = layerIconSchema.safeParse(to);
  return parsed.success ? { ...rest, icon: parsed.data } : null;
}

/** The layer with a new `spec`: a layer that becomes a specialization layer drops its stored icon (`layer-icon-on-spec`). */
export function layerWithSpec(layer: Layer, spec: LayerSpecRef | null): Layer {
  if (spec === null || layer.icon === undefined) return { ...layer, spec };
  const { icon: _icon, ...rest } = layer;
  void _icon;
  return { ...rest, spec };
}
