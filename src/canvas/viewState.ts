import { signal, type Signal } from '@preact/signals';
import type { Rect } from '../model';
import type { Size, Viewport } from './viewport';

// View state that the interface reads (status bar, minimap and zoom field): the
// `CanvasController` writes here, and the components only read. It lives outside the
// project and the undo, and the cursor is updated at most once per frame.

/** Pointer position in pixels of the image under it. */
export interface CanvasCursor {
  readonly containerId: string;
  readonly x: number;
  readonly y: number;
}

/**
 * Where the viewport starts instead of fitting everything: the History view carries the one the
 * person left (stage #3902), with the canvas size it was read at, so the center survives a canvas
 * of another size.
 */
export interface ViewportStart {
  readonly viewport: Viewport;
  readonly size: Size;
}

export interface CanvasViewState {
  readonly viewport: Signal<Viewport>;
  readonly size: Signal<Size>;
  /** Area occupied by all the images (canvas units); `null` without images. */
  readonly bounds: Signal<Rect | null>;
  /** Image pixel under the mouse; `null` outside any image (or on touch). */
  readonly cursor: Signal<CanvasCursor | null>;
  /**
   * Box of the quick review ghost in CSS px relative to the canvas host (the anchor of the bar
   * and the card); `null` without a ghost on screen.
   */
  readonly quickReviewBox: Signal<Rect | null>;
  /** Where the first measure puts the viewport instead of fitting; `null` fits (read once, on mount). */
  readonly start: ViewportStart | null;
}

export function createCanvasViewState(
  start: ViewportStart | null = null,
): CanvasViewState {
  return {
    start,
    viewport: signal<Viewport>({ x: 0, y: 0, scale: 1 }),
    size: signal<Size>({ width: 0, height: 0 }),
    bounds: signal<Rect | null>(null),
    cursor: signal<CanvasCursor | null>(null),
    quickReviewBox: signal<Rect | null>(null),
  };
}

/** Same cursor (avoids writing the signal on every idle frame). */
export function sameCursor(a: CanvasCursor | null, b: CanvasCursor | null): boolean {
  if (a === null || b === null) return a === b;
  return a.containerId === b.containerId && a.x === b.x && a.y === b.y;
}

/** Same rectangle (avoids writing the signal when the box did not move). */
export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
