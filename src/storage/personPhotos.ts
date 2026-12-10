// The decoded photos of a people store (stage #4537, C3): the mention chips of the canvas, the previews
// and Export image draw a person's photo by profile id. A photo is decoded once (keyed by the store's
// `blob:` URL, which changes with the bytes), the replaced bitmap is retired and closed by `flushRetired`
// (a mounted drawing may still hold it until it is redrawn), and a person who leaves releases theirs.
// The pins keep their own `AvatarBitmaps`. One service per store (`personPhotosOf`), no module state.
import { effect, type ReadonlySignal } from '@preact/signals';
import { reportError } from '../utils/report';
import { decodePersonPhoto } from './personPhoto';

/** What a drawing needs of a person's photo. */
export type PersonPhotoView =
  | { readonly state: 'none' | 'loading' | 'failed' }
  | { readonly state: 'ready'; readonly image: ImageBitmap };

/** The part of the people store the service reads (both reads track signals). */
export interface PersonPhotoSource {
  readonly list: ReadonlySignal<readonly { readonly id: string }[]>;
  photoUrl(id: string): string | null;
  photoBlob(id: string): Blob | null;
}

export interface PersonPhotos {
  /** The state of the person's photo; starts the decode when a new photo shows up. Never throws. */
  resolve(id: string): PersonPhotoView;
  /** Notifies (with the profile id) when a person's photo arrives, changes, fails or goes away. */
  subscribe(listener: (id: string) => void): () => void;
  /** Closes the replaced and removed bitmaps (the second flush after they went); the canvas calls it after each frame. */
  flushRetired(): void;
}

export interface PersonPhotosDeps {
  readonly decode?: (photo: Blob) => Promise<ImageBitmap>;
  readonly onError?: (error: unknown) => void;
}

interface Entry {
  /** The store's URL the entry was made for; `null` = the person had no photo. */
  readonly key: string | null;
  view: PersonPhotoView;
}

const NONE: PersonPhotoView = { state: 'none' };
const LOADING: PersonPhotoView = { state: 'loading' };
const FAILED: PersonPhotoView = { state: 'failed' };

const SERVICES = new WeakMap<PersonPhotoSource, PersonPhotos>();

/** The service of a store, made on the first ask and kept for the store's life. */
export function personPhotosOf(
  store: PersonPhotoSource,
  deps: PersonPhotosDeps = {},
): PersonPhotos {
  let service = SERVICES.get(store);
  if (service === undefined) {
    service = createPersonPhotos(store, deps);
    SERVICES.set(store, service);
  }
  return service;
}

function createPersonPhotos(
  store: PersonPhotoSource,
  deps: PersonPhotosDeps,
): PersonPhotos {
  const decode = deps.decode ?? decodePersonPhoto;
  const onError = deps.onError ?? ((e: unknown) => reportError('canvas.personPhoto', e));
  const entries = new Map<string, Entry>();
  const listeners = new Set<(id: string) => void>();
  // Two generations: a bitmap is closed on the second flush after it was retired, so a consumer that was
  // notified has had a frame to redraw with the new one before the old is closed.
  let retired: ImageBitmap[] = [];
  let aging: ImageBitmap[] = [];
  let watching = false;

  const notify = (id: string): void => {
    for (const listener of [...listeners]) listener(id);
  };

  const retire = (entry: Entry | undefined): void => {
    if (entry?.view.state === 'ready') retired.push(entry.view.image);
  };

  function start(id: string, key: string, blob: Blob): Entry {
    const entry: Entry = { key, view: LOADING };
    entries.set(id, entry);
    decode(blob).then(
      (image) => {
        if (entries.get(id) !== entry) {
          image.close();
          return;
        }
        entry.view = { state: 'ready', image };
        notify(id);
      },
      (error: unknown) => {
        onError(error);
        if (entries.get(id) !== entry) return;
        entry.view = FAILED;
        notify(id);
      },
    );
    return entry;
  }

  /** Brings each known person to the store's photo now: a changed or removed one is retired and announced. */
  function reconcile(): void {
    const present = new Set(store.list.value.map((p) => p.id));
    for (const [id, entry] of [...entries]) {
      // Reading the URL here tracks it: the effect runs again when this person's photo changes.
      const key = present.has(id) ? store.photoUrl(id) : null;
      if (key === entry.key) continue;
      retire(entry);
      // Forgotten: the next `resolve` starts the decode of the new photo.
      entries.delete(id);
      notify(id);
    }
  }

  function watch(): void {
    if (watching) return;
    watching = true;
    effect(() => {
      // Reads the photo URLs' signal even with no entry yet (any id reads it), so a photo that changes later is heard.
      void store.photoUrl('');
      reconcile();
    });
  }

  return {
    resolve(id) {
      watch();
      const key = store.photoUrl(id);
      const have = entries.get(id);
      if (have !== undefined && have.key === key) return have.view;
      retire(have);
      if (key === null) {
        entries.set(id, { key, view: NONE });
        return NONE;
      }
      const blob = store.photoBlob(id);
      // The URL can show before the bytes do (both are signals): not stored, so the next ask looks again.
      if (blob === null) return LOADING;
      return start(id, key, blob).view;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    flushRetired() {
      for (const bitmap of aging) bitmap.close();
      aging = retired;
      retired = [];
    },
  };
}
