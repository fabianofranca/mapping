import type { PhotoSquare } from '../../storage/personPhoto';

// Pure geometry of the photo crop (profile form): the square frame over the decoded image, in
// pixels of that image. The component converts pointer movement to these pixels; nothing here
// touches the DOM.

export interface ImageSize {
  readonly width: number;
  readonly height: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 0.25;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_ZOOM;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Side of the frame at a zoom: the shorter side at 1x, a fraction of it above. */
function sizeFor(image: ImageSize, zoom: number): number {
  return Math.min(image.width, image.height) / clampZoom(zoom);
}

/** The square kept inside the image: no larger than the shorter side, moved back in if it leaves. */
export function clampSquare(square: PhotoSquare, image: ImageSize): PhotoSquare {
  const size = Math.max(1, Math.min(square.size, image.width, image.height));
  return {
    size,
    x: Math.min(Math.max(0, square.x), image.width - size),
    y: Math.min(Math.max(0, square.y), image.height - size),
  };
}

/** The frame at 1x, centered. */
export function initialSquare(image: ImageSize): PhotoSquare {
  const size = sizeFor(image, MIN_ZOOM);
  return { size, x: (image.width - size) / 2, y: (image.height - size) / 2 };
}

/** The zoom a square corresponds to. */
export function zoomOf(square: PhotoSquare, image: ImageSize): number {
  return clampZoom(Math.min(image.width, image.height) / square.size);
}

/** The same center with the frame of another zoom, kept inside the image. */
export function zoomSquare(
  square: PhotoSquare,
  zoom: number,
  image: ImageSize,
): PhotoSquare {
  const size = sizeFor(image, zoom);
  const cx = square.x + square.size / 2;
  const cy = square.y + square.size / 2;
  return clampSquare({ size, x: cx - size / 2, y: cy - size / 2 }, image);
}

/** Moves the frame by `dx`, `dy` image pixels, never out of the image. */
export function moveSquare(
  square: PhotoSquare,
  dx: number,
  dy: number,
  image: ImageSize,
): PhotoSquare {
  return clampSquare({ ...square, x: square.x + dx, y: square.y + dy }, image);
}
