import { gunzipSync } from 'node:zlib';
import archiveBytes from 'reference:archive';
import { NOTES_FILES, NOTES_ID } from '../libraries/notes';
import { parseSpecText } from '../src/model';
import { resolvePath } from '../src/model/components/library';
import { ToolError } from './errors';
import type { PackageSource } from './library';
import { REFERENCE_LIBRARIES } from './referenceLibraryFiles.mjs';
import type { ReferenceArchive, ReferenceArchiveFile } from './referenceLibraryFiles.mjs';

// The reference libraries (stage #2861, RL1): the official libraries and the examples embedded in the server,
// read through `list_reference_libraries` and `get_reference_file`. The archive is decompressed on the first call
// that needs it and the index is cached: `--version`, `--merge-driver` and the startup never touch it.
// Read only: nothing here writes a reference, and no reference is a root.

type Json = Record<string, unknown>;

/** One file of a reference: the text of a text file, or only the size of a binary one. */
interface ReferenceFile {
  readonly path: string;
  readonly bytes: number;
  readonly binary: boolean;
  /** The UTF-8 text; `null` for a binary file. */
  readonly text: string | null;
}

interface ReferenceEntry {
  readonly id: string;
  readonly kind: 'official' | 'example';
  readonly name: string;
  readonly version: number | null;
  readonly formatVersion: number | null;
  readonly description: string;
  readonly shows: string;
  readonly installable: boolean;
  readonly files: readonly ReferenceFile[];
  readonly byPath: ReadonlyMap<string, ReferenceFile>;
  readonly bytes: number;
}

/** Lines of a page: default and largest. */
export const DEFAULT_PAGE_LINES = 400;
export const MAX_PAGE_LINES = 2000;

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

function archiveFile(file: ReferenceArchiveFile): ReferenceFile {
  if (file.encoding === 'utf8') {
    return {
      path: file.path,
      bytes: Buffer.byteLength(file.data, 'utf8'),
      binary: false,
      text: file.data,
    };
  }
  return {
    path: file.path,
    bytes: Buffer.from(file.data, 'base64').length,
    binary: true,
    text: null,
  };
}

/** `name`, `version`, `formatVersion` and `description` of the specialization at the package root (or the single file). */
function specSummary(files: readonly ReferenceFile[]): {
  name: string | null;
  version: number | null;
  formatVersion: number | null;
  description: string;
} {
  const spec =
    files.find((file) => !file.path.includes('/') && file.path.endsWith('.spec.json')) ??
    (files.length === 1 ? files[0] : undefined);
  let parsed: unknown = null;
  try {
    parsed = spec?.text ? JSON.parse(spec.text) : null;
  } catch {
    // A malformed spec must not break the index of every other library: list it with no summary.
  }
  const doc = (parsed && typeof parsed === 'object' ? parsed : {}) as Json;
  const number = (value: unknown) => (typeof value === 'number' ? value : null);
  return {
    name: typeof doc.name === 'string' ? doc.name : null,
    version: number(doc.version),
    formatVersion: number(doc.formatVersion),
    description: typeof doc.description === 'string' ? doc.description : '',
  };
}

function entryOf(
  id: string,
  kind: 'official' | 'example',
  shows: string,
  installable: boolean,
  files: readonly ReferenceFile[],
): ReferenceEntry {
  const summary = specSummary(files);
  return {
    id,
    kind,
    name: summary.name ?? id,
    version: summary.version,
    formatVersion: summary.formatVersion,
    description: summary.description,
    shows,
    installable,
    files,
    byPath: new Map(files.map((file) => [file.path, file])),
    bytes: files.reduce((sum, file) => sum + file.bytes, 0),
  };
}

/** The notes library, which the server already bundles (`NOTES_FILES`): listed as official and read only. */
function notesEntry(): ReferenceEntry {
  const files = [...NOTES_FILES.entries()]
    .map(([path, text]): ReferenceFile => ({
      path,
      bytes: Buffer.byteLength(text, 'utf8'),
      binary: false,
      text,
    }))
    .sort((a, b) => compare(a.path, b.path));
  return entryOf(
    NOTES_ID,
    'official',
    'The default library of every project: floating notes, plain text, frames, brackets and lines on the canvas. Applied by default, so it is read here but never installed.',
    false,
    files,
  );
}

function buildIndex(): readonly ReferenceEntry[] {
  const archive = JSON.parse(
    gunzipSync(archiveBytes).toString('utf8'),
  ) as ReferenceArchive;
  const entries = REFERENCE_LIBRARIES.map((library) =>
    entryOf(
      library.id,
      library.kind,
      library.shows,
      library.installable,
      (archive.libraries[library.id] ?? []).map(archiveFile),
    ),
  );
  const official = entries.filter((entry) => entry.kind === 'official');
  const examples = entries
    .filter((entry) => entry.kind === 'example')
    .sort((a, b) => compare(a.id, b.id));
  return [notesEntry(), ...official, ...examples];
}

let cached: readonly ReferenceEntry[] | null = null;

/** The index, built on the first call that needs it. */
function referenceIndex(): readonly ReferenceEntry[] {
  cached ??= buildIndex();
  return cached;
}

/** Whether the archive was already decompressed (tests only: `--version` must leave it `false`). */
export function referenceIndexLoaded(): boolean {
  return cached !== null;
}

function findEntry(id: string): ReferenceEntry {
  const entry = referenceIndex().find((candidate) => candidate.id === id);
  if (entry) return entry;
  throw new ToolError('not-found', `reference library not found: ${id}`, {
    available: referenceIndex().map((candidate) => candidate.id),
    hint: 'call list_reference_libraries without `id` to see them',
  });
}

function entryView(entry: ReferenceEntry): Json {
  return {
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    version: entry.version,
    formatVersion: entry.formatVersion,
    description: entry.description,
    shows: entry.shows,
    installable: entry.installable,
    fileCount: entry.files.length,
    bytes: entry.bytes,
  };
}

const LIST_HINT =
  'These are examples to copy the style from, not libraries to apply as they are: read a file with get_reference_file (`id` and `path`, in pages of lines), the specialization first, or pass `reference: "<id>"` to list_components, get_component and get_library_document to read its components and documents like a package. The official libraries are the ones to follow; the examples each show one feature.';

/** `list_reference_libraries`: every reference, or one with its files (`id`). */
export function listReferenceLibraries(args: { id?: string | undefined }): Json {
  if (args.id !== undefined) {
    const entry = findEntry(args.id);
    return {
      libraries: [
        {
          ...entryView(entry),
          files: entry.files.map((file) => ({
            path: file.path,
            bytes: file.bytes,
            binary: file.binary,
          })),
        },
      ],
      hint: LIST_HINT,
    };
  }
  return { libraries: referenceIndex().map(entryView), hint: LIST_HINT };
}

/** A path that leaves the library (`..`, absolute, `\`, NUL) is refused before looking for it. */
function checkPath(path: string): void {
  const bad =
    path === '' ||
    path.startsWith('/') ||
    path.includes('\\') ||
    path.includes('\0') ||
    path.split('/').includes('..');
  if (bad) {
    throw new ToolError(
      'invalid-arguments',
      `invalid \`path\`: ${JSON.stringify(path)} (a path inside the library, with \`/\`, no leading \`/\`, no \`..\`)`,
      { hint: 'copy a `path` from list_reference_libraries with `id`' },
    );
  }
}

/** The lines of a text, each with its terminator: the pages put back together give the file byte for byte. */
function linesOf(text: string): string[] {
  const pieces = text.split('\n');
  const last = pieces.length - 1;
  const lines = pieces.map((piece, index) => (index < last ? `${piece}\n` : piece));
  if (lines[last] === '') lines.pop();
  return lines;
}

/** `get_reference_file`: a page of lines of a text file, or the description of a binary one. */
export function getReferenceFile(args: {
  id: string;
  path: string;
  offset?: number | undefined;
  limit?: number | undefined;
}): Json {
  checkPath(args.path);
  const entry = findEntry(args.id);
  const file = entry.byPath.get(args.path);
  if (!file) {
    throw new ToolError('not-found', `file not found in ${entry.id}: ${args.path}`, {
      hint: `list the files with list_reference_libraries (id: "${entry.id}")`,
    });
  }
  if (file.text === null) {
    return {
      id: entry.id,
      path: file.path,
      bytes: file.bytes,
      binary: true,
      mediaType: MEDIA_TYPES[extensionOf(file.path)] ?? 'application/octet-stream',
      text: null,
      hint: entry.installable
        ? 'Fonts and images are not served here: read them in the installed folder (only `kotlin` and `material3-compose` install, with `setup.sh --libraries`).'
        : 'Fonts and images are not served here, and this example does not install: only its size and media type are known.',
    };
  }
  const offset = args.offset ?? 0;
  const limit = Math.min(args.limit ?? DEFAULT_PAGE_LINES, MAX_PAGE_LINES);
  const all = linesOf(file.text);
  const page = all.slice(offset, offset + limit);
  const end = offset + page.length;
  return {
    id: entry.id,
    version: entry.version,
    path: file.path,
    bytes: file.bytes,
    totalLines: all.length,
    offset,
    lines: page.length,
    text: page.join(''),
    nextOffset: end < all.length ? end : null,
  };
}

/** The specialization file of a reference: the `.spec.json` at the package root, or the one file of a single-file reference. */
function specFileOf(entry: ReferenceEntry): ReferenceFile {
  const file =
    entry.files.find((f) => !f.path.includes('/') && f.path.endsWith('.spec.json')) ??
    (entry.files.length === 1 ? entry.files[0] : undefined);
  if (!file || file.text === null) {
    throw new ToolError(
      'invalid-spec',
      `reference library without a specialization: ${entry.id}`,
    );
  }
  return file;
}

/**
 * A reference as an in-memory package (`reference: "<id>"` of the component tools, decision 12). `dir` is only a label
 * and is never used on disk; `read` answers the text of a file, and `null` for a binary or a missing one, like a
 * package read by `path`.
 */
export function referencePackage(id: string): PackageSource {
  const entry = findEntry(id);
  const file = specFileOf(entry);
  const parsed = parseSpecText(file.text!);
  if (!parsed.ok) {
    throw new ToolError('invalid-spec', `invalid specialization in reference ${id}`, {
      errors: parsed.errors.slice(0, 20),
    });
  }
  return {
    spec: parsed.spec,
    dir: `mapping-reference://${entry.id}`,
    specPath: file.path,
    read: (path) => Promise.resolve(entry.byPath.get(path)?.text ?? null),
    resolve: (ref) => resolvePath(file.path, ref),
  };
}
