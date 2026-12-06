// Primary selection box in screen pixels, published in `data-selection-box` (read-only
// for the e2e tests). Pure function, tested in `tests/canvas/`.
import {
  imageCanvasRect,
  pageOfItem,
  type Placement,
  type Project,
  type Proposal,
  type Rect,
} from '../model';
import { resolveSelection, type Selection } from '../store/ui';
import { markingCanvasRect, placementOfSpace } from './markingGeometry';
import type { Viewport } from './viewport';

/**
 * Rectangle (CSS px, relative to the canvas host) of the selected marking, container or floating item,
 * with the container's placement already added. `null` with no selection, with a selected arrow
 * or with the item outside the placed view (another perspective, for example).
 */
export function selectionScreenBox(
  project: Project | null,
  selection: Selection,
  placements: ReadonlyMap<string, Placement>,
  viewport: Viewport,
): Rect | null {
  const selected = resolveSelection(project, selection);
  if (!selected || selected.kind === 'arrow') return null;
  let canvas: Rect;
  if (selected.kind === 'image') {
    const placement = placements.get(selected.image.id);
    if (!placement) return null;
    canvas = imageCanvasRect(selected.image, placement);
  } else {
    const placement = placementOfSpace(placements, selected.marking.containerId);
    if (!placement) return null;
    canvas = markingCanvasRect(placement, selected.marking.rect);
  }
  return {
    x: canvas.x * viewport.scale + viewport.x,
    y: canvas.y * viewport.scale + viewport.y,
    width: canvas.width * viewport.scale,
    height: canvas.height * viewport.scale,
  };
}

/** Screen box (CSS px, relative to the canvas host) of a canvas rectangle; `null` stays `null`. */
export function rectScreenBox(canvas: Rect | null, viewport: Viewport): Rect | null {
  if (!canvas) return null;
  return {
    x: canvas.x * viewport.scale + viewport.x,
    y: canvas.y * viewport.scale + viewport.y,
    width: canvas.width * viewport.scale,
    height: canvas.height * viewport.scale,
  };
}

/** `true` if the proposal has a live (not rejected, not applied) `remove` change of the item. */
function removesItem(proposal: Proposal, kind: string, id: string): boolean {
  const entity = kind === 'image' ? 'image' : 'marking';
  return proposal.changes.some(
    (c) =>
      c.kind === 'remove' &&
      c.entity === entity &&
      c.entityId === id &&
      proposal.decisions[c.id]?.state !== 'rejected' &&
      !Object.hasOwn(proposal.applied, c.id),
  );
}

/** `true` if the item is on the open page (a project with a single page is that page). */
function onOpenPage(project: Project, id: string, pageId: string | undefined): boolean {
  if (pageId === undefined || project.pages.length <= 1) return true;
  return pageOfItem(project, id) === pageId;
}

/** Canvas rectangle of the selected marking or container in `project`; `null` if it has neither. */
function committedItemRect(project: Project, selection: Selection): Rect | null {
  const selected = resolveSelection(project, selection);
  if (selected?.kind === 'image') {
    return imageCanvasRect(selected.image, selected.image.placement);
  }
  if (selected?.kind === 'marking') {
    return markingCanvasRect(selected.space.placement, selected.marking.rect);
  }
  return null;
}

/**
 * Canvas rectangle, from the committed project, of the selected marking or container that the
 * proposal removes, that the drawn project no longer has and that sits on the open page (stage
 * #4338, HC3, decision 14); `null` otherwise.
 */
export function removedItemRect(
  proposal: Proposal,
  committed: Project,
  drawn: Project | null,
  selection: Selection,
  pageId: string | undefined,
): Rect | null {
  if (selection?.kind !== 'marking' && selection?.kind !== 'image') return null;
  if (resolveSelection(drawn, selection)) return null;
  if (!removesItem(proposal, selection.kind, selection.id)) return null;
  if (!onOpenPage(committed, selection.id, pageId)) return null;
  return committedItemRect(committed, selection);
}

export const round2 = (n: number): string => String(Math.round(n * 100) / 100);

/** `"<left> <top> <width> <height>"` with 2 decimals; `null` becomes an absent attribute. */
export function formatSelectionBox(box: Rect | null): string | null {
  return box
    ? `${round2(box.x)} ${round2(box.y)} ${round2(box.width)} ${round2(box.height)}`
    : null;
}

/** `"<x> <y> <scale>"`: translation with 2 decimals and scale without rounding. */
export function formatViewport(v: Viewport): string {
  return `${round2(v.x)} ${round2(v.y)} ${String(v.scale)}`;
}
