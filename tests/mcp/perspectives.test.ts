import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addLayer,
  buildPerspective,
  createArrow,
  createMarking,
  serialize,
  type Project,
} from '../../src/model';
import { NOW } from '../model/fixtures';
import { hashOf, ok, errorOf } from './proposalSupport';
import { applyPerspectiveOp } from '../../mcp/perspectiveOps';
import { codeOf, connect, PNG_1X1, uuidFor, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// Perspectives through the MCP (stage #659, PE4): the reads (the writes are in `perspectivesWrite.test.ts`). `get_project` brings the summary and the
// arrival marks, `get_perspective` the roots with their position, `get_marking` and `get_container`
// say in which perspectives the root appears, and a v15 project is read as v16 without being rewritten.

const id = (name: string) => uuidFor(name, 'persp:');

interface PerspectiveSummary {
  id: string;
  name: string;
  roots: number;
  hiddenLayers: { id: string; name: string }[];
}
interface Arrival {
  root: string;
  name: string | null;
  from: string;
  fromName: string;
  perspectiveExists: boolean;
}
interface ProjectData {
  schemaVersion: number;
  migratedFrom?: number;
  perspectives: PerspectiveSummary[];
  arrivals: Arrival[];
}
interface PerspectiveData {
  id: string;
  name: string;
  hiddenLayers: { id: string; name: string }[];
  roots: {
    ref: string;
    kind: 'container' | 'marking';
    name: string | null;
    x: number;
    y: number;
    page: { id: string; name: string };
  }[];
  missing: string[];
}
interface WherePerspectives {
  root: string;
  perspectives: { id: string; name: string; x: number; y: number }[];
}

let base: string;
let mcp: Connection;
let dir: string;
let mappingPath: string;

/** Two containers and a floating marking; "Analytics" shows a screen and the floating one, hides "Data". */
function sample(): Project {
  let p = projectWithLayer({
    name: 'Perspectives',
    now: NOW,
    firstLayer: { id: id('L1'), name: 'Layer 1', color: '#D32F2F' },
  });
  p = addLayer(p, { id: id('L2'), name: 'Data', color: '#1976D2' });
  p = addContainer(p, { id: id('C1'), file: 'images/a.png', width: 100, height: 100 });
  p = addContainer(p, { id: id('C2'), file: 'images/b.png', width: 100, height: 100 });
  p = createMarking(p, {
    id: id('M1'),
    containerId: id('C1'),
    rect: { x: 5, y: 5, width: 20, height: 20 },
    name: 'Button',
  });
  p = createMarking(p, {
    id: id('F1'),
    containerId: null,
    floating: true,
    rect: { x: 900, y: 40, width: 80, height: 30 },
    name: 'Table',
  });
  const withRoots = buildPerspective(p, {
    id: id('P1'),
    name: 'Analytics',
    startFrom: null,
    hiddenLayers: [id('L2')],
  });
  return {
    ...p,
    perspectives: [
      {
        ...withRoots,
        items: [
          { root: id('C1'), x: 1200, y: 40 },
          { root: id('F1'), x: 1480, y: 260 },
        ],
      },
    ],
    arrivals: [{ root: id('F1'), from: id('P1'), fromName: 'Analytics' }],
  };
}

/**
 * The sample with an arrow `AR` between two markings of C1: "Analytics" (P1) has its own layout of it (`elbow`, the
 * sides and route apart from Full's), "Tablet" (P2) shows C1 and follows Full (`curve`).
 */
function arrowSample(): Project {
  let p = sample();
  p = createMarking(p, {
    id: id('M2'),
    containerId: id('C1'),
    rect: { x: 50, y: 50, width: 20, height: 20 },
  });
  p = createArrow(p, { id: id('AR'), from: id('M1'), to: id('M2') });
  const [analytics] = p.perspectives;
  const tablet = buildPerspective(p, {
    id: id('P2'),
    name: 'Tablet',
    startFrom: 'empty',
  });
  return {
    ...p,
    perspectives: [
      {
        ...analytics!,
        arrows: [
          {
            arrow: id('AR'),
            fromSide: 'right',
            toSide: 'left',
            points: [{ x: 40, y: 10 }],
            style: 'elbow',
          },
        ],
      },
      { ...tablet, items: [{ root: id('C1'), x: 10, y: 10 }] },
    ],
  };
}

function writeProject(target: string, text: string): void {
  mkdirSync(join(target, 'images'), { recursive: true });
  writeFileSync(join(target, 'mapping.json'), text);
  writeFileSync(join(target, 'images', 'a.png'), PNG_1X1);
  writeFileSync(join(target, 'images', 'b.png'), PNG_1X1);
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-perspectives-'));
  dir = join(base, 'persp');
  mappingPath = join(dir, 'mapping.json');
  writeProject(dir, serialize(sample()));
  writeProject(join(base, 'arrows'), serialize(arrowSample()));

  // The same project as v15 wrote it: without `project.id`, `perspectives` and `arrivals`.
  const old = JSON.parse(serialize(sample())) as Record<string, unknown>;
  old.schemaVersion = 15;
  delete old.perspectives;
  delete old.arrivals;
  delete (old.project as Record<string, unknown>).id;
  writeProject(join(base, 'v15'), `${JSON.stringify(old, null, 2)}\n`);

  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('get_project', () => {
  it('summarizes the perspectives and brings the arrival marks', async () => {
    const data = ok(await mcp.call<ProjectData>('get_project', { project: 'persp' }));
    expect(data.schemaVersion).toBe(28);
    expect(data.perspectives).toEqual([
      {
        id: id('P1'),
        name: 'Analytics',
        roots: 2,
        hiddenLayers: [{ id: id('L2'), name: 'Data' }],
      },
    ]);
    expect(data.arrivals).toEqual([
      {
        root: `mapping://persp/m/${codeOf(id('F1'))}`,
        name: 'Table',
        from: id('P1'),
        fromName: 'Analytics',
        perspectiveExists: true,
      },
    ]);
  });

  it('a v15 project is read as v16, without lists and without rewriting the file', async () => {
    const path = join(base, 'v15', 'mapping.json');
    const before = hashOf(path);
    const data = ok(await mcp.call<ProjectData>('get_project', { project: 'v15' }));
    expect(data).toMatchObject({ schemaVersion: 28, migratedFrom: 15 });
    expect(data.perspectives).toEqual([]);
    expect(data.arrivals).toEqual([]);
    expect(hashOf(path)).toBe(before);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toMatchObject({ schemaVersion: 15 });
  });
});

describe('get_perspective', () => {
  it('brings the roots with their position and the hidden layers', async () => {
    const data = ok(
      await mcp.call<PerspectiveData>('get_perspective', {
        project: 'persp',
        id: id('P1'),
      }),
    );
    expect(data).toMatchObject({
      id: id('P1'),
      name: 'Analytics',
      hiddenLayers: [{ id: id('L2'), name: 'Data' }],
    });
    expect(data.roots).toEqual([
      {
        ref: `mapping://persp/i/${codeOf(id('C1'))}`,
        kind: 'container',
        name: null,
        x: 1200,
        y: 40,
        page: { id: expect.any(String), name: 'Page 1' },
      },
      {
        ref: `mapping://persp/m/${codeOf(id('F1'))}`,
        kind: 'marking',
        name: 'Table',
        x: 1480,
        y: 260,
        page: { id: expect.any(String), name: 'Page 1' },
      },
    ]);
  });

  it('accepts the perspective name, case-insensitive', async () => {
    const data = ok(
      await mcp.call<PerspectiveData>('get_perspective', {
        project: 'persp',
        id: 'analytics',
      }),
    );
    expect(data.id).toBe(id('P1'));
  });

  it('an id that does not exist fails with perspective-not-found, the list and the hint', async () => {
    const error = errorOf(
      await mcp.call('get_perspective', { project: 'persp', id: 'does-not-exist' }),
    );
    expect(error.code).toBe('perspective-not-found');
    expect(error.perspectives).toEqual([{ id: id('P1'), name: 'Analytics' }]);
    expect(String((error as { hint?: string }).hint)).toContain('get_project');
  });
});

describe('get_marking and get_container', () => {
  it('the floating marking says in which perspectives its root appears', async () => {
    const data = ok(
      await mcp.call<WherePerspectives>('get_marking', {
        ref: `mapping://persp/m/${codeOf(id('F1'))}`,
      }),
    );
    expect(data.perspectives).toEqual([
      { id: id('P1'), name: 'Analytics', x: 1480, y: 260 },
    ]);
  });

  it('a marking inside the container follows the container root', async () => {
    const data = ok(
      await mcp.call<WherePerspectives>('get_marking', {
        ref: `mapping://persp/m/${codeOf(id('M1'))}`,
      }),
    );
    expect(data.root).toBe(`mapping://persp/i/${codeOf(id('C1'))}`);
    expect(data.perspectives).toEqual([
      { id: id('P1'), name: 'Analytics', x: 1200, y: 40 },
    ]);
  });

  it('a container that no perspective shows brings the empty list', async () => {
    const data = ok(
      await mcp.call<WherePerspectives>('get_container', {
        ref: `mapping://persp/i/${codeOf(id('C2'))}`,
      }),
    );
    expect(data.perspectives).toEqual([]);
  });

  it('the container says its position in the perspective', async () => {
    const data = ok(
      await mcp.call<WherePerspectives>('get_container', {
        ref: `mapping://persp/i/${codeOf(id('C1'))}`,
      }),
    );
    expect(data.perspectives).toEqual([
      { id: id('P1'), name: 'Analytics', x: 1200, y: 40 },
    ]);
  });
});

describe('the reads never write perspectives', () => {
  it('no read changes mapping.json', async () => {
    const before = hashOf(mappingPath);
    for (const [name, args] of [
      ['get_project', { project: 'persp' }],
      ['get_perspective', { project: 'persp', id: id('P1') }],
      ['get_marking', { ref: `mapping://persp/m/${codeOf(id('F1'))}` }],
      ['get_container', { ref: `mapping://persp/i/${codeOf(id('C1'))}` }],
    ] as const) {
      expect((await mcp.call(name, args)).isError, name).toBe(false);
    }
    expect(hashOf(mappingPath)).toBe(before);
  });

  it('get_perspective is read-only in the tool annotations', async () => {
    const { tools } = await mcp.client.listTools();
    const tool = tools.find((t) => t.name === 'get_perspective');
    expect(tool?.annotations?.readOnlyHint).toBe(true);
  });
});

describe('arrow layout per perspective (stage #2798, decisions 13 and 14)', () => {
  interface ArrowPerspectives {
    perspectives: { id: string; name: string; style: string; ownLayout: boolean }[];
  }
  const arrowRef = `mapping://arrows/m/${codeOf(id('AR'))}`;

  it('get_marking of an arrow gives, per perspective, the style shown and whether the layout is its own', async () => {
    const data = ok(await mcp.call<ArrowPerspectives>('get_marking', { ref: arrowRef }));
    expect(data.perspectives).toEqual([
      { id: id('P1'), name: 'Analytics', style: 'elbow', ownLayout: true },
      { id: id('P2'), name: 'Tablet', style: 'curve', ownLayout: false },
    ]);
  });

  it('get_perspective does not change: the roots and the hidden layers only', async () => {
    const data = ok(
      await mcp.call<PerspectiveData>('get_perspective', {
        project: 'arrows',
        id: id('P1'),
      }),
    );
    expect(Object.keys(data).sort()).toEqual(['hiddenLayers', 'id', 'name', 'roots']);
  });

  it('a marking that is not an arrow keeps the position-only items', async () => {
    const data = ok(
      await mcp.call<WherePerspectives>('get_marking', {
        ref: `mapping://arrows/m/${codeOf(id('M1'))}`,
      }),
    );
    expect(data.perspectives).toEqual([
      { id: id('P1'), name: 'Analytics', x: 1200, y: 40 },
      { id: id('P2'), name: 'Tablet', x: 10, y: 10 },
    ]);
  });

  it('add_perspective started from a perspective with entries previews no entries', () => {
    const project = arrowSample();
    const source = project.perspectives[0]!;
    expect(source.arrows).toHaveLength(1);
    const step = applyPerspectiveOp(
      { op: 'add_perspective', name: 'Copy', start: 'Analytics' },
      project,
      {
        perspective: () => source,
        root: (text) => text,
      },
    );
    const made = step.project.perspectives.at(-1)!;
    expect(made.items).toEqual(source.items);
    expect(made.arrows).toBeUndefined();
    // The source keeps its own.
    expect(step.project.perspectives[0]!.arrows).toHaveLength(1);
  });
});
