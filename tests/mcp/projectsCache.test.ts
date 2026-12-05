import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import {
  applySpecialization,
  deserializeParsed,
  parseSpecText,
  referencedSpecFilesOf,
  serialize,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// `loadProject` (decision 7 of the stage): the `mapping.json` is parsed once; the catalog and the
// sources are cached by path, size and `mtime`; `list_projects` does not parse sources.
const fontBooks = vi.hoisted(() => ({ created: 0 }));
// #2815: `failNext` makes the next `readFile` of a file ending in that suffix throw `EMFILE` once.
const readFailure = vi.hoisted(() => ({ failNext: null as string | null }));
// Stage #4074, decision 13: the number of model validations (`deserializeParsed`), the deterministic cost of a load.
const parses = vi.hoisted(() => ({ count: 0 }));

vi.mock('../../src/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/model')>();
  return {
    ...actual,
    deserializeParsed: (...args: Parameters<typeof actual.deserializeParsed>) => {
      parses.count += 1;
      return actual.deserializeParsed(...args);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => {
      const path = String(args[0]);
      if (readFailure.failNext !== null && path.endsWith(readFailure.failNext)) {
        readFailure.failNext = null;
        return Promise.reject(
          Object.assign(new Error('EMFILE: too many open files'), { code: 'EMFILE' }),
        );
      }
      return actual.readFile(...args);
    },
  };
});

vi.mock('../../mcp/image/textMeasurer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mcp/image/textMeasurer')>();
  return {
    ...actual,
    createFontBook: (...args: Parameters<typeof actual.createFontBook>) => {
      fontBooks.created += 1;
      return actual.createFontBook(...args);
    },
  };
});

const { Roots } = await import('../../mcp/paths');
const { findProject, loadProject } = await import('../../mcp/projects');
const { createServer } = await import('../../mcp/server');

const LAYER = 'cccccccc-0000-4000-8000-000000000001';

const spec = {
  format: 'mapping-spec',
  formatVersion: 15,
  id: 'lib',
  name: 'Lib',
  version: 1,
  fonts: [{ family: 'Acme', file: 'fonts/Acme.ttf' }],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        { id: 'btn', name: 'Button', component: 'components/btn.json', fields: [] },
      ],
    },
  ],
};

const component = (width: number) => ({
  format: 'mapping-component',
  formatVersion: 4,
  id: 'btn',
  name: 'btn',
  size: { width, height: 40 },
  template: { type: 'frame', layout: { type: 'row' }, children: [] },
});

function workspace() {
  const base = mkdtempSync(join(tmpdir(), 'mapping-cache-'));
  const dir = join(base, 'telas');
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(lib, 'fonts'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(spec));
  writeFileSync(join(lib, 'components', 'btn.json'), JSON.stringify(component(120)));
  cpSync('mcp/fonts/MappingMono-Bold.ttf', join(lib, 'fonts', 'Acme.ttf'));
  const parsed = parseSpecText(JSON.stringify(spec));
  if (!parsed.ok) throw new Error(`invalid spec: ${JSON.stringify(parsed)}`);
  const project = applySpecialization(
    projectWithLayer({
      name: 'Screens',
      now: NOW,
      firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
    }),
    parsed.spec,
    { packageSpecName: 'lib.spec.json' },
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  return { base, dir, lib, roots: new Roots([base]) };
}

describe('loadProject: cache and single read', () => {
  it('parses the mapping.json once', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const text = (await import('node:fs')).readFileSync(
      join(dir, 'mapping.json'),
      'utf8',
    );
    const parse = vi.spyOn(JSON, 'parse');
    try {
      await loadProject(roots, location);
      expect(parse.mock.calls.filter(([arg]) => arg === text)).toHaveLength(1);
    } finally {
      parse.mockRestore();
    }
  });

  it('reuses the catalog and the sources when nothing changed on disk', async () => {
    const { roots } = workspace();
    const location = await findProject(roots, 'telas');
    const first = await loadProject(roots, location);
    const second = await loadProject(roots, location);
    expect(second.fonts).toBe(first.fonts);
    expect(second.catalog.get('lib')).toBe(first.catalog.get('lib'));
  });

  it('does not keep an incomplete catalog after a transient read failure (#2815)', async () => {
    const { roots } = workspace();
    const location = await findProject(roots, 'telas');
    readFailure.failNext = 'btn.json';
    const first = await loadProject(roots, location);
    expect(readFailure.failNext).toBeNull();
    expect(first.catalog.get('lib')!.byType.get('btn')).toBeUndefined();
    // The file did not change (same size and `mtime`): the second load reads it again.
    const second = await loadProject(roots, location);
    expect(second.catalog.get('lib')!.byType.get('btn')).toBeDefined();
    // A complete load is still cached.
    const third = await loadProject(roots, location);
    expect(third.catalog.get('lib')).toBe(second.catalog.get('lib'));
  });

  it('sees the component and the source swapped on disk', async () => {
    const { lib, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const first = await loadProject(roots, location);
    const oldFont = first.fonts!.fontFor('Acme', 400, false);

    // Another file size and a different `mtime`: the cache no longer holds.
    const later = new Date(Date.now() + 60_000);
    writeFileSync(
      join(lib, 'components', 'btn.json'),
      JSON.stringify(component(200), null, 2),
    );
    cpSync('mcp/fonts/MappingSans-Regular.ttf', join(lib, 'fonts', 'Acme.ttf'));
    utimesSync(join(lib, 'components', 'btn.json'), later, later);
    utimesSync(join(lib, 'fonts', 'Acme.ttf'), later, later);

    const second = await loadProject(roots, location);
    expect(second.catalog.get('lib')).not.toBe(first.catalog.get('lib'));
    expect(JSON.stringify(second.catalog.get('lib')!.byType.get('btn'))).toContain(
      '"width":200',
    );
    expect(second.fonts).not.toBe(first.fonts);
    expect(second.fonts!.fontFor('Acme', 400, false)).not.toBe(oldFont);
  });

  it('list_projects does not parse the sources', async () => {
    const { base } = workspace();
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: [base] }).connect(serverSide);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(clientSide);
    const before = fontBooks.created;
    const result = await client.callTool({ name: 'list_projects', arguments: {} });
    const text = (result.content as { text: string }[])[0]!.text;
    expect(JSON.parse(text).projects).toHaveLength(1);
    expect(fontBooks.created).toBe(before);
    await client.close();
  });
});

describe('the drawing key covers the project files (CL5, finding 4)', () => {
  it('changes with an outside edit of mapping.json that keeps the revision', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const first = await loadProject(roots, location);
    const text = readFileSync(join(dir, 'mapping.json'), 'utf8');
    writeFileSync(join(dir, 'mapping.json'), text.replace('Screens', 'Screens (edited)'));
    const second = await loadProject(roots, location);
    expect(second.project.revision).toBe(first.project.revision);
    expect(second.drawingKey).not.toBe(first.drawingKey);
  });

  it('changes with a specs/ copy edited without a version bump', async () => {
    const { lib, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const first = await loadProject(roots, location);
    const edited = { ...spec, layers: [{ ...spec.layers[0]!, name: 'Edited UI' }] };
    writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(edited));
    const second = await loadProject(roots, location);
    expect(second.drawingKey).not.toBe(first.drawingKey);
  });
});

// Stage #4074 (MP2), decisions 6 to 11 and 13: a project is parsed once while the texts of `mapping.json` and of its
// `specs/` copies do not change. The hit is equal text (`===`), never the file's size and `mtime`.
describe('the project parse cache (decisions 6 to 8, 13)', () => {
  /** Runs `body` and returns how many times the model validated a project meanwhile. */
  async function parsesDuring(body: () => Promise<unknown>): Promise<number> {
    const before = parses.count;
    await body();
    return parses.count - before;
  }

  const keepStamp = (file: string, change: () => void) => {
    const { mtime, atime } = statSync(file);
    change();
    utimesSync(file, atime, mtime);
  };

  it('N loads of unchanged files give 1 parse', async () => {
    const { roots } = workspace();
    const location = await findProject(roots, 'telas');
    const count = await parsesDuring(async () => {
      for (let i = 0; i < 5; i++) await loadProject(roots, location);
    });
    expect(count).toBe(1);
  });

  it('a cached load returns the same project as the first one', async () => {
    const { roots } = workspace();
    const location = await findProject(roots, 'telas');
    const first = await loadProject(roots, location);
    const second = await loadProject(roots, location);
    expect(second.project).toBe(first.project);
    expect(second.drawingKey).toBe(first.drawingKey);
  });

  it('one changed byte with the same size and mtime gives a new parse', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    await loadProject(roots, location);
    const file = join(dir, 'mapping.json');
    keepStamp(file, () =>
      writeFileSync(file, readFileSync(file, 'utf8').replace('Screens', 'Screenz')),
    );
    let loaded: Awaited<ReturnType<typeof loadProject>> | undefined;
    const count = await parsesDuring(async () => {
      loaded = await loadProject(roots, location);
    });
    expect(count).toBe(1);
    expect(loaded!.project.project.name).toBe('Screenz');
  });

  it('a changed specs/ copy gives a new parse', async () => {
    const { lib, roots } = workspace();
    const location = await findProject(roots, 'telas');
    await loadProject(roots, location);
    const file = join(lib, 'lib.spec.json');
    // Same size and `mtime`: only the text tells.
    keepStamp(file, () =>
      writeFileSync(file, readFileSync(file, 'utf8').replace('"UI"', '"U2"')),
    );
    const count = await parsesDuring(() => loadProject(roots, location));
    expect(count).toBe(1);
  });

  it('a specs/ copy that was missing and appears gives a new parse', async () => {
    const { lib, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const file = join(lib, 'lib.spec.json');
    const text = readFileSync(file, 'utf8');
    rmSync(file);
    const first = await loadProject(roots, location);
    expect(first.specWarnings.map((w) => w.problem)).toContain('missing');
    writeFileSync(file, text);
    let second: Awaited<ReturnType<typeof loadProject>> | undefined;
    expect(
      await parsesDuring(async () => {
        second = await loadProject(roots, location);
      }),
    ).toBe(1);
    expect(second!.specWarnings).toEqual([]);
  });

  it('three concurrent loads give 1 parse', async () => {
    const { roots } = workspace();
    const location = await findProject(roots, 'telas');
    const count = await parsesDuring(() =>
      Promise.all([
        loadProject(roots, location),
        loadProject(roots, location),
        loadProject(roots, location),
      ]),
    );
    expect(count).toBe(1);
  });

  it('the text the caller gives goes through the same check', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const text = readFileSync(join(dir, 'mapping.json'), 'utf8');
    expect(await parsesDuring(() => loadProject(roots, location, text))).toBe(1);
    expect(await parsesDuring(() => loadProject(roots, location))).toBe(0);
    expect(await parsesDuring(() => loadProject(roots, location, text))).toBe(0);
    const edited = text.replace('Screens', 'Screenz');
    expect(await parsesDuring(() => loadProject(roots, location, edited))).toBe(1);
  });

  it('a ninth project evicts the least recently used', async () => {
    const { base, dir } = workspace();
    for (let i = 1; i <= 9; i++) cpSync(dir, join(base, `p${i}`), { recursive: true });
    const roots = new Roots([base]);
    const locations = await Promise.all(
      Array.from({ length: 9 }, (_, i) => findProject(roots, `p${i + 1}`)),
    );
    expect(
      await parsesDuring(async () => {
        for (const location of locations) await loadProject(roots, location);
      }),
    ).toBe(9);
    // 2 to 9 are still cached; 1 left first.
    expect(
      await parsesDuring(async () => {
        for (const location of locations.slice(1)) await loadProject(roots, location);
      }),
    ).toBe(0);
    expect(await parsesDuring(() => loadProject(roots, locations[0]!))).toBe(1);
  });

  it('a broken file is not cached', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const file = join(dir, 'mapping.json');
    const good = readFileSync(file, 'utf8');
    writeFileSync(file, '{"format":"mapping","version":1}');
    for (let i = 0; i < 2; i++) {
      let failure: unknown;
      const count = await parsesDuring(async () => {
        failure = await loadProject(roots, location).catch((e: unknown) => e);
      });
      expect(count, `attempt ${i + 1}`).toBe(1);
      expect(failure).toMatchObject({ code: 'invalid-project' });
    }
    writeFileSync(file, good);
    expect(await parsesDuring(() => loadProject(roots, location))).toBe(1);
  });

  it('three concurrent loads of a broken file share one failure and the next call parses again', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    // It still names its `specs/` copy, so the parse awaits a file read and the three loads overlap.
    const broken = {
      ...JSON.parse(readFileSync(join(dir, 'mapping.json'), 'utf8')),
      project: 5,
    };
    writeFileSync(join(dir, 'mapping.json'), JSON.stringify(broken));
    let failures: unknown[] = [];
    const count = await parsesDuring(async () => {
      failures = await Promise.all(
        [0, 1, 2].map(() => loadProject(roots, location).catch((e: unknown) => e)),
      );
    });
    expect(count).toBe(1);
    expect(failures.map((f) => (f as { code: string }).code)).toEqual([
      'invalid-project',
      'invalid-project',
      'invalid-project',
    ]);
    expect(await parsesDuring(() => loadProject(roots, location).catch(() => 0))).toBe(1);
  });

  it('a load through another reader (get_project_at) neither reads nor writes the cache', async () => {
    const { dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const text = readFileSync(join(dir, 'mapping.json'), 'utf8');
    const reader = {
      text: (file: string) => Promise.resolve(file === 'mapping.json' ? text : null),
      stamp: () => Promise.resolve(null),
    };
    // Nothing cached yet: the snapshot parses, and does not fill the cache.
    expect(
      await parsesDuring(() => loadProject(roots, location, undefined, { reader })),
    ).toBe(1);
    expect(await parsesDuring(() => loadProject(roots, location))).toBe(1);
    // Cached now: the snapshot still parses.
    expect(
      await parsesDuring(() => loadProject(roots, location, undefined, { reader })),
    ).toBe(1);
    expect(await parsesDuring(() => loadProject(roots, location))).toBe(0);
  });
});

describe('the cached project is shared and never mutated (decision 11)', () => {
  it('plan_changes, render_container, propose_changes and get_tree leave it equal to a fresh parse', async () => {
    const { base, dir, roots } = workspace();
    const location = await findProject(roots, 'telas');
    const cached = await loadProject(roots, location);
    const operations = [
      {
        op: 'add_container',
        as: '$c',
        name: 'Home',
        width: 400,
        height: 300,
        background: '#FFFFFF',
      },
      {
        op: 'create_marking',
        container: '$c',
        rect: { x: 10, y: 10, width: 100, height: 60 },
        annotation: { type: 'btn' },
      },
      { op: 'update_project', name: 'Renamed' },
    ];
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createServer({ roots: [base] }).connect(serverSide);
    const client = new Client({ name: 'test', version: '0' });
    await client.connect(clientSide);
    const calls = [
      { name: 'plan_changes', arguments: { project: 'telas', operations } },
      {
        name: 'render_container',
        arguments: { project: 'telas', ref: '$c', operations },
      },
      {
        name: 'propose_changes',
        arguments: { project: 'telas', title: 'T', operations },
      },
      { name: 'get_tree', arguments: { project: 'telas', ref: '$c', operations } },
    ];
    for (const call of calls) {
      const result = await client.callTool(call);
      expect(result.isError, `${call.name}: ${JSON.stringify(result.content)}`).not.toBe(
        true,
      );
    }
    await client.close();

    // The cache still holds the object the first load returned, and it equals a fresh parse of the same texts.
    const again = await loadProject(roots, location);
    expect(again.project).toBe(cached.project);
    const text = readFileSync(join(dir, 'mapping.json'), 'utf8');
    const raw: unknown = JSON.parse(text);
    const specs = new Map(
      referencedSpecFilesOf(raw).map((file) => [
        file,
        readFileSync(join(dir, file), 'utf8'),
      ]),
    );
    const fresh = deserializeParsed(raw, undefined, specs);
    if (!fresh.ok) throw new Error('fresh parse failed');
    expect(cached.project).toEqual(fresh.project);
  });
});
