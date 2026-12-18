import { createHash } from 'node:crypto';
import { checkpoint } from './cancel';
import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { NOTES_LIBRARY } from '../libraries/notes';
import {
  approximateMeasurer,
  buildCatalog,
  getSpecialization,
  libraryReadiness,
  parseSpecText,
  reportWithFormatChecks,
  specFileOf as specFileInPackage,
  type BundledLibrary,
  type Project,
  type Spec,
} from '../src/model';
import { auditLibrary } from '../src/model/design/audit';
import { resolvePath } from '../src/model/components/library';
import { isImagePath } from '../src/model/components/imagePath';
import { MAX_IMAGE_BYTES } from '../src/model/libraryImages';
import type { pluginIssues as PluginIssues } from './pluginChecks';
import {
  libraryProofSteps,
  validateLibrary,
  type LibraryFile,
  type LibraryIssue,
  type LibraryReport,
} from '../src/model/library';
import {
  MAX_PACKAGE_BYTES,
  MAX_PACKAGE_FILES as MODEL_PACKAGE_FILES,
  usesPackageFiles,
} from '../src/model/libraryPackage';
import { docClonesChecker, externalDocWarnings } from './docFiles';
import { ToolError } from './errors';
import { loadLibraryFont } from './image/textMeasurer';
import { hasParentSegment, isWithin, type Roots } from './paths';
import { MAX_FONT_BYTES } from './projects';

// Library package (Library stage, B2): `validate_library` reads the package FOLDER and calls
// `validateLibrary` (`src/model/library.ts`), the same function as the app and the skill. Here only
// the disk is read: `.json`/`.md`/`.js` texts (the `.js` is a format plugin, `formatVersion` 20; the server never runs it), an image (PNG, JPEG, WebP) up to 1 MB is read (its bytes are checked); an image over 1 MB is only measured; the rest becomes `binary: true` without reading the content.
// Symbolic links are never followed (the folder and the files must actually be inside the
// roots). Read-only; nothing is applied to any project.

type Json = Record<string, unknown>;

/** Files in a package folder; above this the request is refused. */
export const MAX_PACKAGE_FILES = 2000;
/** Sum of the texts read (`.json`, `.md` and `.js`). */
export const MAX_PACKAGE_TEXT_BYTES = 32 * 1024 * 1024;
/** A text larger than this does not belong to a reasonable package. */
export const MAX_TEXT_FILE_BYTES = 8 * 1024 * 1024;
/** Maximum depth of package subfolders. */
const MAX_DEPTH = 8;
/** Errors and warnings returned at once. */
export const MAX_ISSUES = 100;
/** An external-system example larger than this goes only by path (`get_component`). */
export const MAX_EXAMPLE_JSON_BYTES = 16 * 1024;

const isTextPath = (path: string): boolean => /\.(json|md|js)$/i.test(path);

interface Walked {
  readonly path: string;
  readonly real: string;
  readonly size: number;
  /**
   * What tells that a file changed (the package cache key): the modification time, the change time (a write moves it even
   * when the `mtime` is restored, as `cp -p` and `touch -r` do) and the inode (a replaced file has another one).
   */
  readonly mtimeMs: number;
  readonly ctimeMs: number;
  readonly ino: number;
}

interface WalkResult {
  readonly files: Walked[];
  /** Skipped folders (hidden, `node_modules` and beyond `MAX_DEPTH` levels), relative to the folder. */
  readonly ignored: string[];
}

/** Regular files of the folder (recursive, in path order); ignores links and hidden entries. */
async function walkFiles(dir: string): Promise<WalkResult> {
  const found: Walked[] = [];
  const ignored: string[] = [];
  const visit = async (current: string, prefix: string, depth: number) => {
    const entries = await readdir(current, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        if (entry.isDirectory()) ignored.push(path);
        continue;
      }
      const real = join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_DEPTH) await visit(real, path, depth + 1);
        else ignored.push(path);
      } else if (entry.isFile()) {
        if (found.length >= MAX_PACKAGE_FILES) {
          throw new ToolError(
            'package-too-large',
            `the package has too many files (more than ${MAX_PACKAGE_FILES})`,
            { limit: MAX_PACKAGE_FILES },
          );
        }
        const info = await stat(real);
        found.push({
          path,
          real,
          size: info.size,
          mtimeMs: info.mtimeMs,
          ctimeMs: info.ctimeMs,
          ino: info.ino,
        });
      }
    }
  };
  await visit(dir, '', 0);
  return { files: found, ignored };
}

/** How many skipped folders the warning cites by name. */
const MAX_IGNORED_LISTED = 20;

/** `ignored-paths` warning: the package has folders the read skipped (never an error). */
export function ignoredPathsIssues(ignored: readonly string[]): LibraryIssue[] {
  if (ignored.length === 0) return [];
  const shown = ignored.slice(0, MAX_IGNORED_LISTED).join(', ');
  const more =
    ignored.length > MAX_IGNORED_LISTED
      ? ` and ${ignored.length - MAX_IGNORED_LISTED} more`
      : '';
  return [
    {
      file: '',
      path: 'ignored-paths',
      message: `folders ignored while reading the package (hidden, node_modules or beyond ${MAX_DEPTH} levels): ${shown}${more}`,
      severity: 'warning',
    },
  ];
}

/**
 * A least-recently-used map of a few entries (stage #4074, decisions 18 and 19): the package cache keeps big objects
 * (a `raw` package holds its bytes, fonts included), so it holds few.
 */
class Lru<T> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly max: number) {}

  get(key: string): T | undefined {
    const found = this.entries.get(key);
    if (found !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, found);
    }
    return found;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.max)
      this.entries.delete(this.entries.keys().next().value!);
  }

  clear(): void {
    this.entries.clear();
  }
}

/** At most this many packages and this many reports are kept (the least recently used leaves first). */
const MAX_CACHED_PACKAGES = 4;

const packageCache = new Lru<ReadPackage>(MAX_CACHED_PACKAGES);
const reportCache = new Lru<LibraryReport>(MAX_CACHED_PACKAGES);
/** The design audit of a cached package (stage #5441, C2), by the package key: it only depends on the files. */
const designCache = new Lru<Json>(MAX_CACHED_PACKAGES);
/** The key a cached package was stored under: the report cache builds on it (a package built by hand has none and is never cached). */
const packageKeys = new WeakMap<ReadPackage, string>();

/**
 * A package with a file changed within this many milliseconds is read and validated on every call, never kept: a file system
 * with coarse timestamps (HFS+, FAT, some network mounts) gives the same `mtime` and `ctime` to two writes of the same size
 * in that window, so the key could not tell them apart (the "racy" entry of a git index).
 */
const RACY_MS = 2000;

const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex');

/**
 * The package key (decision 18): the real folder, the specialization file, `raw` and the path, size, `mtime` (plus the
 * `ctime` and the inode) of every file the walk found, plus the folders it skipped. The walk runs on every call, so a
 * changed file changes the key. The sizes in the key are what lets a hit skip the size limits of the read (they are
 * checked on the miss that built the entry), and the walk skips links, so `path` is the file `real` names.
 */
function packageKey(
  dir: string,
  specPath: string | undefined,
  raw: boolean,
  walked: readonly Walked[],
  ignored: readonly string[],
): string {
  const stamps = walked
    .map((f) => `${f.path}:${f.size}:${f.mtimeMs}:${f.ctimeMs}:${f.ino}`)
    .join('\n');
  return sha1(
    [dir, specPath ?? '-', raw ? 'raw' : 'text', ignored.join('\0'), stamps].join('\n'),
  );
}

/** True when a file changed (or claims to have, a clock ahead) less than `RACY_MS` ago. */
function isRacy(walked: readonly Walked[]): boolean {
  const limit = Date.now() - RACY_MS;
  return walked.some((f) => f.mtimeMs > limit || f.ctimeMs > limit);
}

/** `digest(previous)` by object: the applied copy is stable between calls, so its `JSON.stringify` runs once. */
const specDigests = new WeakMap<Spec, string>();
function specDigest(spec: Spec): string {
  let found = specDigests.get(spec);
  if (found === undefined) {
    found = sha1(JSON.stringify(spec));
    specDigests.set(spec, found);
  }
  return found;
}

/** The report cache key of a package read: the package key, the level (3 when absent) and `digest(previous)`. */
function reportKey(
  pkg: ReadPackage,
  level: 1 | 2 | 3 | undefined,
  previous: Spec | undefined,
): string | undefined {
  const base = packageKeys.get(pkg);
  if (base === undefined) return undefined;
  return `${base}|${level ?? 3}|${previous === undefined ? '-' : specDigest(previous)}`;
}

/** What `validateLibrary` and `libraryProofSteps` take for a package read. */
function libraryInput(pkg: ReadPackage, previous: Spec | undefined) {
  return {
    files: pkg.files,
    ...(pkg.specPath === undefined ? {} : { specPath: pkg.specPath }),
    ...(previous === undefined ? {} : { previous }),
  };
}

/**
 * The validator's report of a package read (decision 19): cached by the package key, the level (3 when absent) and
 * `digest(previous)`. The report is shared between calls and no caller changes it.
 */
export function packageReport(
  pkg: ReadPackage,
  level?: 1 | 2 | 3,
  previous?: Spec,
): LibraryReport {
  const run = () =>
    validateLibrary({
      ...libraryInput(pkg, previous),
      ...(level === undefined ? {} : { level }),
    });
  const key = reportKey(pkg, level, previous);
  if (key === undefined) return run();
  const cached = reportCache.get(key);
  if (cached !== undefined) return cached;
  const report = run();
  reportCache.set(key, report);
  return report;
}

/**
 * `packageReport` for a call that can be cancelled (stage #3887, decisions 1 and 3): level 3 walks the steps of
 * `libraryProofSteps` and calls `checkpoint(signal)` before each one, so a cancel stops the validation between two
 * steps (a step in progress is not interrupted). The report is the one `packageReport` gives (deep equal) and goes
 * into the same cache entry, but only once drained: a `Cancelled` thrown in the middle stores nothing. Levels 1 and 2,
 * and a call with no `signal`, are `packageReport`.
 */
export async function steppedPackageReport(
  pkg: ReadPackage,
  level: 1 | 2 | 3 | undefined,
  previous: Spec | undefined,
  signal: AbortSignal | undefined,
): Promise<LibraryReport> {
  if (signal === undefined || (level !== undefined && level < 3)) {
    return packageReport(pkg, level, previous);
  }
  const key = reportKey(pkg, 3, previous);
  const cached = key === undefined ? undefined : reportCache.get(key);
  if (cached !== undefined) {
    await checkpoint(signal);
    return cached;
  }
  const steps = libraryProofSteps(libraryInput(pkg, previous));
  for (;;) {
    await checkpoint(signal);
    if (!steps.next()) break;
  }
  const report = steps.report();
  if (key !== undefined) reportCache.set(key, report);
  return report;
}

/** Empties the package and report caches (the tests start from a cold server). */
export function clearPackageCache(): void {
  packageCache.clear();
  reportCache.clear();
  designCache.clear();
}

/** The package read from disk, ready for `validateLibrary`. */
export interface ReadPackage {
  /** Real path of the package folder. */
  readonly dir: string;
  readonly files: readonly LibraryFile[];
  /** Folders skipped on read (see `ignoredPathsIssues`). */
  readonly ignoredPaths: readonly string[];
  /** Specialization file, when the request indicated it (relative to the folder). */
  readonly specPath?: string;
  /** With `raw`: the raw content of ALL files (binaries included), by relative path. */
  readonly bytes?: ReadonlyMap<string, Uint8Array>;
}

export interface ReadPackageOptions {
  /**
   * Also reads the content of the binaries (to carry the package in a proposal). Adds the
   * limits of the app's package (`MAX_PACKAGE_FILES` and `MAX_PACKAGE_BYTES` of the model): above
   * them the app would refuse the folder.
   */
  readonly raw?: boolean;
  /** Real path already resolved (relative to the project, for example); without it, resolves `path` in the roots. */
  readonly real?: string;
}

/**
 * A binary of the package as `validateLibrary` takes it. An image up to 1 MB goes with its bytes
 * (already read when `read` is given); a larger one is not read: only its size goes, so the
 * validator can say "larger than 1 MB" without the content. Other binaries carry nothing.
 */
async function binaryEntry(
  file: Walked,
  read: Uint8Array | undefined,
): Promise<LibraryFile> {
  if (!isImagePath(file.path)) return { path: file.path, binary: true };
  if (file.size > MAX_IMAGE_BYTES) {
    return { path: file.path, binary: true, size: file.size };
  }
  const bytes = read ?? (await readFile(file.real));
  return { path: file.path, binary: true, bytes, size: bytes.length };
}

/** Reads the package folder: `path` is the folder or the specialization file inside it. */
export async function readPackage(
  roots: Roots,
  path: string,
  options: ReadPackageOptions = {},
): Promise<ReadPackage> {
  const real = options.real ?? (await roots.resolveExisting(path)).real;
  const info = await stat(real);
  let dir = real;
  let specPath: string | undefined;
  if (info.isFile()) {
    dir = dirname(real);
    specPath = basename(real);
  } else if (!info.isDirectory()) {
    throw new ToolError('not-a-file', `not a folder or a file: ${path}`, {
      path,
    });
  }
  await roots.assertInside(dir, path);
  const { files: walked, ignored } = await walkFiles(dir);
  if (options.raw) {
    const bytes = walked.reduce((sum, file) => sum + file.size, 0);
    if (walked.length > MODEL_PACKAGE_FILES || bytes > MAX_PACKAGE_BYTES) {
      throw new ToolError(
        'package-too-large',
        `the package has ${walked.length} file(s) and ${bytes} bytes: the app accepts up to ${MODEL_PACKAGE_FILES} files and ${MAX_PACKAGE_BYTES} bytes`,
        { limit: MODEL_PACKAGE_FILES, limitBytes: MAX_PACKAGE_BYTES },
      );
    }
  }
  const key = packageKey(dir, specPath, options.raw === true, walked, ignored);
  const cached = packageCache.get(key);
  if (cached !== undefined) return cached;
  const read = await readWalked(dir, specPath, walked, ignored, options);
  // A limit error threw above: only a package read whole is kept (decision 18), and not one still being written.
  if (isRacy(walked)) return read;
  packageKeys.set(read, key);
  packageCache.set(key, read);
  return read;
}

/** The file reads of `readPackage`: the part a cache hit skips. */
async function readWalked(
  dir: string,
  specPath: string | undefined,
  walked: readonly Walked[],
  ignored: readonly string[],
  options: ReadPackageOptions,
): Promise<ReadPackage> {
  const raw = new Map<string, Uint8Array>();
  let total = 0;
  const files: LibraryFile[] = [];
  for (const file of walked) {
    if (!isTextPath(file.path)) {
      if (options.raw) raw.set(file.path, await readFile(file.real));
      files.push(
        await binaryEntry(file, options.raw === true ? raw.get(file.path) : undefined),
      );
      continue;
    }
    if (file.size > MAX_TEXT_FILE_BYTES) {
      throw new ToolError('file-too-large', `file too large: ${file.path}`, {
        path: file.path,
        limit: MAX_TEXT_FILE_BYTES,
      });
    }
    total += file.size;
    if (total > MAX_PACKAGE_TEXT_BYTES) {
      throw new ToolError(
        'package-too-large',
        `the package texts add up to more than ${MAX_PACKAGE_TEXT_BYTES} bytes`,
        { limit: MAX_PACKAGE_TEXT_BYTES },
      );
    }
    const content = await readFile(file.real);
    if (options.raw) raw.set(file.path, content);
    files.push({ path: file.path, text: content.toString('utf8') });
  }
  return {
    dir,
    files,
    ignoredPaths: ignored,
    ...(specPath === undefined ? {} : { specPath }),
    ...(options.raw ? { bytes: raw } : {}),
  };
}

/** Reads and validates the file of a previous version of the specialization (wires up the version contract). */
export async function readPreviousSpec(roots: Roots, path: string): Promise<Spec> {
  const { real } = await roots.resolveExisting(path);
  const info = await stat(real);
  if (!info.isFile()) {
    throw new ToolError('not-a-file', `not a file: ${path}`, { path });
  }
  if (info.size > MAX_TEXT_FILE_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${path}`, { path });
  }
  const parsed = parseSpecText(await readFile(real, 'utf8'));
  if (!parsed.ok) {
    throw new ToolError('invalid-spec', `the previous version is invalid: ${path}`, {
      path,
      errors: parsed.errors.slice(0, 20),
    });
  }
  return parsed.spec;
}

/**
 * The text of a `.json` file inside the roots (the signature sheet of `plan_signature_import`).
 * Reads only JSON: another extension is refused before opening (the server does not read code; decision 1 of #1079).
 */
export async function readJsonFile(roots: Roots, path: string): Promise<string> {
  return readJsonText(roots, path, () => {
    throw new ToolError('signature-invalid', `the sheet must be a .json file: ${path}`, {
      path,
      hint: 'the server does not read code: extract the sheet with tools/mapping-signature.mjs (or write it by hand) and pass the .json',
    });
  });
}

/** The text of a DTCG `.json` file inside the roots (`plan_tokens_import`); another extension is `dtcg-invalid`, unread. */
export async function readDtcgFile(roots: Roots, path: string): Promise<string> {
  return readJsonText(roots, path, () => {
    throw new ToolError(
      'dtcg-invalid',
      `the DTCG document must be a .json file: ${path}`,
      {
        path,
        hint: 'pass the document as a .json file inside the roots, or inline in `content`',
      },
    );
  });
}

async function readJsonText(
  roots: Roots,
  path: string,
  refuse: () => never,
): Promise<string> {
  if (!isJsonPath(path)) refuse();
  const { real } = await roots.resolveExisting(path);
  // A `.json` symbolic link to code: also check the real path, before reading.
  if (!isJsonPath(real)) refuse();
  const info = await stat(real);
  if (!info.isFile()) {
    throw new ToolError('not-a-file', `not a file: ${path}`, { path });
  }
  if (info.size > MAX_TEXT_FILE_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${path}`, { path });
  }
  return readFile(real, 'utf8');
}

const isJsonPath = (path: string): boolean => path.toLowerCase().endsWith('.json');

/** Examples of the types plus those of the origins. */
function exampleCount(
  spec: Spec,
  types: readonly { examples?: readonly unknown[] }[],
): number {
  const own = types.reduce((sum, t) => sum + (t.examples ?? []).length, 0);
  return (
    own + (spec.origins ?? []).reduce((sum, o) => sum + (o.examples ?? []).length, 0)
  );
}

/** Summary of the specialization (counts of what it declares). */
export function libraryCounts(spec: Spec): Json {
  const types = spec.layers.flatMap((layer) => layer.annotationTypes);
  return {
    components: types.filter((t) => t.component !== undefined).length,
    // The types with a component that say when to use them (`usage`); a type without it is never a problem.
    usage: types.filter((t) => t.component !== undefined && t.usage !== undefined).length,
    docs: types.filter((t) => t.doc !== undefined).length + (spec.documents ?? []).length,
    examples: exampleCount(spec, types),
    // The screen patterns the library lists (`formatVersion` 32); a library without them is never a problem.
    patterns: (spec.patterns ?? []).length,
    ...(types.some((t) => t.structural === true)
      ? { structural: types.filter((t) => t.structural === true).length }
      : {}),
    fonts: (spec.fonts ?? []).length,
    origins: (spec.origins ?? []).length,
    migrations: (spec.migrations ?? []).length,
    ...(spec.icons === undefined ? {} : { icons: spec.icons }),
    ...(spec.fileFormats === undefined || spec.fileFormats.length === 0
      ? {}
      : { fileFormats: spec.fileFormats.length }),
  };
}

export function issueView(issue: LibraryIssue): Json {
  return {
    file: issue.file,
    path: issue.path,
    message: issue.message,
    severity: issue.severity,
  };
}

async function docWarningsOf(
  roots: Roots,
  spec: Spec | undefined,
  specPath: string | undefined,
  docClones: Readonly<Record<string, string>> | undefined,
): Promise<LibraryIssue[]> {
  if (spec === undefined) return [];
  const check = await docClonesChecker(roots, docClones);
  return externalDocWarnings(spec, specPath ?? '', check);
}

/** The font files the server reads (`loadFontBook` reads the same ones). */
const isReadableFont = (path: string): boolean => /\.(ttf|otf|woff2?)$/i.test(path);

/** The specialization file of a package: the one the request names, or the only `mapping-spec` JSON. */
function specFileOf(pkg: ReadPackage): string {
  if (pkg.specPath !== undefined) return pkg.specPath;
  const found = pkg.files.filter((file) => {
    if (!file.path.toLowerCase().endsWith('.json') || file.text === undefined)
      return false;
    try {
      const json = JSON.parse(file.text) as { format?: unknown };
      return json.format === 'mapping-spec' || json.format === 'mapeador-spec';
    } catch {
      return false;
    }
  });
  return found.length === 1 ? found[0]!.path : '';
}

/** The bytes of a font file of the package, within the roots and up to `MAX_FONT_BYTES`; `null` otherwise. */
async function readFontFile(
  roots: Roots,
  dir: string,
  path: string,
): Promise<ArrayBuffer | null> {
  try {
    const real = await realpath(join(dir, path));
    const realDir = await realpath(dir).catch(() => dir);
    if (!isWithin(realDir, real) || (await roots.locate(real)) === null) return null;
    const info = await stat(real);
    if (!info.isFile() || info.size > MAX_FONT_BYTES) return null;
    const bytes = await readFile(real);
    return bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
  } catch {
    return null;
  }
}

/** The warning text of a font the server cannot lay out (`null` when it can). */
export function fontWarningText(file: string, usable: boolean): string | null {
  if (usable) return null;
  return `the MCP server cannot lay out \`${file}\`: it measures and draws with its embedded font; the app is not affected`;
}

/**
 * One warning per library font the MCP server cannot lay out (decision 3 of #2089, decisions 8 and 9 of #2121): it
 * loads each `.ttf`/`.otf`/`.woff`/`.woff2` the specialization declares with HarfBuzz. A missing, unreadable or larger
 * font is not checked here.
 */
async function fontLayoutWarnings(
  roots: Roots,
  pkg: ReadPackage,
  spec: Spec | undefined,
): Promise<LibraryIssue[]> {
  const fonts = spec?.fonts ?? [];
  if (fonts.length === 0) return [];
  const specFile = specFileOf(pkg);
  const present = new Set(pkg.files.map((file) => file.path));
  const issues: LibraryIssue[] = [];
  for (const [index, entry] of fonts.entries()) {
    const path = resolvePath(specFile, entry.file);
    if (!isReadableFont(path) || !present.has(path)) continue;
    const bytes = await readFontFile(roots, pkg.dir, path);
    const message =
      bytes === null
        ? null
        : fontWarningText(entry.file, loadLibraryFont(bytes) !== null);
    if (message === null) continue;
    issues.push({
      file: specFile,
      path: `fonts[${index}].file`,
      message,
      severity: 'warning',
    });
  }
  return issues;
}

/** The three levels over the package and, with them, the file formats' checks (they are errors: `ok` turns false). */
async function checkedLibrary(
  roots: Roots,
  pkg: ReadPackage,
  previous: Spec | undefined,
  level: 1 | 2 | 3 | undefined,
  formatChecks: typeof PluginIssues,
  signal: AbortSignal | undefined,
): Promise<LibraryReport> {
  const checked = await steppedPackageReport(pkg, level, previous, signal);
  // The file formats' checks (QuickJS plugins and their examples) are not stepped: one checkpoint before them.
  await checkpoint(signal);
  const specPath =
    pkg.specPath ??
    (checked.spec === undefined ? undefined : specFileInPackage(pkg.files, checked.spec));
  return reportWithFormatChecks(
    checked,
    specPath,
    (path) => readPackageFile(roots, pkg.dir, path),
    formatChecks,
  );
}

/** The readiness lines (decision 33 of #4002), reading the package's files by their path in the folder. */
function readinessOf(pkg: ReadPackage, spec: Spec): Json {
  const texts = new Map(pkg.files.map((file) => [file.path, file.text]));
  const specPath = pkg.specPath ?? specFileInPackage(pkg.files, spec) ?? '';
  return libraryReadiness(spec, specPath, (path) => texts.get(path)) as unknown as Json;
}

/**
 * The library's design audit (decision 28 of #5441): at level 3 only (the default) and only while the library has no
 * error (a library that cannot be used has no drawings worth auditing), over the package already read, with the same
 * approximate text measure the drawing proof uses. It informs: it never touches `valid`, `errors` or `warnings`.
 */
function designOf(
  pkg: ReadPackage,
  level: 1 | 2 | 3 | undefined,
  report: LibraryReport,
): { design: Json } | Record<string, never> {
  if ((level ?? 3) < 3 || report.spec === undefined || !report.ok) return {};
  const key = packageKeys.get(pkg);
  const hit = key === undefined ? undefined : designCache.get(key);
  if (hit !== undefined) return { design: hit };
  const catalog = buildCatalog(pkg.files, { proofs: false });
  const design = auditLibrary({
    catalog,
    measure: approximateMeasurer,
  }) as unknown as Json;
  if (key !== undefined) designCache.set(key, design);
  return { design };
}

/** `validate_library`: the three levels over the folder, in the format of the other validation tools. */
export async function validateLibraryTool(
  roots: Roots,
  args: {
    path: string;
    previous?: string | undefined;
    level?: 1 | 2 | 3 | undefined;
    docClones?: Readonly<Record<string, string>> | undefined;
  },
  summarize: (spec: Spec) => Json,
  formatChecks: typeof PluginIssues,
  signal?: AbortSignal,
): Promise<Json> {
  await checkpoint(signal);
  const pkg = await readPackage(roots, args.path);
  const previous =
    args.previous === undefined
      ? undefined
      : await readPreviousSpec(roots, args.previous);
  // Between reading and validating, then between the validation's steps (stage #3887).
  await checkpoint(signal);
  const report = await checkedLibrary(
    roots,
    pkg,
    previous,
    args.level,
    formatChecks,
    signal,
  );
  const errors = report.errors.map(issueView);
  // Document in an external repository: outside the package, it is checked here (a warning, never an error).
  const docWarnings = await docWarningsOf(
    roots,
    report.spec,
    pkg.specPath,
    args.docClones,
  );
  const fontWarnings = await fontLayoutWarnings(roots, pkg, report.spec);
  const warnings = [
    ...report.warnings,
    ...docWarnings,
    ...fontWarnings,
    ...ignoredPathsIssues(pkg.ignoredPaths),
  ].map(issueView);
  const hint = report.ok
    ? warnings.length > 0
      ? 'the library is valid; warnings allow using it, but they usually point to oversights (missing font, content larger than the box, unused file)'
      : 'the library is valid: apply it by proposal (`apply_specialization` or, on an already applied library, `update_specialization`, with `file` of the folder; before that, `plan_library_update` shows the impact) or through the app (Specializations › package folder or zip)'
    : 'fix the errors (`file` and `path` point to the spot) and validate again; an error prevents use, a warning allows it';
  return {
    valid: report.ok,
    path: args.path,
    ...(report.spec === undefined
      ? {}
      : { spec: { ...summarize(report.spec), ...libraryCounts(report.spec) } }),
    summary: report.summary,
    ...(report.spec === undefined ? {} : { readiness: readinessOf(pkg, report.spec) }),
    ...designOf(pkg, args.level, report),
    errors: errors.slice(0, MAX_ISSUES),
    ...(errors.length > MAX_ISSUES ? { moreErrors: errors.length - MAX_ISSUES } : {}),
    warnings: warnings.slice(0, MAX_ISSUES),
    ...(warnings.length > MAX_ISSUES
      ? { moreWarnings: warnings.length - MAX_ISSUES }
      : {}),
    hint,
  };
}

/** Lazy access to the files of a package (from the request by `path` or from the copy in the project). */
export interface PackageSource {
  readonly spec: Spec;
  /** Real path of the package folder. */
  readonly dir: string;
  /** Specialization file relative to the package folder. */
  readonly specPath: string;
  /** Text of the file (path relative to the folder); `null` if it does not exist. */
  read(path: string): Promise<string | null>;
  /** Path of a file cited by the specialization, relative to the folder. */
  resolve(ref: string): string;
}

/** Reads a package file without leaving the folder or the roots; `null` if it does not exist or is invalid. */
export async function readPackageFile(
  roots: Roots,
  dir: string,
  path: string,
): Promise<string | null> {
  if (
    path === '' ||
    path.includes('\0') ||
    path.includes('\\') ||
    hasParentSegment(path)
  ) {
    return null;
  }
  let real: string;
  try {
    real = await realpath(join(dir, path));
  } catch {
    return null;
  }
  const realDir = await realpath(dir).catch(() => dir);
  if (!isWithin(realDir, real) || (await roots.locate(real)) === null) return null;
  const info = await stat(real);
  if (!info.isFile() || info.size > MAX_TEXT_FILE_BYTES) return null;
  return readFile(real, 'utf8');
}

/** Package requested by `path` (the folder or the specialization file). */
export async function packageByPath(roots: Roots, path: string): Promise<PackageSource> {
  const { real } = await roots.resolveExisting(path);
  const info = await stat(real);
  let dir = real;
  let specPath: string | undefined;
  if (info.isFile()) {
    dir = dirname(real);
    specPath = basename(real);
  } else if (!info.isDirectory()) {
    throw new ToolError('not-a-file', `not a folder or a file: ${path}`, {
      path,
    });
  }
  await roots.assertInside(dir, path);
  if (specPath === undefined) {
    const candidates: string[] = [];
    for (const name of (await readdir(dir)).sort()) {
      if (!name.toLowerCase().endsWith('.json')) continue;
      const text = await readPackageFile(roots, dir, name);
      if (text !== null && /"format"\s*:\s*"mapping-spec"/.test(text))
        candidates.push(name);
    }
    if (candidates.length !== 1) {
      throw new ToolError(
        'invalid-spec',
        candidates.length === 0
          ? `no specialization (.json with "format": "mapping-spec") in the folder: ${path}`
          : `there are ${candidates.length} specializations in the folder (${candidates.join(', ')}): indicate the file`,
        { path },
      );
    }
    specPath = candidates[0]!;
  }
  const text = await readPackageFile(roots, dir, specPath);
  if (text === null) {
    throw new ToolError('path-not-found', `specialization file not found: ${path}`, {
      path,
    });
  }
  const parsed = parseSpecText(text);
  if (!parsed.ok) {
    throw new ToolError('invalid-spec', `invalid specialization: ${path}`, {
      path,
      errors: parsed.errors.slice(0, 20),
      hint: 'use validate_library to see the package problems',
    });
  }
  const spec = parsed.spec;
  const base = specPath;
  return {
    spec,
    dir,
    specPath: base,
    read: (file) => readPackageFile(roots, dir, file),
    resolve: (ref) => resolvePath(base, ref),
  };
}

/**
 * Files of the package applied to a project (`specs/<id>/…`), relative to the folder; empty if the
 * copy is a single file (v1 to v3, or the incomplete copy of a v4).
 */
export async function listPackageFiles(
  roots: Roots,
  projectDir: string,
  specFile: string,
): Promise<{ dir: string; files: string[] } | null> {
  const dir = dirname(specFile);
  if (dir === '.' || dir === 'specs' || hasParentSegment(dir)) return null;
  let real: string;
  try {
    real = await realpath(join(projectDir, dir));
    if ((await roots.locate(real)) === null || !(await stat(real)).isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }
  const walked = await walkFiles(real);
  return { dir: dir.split('\\').join('/'), files: walked.files.map((f) => f.path) };
}

/** Source of an applied package: reads inside the project's `specs/<id>/`. */
export function packageOfProject(
  roots: Roots,
  projectDir: string,
  specFile: string,
  spec: Spec,
): PackageSource {
  const rel = dirname(specFile);
  const dir = rel === '.' ? projectDir : join(projectDir, rel);
  const base = basename(specFile);
  return {
    spec,
    dir,
    specPath: base,
    read: (file) => readPackageFile(roots, dir, file),
    resolve: (ref) => resolvePath(base, ref),
  };
}

/**
 * What a request of `apply_specialization`/`update_specialization`/`plan_library_update` points to:
 * a specialization file that does not cite package files (v1 to v3, or v4 and v5 without
 * `component`, `doc`, `examples`, `fonts`, `origins`, `icons`, `fileFormats` or a text `documents[].doc`: only the file goes to `specs/<id>.json`) or a v4
 * package (the whole folder, with the raw content of the files).
 */
export type SpecInput =
  | { readonly kind: 'file'; readonly spec: Spec }
  | { readonly kind: 'package'; readonly pkg: ReadPackage };

/**
 * Reads what `path` points to (package folder, or specialization file, of any
 * `formatVersion`). A v4 file brings its folder along; a v1 to v3 file, only itself.
 * `real` is the already-resolved path (the batch looks first in the project folder). `raw: false`
 * (read-only, as `plan_library_update`) does not read the binaries or apply the app's limits.
 */
export async function readSpecInput(
  roots: Roots,
  path: string,
  real?: string,
  options: { raw?: boolean } = {},
): Promise<SpecInput> {
  const raw = options.raw ?? true;
  const resolved = real ?? (await roots.resolveExisting(path)).real;
  const info = await stat(resolved);
  if (info.isDirectory()) {
    return {
      kind: 'package',
      pkg: await readPackage(roots, path, { raw, real: resolved }),
    };
  }
  if (!info.isFile()) {
    throw new ToolError('not-a-file', `not a folder or a file: ${path}`, {
      path,
    });
  }
  if (info.size > MAX_TEXT_FILE_BYTES) {
    throw new ToolError('file-too-large', `file too large: ${path}`, { path });
  }
  const parsed = parseSpecText(await readFile(resolved, 'utf8'));
  if (!parsed.ok) {
    throw new ToolError('invalid-spec', `invalid specialization: ${path}`, {
      errors: parsed.errors.slice(0, 20),
      hint: 'a v4 package with a problem: use validate_library on the folder to see the errors of each file',
    });
  }
  if (!usesPackageFiles(parsed.spec)) return { kind: 'file', spec: parsed.spec };
  return {
    kind: 'package',
    pkg: await readPackage(roots, path, { raw, real: resolved }),
  };
}

/** Libraries built into the server, by id (what `builtin` accepts, and the former ids they had). */
const BUILTIN_LIBRARIES: readonly BundledLibrary[] = [NOTES_LIBRARY];

/** The built-in library `id` names: by its id, or by a former one (`notas` for `notes`). */
function builtinLibrary(id: string): BundledLibrary | undefined {
  return BUILTIN_LIBRARIES.find((l) => l.id === id || l.formerIds?.includes(id));
}

/**
 * The former id a project still has a built-in library's copy under: `spec` is that library and the
 * project has it only as `notas` (stage #3136, decision 28). Its update renames the copy first.
 */
export function builtinRenameFrom(
  p: Project,
  spec: { readonly id: string },
): string | undefined {
  const former = BUILTIN_LIBRARIES.find((l) => l.id === spec.id)?.formerIds?.find(
    (id) => getSpecialization(p, id) !== null,
  );
  return former !== undefined && getSpecialization(p, spec.id) === null
    ? former
    : undefined;
}

/**
 * The package of a built-in library (`builtin`), built in memory from the bundled files: a
 * `SpecInput` of kind `package`, like a folder read from the disk (`dir` is not a real path).
 */
export function builtinSpecInput(id: string): SpecInput {
  const library = builtinLibrary(id);
  if (library === undefined) throw unknownBuiltin(id);
  const encoder = new TextEncoder();
  const files: LibraryFile[] = [];
  const bytes = new Map<string, Uint8Array>();
  for (const [path, text] of library.files) {
    files.push({ path, text });
    bytes.set(path, encoder.encode(text));
  }
  return {
    kind: 'package',
    pkg: {
      dir: `builtin:${library.id}`,
      files,
      ignoredPaths: [],
      specPath: library.specFile,
      bytes,
    },
  };
}

function unknownBuiltin(id: string): ToolError {
  return new ToolError('invalid-arguments', `unknown built-in library: ${id}`, {
    builtin: BUILTIN_LIBRARIES.map((l) => l.id),
  });
}

/**
 * `builtin` and the path argument (`file` or `path`) are exclusive and one of them is required:
 * both or neither, or an unknown id, is `invalid-arguments` (`detail.builtin` lists the ids).
 */
export function checkBuiltinArgument(
  path: string | undefined,
  builtin: string | undefined,
  pathName: 'file' | 'path',
): void {
  if ((path === undefined) === (builtin === undefined)) {
    throw new ToolError(
      'invalid-arguments',
      `provide \`${pathName}\` or \`builtin\`, exactly one of them`,
      { builtin: BUILTIN_LIBRARIES.map((l) => l.id) },
    );
  }
  if (builtin !== undefined && builtinLibrary(builtin) === undefined) {
    throw unknownBuiltin(builtin);
  }
}
