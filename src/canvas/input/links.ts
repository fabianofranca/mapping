// The links of a drawing under the pointer (RN4 of #4150, decision 12): only on the selected marking (a single
// selection), where the cursor becomes a pointer and a click without a drag opens the address. Pure functions, no
// Konva: the geometry is the drawing's `links` (`ComponentDrawing`), in the marking's space, taken to the point.
import {
  projectIndex,
  spaceOf,
  type ComponentDrawing,
  type ComponentDrawings,
  type Project,
  type Rect,
} from '../../model';
import type { SelectionItem } from '../../store/ui';
import { canvasToImagePixel } from '../markingGeometry';
import type { Point } from '../viewport';

const inside = (r: Rect, p: Point): boolean =>
  p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

/** The drawing's links the pointer can reach: a hidden drawing has none, and the slot's clip cuts the rest. */
function reachable(drawing: ComponentDrawing | undefined, p: Point): string | null {
  if (!drawing?.links || drawing.hidden === true) return null;
  if (drawing.clip !== undefined && !inside(drawing.clip, p)) return null;
  // The last box of the tree is the one drawn on top.
  for (let i = drawing.links.length - 1; i >= 0; i--) {
    const link = drawing.links[i];
    if (link !== undefined && inside(link.rect, p)) return link.href;
  }
  return null;
}

/** The marking whose links are live: the only selected item, when it is a marking of the project. */
function linkedMarking(
  project: Project,
  items: readonly SelectionItem[],
): { id: string; containerId: string | null } | null {
  const [only] = items;
  if (items.length !== 1 || only?.kind !== 'marking') return null;
  const marking = projectIndex(project).markings.get(only.id);
  return marking ? { id: marking.id, containerId: marking.containerId } : null;
}

/** The address of the link under `c` (canvas) on the selected marking, or `null`. */
export function linkUnder(
  project: Project | null,
  drawings: ComponentDrawings,
  items: readonly SelectionItem[],
  c: Point,
): string | null {
  if (project === null) return null;
  const marking = linkedMarking(project, items);
  if (marking === null) return null;
  const drawing = drawings.get(marking.id);
  if (drawing?.links === undefined) return null;
  const { placement } = spaceOf(project, marking);
  return reachable(drawing, canvasToImagePixel(placement, c));
}

/** How many link boxes the selected marking has (`data-drawing-links`); 0 without a single selected marking. */
export function selectedLinkCount(
  project: Project | null,
  drawings: ComponentDrawings,
  items: readonly SelectionItem[],
): number {
  if (project === null) return 0;
  const marking = linkedMarking(project, items);
  return marking === null ? 0 : (drawings.get(marking.id)?.links?.length ?? 0);
}
