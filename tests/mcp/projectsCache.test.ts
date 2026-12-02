import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// `loadProject` (decision 7 of the stage): the `mapping.json` is parsed once; the catalog and the
// sources are cached by path, size and `mtime`; `list_projects` does not parse sources.
const fontBooks = vi.hoisted(() => ({ created: 0 }));
// #2815: `failNext` makes the next `readFile` of a file ending in that suffix throw `EMFILE` once.
const readFailure = vi.hoisted(() => ({ failNext: null as string | null }));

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
