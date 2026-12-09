// The reference libraries embedded in the server (stage #2861): the official libraries and the
// examples a workspace agent reads through `list_reference_libraries` and `get_reference_file`,
// with no install and no repository. Node only, shared by the server build (`mcp/buildPlugins.mjs`),
// by Vitest (`tests/support/mcpVitePlugins.ts`) and by the release inputs
// (`scripts/release/releaseInputs.mjs`), like `mcp/fontFiles.mjs`. Typed by `referenceLibraryFiles.d.mts`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, posix, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * The references, in the order the archive lists them. `source` is relative to the repository root:
 * a folder (the package) or, for `sdui`, one file. `notes` is not here: the server reads `NOTES_FILES`
 * (already bundled) and lists it as `official`, `installable: false`.
 */
export const REFERENCE_LIBRARIES = [
  {
    id: 'kotlin',
    kind: 'official',
    source: 'libraries/kotlin',
    shows:
      'formatVersion 21 library: Kotlin declarations (the eleven kinds of class, object and interface) with properties, functions and supertypes, linked to each other through ref fields.',
    installable: true,
  },
  {
    id: 'material3-compose',
    kind: 'official',
    source: 'libraries/material3-compose',
    shows:
      'formatVersion 26 library: fieldModels, slots, accessibility, tokens, fonts, icons and one signature sheet per type, for Material Design 3 on Jetpack Compose.',
    installable: true,
  },
  {
    id: 'analytics',
    kind: 'example',
    source: 'examples/libraries/analytics',
    shows:
      'Analytics events on the canvas: a loose table (Event) and the annotation of an arrow (Transition).',
    installable: false,
  },
  {
    id: 'composition',
    kind: 'example',
    source: 'examples/libraries/composition',
    shows:
      'Component composition: an Icon button that draws other components of the library through component nodes.',
    installable: false,
  },
  {
    id: 'data-model',
    kind: 'example',
    source: 'examples/libraries/data-model',
    shows:
      'File formats (fileFormats) for a specialization without components: the data model of a service, with an OpenAPI and a CSV plugin, plus table, tags and rowLabel.',
    installable: false,
  },
  {
    id: 'drawing-extras',
    kind: 'example',
    source: 'examples/libraries/drawing-extras',
    shows:
      'Drawing extras of the component format: radial and angular gradients, inner shadow, package images in an image node and a grid with tracks of different sizes.',
    installable: false,
  },
  {
    id: 'drawing-fidelity',
    kind: 'example',
    source: 'examples/libraries/drawing-fidelity',
    shows:
      'Drawing fidelity keys of the component format: expressions in corner radii, image fit and shadows, partial sides, stroke corner radius, overlay and backdrop blur.',
    installable: false,
  },
  {
    id: 'drawing-keys',
    kind: 'example',
    source: 'examples/libraries/drawing-keys',
    shows:
      'Drawing keys of the component format: icon holes, tag spacing, pressed state and spinner, drawn with an icons file.',
    installable: false,
  },
  {
    id: 'library-gaps',
    kind: 'example',
    source: 'examples/libraries/library-gaps',
    shows:
      'Library format gaps, one type per gap (HSL colors, gradients and clips in icons, codeOnly fields, expand rows, field migrations).',
    installable: false,
  },
  {
    id: 'measured',
    kind: 'example',
    source: 'examples/libraries/measured',
    shows:
      'The dom file format plugin: the rectangle tree of a page measured in a browser becomes markings, matched to types through sources.',
    installable: false,
  },
  {
    id: 'named-values',
    kind: 'example',
    source: 'examples/libraries/named-values',
    shows:
      'Named values (tokens) written as a small design system: mode axes, a base palette, aliases, composite values and a deprecated token.',
    installable: false,
  },
  {
    id: 'nested-lists',
    kind: 'example',
    source: 'examples/libraries/nested-lists',
    shows:
      'Tables inside tables: variations (2 levels) and a menu (3 levels, tagged sub-items and a ref field), drawn by a repeat inside a repeat and by a component node fed by a sub-table.',
    installable: false,
  },
  {
    id: 'composite-props',
    kind: 'example',
    source: 'examples/libraries/composite-props',
    shows:
      'Object fields: an avatar with a polymorphic variant (a switch on variant.kind drawing an initial, an image or an icon) and a tagged form field, and a product list whose price column is an object and whose filters object holds a table.',
    installable: false,
  },
  {
    id: 'sdui-backend',
    kind: 'example',
    source: 'examples/libraries/sdui-backend',
    shows:
      'A file format with components: a fictional SDUI backend describes screens in JSON and the sdui plugin reads and writes it, with slots, floating and modal types and a marking-only annotation.',
    installable: false,
  },
  {
    id: 'touch-targets',
    kind: 'example',
    source: 'examples/libraries/touch-targets',
    shows:
      'Intended overflow and absolute children: touch areas bigger than their frame, state layers anchored to all sides and a slot that accepts overflow.',
    installable: false,
  },
  {
    id: 'type-styles',
    kind: 'example',
    source: 'examples/libraries/type-styles',
    shows:
      'Styles of a type: a Tag with `color` and `icon` fields, `appearance` (linked or copied), two example styles and the Styles section of its document.',
    installable: false,
  },
  {
    id: 'sdui',
    kind: 'example',
    source: 'examples/specs/sdui.json',
    shows:
      'A single-file specialization: platforms with repo, clauses, roles, docRepos and role migrations (no components).',
    installable: false,
  },
];

/** Extensions stored as base64 (the file is read as bytes); any other file must be valid UTF-8. */
const BINARY_EXTENSIONS = new Set([
  '.woff2',
  '.woff',
  '.ttf',
  '.otf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);
/** Files the operating system adds to a folder: left out of the archive. */
const IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db']);

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Every file under `dir`, as paths relative to it with `/`. */
function filesUnder(dir, prefix = '') {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_FILES.has(entry.name)) continue;
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) found.push(...filesUnder(join(dir, entry.name), rel));
    else if (entry.isFile()) found.push(rel);
    else
      throw new Error(
        `reference library: ${rel} is not a regular file or folder (symlinks are not embedded)`,
      );
  }
  return found;
}

/** One file as the archive stores it: `utf8` text or `base64` for the binary extensions. */
function archiveEntry(absolute, path) {
  const bytes = readFileSync(absolute);
  const extension = posix.extname(path).toLowerCase();
  if (BINARY_EXTENSIONS.has(extension)) {
    return { path, encoding: 'base64', data: bytes.toString('base64') };
  }
  try {
    return { path, encoding: 'utf8', data: utf8.decode(bytes) };
  } catch {
    throw new Error(
      `reference library file is not valid UTF-8 and has no binary extension: ${absolute}`,
    );
  }
}

/** The files of one reference: a folder (every file) or, for a single file, that file by its own name. */
function libraryEntries(root, library) {
  const source = resolve(root, library.source);
  if (!statSync(source).isDirectory()) {
    return [archiveEntry(source, basename(source))];
  }
  return filesUnder(source)
    .sort(comparePaths)
    .map((path) => archiveEntry(join(source, ...path.split('/')), path));
}

/** Byte order of the path (code unit order), the same on every platform. */
function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The files of every source, which a bundler plugin watches (`watchFiles`). */
export function referenceSourceFiles(root) {
  return REFERENCE_LIBRARIES.flatMap((library) => {
    const source = resolve(root, library.source);
    if (!statSync(source).isDirectory()) return [source];
    return filesUnder(source).map((path) => join(source, ...path.split('/')));
  });
}

/**
 * The archive: gzip (level 9) of one JSON, `{ formatVersion: 1, libraries: { <id>: [{ path, encoding, data }] } }`,
 * with the files of each library sorted by path. The same input gives the same bytes (the gzip header carries no
 * date and a fixed operating system byte). `root` is the repository root.
 */
export function buildReferenceArchive(root) {
  const libraries = {};
  for (const library of REFERENCE_LIBRARIES) {
    libraries[library.id] = libraryEntries(root, library);
  }
  const json = JSON.stringify({ formatVersion: 1, libraries });
  const bytes = gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
  // Byte 9 of the gzip header is the operating system that compressed (zlib writes its own): fixed, so the
  // bytes do not depend on the machine that builds.
  bytes[9] = 3;
  return new Uint8Array(bytes);
}
