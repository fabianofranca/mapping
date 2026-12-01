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
  parseSpecText,
  serialize,
  setMarkingRect,
  type Project,
  type Rect,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { ok } from './proposalSupport';
import { connect, type Connection } from './workspace';
import { projectWithLayer } from '../support/projectWithLayer';

// The MCP and the materialized size (stage #3136, MZ7, decisions 20 and 23): `rect` of a materialized marking gives
// only the position, `fit_marking` is Fit to materialization, `arrange_marking` is an accepted no-op, and
// `get_marking` and the issues say which axes are resizable and which markings differ from their materialization.

const LIBRARY = resolve('tests/fixtures/materialized-size');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;
let differing: LoadedProject;
let mcp: Connection;

const dir = (name: string) => join(base, name);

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

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};
const run = (
  operations: Operation[],
  from: LoadedProject = loaded,
): Promise<BatchResult> => runBatch(from, operations, io);

const SCREEN: Operation = {
  op: 'add_container',
  as: '$screen',
  name: 'Screen',
  width: 1000,
  height: 300,
  background: '#FFFFFF',
};
const TYPE = (id: string, values?: Record<string, string | number>) => ({
  type: `materialized-size/${id}`,
  ...(values ? { values } : {}),
});
const label = (as: string, rect?: Rect, text = 'Ok'): Operation =>
  ({
    op: 'create_marking',
    as,
    container: '$screen',
    annotation: TYPE('label', { text }),
    ...(rect ? { rect } : {}),
  }) as Operation;

const idOf = (result: BatchResult, alias: string) =>
  (result.aliases.get(alias) as { id: string }).id;
const rectOf = (result: BatchResult, alias: string): Rect =>
  result.project.markings.find((m) => m.id === idOf(result, alias))!.rect;
const ignored = (result: BatchResult, index: number) =>
  result.deprecations.filter((d) => d.index === index && d.code === 'ignored-argument');

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-msize-'));
  mkdirSync(join(dir('tamanho'), 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir('tamanho'), 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir('tamanho'), 'mapping.json'), serialize(project()));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'tamanho'));
  // A second project whose label (and so the box that hugs it) was stretched by hand: a stored rectangle that differs.
  const built = await run([
    SCREEN,
    label('$a'),
    {
      op: 'create_marking',
      as: '$sized',
      container: '$screen',
      annotation: TYPE('sized', { w: 100, h: 60 }),
      rect: { x: 20, y: 150, width: 100, height: 60 },
    } as Operation,
    {
      op: 'create_marking',
      as: '$plain',
      container: '$screen',
      rect: { x: 600, y: 20, width: 50, height: 50 },
    } as Operation,
  ]);
  const aId = idOf(built, '$a');
  const stretched = setMarkingRect(built.project, aId, {
    ...built.project.markings.find((m) => m.id === aId)!.rect,
    width: 400,
    height: 90,
  });
  mkdirSync(join(dir('desvio'), 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir('desvio'), 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir('desvio'), 'mapping.json'), serialize(stretched));
  differing = await loadProject(roots, await findProject(roots, 'desvio'));
  mcp = await connect([base]);
});

afterAll(async () => {
  await mcp.close();
  rmSync(base, { recursive: true, force: true });
});

describe('create_marking: rect gives the position only', () => {
  it('a label with a 300×90 rect keeps x and y and is born at its materialized size, with ignored-argument', async () => {
    const free = await run([SCREEN, label('$a')]);
    const result = await run([
      SCREEN,
      label('$a', { x: 30, y: 40, width: 300, height: 90 }),
    ]);
    expect(result.errors).toEqual([]);
    const rect = rectOf(result, '$a');
    expect(rect).toMatchObject({ x: 30, y: 40 });
    expect({ width: rect.width, height: rect.height }).toEqual({
      width: rectOf(free, '$a').width,
      height: rectOf(free, '$a').height,
    });
    expect(rect.width).toBeLessThan(300);
    const [warning] = ignored(result, 1);
    expect(warning?.message).toContain('300×90');
  });

  it('the ignored-argument note quotes the size the layout gives a fill bar, not the one it was born at (CL1 5.6 and 5.13)', async () => {
    const result = await run([
      SCREEN,
      {
        op: 'create_marking',
        as: '$bar',
        container: '$screen',
        annotation: TYPE('bar'),
        rect: { x: 40, y: 20, width: 380, height: 200 },
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const bar = rectOf(result, '$bar');
    const [warning] = ignored(result, 1);
    expect(warning?.message).toContain('380×200');
    expect(warning?.message).toContain(`(${bar.width}×${bar.height})`);
  });

  it('with inside a row slot, the whole rect is ignored', async () => {
    const result = await run([
      SCREEN,
      {
        op: 'create_marking',
        as: '$box',
        container: '$screen',
        annotation: TYPE('box'),
        rect: { x: 20, y: 20, width: 20, height: 20 },
      } as Operation,
      {
        ...label('$a', { x: 500, y: 200, width: 300, height: 90 }),
        container: undefined,
        inside: '$box',
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const [box, a] = [rectOf(result, '$box'), rectOf(result, '$a')];
    expect(a.x).toBe(box.x + 8);
    expect(a.width).toBeLessThan(300);
    expect(ignored(result, 2)).toHaveLength(1);
    expect(ignored(result, 2)[0]!.message).toContain('slot');
  });

  it('on sized, the warning names the fields w and h', async () => {
    const result = await run([
      SCREEN,
      {
        op: 'create_marking',
        as: '$s',
        container: '$screen',
        annotation: TYPE('sized', { w: 100, h: 60 }),
        rect: { x: 20, y: 150, width: 300, height: 90 },
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    expect(rectOf(result, '$s')).toEqual({ x: 20, y: 150, width: 100, height: 60 });
    const [warning] = ignored(result, 1);
    expect(warning?.message).toContain('`w`');
    expect(warning?.message).toContain('`h`');
  });
});

describe('a position near the image edge', () => {
  it('create and update at the far edge keep the minimum size and slide back inside, with no rect-too-small', async () => {
    const result = await run([
      SCREEN,
      label('$a', { x: 995, y: 295, width: 10, height: 10 }),
      {
        op: 'update_marking',
        marking: '$a',
        rect: { x: 999, y: 299, width: 10, height: 10 },
      } as Operation,
    ]);
    expect(result.errors).toEqual([]);
    const rect = rectOf(result, '$a');
    expect(rect.x).toBeGreaterThanOrEqual(0);
    expect(rect.y).toBeGreaterThanOrEqual(0);
    expect(rect.x + rect.width).toBeLessThanOrEqual(1000);
    expect(rect.y + rect.height).toBeLessThanOrEqual(300);
  });
});

describe('update_marking: rect moves and does not resize', () => {
  it('moves a label to x and y and keeps its materialized size', async () => {
    const created = await run([SCREEN, label('$a')]);
    const size = rectOf(created, '$a');
    const moved = await run([
      SCREEN,
      label('$a'),
      {
        op: 'update_marking',
        marking: '$a',
        rect: { x: 200, y: 100, width: 300, height: 90 },
      } as Operation,
    ]);
    expect(moved.errors).toEqual([]);
    expect(rectOf(moved, '$a')).toEqual({
      x: 200,
      y: 100,
      width: size.width,
      height: size.height,
    });
    expect(ignored(moved, 2)).toHaveLength(1);
  });

  it('a move that keeps the size says nothing', async () => {
    const created = await run([SCREEN, label('$a')]);
    const size = rectOf(created, '$a');
    const moved = await run([
      SCREEN,
      label('$a'),
      {
        op: 'update_marking',
        marking: '$a',
        rect: { x: 200, y: 100, width: size.width, height: size.height },
      } as Operation,
    ]);
    expect(rectOf(moved, '$a')).toMatchObject({ x: 200, y: 100 });
    expect(ignored(moved, 2)).toEqual([]);
  });
});

describe('fit_marking and arrange_marking', () => {
  const plainId = () =>
    differing.project.markings.find(
      (m) =>
        m.name === null &&
        !differing.project.annotations.some((a) => a.markingId === m.id),
    )!.id;
  const labelId = () => {
    const annotation = differing.project.annotations.find(
      (a) => a.type?.typeId === 'label',
    )!;
    return annotation.markingId;
  };

  it('fit_marking fixes a marking whose stored rectangle differs from its materialization', async () => {
    const fitted = await run(
      [{ op: 'fit_marking', marking: labelId() } as Operation],
      differing,
    );
    expect(fitted.errors).toEqual([]);
    const rect = fitted.project.markings.find((m) => m.id === labelId())!.rect;
    expect(rect.width).toBeLessThan(400);
    expect(rect.height).toBeLessThan(90);
    // Fitting again changes nothing.
    const again = await run([{ op: 'fit_marking', marking: labelId() } as Operation], {
      ...differing,
      project: fitted.project,
    });
    expect(again.project).toBe(fitted.project);
  });

  it('fit_marking of an observation marking gives not-fittable', async () => {
    const result = await run(
      [{ op: 'fit_marking', marking: plainId() } as Operation],
      differing,
    );
    expect(result.errors[0]?.code).toBe('not-fittable');
  });

  it('arrange_marking changes nothing and warns that the layout is continuous', async () => {
    const result = await run(
      [{ op: 'arrange_marking', marking: labelId() } as Operation],
      differing,
    );
    expect(result.errors).toEqual([]);
    expect(result.project.markings).toEqual(differing.project.markings);
    const [warning] = result.deprecations.filter((d) => d.index === 0);
    expect(warning?.message).toContain('layout is continuous');
  });
});

describe('reading: sizeFields and size-differs', () => {
  const markingOf = (typeId: string): string =>
    differing.project.annotations.find((a) => a.type?.typeId === typeId)!.markingId;
  type MarkingView = {
    sizeFields?: Record<string, string>;
    incompleteAnnotations: number;
    layers: { annotations: { issues?: { code: string }[] }[] }[];
  };
  const read = async (typeId: string): Promise<MarkingView> =>
    ok(
      await mcp.call<MarkingView>('get_marking', {
        ref: markingOf(typeId),
        project: 'desvio',
      }),
    );
  const codes = (view: MarkingView): string[] =>
    view.layers.flatMap((l) =>
      l.annotations.flatMap((a) => (a.issues ?? []).map((i) => i.code)),
    );

  it('get_marking of sized gives sizeFields, and a label gives none', async () => {
    expect((await read('sized')).sizeFields).toEqual({ width: 'w', height: 'h' });
    expect((await read('label')).sizeFields).toBeUndefined();
  });

  it('the issues of get_marking carry size-differs for the stretched label only', async () => {
    const stretched = await read('label');
    expect(codes(stretched)).toContain('size-differs');
    expect(stretched.incompleteAnnotations).toBeGreaterThan(0);
    expect(codes(await read('sized'))).not.toContain('size-differs');
  });

  it('get_project counts size-differs among the pending items', async () => {
    const project = ok(
      await mcp.call<{ issues: { byCode?: Record<string, number> } }>('get_project', {
        project: 'desvio',
      }),
    );
    expect(project.issues.byCode?.['size-differs']).toBe(1);
  });
});
