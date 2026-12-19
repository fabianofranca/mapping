// The click on a layer marker pill (stage #5127, LM6, decision 33). Outside `PointerInput`, as `commentPointer.ts`
// is: it reads the pill under the point and writes only to the UI state; the selection stays as it is.
import type { EditorUi, LayerMarkerPopoverState } from '../../store/ui';
import type { Point } from '../viewport';

/** What the controller says about the pill under a point: its marking, the layers it lists and the marking's box. */
export type LayerMarkerTarget = LayerMarkerPopoverState;

/** Finds the pill under a canvas point (`null` if none). */
export type LayerMarkerFinder = (c: Point) => LayerMarkerTarget | null;

/**
 * The click at `c` (canvas): opens the popover of the pill under it. `true` if it consumed the click. The caller has
 * already ruled out a resize handle of the selection, which wins over the pill.
 */
export function tapLayerMarker(
  ui: EditorUi,
  find: LayerMarkerFinder | undefined,
  c: Point,
): boolean {
  const target = find?.(c) ?? null;
  if (target === null) return false;
  ui.layerMarkerPopover.value = target;
  return true;
}
