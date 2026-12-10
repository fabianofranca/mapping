import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import {
  SHARED_LINK_FILE,
  SHARED_MARKER_FILE,
  PEOPLE_DIR,
  parsePersonText,
  parseSharedLinkText,
  parseSharedMarkerText,
  peopleDirectory,
  peopleLookupOf,
  type PeopleLookup,
  type Person,
  type PeopleDirectory,
} from '../src/model';
import { isWithin, resolveProjectFile, type Roots } from './paths';
import { fileStamp, readText, type ProjectLocation } from './projects';
import type { DiskImageFile } from './image/packageImages';
import type { PersonPhotoLocator } from './image/personPhotos';
import { listStoredThreads } from './threadStore';

// The people of a project (stage #4378, SF6, decisions 36 and 37). READ ONLY: this module reads the
// project's `shared.json`, the marker of the shared folder it declares and the `people/*.json` of
// the project or of that folder, never a photo, and writes nothing. The shared folder is the second
// exception to "only inside the roots" (`docs/MCP.md`, "Roots"): it is read only when its real path
// is inside the client's working directory (`Roots.workDir`), like the external `.md`
// (`docFiles.ts`); a link that leaves it is not followed and nothing is read there.

type Json = Record<string, unknown>;

/** A person file or marker larger than this is skipped (a person file is a few hundred bytes). */
const MAX_PEOPLE_FILE_BYTES = 256 * 1024;
/** The most person files read from one folder. */
const MAX_PEOPLE_FILES = 2000;

export type SharedNotFoundReason = 'missing' | 'other-id' | 'outside-working-directory';

/** What the declaration led to: the folder found, or why not. */
export interface SharedReport {
  /** The declared path from the project folder, as written in `shared.json`. */
  readonly path: string;
  readonly status: 'found' | 'not-found';
  /** Where the folder was found, relative to the working directory (`/`); `null` when not found. */
  readonly folder: string | null;
  /** Found by the search above the project, not at the declared path. */
  readonly fallback: boolean;
  /** Only when not found. */
  readonly reason?: SharedNotFoundReason;
  /** Only when not found. */
  readonly hint?: string;
}

export interface LoadedPeople {
  readonly source: 'shared' | 'project';
  /** `null` when the project has no valid declaration. */
  readonly shared: SharedReport | null;
  /** The people the project uses, by name; `[]` when the declared folder was not found. */
  readonly people: readonly Person[];
  /** The directory over `people` (the lookups by email). */
  readonly directory: PeopleDirectory;
  /** Person files skipped for being invalid, unreadable or too large. */
  readonly invalid: number;
  /** `shared-link-invalid` when `shared.json` exists and cannot be read. */
  readonly warnings: readonly Json[];
}

const NOT_FOUND_HINT =
  'check "Path from the project" in the app\'s Settings (the path is relative to the project folder, and the shared folder must be inside the folder the agent works in)';

// ---------------------------------------------------------------------------
// Reading person files

interface Collected {
  readonly people: Person[];
  invalid: number;
}

function addPerson(into: Collected, text: string | null): void {
  const parsed = text === null ? null : parsePersonText(text);
  if (parsed?.ok === true) into.people.push(parsed.person);
  else into.invalid++;
}

/** The `.json` files (not links, not hidden) directly inside a real folder, sorted. */
async function personFiles(realDir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(realDir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json') && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort()
    .slice(0, MAX_PEOPLE_FILES);
}

async function readSmall(real: string): Promise<string | null> {
  try {
    const info = await stat(real);
    if (!info.isFile() || info.size > MAX_PEOPLE_FILE_BYTES) return null;
    return await readFile(real, 'utf8');
  } catch {
    return null;
  }
}

/** The project's own `people/`, through the project-file checks (inside the roots). */
async function readOwnPeople(
  roots: Roots,
  location: ProjectLocation,
): Promise<Collected> {
  const collected: Collected = { people: [], invalid: 0 };
  const realDir = await resolveProjectFile(roots, location.dir, PEOPLE_DIR).catch(
    () => null,
  );
  if (realDir === null) return collected;
  for (const name of await personFiles(realDir)) {
    const real = await resolveProjectFile(
      roots,
      location.dir,
      `${PEOPLE_DIR}/${name}`,
    ).catch(() => null);
    addPerson(collected, real === null ? null : await readSmall(real));
  }
  return collected;
}

/** The shared folder's `people/`: every file's real path must stay inside the working directory. */
async function readSharedPeople(realShared: string, workDir: string): Promise<Collected> {
  const collected: Collected = { people: [], invalid: 0 };
  const realDir = await realpath(join(realShared, PEOPLE_DIR)).catch(() => null);
  if (realDir === null || !isWithin(workDir, realDir)) return collected;
  for (const name of await personFiles(realDir)) {
    const real = await realpath(join(realDir, name)).catch(() => null);
    addPerson(
      collected,
      real !== null && isWithin(workDir, real) ? await readSmall(real) : null,
    );
  }
  return collected;
}

// ---------------------------------------------------------------------------
// Finding the shared folder

type Probe =
  | { readonly status: 'found'; readonly real: string }
  | { readonly status: SharedNotFoundReason };

/** Does `folder` (as a path) hold the marker with `id`, inside the working directory? */
async function probeFolder(folder: string, id: string, workDir: string): Promise<Probe> {
  const real = await realpath(folder).catch(() => null);
  if (real === null) return { status: 'missing' };
  if (!isWithin(workDir, real)) return { status: 'outside-working-directory' };
  const markerReal = await realpath(join(real, SHARED_MARKER_FILE)).catch(() => null);
  if (markerReal === null || !isWithin(workDir, markerReal)) return { status: 'missing' };
  const text = await readSmall(markerReal);
  const marker = text === null ? null : parseSharedMarkerText(text);
  if (marker?.ok !== true) return { status: 'missing' };
  return marker.marker.id === id ? { status: 'found', real } : { status: 'other-id' };
}

/** From the project's parent folder up to the working directory: the first `shared/` with the id. */
async function searchAbove(
  location: ProjectLocation,
  id: string,
  workDir: string,
): Promise<string | null> {
  let current = dirname(location.dir);
  while (isWithin(workDir, current)) {
    const probe = await probeFolder(join(current, 'shared'), id, workDir);
    if (probe.status === 'found') return probe.real;
    const parent = dirname(current);
    if (parent === current || current === workDir) break;
    current = parent;
  }
  return null;
}

function folderLabel(workDir: string, real: string): string {
  const rel = relative(workDir, real);
  return rel === '' ? '.' : rel.split(sep).join('/');
}

async function realWorkDir(roots: Roots): Promise<string> {
  return realpath(roots.workDir).catch(() => resolve(roots.workDir));
}

function notFound(path: string, reason: SharedNotFoundReason): SharedReport {
  return {
    path,
    status: 'not-found',
    folder: null,
    fallback: false,
    reason,
    hint: NOT_FOUND_HINT,
  };
}

async function followDeclaration(
  roots: Roots,
  location: ProjectLocation,
  link: { readonly id: string; readonly path: string },
): Promise<{ report: SharedReport; people: Collected }> {
  const workDir = await realWorkDir(roots);
  const direct = await probeFolder(resolve(location.dir, link.path), link.id, workDir);
  if (direct.status === 'found') return shared(link, workDir, direct.real, false);
  const found = await searchAbove(location, link.id, workDir);
  if (found !== null) return shared(link, workDir, found, true);
  return {
    report: notFound(link.path, direct.status),
    people: { people: [], invalid: 0 },
  };
}

async function shared(
  link: { readonly path: string },
  workDir: string,
  real: string,
  fallback: boolean,
): Promise<{ report: SharedReport; people: Collected }> {
  return {
    report: {
      path: link.path,
      status: 'found',
      folder: folderLabel(workDir, real),
      fallback,
    },
    people: await readSharedPeople(real, workDir),
  };
}

// ---------------------------------------------------------------------------
// The loader

function assemble(
  source: LoadedPeople['source'],
  shared: SharedReport | null,
  collected: Collected,
  warnings: readonly Json[],
): LoadedPeople {
  const directory = peopleDirectory(collected.people, []);
  return {
    source,
    shared,
    people: directory.profiles,
    directory,
    invalid: collected.invalid,
    warnings,
  };
}

type LinkRead =
  | { readonly kind: 'none' }
  | { readonly kind: 'invalid'; readonly message: string }
  | { readonly kind: 'valid'; readonly id: string; readonly path: string };

async function readLink(roots: Roots, location: ProjectLocation): Promise<LinkRead> {
  let text: string | null;
  try {
    text = await readText(roots, location.dir, SHARED_LINK_FILE);
  } catch (error) {
    return {
      kind: 'invalid',
      message: error instanceof Error ? error.message : String(error),
    };
  }
  if (text === null) return { kind: 'none' };
  const parsed = parseSharedLinkText(text);
  if (!parsed.ok)
    return { kind: 'invalid', message: parsed.errors.slice(0, 5).join('; ') };
  return { kind: 'valid', id: parsed.link.id, path: parsed.link.path };
}

/**
 * The people a project uses. Without `shared.json` (or with an invalid one, which adds the
 * `shared-link-invalid` warning) they are the project's own `people/`; with a valid declaration they
 * are the shared folder's, or none when the folder is not found (the report says why). Never throws
 * for a bad file: the unreadable ones are counted in `invalid`.
 */
export async function loadProjectPeople(
  roots: Roots,
  location: ProjectLocation,
): Promise<LoadedPeople> {
  const link = await readLink(roots, location);
  if (link.kind === 'valid') {
    const followed = await followDeclaration(roots, location, link);
    return assemble('shared', followed.report, followed.people, []);
  }
  const warnings: Json[] =
    link.kind === 'invalid'
      ? [
          {
            code: 'shared-link-invalid',
            message: `shared.json is ignored (${link.message}); the project's own people/ is used`,
          },
        ]
      : [];
  return assemble('project', null, await readOwnPeople(roots, location), warnings);
}

/** What a drawing of the project reads about its people: the lookup of names and the directory behind it. */
export interface DrawingPeople {
  readonly directory: PeopleDirectory;
  /** Normalized email → the person's current name (`peopleLookupOf`), as the app's drawing reads it. */
  readonly lookup: PeopleLookup;
  /** A short text that changes when a name the drawing shows does (the drawing key's part). */
  readonly key: string;
}

/**
 * The people a drawing needs (stage #4149, MN3): the profiles (own or shared folder) and the authors who appear
 * only in conversations (a mention of one draws the name the conversation stored), like the app's directory.
 * Never throws for a bad file.
 */
export async function loadDrawingPeople(
  roots: Roots,
  location: ProjectLocation,
): Promise<DrawingPeople> {
  const [loaded, stored] = await Promise.all([
    loadProjectPeople(roots, location),
    listStoredThreads(roots, location),
  ]);
  const directory = peopleDirectory(
    loaded.people,
    stored.threads.map((s) => s.thread),
  );
  const next = peopleLookupOf(directory);
  const key = [...next].map(([email, name]) => `${email}=${name}`).join('\n');
  // The same lookup object while no name changed, so the drawing caches (which compare it by identity) keep hitting.
  const kept = lastDrawingPeople.get(location.dir);
  if (kept?.key === key) return { directory, lookup: kept.lookup, key };
  const people = { directory, lookup: next, key };
  lastDrawingPeople.set(location.dir, people);
  return people;
}

const lastDrawingPeople = new Map<string, DrawingPeople>();

/** A photo file name as a profile writes it (`<id>.webp` or `<id>.jpg`, the id as `PERSON_ID_RE`): no folder, no leading dot. */
const PHOTO_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:webp|jpg)$/;

/** The real folder the shared declaration leads to (inside the working directory), or `null`. */
async function sharedPhotoFolder(
  roots: Roots,
  location: ProjectLocation,
  link: { readonly id: string; readonly path: string },
): Promise<{ readonly dir: string; readonly workDir: string } | null> {
  const workDir = await realWorkDir(roots);
  const direct = await probeFolder(resolve(location.dir, link.path), link.id, workDir);
  const real =
    direct.status === 'found'
      ? direct.real
      : await searchAbove(location, link.id, workDir);
  if (real === null) return null;
  const dir = await realpath(join(real, PEOPLE_DIR)).catch(() => null);
  return dir === null || !isWithin(workDir, dir) ? null : { dir, workDir };
}

async function sharedPhotoFile(
  folder: { readonly dir: string; readonly workDir: string },
  name: string,
): Promise<DiskImageFile | null> {
  try {
    const real = await realpath(join(folder.dir, name));
    if (!isWithin(folder.workDir, real)) return null;
    const info = await stat(real);
    if (!info.isFile()) return null;
    return { real, size: info.size, stamp: `${real}:${info.size}:${info.mtimeMs}` };
  } catch {
    return null;
  }
}

/**
 * Where the photos of the project's people are read from (stage #4537, C4): the people folder of
 * `loadProjectPeople` (the project's own `people/`, or the shared folder's), with the same checks (inside the roots
 * or the working directory, links not followed out). The folder is found once per locator; a name that is not a
 * profile's photo name is `null`.
 */
export function personPhotoLocator(
  roots: Roots,
  location: ProjectLocation,
): PersonPhotoLocator {
  let folder: Promise<{ dir: string; workDir: string } | null | 'own'> | undefined;
  const find = async () => {
    const link = await readLink(roots, location);
    return link.kind === 'valid' ? sharedPhotoFolder(roots, location, link) : 'own';
  };
  return async (name) => {
    if (!PHOTO_NAME.test(name)) return null;
    folder ??= find();
    const where = await folder;
    if (where === null) return null;
    if (where === 'own') return fileStamp(roots, location.dir, `${PEOPLE_DIR}/${name}`);
    return sharedPhotoFile(where, name);
  };
}
