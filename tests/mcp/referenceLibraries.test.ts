import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  REFERENCE_LIBRARIES,
  buildReferenceArchive,
} from '../../mcp/referenceLibraryFiles.mjs';
import type { ReferenceArchive } from '../../mcp/referenceLibraryFiles.mjs';
import { getReferenceFile, listReferenceLibraries } from '../../mcp/referenceLibraries';
import { ToolError } from '../../mcp/errors';
import { Roots } from '../../mcp/paths';
import {
  getComponent,
  getLibraryDocument,
  listComponents,
} from '../../mcp/componentTools';
import { connect, type Connection } from './workspace';

// Stage #2861, RL1: the reference libraries embedded in the server (decisions 5 to 11). The first group runs the
// code in process; the last one starts `dist-mcp/mapping-mcp.js` over stdio in a folder with no Mapping repository.

const ROOT = resolve('.');
type Json = Record<string, unknown>;

interface ListedLibrary {
  id: string;
  kind: string;
  name: string;
  version: number;
  formatVersion: number;
  description: string;
  shows: string;
  installable: boolean;
  fileCount: number;
  bytes: number;
  files?: { path: string; bytes: number; binary: boolean }[];
}
interface Page {
  id: string;
  version: number;
  path: string;
  bytes: number;
  totalLines: number;
  offset: number;
  lines: number;
  text: string;
  nextOffset: number | null;
}

const listed = (args: { id?: string } = {}) =>
  listReferenceLibraries(args) as { libraries: ListedLibrary[]; hint: string };
const page = (args: Parameters<typeof getReferenceFile>[0]) =>
  getReferenceFile(args) as unknown as Page;

function toolError(run: () => unknown): ToolError {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a ToolError');
}

/** Every page of a file, put back together. */
function wholeFile(read: (offset: number) => Page): string {
  let text = '';
  let next: number | null = 0;
  while (next !== null) {
    const current = read(next);
    text += current.text;
    next = current.nextOffset;
  }
  return text;
}

function specIdOf(source: string): string {
  const path = resolve(ROOT, source);
  const file = statSync(path).isDirectory()
    ? join(
        path,
        readdirSync(path).find((name) => name.endsWith('.spec.json'))!,
      )
    : path;
  return (JSON.parse(readFileSync(file, 'utf8')) as { id: string }).id;
}

describe('REFERENCE_LIBRARIES (decision 5)', () => {
  it('lists each id once, and each id is the id of its specialization', () => {
    const ids = REFERENCE_LIBRARIES.map((library) => library.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const library of REFERENCE_LIBRARIES) {
      expect(specIdOf(library.source), library.source).toBe(library.id);
      expect(library.shows.length).toBeGreaterThan(20);
    }
  });

  it('has the two official libraries (installable) and every example, with no folder forgotten', () => {
    const official = REFERENCE_LIBRARIES.filter((library) => library.kind === 'official');
    expect(official.map((library) => [library.id, library.installable])).toEqual([
      ['kotlin', true],
      ['material3-compose', true],
    ]);
    const examples = REFERENCE_LIBRARIES.filter((library) => library.kind === 'example');
    expect(examples.every((library) => !library.installable)).toBe(true);
    const sources = new Set(REFERENCE_LIBRARIES.map((library) => library.source));
    for (const folder of readdirSync('examples/libraries')) {
      expect(sources.has(`examples/libraries/${folder}`), folder).toBe(true);
    }
    expect(sources.has('examples/specs/sdui.json')).toBe(true);
    // The other single-file specializations are references of no skill (decision 7).
    expect(sources.has('examples/specs/data-model.json')).toBe(false);
    expect(sources.has('examples/specs/roles-migration.json')).toBe(false);
  });
});

describe('buildReferenceArchive (decision 6)', () => {
  it('is deterministic: the same input gives the same bytes', () => {
    const first = buildReferenceArchive(ROOT);
    const second = buildReferenceArchive(ROOT);
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });

  it('round-trips every file byte for byte, sorted by path, with fonts and images as base64', () => {
    const archive = JSON.parse(
      gunzipSync(buildReferenceArchive(ROOT)).toString('utf8'),
    ) as ReferenceArchive;
    expect(archive.formatVersion).toBe(1);
    expect(Object.keys(archive.libraries)).toEqual(
      REFERENCE_LIBRARIES.map((library) => library.id),
    );
    let binary = 0;
    for (const library of REFERENCE_LIBRARIES) {
      const files = archive.libraries[library.id]!;
      const paths = files.map((file) => file.path);
      expect(paths, library.id).toEqual([...paths].sort());
      for (const file of files) {
        const disk = statSync(resolve(ROOT, library.source)).isDirectory()
          ? readFileSync(join(ROOT, library.source, file.path))
          : readFileSync(resolve(ROOT, library.source));
        const bytes = Buffer.from(
          file.data,
          file.encoding === 'utf8' ? 'utf8' : 'base64',
        );
        expect(bytes.equals(disk), `${library.id}/${file.path}`).toBe(true);
        if (file.encoding === 'base64') {
          binary += 1;
          expect(file.path).toMatch(/\.(woff2?|ttf|otf|png|jpe?g|webp|gif)$/);
        }
      }
    }
    expect(binary).toBeGreaterThan(5);
  });

  describe('on a copy of the sources', () => {
    let copy = '';
    beforeAll(() => {
      copy = mkdtempSync(join(tmpdir(), 'reference-archive-'));
      for (const library of REFERENCE_LIBRARIES) {
        cpSync(join(ROOT, library.source), join(copy, library.source), {
          recursive: true,
        });
      }
    });
    afterAll(() => rmSync(copy, { recursive: true, force: true }));

    it('leaves .DS_Store and Thumbs.db out', () => {
      const clean = Buffer.from(buildReferenceArchive(copy));
      writeFileSync(join(copy, 'libraries/kotlin/.DS_Store'), 'x');
      writeFileSync(join(copy, 'libraries/kotlin/docs/Thumbs.db'), 'x');
      expect(Buffer.from(buildReferenceArchive(copy)).equals(clean)).toBe(true);
    });

    it('fails the build on a file that is not UTF-8 and has no binary extension', () => {
      const file = join(copy, 'libraries/kotlin/docs/broken.md');
      writeFileSync(file, Buffer.from([0x61, 0xff, 0xfe, 0x62]));
      expect(() => buildReferenceArchive(copy)).toThrow(/not valid UTF-8.*broken\.md/);
      rmSync(file);
    });
  });
});

describe('list_reference_libraries (decision 9)', () => {
  it('lists the 18 references, the official first and then the examples in id order', () => {
    const { libraries, hint } = listed();
    expect(libraries.map((library) => [library.id, library.kind])).toEqual([
      ['notes', 'official'],
      ['kotlin', 'official'],
      ['material3-compose', 'official'],
      ...[
        'analytics',
        'composite-props',
        'composition',
        'data-model',
        'drawing-extras',
        'drawing-fidelity',
        'drawing-keys',
        'library-gaps',
        'measured',
        'named-values',
        'nested-lists',
        'sdui',
        'sdui-backend',
        'touch-targets',
        'type-styles',
      ].map((id) => [id, 'example']),
    ]);
    expect(libraries).toHaveLength(18);
    expect(hint).toMatch(/examples to copy the style from/);
    expect(hint).toMatch(/get_reference_file/);
    for (const library of libraries) {
      expect(typeof library.name).toBe('string');
      expect(library.version).toEqual(expect.any(Number));
      expect(library.formatVersion).toEqual(expect.any(Number));
      expect(library.shows.length).toBeGreaterThan(20);
      expect(library.fileCount).toBeGreaterThan(0);
      expect(library.bytes).toBeGreaterThan(0);
      expect(library.files).toBeUndefined();
    }
  });

  it('says what each library is, from its specialization, and which ones install', () => {
    const byId = new Map(listed().libraries.map((library) => [library.id, library]));
    const material = byId.get('material3-compose')!;
    expect(material).toMatchObject({
      installable: true,
      formatVersion: 26,
      fileCount: 208,
    });
    expect(byId.get('kotlin')).toMatchObject({ installable: true, formatVersion: 21 });
    expect(byId.get('notes')).toMatchObject({ kind: 'official', installable: false });
    expect(byId.get('sdui')).toMatchObject({ fileCount: 1, installable: false });
    for (const [id, library] of byId) {
      if (!['kotlin', 'material3-compose'].includes(id)) {
        expect(library.installable, id).toBe(false);
      }
    }
  });

  it('with an id adds the files in path order, with their size and whether they are binary', () => {
    const [library] = listed({ id: 'material3-compose' }).libraries;
    const files = library!.files!;
    expect(files).toHaveLength(library!.fileCount);
    const paths = files.map((file) => file.path);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toContain('material3-compose.spec.json');
    expect(files.filter((file) => file.binary).map((file) => file.path)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^fonts\/.*\.woff2$/)]),
    );
    expect(
      files.find((file) => file.path === 'material3-compose.spec.json'),
    ).toMatchObject({ binary: false });
  });

  it('answers not-found with the ids that exist for an unknown id', () => {
    const error = toolError(() => listed({ id: 'material3' }));
    expect(error.code).toBe('not-found');
    expect((error.details.available as string[]).length).toBe(18);
    expect(error.details.available).toContain('material3-compose');
  });
});

describe('get_reference_file (decision 10)', () => {
  const SPEC = 'material3-compose.spec.json';

  it('pages the 1.5 MB specialization: default 400 lines, offset, limit and nextOffset', () => {
    const first = page({ id: 'material3-compose', path: SPEC });
    expect(first).toMatchObject({
      id: 'material3-compose',
      path: SPEC,
      offset: 0,
      lines: 400,
      nextOffset: 400,
    });
    expect(first.totalLines).toBeGreaterThan(30000);
    expect(first.version).toEqual(expect.any(Number));
    const disk = readFileSync(`libraries/material3-compose/${SPEC}`, 'utf8');
    expect(first.bytes).toBe(Buffer.byteLength(disk, 'utf8'));
    expect(disk.startsWith(first.text)).toBe(true);
    const second = page({ id: 'material3-compose', path: SPEC, offset: 400, limit: 10 });
    expect(second).toMatchObject({ offset: 400, lines: 10, nextOffset: 410 });
    expect(second.text).toBe(
      disk
        .split('\n')
        .slice(400, 410)
        .map((line) => `${line}\n`)
        .join(''),
    );
  });

  it('puts the pages back together byte for byte, down to a null nextOffset on the last page', () => {
    const disk = readFileSync(`libraries/material3-compose/${SPEC}`, 'utf8');
    const text = wholeFile((offset) =>
      page({ id: 'material3-compose', path: SPEC, offset, limit: 2000 }),
    );
    expect(text === disk).toBe(true);
    const last = page({
      id: 'material3-compose',
      path: SPEC,
      offset: page({ id: 'material3-compose', path: SPEC }).totalLines - 1,
    });
    expect(last).toMatchObject({ lines: 1, nextOffset: null });
  });

  it('counts no line after the last newline', () => {
    const disk = readFileSync('examples/specs/sdui.json', 'utf8');
    const expected = disk.split('\n').length - (disk.endsWith('\n') ? 1 : 0);
    expect(page({ id: 'sdui', path: 'sdui.json' }).totalLines).toBe(expected);
  });

  it('answers an empty text for an offset past the end, and caps the limit at 2000', () => {
    const total = page({ id: 'sdui', path: 'sdui.json' }).totalLines;
    expect(page({ id: 'sdui', path: 'sdui.json', offset: total })).toMatchObject({
      text: '',
      lines: 0,
      nextOffset: null,
      totalLines: total,
    });
    expect(page({ id: 'sdui', path: 'sdui.json', offset: total + 500 })).toMatchObject({
      text: '',
      lines: 0,
      nextOffset: null,
    });
    const big = page({ id: 'material3-compose', path: SPEC, limit: 99999 });
    expect(big.lines).toBe(2000);
  });

  it('answers a font as binary, with its media type and no text', () => {
    const font = listed({ id: 'material3-compose' }).libraries[0]!.files!.find((file) =>
      file.path.endsWith('.woff2'),
    )!;
    const answer = getReferenceFile({ id: 'material3-compose', path: font.path }) as Json;
    expect(answer).toMatchObject({
      id: 'material3-compose',
      path: font.path,
      bytes: font.bytes,
      binary: true,
      mediaType: 'font/woff2',
      text: null,
    });
    expect(answer.hint).toMatch(/kotlin.*material3-compose/);
    expect(font.bytes).toBe(statSync(`libraries/material3-compose/${font.path}`).size);
  });

  it('tells an example image is not installable, instead of pointing to an installed folder', () => {
    const answer = getReferenceFile({
      id: 'drawing-extras',
      path: 'images/logo.png',
    }) as Json;
    expect(answer).toMatchObject({ binary: true, mediaType: 'image/png', text: null });
    expect(answer.hint).toMatch(/does not install/);
    expect(answer.hint).not.toMatch(/installed folder/);
  });

  it('reads the notes library through NOTES_FILES', () => {
    // The note component is longer than the default page (400 lines): ask for the largest page.
    const answer = page({ id: 'notes', path: 'components/note.json', limit: 2000 });
    expect(answer.text).toBe(
      readFileSync('libraries/notes/components/note.json', 'utf8'),
    );
    expect(answer.nextOffset).toBeNull();
  });

  it('refuses a path that leaves the library with invalid-arguments', () => {
    for (const path of ['../x', '/x', 'a\\b', 'a/../b', 'a\0b']) {
      const error = toolError(() => getReferenceFile({ id: 'kotlin', path }));
      expect(error.code, JSON.stringify(path)).toBe('invalid-arguments');
    }
  });

  it('answers not-found for a path that is not in the library and for an unknown id', () => {
    const missing = toolError(() =>
      getReferenceFile({ id: 'kotlin', path: 'nope.json' }),
    );
    expect(missing.code).toBe('not-found');
    expect(String(missing.details.hint)).toMatch(/list_reference_libraries/);
    const unknown = toolError(() => getReferenceFile({ id: 'nope', path: 'a.json' }));
    expect(unknown.code).toBe('not-found');
    expect(unknown.details.available).toContain('kotlin');
  });
});

describe('the archive is decompressed on first use only', () => {
  it('is not decompressed on import, only on the first call that needs it', async () => {
    vi.resetModules();
    const fresh = await import('../../mcp/referenceLibraries');
    expect(fresh.referenceIndexLoaded()).toBe(false);
    fresh.listReferenceLibraries({});
    expect(fresh.referenceIndexLoaded()).toBe(true);
  });

  it('is not read by the bundle for --version, but is for a reference call (a preload makes gunzipSync fail)', () => {
    const folder = mkdtempSync(join(tmpdir(), 'reference-lazy-'));
    const preload = join(folder, 'preload.cjs');
    writeFileSync(
      preload,
      "const zlib = require('node:zlib');\n" +
        'zlib.gunzipSync = () => { process.stderr.write("GUNZIP-CALLED\\n"); process.exit(97); };\n',
    );
    try {
      const bundle = resolve('dist-mcp/mapping-mcp.js');
      const run = (...args: string[]) =>
        spawnSync(process.execPath, ['--require', preload, bundle, ...args], {
          encoding: 'utf8',
        });
      const version = run('--version');
      expect(version.status).toBe(0);
      expect(version.stdout).toMatch(/^\d+\.\d+\.\d+/);
      expect(version.stderr).not.toContain('GUNZIP-CALLED');
      // Control: the same preload does stop a server that gets a reference call, so the silence above proves the
      // rule instead of a preload that never fires.
      const requests = [
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: 'test', version: '1' },
          },
        },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'list_reference_libraries', arguments: {} },
        },
      ];
      const served = spawnSync(
        process.execPath,
        ['--require', preload, bundle, '--root', folder, '--no-http'],
        {
          encoding: 'utf8',
          input: `${requests.map((request) => JSON.stringify(request)).join('\n')}\n`,
          timeout: 20_000,
        },
      );
      expect(served.stderr).toContain('GUNZIP-CALLED');
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('over stdio, in a folder with no Mapping repository (acceptance)', () => {
  let folder = '';
  let mcp: Connection;
  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'reference-workspace-'));
    mcp = await connect([folder], { cwd: folder });
  });
  afterAll(async () => {
    await mcp.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it('lists the 18 references and reads a text file of each one, equal to the repository file', async () => {
    const all = await mcp.call<{ libraries: ListedLibrary[] }>(
      'list_reference_libraries',
    );
    expect(all.isError).toBe(false);
    expect(all.data.libraries).toHaveLength(18);
    for (const library of REFERENCE_LIBRARIES) {
      const one = await mcp.call<{ libraries: ListedLibrary[] }>(
        'list_reference_libraries',
        { id: library.id },
      );
      const files = one.data.libraries[0]!.files!;
      const source = resolve(ROOT, library.source);
      const isDirectory = statSync(source).isDirectory();
      const path = files.find((file) => !file.binary)!.path;
      const answer = await mcp.call<Page>('get_reference_file', {
        id: library.id,
        path,
        limit: 2000,
      });
      expect(answer.isError, library.id).toBe(false);
      const disk = readFileSync(isDirectory ? join(source, path) : source, 'utf8');
      let text = answer.data.text;
      let next = answer.data.nextOffset;
      while (next !== null) {
        const more = await mcp.call<Page>('get_reference_file', {
          id: library.id,
          path,
          offset: next,
          limit: 2000,
        });
        text += more.data.text;
        next = more.data.nextOffset;
      }
      expect(text === disk, `${library.id}/${path}`).toBe(true);
    }
  });

  it('reports the errors as tool errors', async () => {
    const unknown = await mcp.call('get_reference_file', { id: 'nope', path: 'a' });
    expect(unknown.isError).toBe(true);
    expect(unknown.data).toMatchObject({ error: { code: 'not-found' } });
    const escape = await mcp.call('get_reference_file', { id: 'kotlin', path: '../x' });
    expect(escape.data).toMatchObject({ error: { code: 'invalid-arguments' } });
  });
});

describe('the `reference` selector on the component tools (stage #2861, RL2, decision 12)', () => {
  const roots = new Roots([resolve(ROOT)]);
  const fail = async (run: () => Promise<unknown>): Promise<ToolError> => {
    try {
      await run();
    } catch (error) {
      if (error instanceof ToolError) return error;
      throw error;
    }
    throw new Error('expected a ToolError');
  };

  it('list_components with reference gives the same list as `path` on the repository folder', async () => {
    const byReference = await listComponents(roots, { reference: 'material3-compose' });
    const byPath = await listComponents(roots, {
      path: 'libraries/material3-compose',
    });
    expect(byReference).toEqual(byPath);
    expect((byReference as { count: number }).count).toBeGreaterThan(0);
  });

  it('get_component with reference has the document and the examples and no localFile path', async () => {
    const byReference = (await getComponent(roots, {
      reference: 'material3-compose',
      type: 'button',
      include: ['code'],
    })) as Record<string, unknown>;
    const byPath = (await getComponent(roots, {
      path: 'libraries/material3-compose',
      type: 'button',
      include: ['code'],
    })) as Record<string, unknown>;
    expect(byReference).toEqual(byPath);
    expect(typeof byReference.doc).toBe('string');
    expect((byReference.doc as string).length).toBeGreaterThan(0);
    expect(JSON.stringify(byReference)).not.toMatch(/"localFile":"/);
  });

  it('get_library_document with reference reads a document of the package', async () => {
    const answer = (await getLibraryDocument(roots, {
      reference: 'analytics',
      document: 'conventions',
    })) as { id: string; doc: string | null; path: string };
    expect(answer.id).toBe('conventions');
    expect(answer.path).toBe('docs/conventions.md');
    expect(answer.doc).toBe(
      readFileSync(
        join(ROOT, 'examples/libraries/analytics/docs/conventions.md'),
        'utf8',
      ),
    );
  });

  it('answers the single-file reference `sdui` with count 0 and the hint', async () => {
    const answer = (await listComponents(roots, { reference: 'sdui' })) as {
      count: number;
      hint?: string;
    };
    expect(answer.count).toBe(0);
    expect(typeof answer.hint).toBe('string');
  });

  it('refuses reference with path or with project + specId, naming the three, and an unknown id', async () => {
    for (const args of [
      { reference: 'sdui', path: 'libraries/kotlin' },
      { reference: 'sdui', project: 'x', specId: 'y' },
      { reference: 'sdui', project: 'x' },
    ]) {
      const error = await fail(() => listComponents(roots, args));
      expect(error.code).toBe('invalid-arguments');
      expect(error.message).toContain('reference');
      expect(error.message).toContain('project');
      expect(error.message).toContain('path');
    }
    const unknown = await fail(() => listComponents(roots, { reference: 'nope' }));
    expect(unknown.code).toBe('not-found');
    expect((unknown.details as { available: string[] }).available).toContain(
      'material3-compose',
    );
  });

  it('names the selector in the hint of list_reference_libraries', () => {
    expect(listed().hint).toContain('`reference: "<id>"`');
  });
});
