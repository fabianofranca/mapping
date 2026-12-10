import { createHash } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import {
  EMPTY_CATALOG,
  MAPPING_FILE,
  componentPaths,
  deserializeParsed,
  hasLoadedPackage,
  loadSpecComponents,
  projectIndex,
  referencedIconPackFilesOf,
  referencedSpecFilesOf,
  type ComponentCatalog,
  type DeserializeError,
  type DeserializeResult,
  type PeopleDirectory,
  type PeopleLookup,
  type Project,
  type Spec,
  type SpecFont,
  type SpecComponents,
  type SpecFileWarning,
  withPackIcons,
} from '../src/model';
import { resolvePath, type LoadedFont } from '../src/model/components/library';
import { ToolError } from './errors';
import {
  loadPackageImages,
  type ImageNeed,
  type PackageImageFile,
  type ImageResolver,
} from './image/packageImages';
import { createFontBook, type FontBook } from './image/textMeasurer';
import { Roots, resolveProjectFile } from './paths';
import { loadDrawingPeople, personPhotoLocator } from './people';
import { loadPersonPhotos, type PersonPhotoResolver } from './image/personPhotos';

/** How many folder levels discovery walks below each root. */
const MAX_DEPTH = 16;
/** A `mapping.json` larger than this is refused, so memory is not exhausted. */
const MAX_PROJECT_BYTES = 64 * 1024 * 1024;
const SKIPPED_DIRS: ReadonlySet<string> = new Set(['node_modules']);

/** Where a project in a folder is. */
export interface ProjectLocation {
  /** Name of the project folder: it is the `<project>` of `mapping://` references. */
  readonly name: string;
  /** Real, absolute path of the folder. */
  readonly dir: string;
  /** Root (as configured) in which the folder was found. */
  readonly root: string;
  /** Path of the folder relative to the root, with `/` (`.` if the root itself is the project). */
  readonly path: string;
}

export interface LoadedProject {
  readonly location: ProjectLocation;
  readonly project: Project;
  /** File of a version newer than the server understands: read-only. */
  readonly readOnly: boolean;
  readonly migratedFrom: number | null;
  readonly specWarnings: readonly SpecFileWarning[];
  /**
   * Components of the specializations in a folder (`specs/<id>/`, formatVersion 4), read once
   * on load. The server only uses them to measure and check (`minSize`, `get_marking_image`):
   * it never fixes or writes a drawing.
   */
  readonly catalog: ComponentCatalog;
  /**
   * Fonts that measure and draw the text of the drawing image: the built-in one and the `fonts` of the
   * libraries (files in `specs/<id>/`). Absent = only the built-in one.
   */
  readonly fonts?: FontBook;
  /**
   * The people's names the drawing reads (stage #4149, MN3): normalized email → current name, over the
   * project's profiles (own or shared) and the authors of its conversations. Read where the project is
   * loaded to draw (with the fonts); absent = nobody is known and a mention draws its email.
   */
  readonly people?: PeopleLookup;
  /** The directory behind `people` (`get_project.people`), read with it. */
  readonly peopleDirectory?: PeopleDirectory;
  /**
   * Content key of what the drawing depends on (revision, applied specializations, component texts and
   * fonts), built on load: `mcp/drawings.ts` memoizes the instantiation by it. Absent = no memo
   * (also when the load skipped the fonts, as `list_projects` does).
   */
  readonly drawingKey?: string;
  /**
   * The resolver a drawing of this project reads its package images with, when they are not the project
   * copy on disk: the preview of a batch or a proposal that brings a package (stage #2966). Absent = the
   * project copy (`packageImageResolver(roots, loaded)`).
   */
  readonly packageImages?: ImageResolver;
}

async function isProjectDir(dir: string): Promise<boolean> {
  try {
    return (await stat(join(dir, MAPPING_FILE))).isFile();
  } catch {
    return false;
  }
}

function locationOf(dir: string, realRoot: string, root: string): ProjectLocation {
  const rel = relative(realRoot, dir).split(sep).join('/');
  return { name: basename(dir), dir, root, path: rel === '' ? '.' : rel };
}

async function walk(
  dir: string,
  realRoot: string,
  root: string,
  depth: number,
  found: Map<string, ProjectLocation>,
): Promise<void> {
  if (await isProjectDir(dir)) {
    if (!found.has(dir)) found.set(dir, locationOf(dir, realRoot, root));
    return;
  }
  if (depth >= MAX_DEPTH) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    // Folder without read permission: not a reachable project, the search goes on in the others.
    return;
  }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    // `isDirectory()` is false for symbolic links: the search never follows them.
    if (
      !entry.isDirectory() ||
      entry.name.startsWith('.') ||
      SKIPPED_DIRS.has(entry.name)
    ) {
      continue;
    }
    await walk(join(dir, entry.name), realRoot, root, depth + 1, found);
  }
}

/** Folders with `mapping.json` below the roots (any depth, up to `MAX_DEPTH`), in path order. */
export async function discoverProjects(roots: Roots): Promise<ProjectLocation[]> {
  return [...(await roots.perCall('discoverProjects', () => discover(roots)))];
}

async function discover(roots: Roots): Promise<ProjectLocation[]> {
  const found = new Map<string, ProjectLocation>();
  const reals = await roots.realRoots();
  for (const [index, realRoot] of reals.entries()) {
    if (realRoot === null) continue;
    await walk(realRoot, realRoot, roots.roots[index]!, 0, found);
  }
  return [...found.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
}

function looksLikePath(query: string): boolean {
  return query === '.' || isAbsolute(query) || /[\\/]/.test(query);
}

/**
 * Finds the project from what the agent gave: the folder name (at any depth of the
 * roots), the path relative to a root (`apps/signup`) or the absolute path inside them.
 * A name repeated in two folders returns the candidates and asks for the path.
 */
export async function findProject(roots: Roots, query: string): Promise<ProjectLocation> {
  const wanted = query.trim();
  if (wanted === '') throw new ToolError('invalid-project', 'give the project');
  if (looksLikePath(wanted)) {
    // With several roots, the first one in which the path really is a project applies.
    for (const inside of await roots.resolveExistingAll(wanted)) {
      if (await isProjectDir(inside.real)) {
        return locationOf(inside.real, inside.realRoot, inside.root);
      }
    }
    throw new ToolError(
      'project-not-found',
      `the folder is not a Mapping project (no ${MAPPING_FILE}): ${wanted}`,
      { project: wanted },
    );
  }

  const all = await discoverProjects(roots);
  let matches = all.filter((l) => l.name === wanted);
  if (matches.length === 0) {
    matches = all.filter((l) => l.name.toLowerCase() === wanted.toLowerCase());
  }
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new ToolError(
      'ambiguous-project',
      `there is more than one project named "${wanted}": give the path`,
      { project: wanted, candidates: matches.map((l) => ({ path: l.path, dir: l.dir })) },
    );
  }
  throw new ToolError('project-not-found', `project not found: ${wanted}`, {
    project: wanted,
    available: all.slice(0, 20).map((l) => l.name),
    hint: 'use list_projects to see the projects in the roots',
  });
}

function describeError(error: DeserializeError): string {
  switch (error.code) {
    case 'invalid-json':
      return 'the mapping.json is not valid JSON';
    case 'invalid-schema':
      return `the mapping.json does not follow the format: ${error.details.slice(0, 400)}`;
    case 'unsupported-version':
      return `unsupported schema version: ${String(error.version)}`;
    case 'missing-migration':
      return `there is no migration from version ${error.from}`;
    case 'invariant-violation': {
      // The same list the app shows (the full one goes in `reason.issues`).
      const shown = error.issues.slice(0, 20).map((i) => {
        const name = i.name === undefined ? '' : ` "${i.name}"`;
        return `${i.code} (${i.entity} ${i.id}${name})`;
      });
      const more = error.issues.length > shown.length ? '; …' : '';
      return `the mapping.json violates ${error.issues.length} model rule(s): ${shown.join('; ')}${more}`;
    }
  }
}

/**
 * Where a project's files are read from: the working folder (the default) or a git commit (`get_project_at`,
 * stage #3229). `text` is the file's text or `null` when it is not there; `stamp` is a key that changes
 * whenever the file's content could (`null` = unreadable or absent), so the interpreted `specs/` files can be
 * cached. A commit never changes, so its stamp is the commit and the path.
 */
export interface ProjectReader {
  text(file: string): Promise<string | null>;
  stamp(file: string): Promise<string | null>;
}

/** The reader of a project's working folder: what every tool but `get_project_at` reads. */
export function folderReader(roots: Roots, dir: string): ProjectReader {
  return {
    text: (file) => readText(roots, dir, file),
    stamp: async (file) => (await fileStamp(roots, dir, file))?.stamp ?? null,
  };
}

export async function readText(
  roots: Roots,
  dir: string,
  file: string,
): Promise<string | null> {
  const real = await resolveProjectFile(roots, dir, file);
  if (real === null) return null;
  if ((await stat(real)).size > MAX_PROJECT_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${file}`);
  }
  return readFile(real, 'utf8');
}

/**
 * Process cache (decision 7 of the stage): the result of interpreting `specs/` files holds
 * while the path, size and `mtime` of each one do not change; a file replaced on disk
 * changes the key. Keeps at most `MAX_CACHED` results (the oldest leaves first).
 */
const MAX_CACHED = 32;

class StampCache<T> {
  private readonly entries = new Map<string, T>();

  get(key: string): T | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > MAX_CACHED) {
      this.entries.delete(this.entries.keys().next().value!);
    }
  }
}

const catalogCache = new StampCache<SpecComponents>();
const fontCache = new StampCache<FontBook>();

/** Real path, size and `mtime` of a project file; `null` if it does not exist or cannot be read. */
export async function fileStamp(
  roots: Roots,
  dir: string,
  file: string,
): Promise<{ real: string; size: number; stamp: string } | null> {
  try {
    const real = await resolveProjectFile(roots, dir, file);
    if (real === null) return null;
    const { size, mtimeMs } = await stat(real);
    return { real, size, stamp: `${real}:${size}:${mtimeMs}` };
  } catch {
    // Unreadable: without a key, the cache does not apply and the read falls into the usual handling.
    return null;
  }
}

/** The native sha1 of a text, in hex (stage #4074, decision 9). */
export const sha1 = (text: string): string =>
  createHash('sha1').update(text).digest('hex');

/** `digest(spec)` by `Spec` object: the parse cache keeps the object stable, so the `JSON.stringify` runs once (decision 10). */
const digests = new WeakMap<Spec, string>();
const digest = (spec: Spec): string => {
  let found = digests.get(spec);
  if (found === undefined) {
    found = sha1(JSON.stringify(spec));
    digests.set(spec, found);
  }
  return found;
};

/** The components of a specialization in a folder: from the cache, or read and interpreted. */
async function loadSpecCatalog(
  reader: ProjectReader,
  applied: Project['specializations'][number],
  spec: Spec,
  onDisk: (path: string) => string = (path) => path,
): Promise<SpecComponents> {
  const paths = componentPaths(spec, applied.file);
  const stamps = await Promise.all(paths.map((path) => reader.stamp(onDisk(path))));
  const key = [
    digest(spec),
    applied.file,
    applied.version,
    ...stamps.map((s) => s ?? '-'),
  ].join('|');
  const cached = catalogCache.get(key);
  if (cached !== undefined) return cached;
  const texts = new Map<string, string>();
  let complete = true;
  for (const [i, path] of paths.entries()) {
    try {
      const text = await reader.text(onDisk(path));
      if (text !== null) texts.set(path, text);
      else if (stamps[i] !== null) complete = false;
    } catch {
      // Unreadable or too-large file: the type is left without a component (a catalog problem).
      complete = false;
    }
  }
  const loaded = loadSpecComponents(spec, applied.file, applied.version, (path) =>
    texts.get(path),
  );
  // Only a complete load is kept (#2815): a transient read failure must not stick while the stamps hold.
  if (complete) catalogCache.set(key, loaded);
  return loaded;
}

/**
 * Reads the component files of each specialization in a folder and builds the catalog. `onDisk` maps
 * the path of a component file (`specs/<folder>/…`) to where it is read in the project folder: the
 * identity by default; a render preview points the package a proposal brings to `proposals/<id>/…`.
 */
export function loadCatalog(
  roots: Roots,
  dir: string,
  project: Project,
  onDisk?: (path: string) => string,
): Promise<ComponentCatalog> {
  return loadCatalogFrom(folderReader(roots, dir), project, onDisk);
}

/** `loadCatalog` over any reader (the working folder or a commit). */
async function loadCatalogFrom(
  reader: ProjectReader,
  project: Project,
  onDisk?: (path: string) => string,
): Promise<ComponentCatalog> {
  const catalog = new Map<string, SpecComponents>();
  for (const applied of project.specializations) {
    const { spec } = applied;
    if (!spec || spec.formatVersion < 4) continue;
    catalog.set(applied.id, await loadSpecCatalog(reader, applied, spec, onDisk));
  }
  return catalog.size === 0 ? EMPTY_CATALOG : catalog;
}

/** Largest font file read (the rest falls back to the built-in font). */
export const MAX_FONT_BYTES = 8 * 1024 * 1024;

interface FontFile {
  readonly entry: SpecFont;
  readonly path: string;
  readonly real: string;
  readonly stamp: string;
}

/** The declared fonts (`fonts`) of the applied specializations that exist in the project's copy. */
async function fontFiles(
  roots: Roots,
  dir: string,
  project: Project,
): Promise<FontFile[]> {
  const files: FontFile[] = [];
  for (const applied of project.specializations) {
    for (const entry of applied.spec?.fonts ?? []) {
      const path = resolvePath(applied.file, entry.file);
      const found = await fileStamp(roots, dir, path);
      if (found === null || found.size > MAX_FONT_BYTES) continue;
      files.push({ entry, path, real: found.real, stamp: found.stamp });
    }
  }
  return files;
}

/** The `fonts` of the applied specializations, with the bytes read from the project's copy. */
async function loadFontBook(
  roots: Roots,
  dir: string,
  project: Project,
): Promise<FontBook> {
  const files = await fontFiles(roots, dir, project);
  if (files.length === 0) return createFontBook([]);
  const key = files
    .map((f) => `${f.stamp}|${f.entry.family}|${f.entry.weight ?? 400}|${f.entry.style}`)
    .join('\n');
  const cached = fontCache.get(key);
  if (cached !== undefined) return cached;
  const loaded: LoadedFont[] = [];
  for (const { entry, path, real } of files) {
    try {
      const bytes = await readFile(real);
      loaded.push({
        family: entry.family,
        weight: String(entry.weight ?? 400),
        style: entry.style === 'italic' ? 'italic' : 'normal',
        path,
        bytes: new Uint8Array(bytes).buffer as ArrayBuffer,
      });
    } catch {
      // Unreadable font: the built-in one applies.
    }
  }
  const book = createFontBook(loaded);
  fontCache.set(key, book);
  return book;
}

/** Finds the file of a package image by its project-relative path (`specs/<id>/images/…`); `null` = not there. */
export type PackageImageLocator = (path: string) => Promise<PackageImageFile | null>;

/**
 * Finds the package images of `loaded`'s applied specializations (`specs/<id>/<path>`) and decodes them:
 * cached by stamp, refused beyond the limits of decision 12 of stage #1903 (`mcp/image/packageImages.ts`).
 * By default a file is the project copy on disk, with the file stamps of `fileStamp` (like the fonts);
 * `locate` (the preview of a batch or a proposal, stage #2966) reads it elsewhere first. The decoding is on
 * demand, only for the images a drawing cites; the drawing key does not count them because the
 * instantiation never reads the pixels.
 */
export function packageImageResolver(
  roots: Roots,
  loaded: LoadedProject,
  locate: PackageImageLocator = (path) => fileStamp(roots, loaded.location.dir, path),
): ImageResolver {
  return async (refs) => {
    const needs: ImageNeed[] = [];
    const specs = projectIndex(loaded.project).specializations;
    for (const { specId, asset } of refs) {
      const applied = specs.get(specId);
      // Only a specialization with a loaded spec and a folder package has images, like the app.
      const found =
        applied === undefined || !hasLoadedPackage(applied)
          ? null
          : await locate(resolvePath(applied.file, asset));
      needs.push({ specId, asset, file: found });
    }
    return loadPackageImages(needs);
  };
}

/** The resolver a drawing of `loaded` reads its package images with: the preview's (`packageImages`) or the project copy. */
export function drawingImageResolver(roots: Roots, loaded: LoadedProject): ImageResolver {
  return loaded.packageImages ?? packageImageResolver(roots, loaded);
}

/**
 * The resolver a drawing of `loaded` reads its people's photos with (stage #4537, C4): the files of the people folder
 * of `loadProjectPeople`, decoded and cached by stamp. The previews of a batch or a proposal use it too, since the
 * photos live in the project, not in the batch.
 */
export function drawingPhotoResolver(
  roots: Roots,
  loaded: LoadedProject,
): PersonPhotoResolver {
  const locate = personPhotoLocator(roots, loaded.location);
  return (refs) => loadPersonPhotos(refs, locate);
}

/** The hash of each component file, by path, size and `mtime` (P4: `loadProject` no longer rereads every load). */
const hashCache = new StampCache<string>();

/** The text of each component file of the applied specializations (hashed; unreadable = `-`). */
async function componentHashes(
  roots: Roots,
  dir: string,
  project: Project,
): Promise<string[]> {
  const hashes: string[] = [];
  for (const applied of project.specializations) {
    const { spec } = applied;
    if (!spec || spec.formatVersion < 4) continue;
    for (const path of componentPaths(spec, applied.file)) {
      hashes.push(`${path}=${await componentHash(roots, dir, path)}`);
    }
  }
  return hashes;
}

async function componentHash(roots: Roots, dir: string, path: string): Promise<string> {
  try {
    const found = await fileStamp(roots, dir, path);
    const cached = found === null ? undefined : hashCache.get(found.stamp);
    if (cached !== undefined) return cached;
    const text = await readText(roots, dir, path);
    const hash = text === null ? '-' : sha1(text);
    if (found !== null && text !== null) hashCache.set(found.stamp, hash);
    return hash;
  } catch {
    return '-';
  }
}

/**
 * The drawing key: revision, the hash of `mapping.json` and of the `specs/` copies, `id@version` of the specializations, the hash of the components' text and the
 * fonts' file stamps (path, size and `mtime`: the bytes are read only once, by the font cache).
 */
async function drawingKeyOf(
  roots: Roots,
  dir: string,
  project: Project,
  contentHash: string,
  peopleKey: string,
): Promise<string> {
  const specs = project.specializations.map((s) => `${s.id}@${s.version}`);
  const components = await componentHashes(roots, dir, project);
  const fonts = (await fontFiles(roots, dir, project)).map((f) => `${f.path}:${f.stamp}`);
  return [
    project.revision,
    contentHash,
    specs.join(','),
    components.join(','),
    fonts.join(','),
    sha1(peopleKey),
  ].join('|');
}

/** Projects `loadProject` keyed: a `LoadedProject` with another `project` spread in has no valid key. */
const keyedProjects = new WeakMap<Project, string>();

/** The key of `loaded`'s drawing, or `undefined` when its project is not the one that was keyed. */
export function drawingKeyOfLoaded(loaded: LoadedProject): string | undefined {
  const key = loaded.drawingKey;
  return key !== undefined && keyedProjects.get(loaded.project) === key ? key : undefined;
}

export interface LoadOptions {
  /** Interprets the fonts of the libraries (default). `false` in tools that only count (`list_projects`). */
  readonly fonts?: boolean;
  /** Reads the libraries' components (default). `false` gives `EMPTY_CATALOG` (`list_projects` only counts). */
  readonly catalog?: boolean;
  /**
   * Reads `mapping.json` and the `specs/` files from here instead of the working folder (`get_project_at`
   * reads a commit). With a reader the fonts are not loaded and the drawing has no key (nothing is memoized
   * by revision): the project is a snapshot to read, not one to draw.
   */
  readonly reader?: ProjectReader;
}

/** What was interpreted: the model and the hash of the files it came from (`mapping.json` and the `specs/` copies). */
interface Parsed {
  readonly result: DeserializeResult;
  readonly contentHash: string;
  /** The `specs/` copies read, by file (`null`: not there), with `mapping.json`'s text what a cache hit compares. */
  readonly specs: ReadonlyMap<string, string | null>;
}

/**
 * Interprets the `mapping.json` once: the JSON serves to find the `specs/` copies to read and the
 * model (`deserializeParsed`).
 */
async function parseMapping(reader: ProjectReader, text: string): Promise<Parsed> {
  const specs = new Map<string, string>();
  const read = new Map<string, string | null>();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return {
      result: { ok: false, error: { code: 'invalid-json' } },
      contentHash: '',
      specs: read,
    };
  }
  for (const file of referencedSpecFilesOf(raw)) {
    const specText = await reader.text(file);
    read.set(file, specText);
    if (specText !== null) specs.set(file, specText);
  }
  const packs = await readPackTexts(reader, referencedIconPackFilesOf(raw), read);
  const contentHash = [
    sha1(text),
    ...[...specs, ...packs].map(([file, t]) => `${file}:${sha1(t)}`),
  ].join(',');
  const parsed = deserializeParsed(raw, undefined, specs);
  // A missing or invalid pack file leaves that pack with `icons: null` (like a missing `specs/` copy: it still opens).
  const result = parsed.ok
    ? { ...parsed, project: withPackIcons(parsed.project, packs) }
    : parsed;
  return { result, contentHash, specs: read };
}

/** A pack file is exactly `icons/<id>.json`: nothing else a `mapping.json` cites is read as one. */
const PACK_FILE_RE = /^icons\/[a-z0-9][a-z0-9-]*\.json$/;

/**
 * The text of each pack file that is in the project folder (the reader refuses a `..`, absolute or linked-out
 * path). Each one read is also recorded in `read` (`null`: not there), so a cache hit compares the packs too.
 */
async function readPackTexts(
  reader: ProjectReader,
  files: readonly string[],
  read: Map<string, string | null>,
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const file of files) {
    if (!PACK_FILE_RE.test(file)) continue;
    const text = await reader.text(file);
    read.set(file, text);
    if (text !== null) texts.set(file, text);
  }
  return texts;
}

/** What `readParsed` returns and the parse cache keeps: a project that loaded, with the texts it came from. */
interface ParsedProject {
  readonly result: Extract<DeserializeResult, { ok: true }>;
  readonly contentHash: string;
  readonly text: string;
  readonly specs: ReadonlyMap<string, string | null>;
}

/** Projects the parse cache holds (stage #4074, decision 8): the least recently used leaves first. */
const PARSE_CACHE_SIZE = 8;
/** By the project's real folder; `Map` order is the use order (oldest first). Only the working-folder reader uses it. */
const parseCache = new Map<string, ParsedProject>();
/** The parse under way for a folder: loads of the same `mapping.json` text share it. */
const parsesInFlight = new Map<
  string,
  { text: string; promise: Promise<ParsedProject> }
>();

/** Every `specs/` copy `entry` named read again and equal to the cached text (`===`; a missing one still missing): the hit is the text, not a stamp. */
async function specsUnchanged(
  reader: ProjectReader,
  entry: ParsedProject,
): Promise<boolean> {
  const texts = await Promise.all(
    [...entry.specs.keys()].map((file) => reader.text(file)),
  );
  return [...entry.specs.values()].every((cached, i) => texts[i] === cached);
}

/** Puts `entry` last in the use order and keeps at most `PARSE_CACHE_SIZE`. */
function remember(dir: string, entry: ParsedProject): void {
  parseCache.delete(dir);
  parseCache.set(dir, entry);
  while (parseCache.size > PARSE_CACHE_SIZE) {
    const oldest = parseCache.keys().next();
    if (oldest.done === true) break;
    parseCache.delete(oldest.value);
  }
}

/** Parses `text`, throwing `invalid-project` when it does not load; a failure is never cached. */
async function parseProject(
  reader: ProjectReader,
  location: ProjectLocation,
  text: string,
): Promise<ParsedProject> {
  const { result, contentHash, specs } = await parseMapping(reader, text);
  if (!result.ok) {
    throw new ToolError('invalid-project', describeError(result.error), {
      project: location.name,
      reason: result.error,
    });
  }
  return { result, contentHash, text, specs };
}

/**
 * The parse of the working folder's project, from the cache when `mapping.json`'s text and every `specs/`
 * copy are equal to the cached ones, and shared with a load already parsing the same text (decisions 6 to 8).
 */
async function parseCached(
  reader: ProjectReader,
  location: ProjectLocation,
  text: string,
): Promise<ParsedProject> {
  const dir = location.dir;
  const cached = parseCache.get(dir);
  if (cached?.text === text && (await specsUnchanged(reader, cached))) {
    remember(dir, cached);
    return cached;
  }
  // From here to `parsesInFlight.set` nothing is awaited: two loads cannot both start a parse.
  const flying = parsesInFlight.get(dir);
  if (flying?.text === text) {
    const shared = await flying.promise;
    if (await specsUnchanged(reader, shared)) return shared;
    const reparsed = await parseProject(reader, location, text);
    remember(dir, reparsed);
    return reparsed;
  }
  const promise = parseProject(reader, location, text);
  const entry = { text, promise };
  parsesInFlight.set(dir, entry);
  try {
    const parsed = await promise;
    remember(dir, parsed);
    return parsed;
  } finally {
    if (parsesInFlight.get(dir) === entry) parsesInFlight.delete(dir);
  }
}

/** The text of the project's `mapping.json` through a reader, or `null` when it is not there. */
export function readMappingText(reader: ProjectReader): Promise<string | null> {
  return reader.text(MAPPING_FILE);
}

/**
 * The text of `mapping.json` (the caller's, or read), interpreted; `invalid-project` when it cannot be read or does not load.
 * Only the working-folder reader uses the parse cache: `cache` is false for another reader (`get_project_at`).
 */
async function readParsed(
  reader: ProjectReader,
  location: ProjectLocation,
  given: string | undefined,
  cache: boolean,
): Promise<{ result: Extract<DeserializeResult, { ok: true }>; contentHash: string }> {
  const text = given ?? (await reader.text(MAPPING_FILE));
  if (text === null) {
    throw new ToolError(
      'invalid-project',
      `could not read ${MAPPING_FILE} of ${location.name}`,
      { project: location.name },
    );
  }
  const { result, contentHash } = cache
    ? await parseCached(reader, location, text)
    : await parseProject(reader, location, text);
  return { result, contentHash };
}

/** Reads the project from the folder: `mapping.json` and the `specs/` copies, validated by `src/model/`. */
export async function loadProject(
  roots: Roots,
  location: ProjectLocation,
  /** The text of `mapping.json` already read by the caller (does not read again). */
  given?: string,
  options: LoadOptions = {},
): Promise<LoadedProject> {
  const reader = options.reader ?? folderReader(roots, location.dir);
  const { result, contentHash } = await readParsed(
    reader,
    location,
    given,
    options.reader === undefined,
  );
  const catalog =
    options.catalog === false
      ? EMPTY_CATALOG
      : await loadCatalogFrom(reader, result.project);
  // A snapshot from another reader (a commit) has no fonts and no drawing key: nothing is memoized by revision.
  const drawing =
    options.fonts !== false && options.reader === undefined
      ? await drawingParts(roots, location, result.project, contentHash)
      : {};
  return {
    location,
    project: result.project,
    readOnly: result.readOnly,
    migratedFrom: result.migratedFrom,
    specWarnings: result.specWarnings,
    catalog,
    ...drawing,
  };
}

/** What a project that is loaded to draw carries: the drawing key, the fonts and the people's names (stage #4149, MN3). */
async function drawingParts(
  roots: Roots,
  location: ProjectLocation,
  project: Project,
  contentHash: string,
): Promise<Pick<LoadedProject, 'drawingKey' | 'fonts' | 'people' | 'peopleDirectory'>> {
  const people = await loadDrawingPeople(roots, location);
  const drawingKey = await drawingKeyOf(
    roots,
    location.dir,
    project,
    contentHash,
    people.key,
  );
  keyedProjects.set(project, drawingKey);
  return {
    drawingKey,
    fonts: await loadFontBook(roots, location.dir, project),
    people: people.lookup,
    peopleDirectory: people.directory,
  };
}
