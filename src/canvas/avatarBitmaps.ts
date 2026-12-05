// The faces of the canvas pins (stage #4146, PE7, decision 18): one decoded `ImageBitmap` per
// profile photo. A photo is decoded once (not on every frame, pan or zoom), the older bitmap is closed
// when the photo changes or the person leaves, and `close()` releases everything with the project.
// The photo bytes come from the session's people store (`src/storage/personPhoto.ts` decodes them).
import { reportError } from '../utils/report';
import { decodePersonPhoto } from '../storage/personPhoto';

/** A person's photo to show: `key` changes when the bytes do (the people store's `blob:` URL). */
export interface AvatarPhoto {
  readonly id: string;
  readonly key: string;
  readonly blob: Blob;
}

export interface AvatarBitmapsOptions {
  /** A bitmap became ready or went away: the canvas asks for a frame. */
  readonly onChange: () => void;
  readonly decode?: (photo: Blob) => Promise<ImageBitmap>;
  readonly onError?: (error: unknown) => void;
}

interface Entry {
  readonly key: string;
  /** `null` while decoding or when the photo could not be decoded. */
  bitmap: ImageBitmap | null;
}

export class AvatarBitmaps {
  private readonly entries = new Map<string, Entry>();
  private readonly decode: (photo: Blob) => Promise<ImageBitmap>;
  private readonly onChange: () => void;
  private readonly onError: (error: unknown) => void;
  /** Replaced or removed bitmaps, still open: a pin node may point at one until the next render. */
  private readonly retired: ImageBitmap[] = [];
  private closed = false;

  constructor(options: AvatarBitmapsOptions) {
    this.onChange = options.onChange;
    this.decode = options.decode ?? decodePersonPhoto;
    this.onError = options.onError ?? ((e) => reportError('canvas.avatar', e));
  }

  /** The decoded photo of the person, `null` while it decodes, without a photo or after a failure. */
  get(id: string): ImageBitmap | null {
    return this.entries.get(id)?.bitmap ?? null;
  }

  /**
   * Brings the bitmaps to the given photos: decodes the new or changed ones, closes the ones that
   * changed or left. The same photo (same `key`) is never decoded again.
   */
  sync(photos: readonly AvatarPhoto[]): void {
    if (this.closed) return;
    const wanted = new Set(photos.map((p) => p.id));
    for (const id of [...this.entries.keys()]) {
      if (!wanted.has(id)) this.drop(id);
    }
    for (const photo of photos) {
      const have = this.entries.get(photo.id);
      if (have?.key === photo.key) continue;
      if (have) this.drop(photo.id);
      this.start(photo);
    }
  }

  /** Closes the replaced and removed bitmaps; the canvas calls it once its pin nodes hold the current ones. */
  flushRetired(): void {
    for (const bitmap of this.retired.splice(0)) bitmap.close();
  }

  /** Closes every bitmap; photos that finish decoding afterwards are closed as they arrive. */
  close(): void {
    this.closed = true;
    for (const entry of this.entries.values()) entry.bitmap?.close();
    this.entries.clear();
    this.flushRetired();
  }

  /** Forgets the person's bitmap (retiring it, closed later); announces the change only when there was one to see. */
  private drop(id: string): void {
    const entry = this.entries.get(id);
    this.entries.delete(id);
    if (!entry?.bitmap) return;
    this.retired.push(entry.bitmap);
    this.onChange();
  }

  private start(photo: AvatarPhoto): void {
    const entry: Entry = { key: photo.key, bitmap: null };
    this.entries.set(photo.id, entry);
    this.decode(photo.blob).then(
      (bitmap) => this.finish(photo.id, entry, bitmap),
      (error: unknown) => this.failed(photo.id, entry, error),
    );
  }

  /** The photo shows no face; the entry goes so that the next sync tries it again. */
  private failed(id: string, entry: Entry, error: unknown): void {
    if (this.entries.get(id) === entry) this.entries.delete(id);
    this.onError(error);
  }

  /** The decode is only kept if this photo is still the one wanted for the person. */
  private finish(id: string, entry: Entry, bitmap: ImageBitmap): void {
    if (this.closed || this.entries.get(id) !== entry) {
      bitmap.close();
      return;
    }
    entry.bitmap = bitmap;
    this.onChange();
  }
}
