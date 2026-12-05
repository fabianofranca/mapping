import { boundingBox } from './geometry';
import { materializedIds } from './nature';
import { projectIndex } from './projectIndex';
import type { Marking, Project, ProjectContainer, Rect } from './types';

/** Why a set of markings cannot be exported as one image. */
export type ImageExportRefusal = 'different-images' | 'not-drawn' | 'not-in-project';

/** The space an export reads: a container (its pixels) or the canvas of a page (canvas units). */
export type ImageExportSpace =
  | { readonly kind: 'container'; readonly containerId: string }
  | { readonly kind: 'canvas'; readonly pageId: string };

export type ImageExportTarget =
  | {
      readonly ok: true;
      readonly space: ImageExportSpace;
      /**
       * Union of the markings' rects (the whole container for `containerExportTarget`), clipped to the
       * container; on the canvas there is no clip. Pixels of the original image, or canvas units.
       */
      readonly rect: Rect;
      readonly markingIds: readonly string[];
    }
  | { readonly ok: false; readonly reason: ImageExportRefusal };

function clipRect(r: Rect, width: number, height: number): Rect {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(width, r.x + r.width);
  const y1 = Math.min(height, r.y + r.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

function spaceKey(space: ImageExportSpace): string {
  return space.kind === 'container' ? `i:${space.containerId}` : `c:${space.pageId}`;
}

/** The space of a marking: its container, or the page of the canvas it lives on (`null` when it has none). */
function spaceOf(p: Project, m: Marking): ImageExportSpace | null {
  if (m.containerId !== null) return { kind: 'container', containerId: m.containerId };
  const pageId = m.pageId ?? projectIndex(p).pageOf.get(m.id) ?? null;
  return pageId === null ? null : { kind: 'canvas', pageId };
}

/** The one space the markings share, or why they cannot be exported together. */
function sharedSpace(
  p: Project,
  markings: readonly Marking[],
): ImageExportSpace | ImageExportRefusal {
  if (markings.some((m) => m.floating)) return 'not-drawn';
  const spaces = markings.map((m) => spaceOf(p, m));
  const first = spaces[0];
  if (!first) return 'not-drawn';
  if (spaces.some((s) => s === null || spaceKey(s) !== spaceKey(first))) {
    return 'different-images';
  }
  if (first.kind === 'canvas') {
    const drawn = materializedIds(p);
    if (markings.some((m) => !drawn.has(m.id))) return 'not-drawn';
  }
  return first;
}

/**
 * What to export for `markingIds`: the markings must all live in one space, a container (with
 * or without a file) or the canvas of one page, where each one must be materialized (a drawing).
 * The rect is the union of their rects, clipped to the container; on the canvas it is not clipped.
 * Pure: the drawing and the crop happen in `src/canvas/` and `src/storage/`.
 */
export function imageExportTarget(
  p: Project,
  markingIds: readonly string[],
): ImageExportTarget {
  const index = projectIndex(p);
  const markings = markingIds.flatMap((id) => index.markings.get(id) ?? []);
  const box = boundingBox(markings.map((m) => m.rect));
  if (!box || markings.length !== markingIds.length) {
    return { ok: false, reason: 'not-in-project' };
  }
  const space = sharedSpace(p, markings);
  if (typeof space === 'string') return { ok: false, reason: space };
  const container =
    space.kind === 'container' ? index.containers.get(space.containerId) : undefined;
  if (space.kind === 'container' && !container) {
    return { ok: false, reason: 'not-in-project' };
  }
  return {
    ok: true,
    space,
    rect: container ? clipRect(box, container.width, container.height) : box,
    markingIds: [...markingIds],
  };
}

/** What to export for a whole container: all of it, with no markings; `not-in-project` for an unknown id. */
export function containerExportTarget(
  p: Project,
  containerId: string,
): ImageExportTarget {
  const container = projectIndex(p).containers.get(containerId);
  if (!container) return { ok: false, reason: 'not-in-project' };
  return {
    ok: true,
    space: { kind: 'container', containerId },
    rect: { x: 0, y: 0, width: container.width, height: container.height },
    markingIds: [],
  };
}

export type ImageExportSubject =
  | { readonly kind: 'one'; readonly code: string }
  | { readonly kind: 'many'; readonly count: number }
  | { readonly kind: 'container' };

const FORBIDDEN = /[\\/:*?"<>|\s\p{Cc}]+/gu;

function sanitize(text: string): string {
  const cleaned = text.replace(FORBIDDEN, '-').replace(/^[-.]+|[-.]+$/g, '');
  return cleaned === '' ? 'image' : cleaned;
}

function baseName(file: string): string {
  const name = file.slice(file.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/**
 * Suggested file name of the exported PNG: `<image name>-<marking code>.png` for one marking,
 * `<image name>-<selection word>-<n>.png` for several, `<image name>.png` for a whole container.
 * The image name is the container's `name` or, with none, its file's base name (for a canvas
 * export the caller passes the page's `name`); forbidden characters and runs of spaces become `-`.
 */
export function exportImageName(
  container: Pick<ProjectContainer, 'name' | 'file'>,
  subject: ImageExportSubject,
  selectionWord: string,
): string {
  const label = container.name ?? (container.file ? baseName(container.file) : '');
  const image = sanitize(label);
  if (subject.kind === 'container') return `${image}.png`;
  const tail =
    subject.kind === 'one'
      ? sanitize(subject.code)
      : `${sanitize(selectionWord)}-${subject.count}`;
  return `${image}-${tail}.png`;
}
