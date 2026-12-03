import { createDisplayBitmap } from '../storage/imageImport';
import { createDisplayImages, type DisplayImages } from '../store/displayImages';
import type { ProjectSession } from '../store/session';

/** The bitmaps the canvas draws, read through the session. */
export function displayImagesOf(session: ProjectSession): DisplayImages<ImageBitmap> {
  return createDisplayImages(async (path) => {
    const blob = await session.readImage(path);
    if (!blob) return null;
    const image = session.store.project.peek()?.containers.find((i) => i.file === path);
    return createDisplayBitmap(
      blob,
      image && { width: image.width, height: image.height },
    );
  });
}
