import type { SceneNode } from '../../src/model/components/scene';
import {
  PackageImageCache,
  type DiskImageFile,
  type PackageImageFile,
} from './packageImages';
import type { Raster } from './raster';

// The photos of the people a drawing cites (stage #4537, C4, decision 9): a mention chip whose person has a photo
// file draws it in the avatar circle. The file is read from the people folder and decoded with the server's codecs
// (WebP, JPEG), cached by file stamp (real path, size and `mtime`), within the limits of a package image (1 MB a
// file, 2048 px a side), with at most `MAX_PERSON_PHOTOS` photos a render. A photo is decoration: a missing, corrupt
// or over-limit one is the initials, with no warning, and never an exception.

/** The most photos one render decodes; the people past it draw their initials. */
export const MAX_PERSON_PHOTOS = 64;

/** Decoded bytes the photo cache holds (RGBA: 4 bytes a pixel); the oldest photo leaves first. */
const PERSON_PHOTO_CACHE_BYTES = 32 * 1024 * 1024;

/** A person's photo a drawing cites: the profile id and the file name inside the people folder. */
export interface PersonPhotoRef {
  readonly person: string;
  readonly photo: string;
}

/** The decoded photos of a render, as the painters look them up. */
export interface PersonPhotos {
  /** The decoded photo of the person's file; `undefined` = the initials. */
  get(person: string, photo: string): Raster | undefined;
}

/** No photos: every avatar draws its initials. */
export const NO_PERSON_PHOTOS: PersonPhotos = { get: () => undefined };

/** Finds the photos the drawings cite and decodes them (`projects.ts` builds one for a project). */
export type PersonPhotoResolver = (
  refs: readonly PersonPhotoRef[],
) => Promise<PersonPhotos>;

/** Finds a photo's file inside the people folder by its name; `null` = not there. */
export type PersonPhotoLocator = (photo: string) => Promise<DiskImageFile | null>;

const keyOf = (person: string, photo: string): string => `${person}\0${photo}`;

const photoCache = new PackageImageCache(PERSON_PHOTO_CACHE_BYTES);

/** Decodes the photos `refs` name, in order, up to `MAX_PERSON_PHOTOS`; what is not drawable is left out. */
export async function loadPersonPhotos(
  refs: readonly PersonPhotoRef[],
  locate: PersonPhotoLocator,
  cache: PackageImageCache = photoCache,
): Promise<PersonPhotos> {
  const photos = new Map<string, Raster>();
  for (const { person, photo } of refs.slice(0, MAX_PERSON_PHOTOS)) {
    const file: PackageImageFile | null = await locate(photo);
    if (file === null) continue;
    const result = await cache.load(file, photo);
    if (result.ok) photos.set(keyOf(person, photo), result.raster);
  }
  return { get: (person, photo) => photos.get(keyOf(person, photo)) };
}

function collect(node: SceneNode, found: Map<string, PersonPhotoRef>): void {
  if (node.type === 'text') {
    for (const run of node.runs ?? []) {
      const avatar = run.avatar;
      if (avatar !== undefined && avatar.person !== '' && avatar.photo !== '')
        found.set(keyOf(avatar.person, avatar.photo), {
          person: avatar.person,
          photo: avatar.photo,
        });
    }
  }
  if (node.type === 'frame' || node.type === 'group')
    for (const child of node.children) collect(child, found);
}

/** The distinct photos the scenes cite (a mention chip of a person with a photo file), in drawing order. */
export function personPhotoRefsOf(
  drawings: Iterable<{ readonly root: SceneNode }>,
): PersonPhotoRef[] {
  const found = new Map<string, PersonPhotoRef>();
  for (const { root } of drawings) collect(root, found);
  return [...found.values()];
}
