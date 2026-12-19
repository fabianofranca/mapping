// Text of the test attributes of `.canvas-host` (`data-selection`, `data-arrow-handles` and
// `data-container-boxes`), read-only for the tests and for the cloud tester. Pure functions,
// without Konva, tested in `tests/canvas/hostAttributes.test.ts`. Numbers with 2 decimals, like
// `formatSelectionBox`.
import {
  imageCanvasRect,
  type Placement,
  type Project,
  type ProjectContainer,
} from '../model';
import { resolveSelection, type Selection } from '../store/ui';
import { arrowHandles, type ArrowHandle, type ArrowShape } from './arrowGeometry';

export { formatArrowMarkers } from './arrowGeometry';
import type { LayerMarkerPlace } from './layerMarkers';
import type { NoticePlace } from './renderers/notices';
import { round2 } from './selectionBox';
import type { Viewport } from './viewport';

/** `"<type> <id>"` of the primary selection (`image`, `marking` or `arrow`); `null` if it does not resolve. */
export function formatSelection(
  project: Project | null,
  selection: Selection,
): string | null {
  if (!selection || !resolveSelection(project, selection)) return null;
  return `${selection.kind} ${selection.id}`;
}

function handleName(handle: ArrowHandle): string {
  return handle.kind === 'end' ? handle.end : `${handle.kind}${handle.index}`;
}

/**
 * `"<name> <x> <y>"` separated by `;`, in CSS px relative to the host's corner: `center` (the middle of the
 * stroke, where the click catches the arrow) and the `arrowHandles` handles in their order.
 */
export function formatArrowHandles(shape: ArrowShape, view: Viewport): string {
  const entry = (name: string, at: { x: number; y: number }) =>
    `${name} ${round2(at.x * view.scale + view.x)} ${round2(at.y * view.scale + view.y)}`;
  return [
    entry('center', shape.label),
    ...arrowHandles(shape, view.scale).map((h) => entry(handleName(h), h.at)),
  ].join(';');
}

/**
 * `"<id> <x> <y> <width> <height> <scale>"` per placed container, in canvas units and in the
 * order of `containers`, separated by `;`. `null` without a placed container.
 */
export function formatContainerBoxes(
  containers: readonly ProjectContainer[],
  placements: ReadonlyMap<string, Placement>,
): string | null {
  const entries: string[] = [];
  for (const container of containers) {
    const placement = placements.get(container.id);
    if (!placement) continue;
    const r = imageCanvasRect(container, placement);
    entries.push(
      [container.id, r.x, r.y, r.width, r.height, placement.scale]
        .map((v) => (typeof v === 'number' ? round2(v) : v))
        .join(' '),
    );
  }
  return entries.length > 0 ? entries.join(';') : null;
}

/** `"<proposalId>:<ghost|peek>:<items>"`: the quick review on the canvas (`data-quick-review`). */
export function formatQuickReview(
  proposalId: string,
  mode: 'ghost' | 'peek',
  items: number,
): string {
  return `${proposalId}:${mode}:${items}`;
}

/**
 * `"<marking id> <layer ids joined by +> <x> <y> <width> <height>"` per drawn layer marker pill, in CSS px relative to
 * the host and separated by `;` (`data-layer-marker-boxes`). `null` without a pill.
 */
export function formatLayerMarkerBoxes(
  places: readonly LayerMarkerPlace[],
  view: Viewport,
): string | null {
  if (places.length === 0) return null;
  const last = boxCache;
  if (
    last &&
    last.places === places &&
    last.x === view.x &&
    last.y === view.y &&
    last.scale === view.scale
  ) {
    return last.text;
  }
  const text = places
    .map(({ markingId, entries, box }) =>
      [
        markingId,
        entries.map((e) => e.layerId).join('+'),
        round2(box.x * view.scale + view.x),
        round2(box.y * view.scale + view.y),
        round2(box.width * view.scale),
        round2(box.height * view.scale),
      ].join(' '),
    )
    .join(';');
  boxCache = { places, x: view.x, y: view.y, scale: view.scale, text };
  return text;
}

/** The last string built: a frame that changes neither the pills nor the viewport (hover, selection) reuses it. */
let boxCache: {
  places: readonly LayerMarkerPlace[];
  x: number;
  y: number;
  scale: number;
  text: string;
} | null = null;

/**
 * `"<kind> <target id> <x> <y> <width> <height>"` per drawn notice pill, in CSS px relative to the host and separated
 * by `;` (`data-notices`; stage #5127, LM7, decision 37). `null` without a pill.
 */
export function formatNotices(
  places: readonly NoticePlace[],
  view: Viewport,
): string | null {
  if (places.length === 0) return null;
  return places
    .map(({ notice, box }) =>
      [
        notice.kind,
        notice.targetId,
        round2(box.x * view.scale + view.x),
        round2(box.y * view.scale + view.y),
        round2(box.width * view.scale),
        round2(box.height * view.scale),
      ].join(' '),
    )
    .join(';');
}
