import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import archiveBytes from 'reference:archive';
import { UsageError, type InstallLibraryArgs } from './args';
import { REFERENCE_LIBRARIES } from './referenceLibraryFiles.mjs';
import type { ReferenceArchive } from './referenceLibraryFiles.mjs';
import { BUILD_VERSION } from './version';

// The installer in the server (stage #2861, RL3): `mapping-mcp.js --install-library <id> <folder> --registry <file> [--replace]`
// copies an official library out of the embedded archive into `<folder>/<id>/` and records it in the registry file
// (`tools/libraries.json` in a workspace); `--registered-libraries <file>` lists the ids the registry holds.
// Neither starts the server. Only `installable` libraries (`kotlin`, `material3-compose`) install.
//
// A copy the person changed is never overwritten without `--replace`, and with it the old copy moves to
// `.mapping-backup/`. The new folder is written whole to a temporary folder next to the target and renamed into place,
// and the new registry is written to a temporary file before anything moves, so a failed run leaves the old folder.

export type InstallOutcome =
  'installed' | 'no-change' | 'updated' | 'kept-newer' | 'kept-modified' | 'replaced';

/** The one JSON line the installer prints (`from`, `backup` and `changed` only when they apply). */
export interface InstallResult {
  readonly id: string;
  readonly outcome: InstallOutcome;
  /** The version the server carries. */
  readonly version: number;
  /** The version the registry had for the library, when it had one. */
  readonly from?: number;
  /** Where the old folder went (`replaced`), relative to the working directory. */
  readonly backup?: string;
  /** Paths that differ from what was installed (`kept-modified`), at most `MAX_CHANGED`. */
  readonly changed?: readonly string[];
}

export interface InstallEnvironment {
  /** The workspace root: `.mapping-backup/` lives here. Default: the working directory. */
  readonly cwd?: string;
  readonly now?: () => Date;
}

export const REGISTRY_FORMAT = 'mapping-libraries';
export const MAX_CHANGED = 20;
const BACKUP_DIR = '.mapping-backup';
const IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db']);

interface RegistryEntry {
  readonly version: number;
  readonly folder: string;
  readonly server: string;
  readonly files: Readonly<Record<string, string>>;
}

interface Registry {
  readonly format: typeof REGISTRY_FORMAT;
  readonly formatVersion: 1;
  readonly libraries: Readonly<Record<string, RegistryEntry>>;
}

interface LibraryFile {
  readonly path: string;
  readonly bytes: Buffer;
}

interface EmbeddedLibrary {
  readonly version: number;
  readonly files: readonly LibraryFile[];
  /** sha256 hex per path. */
  readonly hashes: Readonly<Record<string, string>>;
}

const sha256 = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** A record with no prototype, so a file named `constructor` or `__proto__` is an ordinary key. */
const hashRecord = (): Record<string, string> =>
  Object.create(null) as Record<string, string>;
const toPosix = (path: string): string => path.replace(/\\/g, '/');

// ---------------------------------------------------------------------------------------------------------------------
// The embedded library

/** The ids `--install-library` accepts. */
export function installableIds(): string[] {
  return REFERENCE_LIBRARIES.filter((library) => library.installable).map(
    (library) => library.id,
  );
}

function checkRelative(path: string): void {
  if (
    path === '' ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.split('/').includes('..')
  ) {
    throw new Error(`the embedded library has an unsafe path: ${JSON.stringify(path)}`);
  }
}

function embeddedVersion(id: string, files: readonly LibraryFile[]): number {
  const spec = files.find((file) => file.path === `${id}.spec.json`);
  const parsed: unknown = spec ? JSON.parse(spec.bytes.toString('utf8')) : null;
  const version = (parsed as { version?: unknown } | null)?.version;
  if (typeof version !== 'number') {
    throw new Error(`the embedded library ${id} has no specialization version`);
  }
  return version;
}

/** The files of an installable library, decoded from the embedded archive (read on the first install only). */
function embeddedLibrary(id: string): EmbeddedLibrary {
  const archive = JSON.parse(
    gunzipSync(archiveBytes).toString('utf8'),
  ) as ReferenceArchive;
  const entries = archive.libraries[id];
  if (!entries) throw new Error(`the embedded archive has no library ${id}`);
  const files = entries.map((entry): LibraryFile => {
    checkRelative(entry.path);
    return {
      path: entry.path,
      bytes: Buffer.from(entry.data, entry.encoding === 'base64' ? 'base64' : 'utf8'),
    };
  });
  const hashes = hashRecord();
  for (const file of files) hashes[file.path] = sha256(file.bytes);
  return { version: embeddedVersion(id, files), files, hashes };
}

// ---------------------------------------------------------------------------------------------------------------------
// The registry

function isHash(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function isHashRecord(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.values(value as Record<string, unknown>).every(isHash)
  );
}

function parseEntry(id: string, value: unknown): RegistryEntry {
  const entry = value as Partial<RegistryEntry> | null;
  const valid =
    entry !== null &&
    typeof entry === 'object' &&
    typeof entry.version === 'number' &&
    typeof entry.folder === 'string' &&
    typeof entry.server === 'string' &&
    isHashRecord(entry.files);
  if (!valid) throw new Error(`entry ${JSON.stringify(id)} is not valid`);
  return entry as RegistryEntry;
}

function parseRegistry(text: string): Registry {
  const parsed = JSON.parse(text) as Partial<Registry> | null;
  if (
    parsed === null ||
    typeof parsed !== 'object' ||
    parsed.format !== REGISTRY_FORMAT ||
    parsed.formatVersion !== 1 ||
    parsed.libraries === null ||
    typeof parsed.libraries !== 'object'
  ) {
    throw new Error(`not a ${REGISTRY_FORMAT} file (formatVersion 1)`);
  }
  const libraries: Record<string, RegistryEntry> = {};
  for (const [id, value] of Object.entries(parsed.libraries))
    libraries[id] = parseEntry(id, value);
  return { format: REGISTRY_FORMAT, formatVersion: 1, libraries };
}

/** The registry in `file`; no file is an empty registry, and a file that does not read is an error. */
export function readRegistry(file: string): Registry {
  const empty: Registry = { format: REGISTRY_FORMAT, formatVersion: 1, libraries: {} };
  if (!existsSync(file)) return empty;
  try {
    return parseRegistry(readFileSync(file, 'utf8'));
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(`invalid registry ${file}: ${why}`, { cause: error });
  }
}

function sortedRecord<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  const sorted: Record<string, T> = {};
  for (const key of Object.keys(record).sort(compare)) sorted[key] = record[key]!;
  return sorted;
}

/** Writes the registry to a temporary file next to `file`; the caller renames it into place. */
function stageRegistry(file: string, registry: Registry): string {
  const libraries: Record<string, RegistryEntry> = {};
  for (const [id, entry] of Object.entries(sortedRecord(registry.libraries))) {
    libraries[id] = { ...entry, files: sortedRecord(entry.files) };
  }
  const text = `${JSON.stringify({ ...registry, libraries }, null, 2)}\n`;
  const temporary = `${file}.tmp-${process.pid}`;
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(temporary, text);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return temporary;
}

/** `--registered-libraries <file>`: the registered ids, one per line (nothing without a registry). */
export function registeredLibraries(file: string): string[] {
  return Object.keys(readRegistry(file).libraries).sort(compare);
}

// ---------------------------------------------------------------------------------------------------------------------
// The folder on disk

function listFiles(root: string, relative = ''): string[] {
  const paths: string[] = [];
  for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
    if (IGNORED_FILES.has(entry.name)) continue;
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (entry.isDirectory()) paths.push(...listFiles(root, path));
    else paths.push(path);
  }
  return paths;
}

function hashOf(root: string, path: string): string {
  try {
    return sha256(readFileSync(join(root, path)));
  } catch {
    return 'unreadable';
  }
}

/** sha256 per file of the folder as it is now. */
function scanFolder(root: string): Record<string, string> {
  const hashes = hashRecord();
  for (const path of listFiles(root)) hashes[path] = hashOf(root, path);
  return hashes;
}

/** The paths where `actual` is not `expected`: changed, added or missing, in path order. */
function differences(
  actual: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): string[] {
  const paths = new Set([...Object.keys(actual), ...Object.keys(expected)]);
  const valueOf = (record: Readonly<Record<string, string>>, path: string) =>
    Object.hasOwn(record, path) ? record[path] : undefined;
  return [...paths]
    .filter((path) => valueOf(actual, path) !== valueOf(expected, path))
    .sort(compare);
}

/**
 * Cleans up after an interrupted run: a `.<id>.installing-*` folder is removed, and a `.<id>.old-*` folder (the
 * previous copy, set aside just before the swap) goes back to `<id>/` when that is missing, so it is never lost.
 */
function removeLeftovers(folder: string, id: string): void {
  if (!existsSync(folder)) return;
  const target = join(folder, id);
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (name.startsWith(`.${id}.installing-`)) {
      rmSync(path, { recursive: true, force: true });
    } else if (name.startsWith(`.${id}.old-`)) {
      if (existsSync(target)) rmSync(path, { recursive: true, force: true });
      else renameSync(path, target);
    }
  }
}

/** Writes the library whole into `<folder>/.<id>.installing-<pid>/`; a failure removes it and leaves the old folder. */
function stageFolder(folder: string, id: string, files: readonly LibraryFile[]): string {
  const staging = join(folder, `.${id}.installing-${process.pid}`);
  try {
    for (const file of files) {
      const target = join(staging, ...file.path.split('/'));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, file.bytes);
    }
    mkdirSync(staging, { recursive: true });
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  return staging;
}

/** A rename that falls back to copy and remove across devices (`.mapping-backup/` may be on another one). */
function moveFolder(from: string, to: string): void {
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true, force: true });
  }
}

function stampOf(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const date = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}`;
  const time = `${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `${date}-${time}`;
}

/** `.mapping-backup/<id>-<stamp>`, or with `-2`, `-3`… when that name is taken (relative to `cwd`). */
function backupName(cwd: string, id: string, now: Date): string {
  const base = `${BACKUP_DIR}/${id}-${stampOf(now)}`;
  let name = base;
  for (let n = 2; existsSync(join(cwd, name)); n++) name = `${base}-${n}`;
  return name;
}

// ---------------------------------------------------------------------------------------------------------------------
// The decision and the swap

type Plan =
  | { readonly outcome: 'installed' | 'updated' | 'replaced'; readonly from?: number }
  | { readonly outcome: 'no-change'; readonly from?: number }
  | {
      readonly outcome: 'kept-newer' | 'kept-modified';
      readonly from?: number;
      readonly changed?: readonly string[];
    };

/** What to do with a registered folder whose files are exactly as installed. */
function planIntact(
  entry: RegistryEntry,
  library: EmbeddedLibrary,
  replace: boolean,
): Plan {
  const from = entry.version;
  if (library.version < entry.version)
    return { outcome: replace ? 'replaced' : 'kept-newer', from };
  const same =
    library.version === entry.version &&
    differences(library.hashes, entry.files).length === 0;
  return { outcome: same ? 'no-change' : 'updated', from };
}

/** The files of a folder with no registry entry that differ from the library; the missing ones only when nothing else does. */
function unregisteredChanges(
  disk: Readonly<Record<string, string>>,
  library: EmbeddedLibrary,
): string[] {
  const all = differences(disk, library.hashes);
  const present = all.filter((path) => Object.hasOwn(disk, path));
  return present.length > 0 ? present : all;
}

function plan(
  target: string,
  entry: RegistryEntry | undefined,
  library: EmbeddedLibrary,
  replace: boolean,
): Plan {
  if (!existsSync(target)) return { outcome: 'installed' };
  const disk = scanFolder(target);
  const from = entry?.version;
  // Without a registry entry the copy is compared with the library, and only what is in the folder is listed.
  const changes = entry
    ? differences(disk, entry.files)
    : unregisteredChanges(disk, library);
  if (entry && changes.length === 0) return planIntact(entry, library, replace);
  if (replace) return { outcome: 'replaced', ...(from !== undefined ? { from } : {}) };
  return {
    outcome: 'kept-modified',
    ...(from !== undefined ? { from } : {}),
    changed: changes.slice(0, MAX_CHANGED),
  };
}

function result(
  id: string,
  version: number,
  decided: Plan,
  backup: string | undefined,
): InstallResult {
  return {
    id,
    outcome: decided.outcome,
    version,
    ...(decided.from !== undefined ? { from: decided.from } : {}),
    ...(backup !== undefined ? { backup } : {}),
    ...('changed' in decided && decided.changed !== undefined
      ? { changed: decided.changed }
      : {}),
  };
}

/** Where the previous folder is after a swap, and whether it is to be deleted once the run succeeds. */
interface SetAside {
  readonly path: string;
  readonly discard: boolean;
}

/** Puts `staging` in place of `target`: the old folder is set aside first and put back if the rename fails. */
function swapFolder(
  staging: string,
  target: string,
  outcome: InstallOutcome,
  backupPath: string | null,
): SetAside | null {
  if (outcome === 'installed') {
    renameSync(staging, target);
    return null;
  }
  const old: SetAside =
    backupPath === null
      ? {
          path: join(dirname(target), `.${basename(target)}.old-${process.pid}`),
          discard: true,
        }
      : { path: backupPath, discard: false };
  moveFolder(target, old.path);
  try {
    renameSync(staging, target);
  } catch (error) {
    moveFolder(old.path, target);
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  return old;
}

/**
 * Moves the staged folder into place, then the staged registry. If the registry cannot be put in place the folder
 * goes back as it was, so the folder and the registry never disagree; the old folder of an update is deleted last.
 */
function commit(
  paths: { staging: string; target: string; registryTemp: string; registry: string },
  outcome: InstallOutcome,
  backupPath: string | null,
): void {
  if (backupPath !== null) mkdirSync(dirname(backupPath), { recursive: true });
  const old = swapFolder(paths.staging, paths.target, outcome, backupPath);
  try {
    renameSync(paths.registryTemp, paths.registry);
  } catch (error) {
    rmSync(paths.target, { recursive: true, force: true });
    if (old !== null) moveFolder(old.path, paths.target);
    throw error;
  }
  if (old?.discard) rmSync(old.path, { recursive: true, force: true });
}

function recordEntry(
  registry: Registry,
  args: InstallLibraryArgs,
  library: EmbeddedLibrary,
): Registry {
  const entry: RegistryEntry = {
    version: library.version,
    folder: toPosix(join(args.folder, args.id)),
    server: BUILD_VERSION,
    files: library.hashes,
  };
  return { ...registry, libraries: { ...registry.libraries, [args.id]: entry } };
}

/** Writes the library (and the registry) in place of `target`; the old folder survives any failure before the swap. */
function writeInstall(
  args: InstallLibraryArgs,
  library: EmbeddedLibrary,
  registry: Registry,
  outcome: InstallOutcome,
  environment: InstallEnvironment,
): string | undefined {
  const cwd = environment.cwd ?? process.cwd();
  mkdirSync(args.folder, { recursive: true });
  const staging = stageFolder(args.folder, args.id, library.files);
  let registryTemp: string;
  try {
    registryTemp = stageRegistry(args.registry, recordEntry(registry, args, library));
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    throw error;
  }
  const backup =
    outcome === 'replaced'
      ? backupName(cwd, args.id, (environment.now ?? (() => new Date()))())
      : undefined;
  try {
    commit(
      {
        staging,
        target: join(args.folder, args.id),
        registryTemp,
        registry: args.registry,
      },
      outcome,
      backup === undefined ? null : join(cwd, backup),
    );
  } catch (error) {
    rmSync(registryTemp, { force: true });
    throw error;
  }
  return backup;
}

const KEPT: readonly InstallOutcome[] = ['no-change', 'kept-newer', 'kept-modified'];

/** `--install-library`: the outcome line, or an error that leaves the old folder in place. */
export function installLibrary(
  args: InstallLibraryArgs,
  environment: InstallEnvironment = {},
): InstallResult {
  const ids = installableIds();
  if (!ids.includes(args.id)) {
    throw new UsageError(`not installable: ${args.id} (installable: ${ids.join(', ')})`);
  }
  const library = embeddedLibrary(args.id);
  const registry = readRegistry(args.registry);
  removeLeftovers(args.folder, args.id);
  const decided = plan(
    join(args.folder, args.id),
    registry.libraries[args.id],
    library,
    args.replace,
  );
  const backup = KEPT.includes(decided.outcome)
    ? undefined
    : writeInstall(args, library, registry, decided.outcome, environment);
  return result(args.id, library.version, decided, backup);
}
