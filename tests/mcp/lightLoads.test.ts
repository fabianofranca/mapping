import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it, vi } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import { seedThread } from './threadSupport';

// Stage #4074 (MP3), decisions 15 to 17: light loads. `list_threads` with no conversation reads nothing, the thread
// tools never load fonts, and `list_projects` does not read the libraries' components.
const counts = vi.hoisted(() => ({ fontBooks: 0, parses: 0, componentReads: 0 }));

vi.mock('../../src/model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/model')>();
  return {
    ...actual,
    deserializeParsed: (...args: Parameters<typeof actual.deserializeParsed>) => {
      counts.parses += 1;
      return actual.deserializeParsed(...args);
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: (...args: Parameters<typeof actual.readFile>) => {
      if (String(args[0]).endsWith('btn.json')) counts.componentReads += 1;
      return actual.readFile(...args);
    },
  };
});

vi.mock('../../mcp/image/textMeasurer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../mcp/image/textMeasurer')>();
  return {
    ...actual,
    createFontBook: (...args: Parameters<typeof actual.createFontBook>) => {
      counts.fontBooks += 1;
      return actual.createFontBook(...args);
    },
  };
});

const { createServer } = await import('../../mcp/server');
const { Roots } = await import('../../mcp/paths');
const { findProject, loadProject } = await import('../../mcp/projects');
const { projectSummary } = await import('../../mcp/views');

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

const component = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'btn',
  name: 'btn',
  size: { width: 120, height: 40 },
  template: { type: 'frame', layout: { type: 'row' }, children: [] },
};

function workspace() {
  const base = mkdtempSync(join(tmpdir(), 'mapping-light-'));
  const dir = join(base, 'telas');
  const lib = join(dir, 'specs', 'lib');
  mkdirSync(join(lib, 'components'), { recursive: true });
  mkdirSync(join(lib, 'fonts'), { recursive: true });
  writeFileSync(join(lib, 'lib.spec.json'), JSON.stringify(spec));
  writeFileSync(join(lib, 'components', 'btn.json'), JSON.stringify(component));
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
  return { base, dir };
}

// The responses are checked field by field below, so the parsed JSON is loosely typed on purpose.
interface Parsed {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function parseJson(text: string): Parsed {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function connect(base: string) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer({ roots: [base] }).connect(serverSide);
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    return { isError: result.isError === true, text, json: parseJson(text) };
  };
  return { client, call };
}

describe('list_threads with no conversation (decision 15)', () => {
  it('answers the empty page without loading the project', async () => {
    const { base } = workspace();
    const { client, call } = await connect(base);
    const parses = counts.parses;
    const fonts = counts.fontBooks;
    const got = await call('list_threads', { project: 'telas' });
    expect(got.isError).toBe(false);
    expect(got.json).toMatchObject({ total: 0, offset: 0, threads: [] });
    expect(got.json.project.name).toBe('telas');
    expect(counts.parses).toBe(parses);
    expect(counts.fontBooks).toBe(fonts);
    await client.close();
  });

  it('is the same empty page with anchor and with text', async () => {
    const { base } = workspace();
    const { client, call } = await connect(base);
    const plain = await call('list_threads', { project: 'telas' });
    const parses = counts.parses;
    const byText = await call('list_threads', { project: 'telas', text: 'x' });
    const byAnchor = await call('list_threads', {
      project: 'telas',
      anchor: { marking: 'mapping://telas/m/nope' },
    });
    expect(counts.parses).toBe(parses);
    expect(byText.json).toEqual(plain.json);
    expect(byAnchor.json).toEqual(plain.json);
    await client.close();
  });

  it('answers empty on an invalid mapping.json while get_project still refuses it', async () => {
    const { base, dir } = workspace();
    writeFileSync(join(dir, 'mapping.json'), '{ not json');
    const { client, call } = await connect(base);
    const listed = await call('list_threads', { project: 'telas' });
    expect(listed.isError).toBe(false);
    expect(listed.json.total).toBe(0);
    const project = await call('get_project', { project: 'telas' });
    expect(project.isError).toBe(true);
    expect(project.text).toContain('invalid-project');
    await client.close();
  });

  it('still refuses an invalid limit and a bad status', async () => {
    const { base } = workspace();
    const { client, call } = await connect(base);
    expect((await call('list_threads', { project: 'telas', limit: 0 })).isError).toBe(
      true,
    );
    expect(
      (await call('list_threads', { project: 'telas', status: 'bogus' })).isError,
    ).toBe(true);
    await client.close();
  });
});

describe('thread tools load without fonts (decision 16)', () => {
  it('list_threads, get_thread and post_message never build a font book', async () => {
    const { base, dir } = workspace();
    seedThread(dir, {
      anchor: { kind: 'marking', id: 'dddddddd-0000-4000-8000-000000000001' },
      messages: [{ by: 'human', text: 'Question' }],
    });
    const { client, call } = await connect(base);
    const fonts = counts.fontBooks;
    const listed = await call('list_threads', { project: 'telas' });
    expect(listed.json.total).toBe(1);
    const ref = listed.json.threads[0].ref as string;
    const got = await call('get_thread', { ref });
    expect(got.isError).toBe(false);
    const last = listed.json.threads[0].last.id as string;
    const posted = await call('post_message', { ref, text: 'Answer', after: last });
    expect(posted.isError).toBe(false);
    expect(counts.fontBooks).toBe(fonts);
    await client.close();
  });
});

describe('list_projects without the catalog (decision 17)', () => {
  it('reads no component file and keeps the response', async () => {
    const { base } = workspace();
    const { client, call } = await connect(base);
    const reads = counts.componentReads;
    const listed = await call('list_projects', {});
    expect(listed.json.projects).toHaveLength(1);
    expect(counts.componentReads).toBe(reads);
    const roots = new Roots([base]);
    const location = await findProject(roots, 'telas');
    const withCatalog = await loadProject(roots, location, undefined, { fonts: false });
    expect(withCatalog.catalog.size).toBeGreaterThan(0);
    const light = await loadProject(roots, location, undefined, { catalog: false });
    expect(light.catalog.size).toBe(0);
    const full = projectSummary(withCatalog);
    expect(listed.json.projects[0]).toEqual(JSON.parse(JSON.stringify(full)));
    await client.close();
  });
});
