import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applySpecialization,
  layoutTrees,
  parseSpecText,
  proposalFilePath,
  serialize,
  serializeProposal,
  type Project,
  type Rect,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import { builtinFontBook, measurerFor } from '../../mcp/image/textMeasurer';
import { readSpecInput } from '../../mcp/library';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { connect, type Connection } from './workspace';
import { openPreview } from '../../mcp/renderPreview';
import { propose, readProposal } from './proposalSupport';
import { projectWithLayer } from '../support/projectWithLayer';

// The continuous layout in the MCP batch (stage #3136, MZ2, decision 10): the result of each operation is laid
// out, so `plan_changes`, `propose_changes` and the proposal's changes carry the materialized rectangles.

const LIBRARY = resolve('tests/fixtures/materialized-size');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;
let mcp: Connection;

const dir = () => join(base, 'tamanho');

function project(): Project {
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const p = projectWithLayer({
    name: 'Size',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  return applySpecialization(p, parsed.spec, {
    packageSpecName: 'materialized-size.spec.json',
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-size-'));
  mkdirSync(join(dir(), 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir(), 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir(), 'mapping.json'), serialize(project()));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'tamanho'));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp.close();
  rmSync(base, { recursive: true, force: true });
});

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
const run = (operations: Operation[]): Promise<BatchResult> =>
  runBatch(loaded, operations, io);

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  name: 'Screen',
  width: 1000,
  height: 300,
  background: '#FFFFFF',
};
const TYPE = (id: string, values?: Record<string, string>) => ({
  type: `materialized-size/${id}`,
  ...(values ? { values } : {}),
});
const SHORT = 'Ok';
const LONG = 'A much longer label that makes its box and its sibling move';

/** A box with two labels, and a bar loose at x 40, all born with no `rect` or a wrong one. */
const creation = (firstText: string): Operation[] => [
  SCREEN,
  {
    op: 'create_marking',
    as: '$box',
    container: '$screen',
    annotation: TYPE('box'),
    rect: { x: 20, y: 20, width: 20, height: 20 },
  } as Operation,
  {
    op: 'create_marking',
    as: '$a',
    annotationAs: '$aText',
    inside: '$box',
    annotation: TYPE('label', { text: firstText }),
  } as Operation,
  {
    op: 'create_marking',
    as: '$b',
    inside: '$box',
    annotation: TYPE('label', { text: SHORT }),
  } as Operation,
  {
    op: 'create_marking',
    as: '$bar',
    container: '$screen',
    annotation: TYPE('bar'),
    rect: { x: 40, y: 200, width: 10, height: 10 },
  } as Operation,
];

const idOf = (result: BatchResult, alias: string) =>
  (result.aliases.get(alias) as { id: string }).id;
const rectOf = (result: BatchResult, alias: string): Rect =>
  result.project.markings.find((m) => m.id === idOf(result, alias))!.rect;

describe('the batch lays out the result of each operation', () => {
  it('a created tree is at its materialization, with no arrange_marking', async () => {
    const result = await run(creation(SHORT));
    expect(result.errors).toEqual([]);
    const [box, a, b] = [
      rectOf(result, '$box'),
      rectOf(result, '$a'),
      rectOf(result, '$b'),
    ];
    expect(a.x).toBe(box.x + 8);
    expect(b.x).toBe(a.x + a.width + 8);
    expect(box.width).toBe(8 + a.width + 8 + b.width + 8);
    // `fill` outside a slot: the room to the image's far edge (1000 - 40).
    expect(rectOf(result, '$bar')).toMatchObject({ x: 40, width: 960, height: 48 });
  });

  it('a batch that edits a label text gives the laid-out rectangles', async () => {
    const short = await run(creation(SHORT));
    const edited = await run([
      ...creation(SHORT),
      {
        op: 'update_annotation',
        annotation: '$aText',
        values: { text: LONG },
      } as Operation,
    ]);
    expect(edited.errors).toEqual([]);
    expect(rectOf(edited, '$a').width).toBeGreaterThan(rectOf(short, '$a').width);
    expect(rectOf(edited, '$box').width).toBeGreaterThan(rectOf(short, '$box').width);
    expect(rectOf(edited, '$b').x).toBe(
      rectOf(edited, '$a').x + rectOf(edited, '$a').width + 8,
    );
  });
});

describe('the proposal and its renders carry the laid-out rectangles', () => {
  /** The `to.rect` of every created marking, in the order the proposal lists them. */
  const createdRects = (id: string): Rect[] =>
    readProposal(dir(), id)
      .changes.filter((c) => c.entity === 'marking' && c.kind === 'create')
      .map((c) => (c as unknown as { to: { rect: Rect } }).to.rect);

  it('the changes of a proposal carry the laid-out rectangles', async () => {
    const proposed = await propose(mcp, 'tamanho', creation(SHORT));
    const rects = createdRects(proposed.proposal.id);
    // Created in order: the box, its two labels, the bar.
    const [box, a, b] = rects;
    expect(a!.x).toBe(box!.x + 8);
    expect(b!.x).toBe(a!.x + a!.width + 8);
    expect(box!.width).toBe(8 + a!.width + 8 + b!.width + 8);
  });

  const staleRect = (to: { rect: Rect }) => ({
    ...to,
    rect: { ...to.rect, width: 5, height: 5 },
  });

  it('the render of an open proposal draws the laid-out rectangles', async () => {
    const proposed = await propose(mcp, 'tamanho', creation(SHORT));
    const path = join(dir(), proposalFilePath(proposed.proposal.id));
    const expected = createdRects(proposed.proposal.id);
    const containerCode = proposed.created.find((c) => c.kind === 'container')!.ref!;
    const stored = readProposal(dir(), proposed.proposal.id);
    // Stale rectangles in the file (an agent's, or an older app's): the render still draws the layout.
    const stale = {
      ...stored,
      changes: stored.changes.map((c) =>
        c.entity === 'marking' && c.kind === 'create'
          ? { ...c, to: staleRect(c.to as unknown as { rect: Rect }) }
          : c,
      ),
    };
    writeFileSync(path, serializeProposal({ ...stale, revision: stale.revision + 1 }));
    const preview = await openPreview(new Roots([base]), () => Date.now(), {
      ref: containerCode,
      project: 'tamanho',
      proposal: proposed.proposal.ref,
    });
    const drawn = preview.before.markings
      .filter((m) => !loaded.project.markings.some((o) => o.id === m.id))
      .map((m) => m.rect);
    expect(drawn).toHaveLength(expected.length);
    // The laid-out rectangles of the fresh proposal, not the stale ones the file carries.
    expect(drawn.map((r) => r.width).sort()).toEqual(expected.map((r) => r.width).sort());
    expect(drawn.some((r) => r.width === 5)).toBe(false);
  });

  it('plan_changes answers with the laid-out result', async () => {
    const planned = await mcp.call<{ valid?: boolean }>('plan_changes', {
      project: 'tamanho',
      operations: creation(SHORT),
    });
    expect(planned.isError, JSON.stringify(planned.data)).toBe(false);
  });
});

// Stage #3883 (LU2, decisions 5 and 6): the batch passes the catalog of its last flush, so an `update_specialization`
// lays out only the trees whose inputs changed, and the ones it does lay out come out as a whole-library layout.
describe('an update_specialization in a batch lays out only the trees whose inputs changed', () => {
  const roots = () => new Roots([base]);
  let built: LoadedProject;
  let stale: LoadedProject;

  /** A copy of the library at `version`, with `edit` applied to one of its component files. */
  function libraryCopy(
    name: string,
    version: number,
    file: string,
    edit: (text: string) => string,
  ): string {
    const copy = join(base, name, 'materialized-size');
    cpSync(LIBRARY, copy, { recursive: true });
    const specFile = join(copy, 'materialized-size.spec.json');
    const spec = JSON.parse(readFileSync(specFile, 'utf8')) as object;
    writeFileSync(specFile, JSON.stringify({ ...spec, version }));
    const componentFile = join(copy, 'components', file);
    writeFileSync(componentFile, edit(readFileSync(componentFile, 'utf8')));
    return copy;
  }

  /** A folder project (with the library applied) that holds `project`, loaded as the server reads it. */
  async function folderWith(name: string, project: Project): Promise<LoadedProject> {
    const folder = join(base, name);
    mkdirSync(join(folder, 'specs'), { recursive: true });
    cpSync(LIBRARY, join(folder, 'specs', 'materialized-size'), { recursive: true });
    writeFileSync(join(folder, 'mapping.json'), serialize(project));
    return loadProject(roots(), await findProject(roots(), name));
  }

  beforeAll(async () => {
    // A project that already holds a laid-out tree (a box with two labels) and a loose bar.
    const first = await run(creation(SHORT));
    expect(first.errors).toEqual([]);
    built = await folderWith('tamanho-up', first.project);
    // The same project with every rectangle 2 px off its materialization: a layout of any tree would change them.
    stale = await folderWith('tamanho-stale', {
      ...first.project,
      markings: first.project.markings.map((m) => ({
        ...m,
        rect: { ...m.rect, width: Math.max(1, m.rect.width - 2) },
      })),
    });
  });

  const update = (loadedProject: LoadedProject, file: string): Promise<BatchResult> =>
    runBatch(loadedProject, [{ op: 'update_specialization', file } as Operation], {
      ...io,
      readSpecInput: (path) => readSpecInput(roots(), path),
    });

  it('a v2 that changes only a component no marking uses lays out no tree', async () => {
    const v2 = libraryCopy('ms-v2', 2, 'sized.json', (text) =>
      text.replace('#EADDFF', '#FFDDEE'),
    );
    const result = await update(stale, v2);
    expect(result.errors).toEqual([]);
    expect(result.steps).toHaveLength(1);
    expect(result.project.specializations).not.toBe(stale.project.specializations);
    // No tree was laid out: the markings are the very array the project started with, rectangles still off.
    expect(result.project.markings).toBe(stale.project.markings);
  });

  it('a v3 that changes the label gives the rectangles of every tree laid out with its catalog', async () => {
    const v3 = libraryCopy('ms-v3', 3, 'label.json', (text) =>
      text.replace('"size": 14, "lineHeight": 20', '"size": 16, "lineHeight": 24'),
    );
    const result = await update(built, v3);
    expect(result.errors).toEqual([]);
    const whole = layoutTrees(
      result.project,
      result.catalog,
      measurerFor(builtinFontBook()),
    ).project;
    const rects = (p: Project) => p.markings.map((m) => [m.id, m.rect]);
    expect(rects(result.project)).toEqual(rects(whole));
    // The label's text grew, so the tree of the box was laid out again and is not what the batch started with.
    const heights = (p: Project) => p.markings.map((m) => m.rect.height);
    expect(heights(result.project)).not.toEqual(heights(built.project));
  });
});
