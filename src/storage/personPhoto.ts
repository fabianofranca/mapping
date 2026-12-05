import { encodedAsRequested } from '../model';
import { supportsWebp } from './imageImport';

// The photo of a project person (`people/<id>.webp|jpg`): the square crop made by the profile form,
// the blob: URL that shows it and the bitmap the canvas draws in a pin. It lives here, not in
// `src/model/`, because it needs the browser (`createImageBitmap`, canvas, `URL`).

/** Side of the stored photo, in pixels. The UI draws it as a circle. */
export const PERSON_PHOTO_SIZE = 256;
/** Quality of the WebP and of the JPEG fallback. */
export const PERSON_PHOTO_QUALITY = 0.85;
/** JPEG has no transparency: white paper, not a design color. */
const JPEG_BACKGROUND = '#fff';

/** The square to keep, in pixels of the decoded image (EXIF orientation applied). */
export interface PhotoSquare {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export interface CroppedPhoto {
  readonly data: Blob;
  /** The file extension of the encoded photo, for `personPhotoPath`: `webp` or `jpg`. */
  readonly extension: 'webp' | 'jpg';
}

/** Keeps the square inside the image: no larger than the shorter side, moved back in if it leaves. */
function fitSquare(square: PhotoSquare, width: number, height: number): PhotoSquare {
  // NaN would make `drawImage` draw nothing and a blank photo be stored as a valid one.
  if (![square.x, square.y, square.size].every(Number.isFinite)) {
    throw new Error('invalid photo square');
  }
  const size = Math.max(1, Math.min(square.size, width, height));
  return {
    size,
    x: Math.min(Math.max(0, square.x), width - size),
    y: Math.min(Math.max(0, square.y), height - size),
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: 'image/webp' | 'image/jpeg',
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, mime, PERSON_PHOTO_QUALITY));
}

function drawSquare(bitmap: ImageBitmap, square: PhotoSquare, white: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = PERSON_PHOTO_SIZE;
  canvas.height = PERSON_PHOTO_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  if (white) {
    ctx.fillStyle = JPEG_BACKGROUND;
    ctx.fillRect(0, 0, PERSON_PHOTO_SIZE, PERSON_PHOTO_SIZE);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bitmap,
    square.x,
    square.y,
    square.size,
    square.size,
    0,
    0,
    PERSON_PHOTO_SIZE,
    PERSON_PHOTO_SIZE,
  );
  return canvas;
}

/**
 * Crops the square out of any image the browser decodes and encodes it at 256×256: WebP at 0.85
 * or, when the browser does not encode WebP, JPEG at 0.85 on a white background. The square is
 * kept inside the image. Rejects when the image cannot be decoded or encoded.
 */
export async function cropPersonPhoto(
  source: Blob,
  square: PhotoSquare,
): Promise<CroppedPhoto> {
  const bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  try {
    const fitted = fitSquare(square, bitmap.width, bitmap.height);
    if (await supportsWebp()) {
      const webp = await canvasToBlob(drawSquare(bitmap, fitted, false), 'image/webp');
      if (webp && encodedAsRequested('image/webp', webp.type)) {
        return { data: webp, extension: 'webp' };
      }
    }
    const jpeg = await canvasToBlob(drawSquare(bitmap, fitted, true), 'image/jpeg');
    if (!jpeg || !encodedAsRequested('image/jpeg', jpeg.type)) {
      throw new Error('cannot encode the photo');
    }
    return { data: jpeg, extension: 'jpg' };
  } finally {
    bitmap.close();
  }
}

/** A `blob:` URL that shows the stored photo (the CSP has `blob:` in `img-src`). */
export function photoObjectUrl(photo: Blob): string {
  return URL.createObjectURL(photo);
}

/** Releases a URL made by `photoObjectUrl`. Never throws; `null` is ignored. */
export function revokePhotoUrl(url: string | null): void {
  if (url === null) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // The URL is only memory held by the page; a failure to release it is not worth reporting.
  }
}

/** Decodes the stored photo to a bitmap, for the canvas (the caller closes it). */
export function decodePersonPhoto(photo: Blob): Promise<ImageBitmap> {
  return createImageBitmap(photo);
}
