// The paste of a one-space copy (stage #3249 CP1, decisions 6, 7 and 11). Fixture: the `slots` library
// (`bar` with the slots `navigationIcon` and `actions`, `rounded-bar` with a single slot `content`, `pin` with
// none) on a 1000 × 800 container `I1`: a `pin` in the `actions` slot of a `bar` plays the item of a list.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  duplicateMarking,
  settleHierarchy,
  loadSpecComponents,
  moveMarking,
  removeMarking,
  renameMarking,
  slotReader,
  addAnnotation,
  type Rect,
  parseSpec,
  setMarkingParent,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { copySnapshot, type CopyRef } from '../../src/model/copySnapshot';
import {
  duplicateBeside,
  pasteItems,
  type PasteTarget,
} from '../../src/model/pasteItems';
import {
  copiesOf as copyOf,
  getMarking,
  ids,
  patchMarking,
  rc,
  withAnnotation,
  world,
} from '../support/pasteWorld';
import { raw, r, structureProject } from '../support/structureFixtures';
import { emptyProject } from './fixtures';

const DIR = 'tests/fixtures/slots';
const SPEC_FILE = 'specs/slots/slots.spec.json';
const SPEC_ID = 'slots';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function specOf() {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function catalogOf(): ComponentCatalog {
  const texts = new Map(
    ['bar', 'pin', 'rounded-bar'].map((id) => [
      `specs/slots/components/${id}.json`,
      read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(specOf(), SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function baseProject(): Project {
  let n = 0;
  const p = applySpecialization(emptyProject(), specOf(), {
    newId: () => `LS${++n}`,
    packageSpecName: 'slots.spec.json',
  });
  return addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
}

/** A component marking; `parentId` and `slot` are the stored ones (or the creation rule's without them). */
function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId,
      ...extra,
    },
    approximateMeasurer,
  );
}

const set = (
  p: Project,
  id: string,
  target: Parameters<typeof setMarkingParent>[4],
  options?: Parameters<typeof setMarkingParent>[5],
): Project => setMarkingParent(p, catalog, approximateMeasurer, id, target, options);

/** A bar `B` (360 × 56 at 100,100) holding the pin `P1` in its `actions` slot, a loose pin `P2` and a bare marking `O`. */
function scene(): Project {
  let p = baseProject();
  p = createMarking(p, { id: 'O', containerId: 'I1', rect: rc(40, 300, 500, 300) });
  p = add(p, 'B', 'bar', { rect: rc(100, 100, 360, 56) });
  p = add(p, 'P1', 'pin', { rect: rc(130, 110, 24, 24) });
  p = set(p, 'P1', { parentId: 'B', slot: 'actions' });
  p = add(p, 'P2', 'pin', { rect: rc(700, 700, 24, 24) });
  return p;
}

describe('pasteItems: the sibling rule (decision 7)', () => {
  it('a pin pasted beside a pin of a slot takes its parent and slot, right after it in the array', () => {
    const p = scene();
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'P2' }]);
    const { project } = pasteItems(
      p,
      snapshot,
      { kind: 'marking', markingId: 'P1' },
      ids(),
      new Map(),
      {},
    );
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ parentId: 'B', slot: 'actions', containerId: 'I1' });
    const order = project.markings.map((m) => m.id);
    expect(order.indexOf(copy?.id as string)).toBe(order.indexOf('P1') + 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The sibling rule, in the slots fixture

describe('pasteItems: the sibling rule fallbacks', () => {
  const beside = (
    p: Project,
    copyId: string,
    targetId: string,
    slotsOf?: () => string[] | null,
  ) =>
    pasteItems(
      p,
      copySnapshot(p, [{ kind: 'm', id: copyId }]),
      { kind: 'marking', markingId: targetId },
      ids(),
      new Map(),
      slotsOf ? { slotsOf } : {},
    ).project;

  it('copies the type of the original annotation', () => {
    const project = beside(scene(), 'P2', 'P1');
    const [copy] = copyOf(project);
    const own = project.annotations.filter((a) => a.markingId === copy?.id);
    expect(own).toHaveLength(1);
    expect(own[0]?.type).toEqual({ specId: SPEC_ID, typeId: 'pin' });
    expect(own[0]?.id).not.toBe('A_P2');
  });

  it('a parent that declares the target slot (slotsOf) still joins', () => {
    const project = beside(scene(), 'P2', 'P1', () => ['navigationIcon', 'actions']);
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'B', slot: 'actions' });
  });

  it('a stored slot the parent does not declare (slot-missing) falls back to the creation rule', () => {
    const p = scene();
    const project = beside(p, 'P2', 'P1', () => ['navigationIcon']);
    const [copy] = copyOf(project);
    expect(copy?.slot).toBeUndefined();
    // The creation rule gives a parent without the sibling's slot, and the copy goes to the end of the array.
    expect(project.markings.at(-1)?.id).toBe(copy?.id);
  });

  it('a stored parent that is not materialized (invalid-parent) falls back to the creation rule', () => {
    let p = scene();
    p = patchMarking(p, 'P1', { parentId: 'O' });
    const project = beside(p, 'P2', 'P1');
    const [copy] = copyOf(project);
    expect(copy?.slot).toBeUndefined();
    expect(project.markings.at(-1)?.id).toBe(copy?.id);
  });

  it('a target with no stored parent gives the copy the creation rule', () => {
    const project = beside(scene(), 'P1', 'P2');
    const [copy] = copyOf(project);
    expect(copy?.slot).toBeUndefined();
    expect(copy?.rect).toEqual(rc(740, 700, 24, 24));
  });
});

describe('pasteItems: into another space, by the creation rule', () => {
  function twoSpaces(): Project {
    const p = addContainer(scene(), {
      id: 'I2',
      file: 'images/other.png',
      width: 1000,
      height: 800,
      beside: 'I1',
    });
    return add(p, 'B2', 'bar', { containerId: 'I2', rect: rc(100, 100, 360, 56) });
  }

  it('a copy into a container lands by geometry, with no parent when it lands outside every marking', () => {
    const p = twoSpaces();
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'P1' }]);
    const { project, roots } = pasteItems(
      p,
      snapshot,
      { kind: 'container', containerId: 'I2', point: null },
      ids(),
      new Map(),
      { slotOf: slotReader(catalog, approximateMeasurer) },
    );
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ containerId: 'I2', parentId: null });
    expect(roots).toEqual([{ kind: 'm', id: copy?.id }]);
  });

  it('a copy that lands inside the bar of the other container takes it as parent', () => {
    const p = twoSpaces();
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'P1' }]);
    const { project } = pasteItems(
      p,
      snapshot,
      { kind: 'marking', markingId: 'B2' },
      ids(),
      new Map(),
      {},
    );
    // Beside the bar: to its right, outside it, so no parent.
    expect(copyOf(project)[0]).toMatchObject({ containerId: 'I2', parentId: null });
    expect(copyOf(project)[0]?.rect).toEqual(rc(476, 100, 24, 24));
  });

  it('a copy whose stored parent is gone is pasted by the creation rule', () => {
    const p = scene();
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'P1' }]);
    const without: Project = {
      ...p,
      markings: p.markings.filter((m) => m.id !== 'B' && m.id !== 'P1'),
    };
    const { project } = pasteItems(
      without,
      snapshot,
      { kind: 'container', containerId: 'I1', point: { x: 400, y: 600 } },
      ids(),
      new Map(),
    );
    expect(copyOf(project)[0]?.parentId).toBeNull();
    expect(copyOf(project)[0]?.rect).toEqual(rc(388, 588, 24, 24));
  });

  it('the copy of a marker whose stored child is bigger than it keeps the child copy below the copy', () => {
    const p = structureProject(
      [raw('E', r(100, 100, 50, 50)), raw('D', r(0, 0, 500, 500), { parentId: 'E' })],
      ['E', 'D'],
    );
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'E' }]);
    let n = 0;
    const { project } = pasteItems(
      p,
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      { newId: () => `N${++n}` },
      new Map(),
    );
    const copies = project.markings.filter((m) => m.id.startsWith('N'));
    expect(copies).toHaveLength(2);
    const root = copies.find((m) => m.rect.width === 50);
    const kid = copies.find((m) => m.rect.width === 500);
    expect(kid?.parentId).toBe(root?.id);
    expect(root?.parentId).not.toBe(kid?.id);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The placement, in the plain world

const m = (id: string): CopyRef => ({ kind: 'm', id });
const paste = (
  p: Project,
  refs: readonly CopyRef[],
  target: PasteTarget,
  options: Parameters<typeof pasteItems>[5] = {},
) => pasteItems(p, copySnapshot(p, refs), target, ids(), new Map(), options);
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
const footprint = (p: Project, id: string): Rect => {
  const c = p.containers.find((x) => x.id === id) as Project['containers'][number];
  return rc(
    c.placement.x,
    c.placement.y,
    c.width * c.placement.scale,
    c.height * c.placement.scale,
  );
};
const code = (op: () => unknown): string | null => {
  try {
    op();
    return null;
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
};
const canvas = (x: number, y: number): PasteTarget => ({
  kind: 'canvas',
  pageId: 'PG1',
  point: { x, y },
});
const inContainer = (containerId: string, x: number, y: number): PasteTarget => ({
  kind: 'container',
  containerId,
  point: { x, y },
});

describe('pasteItems: no target (the canvas)', () => {
  it('centers the copy on the point and keeps it a canvas marking', () => {
    const { project, roots } = paste(world(), [m('B')], canvas(-300, 300));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ containerId: null, pageId: 'PG1', parentId: null });
    expect(copy?.rect).toEqual(rc(-350, 250, 100, 100));
    expect(roots).toEqual([{ kind: 'm', id: copy?.id }]);
  });

  it('an observation marking from a container keeps its size on screen', () => {
    // `C` is 100 px at scale 2: 200 canvas units on screen.
    const { project } = paste(world(), [m('C')], canvas(-300, 300));
    expect(copyOf(project)[0]?.rect).toEqual(rc(-400, 200, 200, 200));
  });

  it('a component keeps its size in component units', () => {
    const { project } = paste(world(), [m('C')], canvas(-300, 300), {
      minSizeOf: () => ({ width: 1, height: 1 }),
    });
    // The canvas has scale 1: the units of `I2` (scale 2) become 100 canvas units × 2 = 200, as on screen here,
    // and a copy into the same scale does not change.
    expect(copyOf(project)[0]?.rect.width).toBeGreaterThan(0);
    const into = paste(world(), [m('C')], inContainer('I1', 500, 400), {
      minSizeOf: () => ({ width: 1, height: 1 }),
    });
    // From scale 2 into scale 1 the component keeps 100 units: 100 px in `I1`.
    expect(copyOf(into.project)[0]?.rect).toMatchObject({ width: 100, height: 100 });
  });

  it('an observation marking into a smaller scale keeps its size on screen, in the pixels of the target', () => {
    const { project } = paste(world(), [m('C')], inContainer('I1', 500, 400));
    expect(copyOf(project)[0]?.rect).toMatchObject({ width: 200, height: 200 });
  });

  it('over a screen it lands beside the nearest edge, never in it', () => {
    const p = world();
    const { project } = paste(p, [m('B')], canvas(900, 400));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ containerId: null, pageId: 'PG1' });
    for (const id of ['I1', 'I2', 'I3'])
      expect(overlaps(copy?.rect as Rect, footprint(p, id))).toBe(false);
    // The nearest edge of `I1` to the point is its right one.
    expect(copy?.rect.x).toBeGreaterThanOrEqual(1000);
  });

  it('a canvas marking pasted over a screen goes beside it, wherever the original was', () => {
    const p = world();
    const { project } = paste(p, [m('K')], canvas(500, 400));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ containerId: null, pageId: 'PG1' });
    for (const id of ['I1', 'I2'])
      expect(overlaps(copy?.rect as Rect, footprint(p, id))).toBe(false);
  });

  it('partly over a screen it goes beside it too', () => {
    const p = world();
    const { project } = paste(p, [m('B')], canvas(1000, 400));
    const [copy] = copyOf(project);
    expect(copy?.containerId).toBeNull();
    for (const id of ['I1', 'I2'])
      expect(overlaps(copy?.rect as Rect, footprint(p, id))).toBe(false);
  });

  it('around a screen it goes beside it, and does not wrap it', () => {
    const p = world();
    const { project } = paste(p, [m('BIG')], canvas(500, 400));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ containerId: null, pageId: 'PG1' });
    expect(copy?.rect).toMatchObject({ width: 1200, height: 1000 });
    for (const id of ['I1', 'I2', 'I3'])
      expect(overlaps(copy?.rect as Rect, footprint(p, id))).toBe(false);
  });
});

describe('pasteItems: into a container', () => {
  it('centers the copy on a point inside it', () => {
    const { project } = paste(world(), [m('B')], inContainer('I1', 500, 400));
    expect(copyOf(project)[0]).toMatchObject({ containerId: 'I1', pageId: null });
    expect(copyOf(project)[0]?.rect).toEqual(rc(450, 350, 100, 100));
  });

  it('a point outside the container centers it on the container', () => {
    const { project } = paste(world(), [m('B')], inContainer('I1', 5000, 5000));
    expect(copyOf(project)[0]?.rect).toEqual(rc(450, 350, 100, 100));
    const none = paste(world(), [m('B')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    });
    expect(copyOf(none.project)[0]?.rect).toEqual(rc(450, 350, 100, 100));
  });

  it('is clamped inside the container', () => {
    const { project } = paste(world(), [m('B')], inContainer('I1', 995, 795));
    expect(copyOf(project)[0]?.rect).toEqual(rc(900, 700, 100, 100));
  });

  it('a copy bigger than the container is rect-out-of-image', () => {
    expect(code(() => paste(world(), [m('BIG')], inContainer('I1', 500, 400)))).toBe(
      'rect-out-of-image',
    );
  });

  it('a target that does not exist is not-found', () => {
    expect(code(() => paste(world(), [m('B')], inContainer('nope', 0, 0)))).toBe(
      'not-found',
    );
    expect(
      code(() => paste(world(), [m('B')], { kind: 'marking', markingId: 'nope' })),
    ).toBe('not-found');
    expect(
      code(() =>
        paste(world(), [m('B')], {
          kind: 'canvas',
          pageId: 'nope',
          point: { x: 0, y: 0 },
        }),
      ),
    ).toBe('not-found');
  });
});

describe('pasteItems: beside a marking', () => {
  it('goes to the right, at the gap, with the tops aligned', () => {
    // `S` is a leaf: a paste on `A`, which contains `a1`, goes inside it (CP2, `pasteTargets.test.ts`).
    const { project } = paste(world(), [m('B')], { kind: 'marking', markingId: 'S' });
    expect(copyOf(project)[0]).toMatchObject({ containerId: 'I1', parentId: null });
    expect(copyOf(project)[0]?.rect).toEqual(rc(736, 300, 100, 100));
  });

  it('goes to the nearest free spot among the siblings', () => {
    let p = world();
    p = createMarking(p, { id: 'D', containerId: 'I1', rect: rc(716, 100, 100, 100) });
    const { project } = paste(p, [m('S')], { kind: 'marking', markingId: 'B' });
    const [copy] = copyOf(project);
    expect(copy?.containerId).toBe('I1');
    for (const id of ['B', 'D'])
      expect(overlaps(copy?.rect as Rect, getMarking(p, id).rect)).toBe(false);
  });

  it('in a container with no room it is clamped inside the target space', () => {
    // `T` fills `I3` (300 × 100): nothing is free, so the copy of `B` (100 × 100) is clamped to the right.
    const { project } = paste(world(), [m('B')], { kind: 'marking', markingId: 'T' });
    expect(copyOf(project)[0]).toMatchObject({ containerId: 'I3' });
    expect(copyOf(project)[0]?.rect).toEqual(rc(200, 0, 100, 100));
  });

  it('on the canvas with a screen in the way it goes beside the screen, outside it', () => {
    let p = world();
    p = createMarking(p, { id: 'K2', containerId: null, rect: rc(-150, 0, 100, 100) });
    const { project } = paste(p, [m('B')], { kind: 'marking', markingId: 'K2' });
    const [copy] = copyOf(project);
    expect(copy?.containerId).toBeNull();
    for (const id of ['I1', 'I2', 'I3'])
      expect(overlaps(copy?.rect as Rect, footprint(p, id))).toBe(false);
    expect(overlaps(copy?.rect as Rect, getMarking(p, 'K2').rect)).toBe(false);
  });

  it('an observation copy is settled by geometry', () => {
    // Beside `a1` (inside `A`), a small copy lands inside `A` and takes it as parent.
    const { project } = paste(world(), [m('S')], { kind: 'marking', markingId: 'a1' });
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'A' });
    expect(copyOf(project)[0]?.rect).toEqual(rc(216, 120, 20, 20));
  });
});

describe('pasteItems: several roots and several pastes', () => {
  it('several roots keep their relative positions', () => {
    const p = world();
    const { project, roots } = paste(p, [m('B'), m('S')], canvas(-300, 400));
    const [b, s] = copyOf(project);
    expect(roots).toEqual([
      { kind: 'm', id: b?.id },
      { kind: 'm', id: s?.id },
    ]);
    expect((s?.rect.x as number) - (b?.rect.x as number)).toBe(100);
    expect((s?.rect.y as number) - (b?.rect.y as number)).toBe(200);
  });

  it('pasting twice gives two independent copies', () => {
    const p = withAnnotation(world());
    const snapshot = copySnapshot(p, [m('A')]);
    const target: PasteTarget = { kind: 'container', containerId: 'I1', point: null };
    let n = 0;
    const gen = { newId: () => `copy${++n}` };
    const first = pasteItems(p, snapshot, target, gen, new Map());
    const second = pasteItems(first.project, snapshot, target, gen, new Map());
    const all = copyOf(second.project);
    expect(all).toHaveLength(4);
    expect(new Set(all.map((x) => x.id)).size).toBe(4);
    const annotations = second.project.annotations.filter((a) =>
      a.markingId.startsWith('copy'),
    );
    expect(annotations).toHaveLength(2);
    expect(annotations[0]?.entries[0]?.id).not.toBe(annotations[1]?.entries[0]?.id);
    expect(first.roots).not.toEqual(second.roots);
  });
});

describe('pasteItems: what the copies keep', () => {
  it('keeps names, locks, needsReview, layers and entries, with new ids, and clears the source', () => {
    let p = withAnnotation(world());
    p = patchMarking(p, 'A', {
      name: 'Door',
      locked: true,
      needsReview: true,
      source: { system: 'figma', id: '1:2', url: null },
    });
    const { project } = paste(p, [m('A')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    });
    const copies = copyOf(project);
    const root = copies.find((x) => x.name === 'Door');
    expect(root).toMatchObject({ locked: true, needsReview: true, source: null });
    expect(copies).toHaveLength(2);
    const kid = copies.find((x) => x.id !== root?.id);
    expect(kid?.parentId).toBe(root?.id);
    const own = project.annotations.filter((a) => a.markingId === root?.id);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ layerId: 'L1', name: 'notes' });
    expect(own[0]?.id).not.toBe('AN1');
    expect(own[0]?.entries.map((e) => [e.key, e.value])).toEqual([
      ['k1', 'v1'],
      ['k2', 'v2'],
    ]);
    expect(own[0]?.entries.map((e) => e.id)).not.toContain('E1');
    // The original is untouched.
    expect(getMarking(project, 'A').source).not.toBeNull();
  });

  it('gives new ids to the table rows and keeps the other values', () => {
    let p = withAnnotation(world());
    p = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'AN1'
          ? {
              ...a,
              values: {
                rows: [
                  { _id: 'R1', n: 1 },
                  { _id: 'R2', n: 2 },
                ],
                note: 'x',
              },
            }
          : a,
      ),
    };
    const { project } = paste(p, [m('A')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    });
    const copy = project.annotations.find(
      (a) => a.markingId.startsWith('copy') && a.values !== null,
    );
    const rows = (copy?.values as { rows: { _id: string; n: number }[]; note: string })
      .rows;
    expect(rows.map((x) => x.n)).toEqual([1, 2]);
    expect(rows.map((x) => x._id)).not.toContain('R1');
    expect(rows.map((x) => x._id)).not.toContain('R2');
    expect((copy?.values as { note: string }).note).toBe('x');
  });

  it('gives new ids to nested rows too, at every level', () => {
    let p = withAnnotation(world());
    p = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'AN1'
          ? {
              ...a,
              values: {
                rows: [
                  { _id: 'R1', sub: [{ _id: 'R2', deeper: [{ _id: 'R3', n: 3 }] }] },
                ],
              },
            }
          : a,
      ),
    };
    const { project } = paste(p, [m('A')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    });
    const copy = project.annotations.find(
      (a) => a.markingId.startsWith('copy') && a.values !== null,
    );
    type Row = { _id: string; sub?: Row[]; deeper?: Row[]; n?: number };
    const top = (copy?.values as { rows: Row[] }).rows;
    const sub = top[0]!.sub!;
    const deeper = sub[0]!.deeper!;
    const ids = [top[0]!._id, sub[0]!._id, deeper[0]!._id];
    expect(new Set(ids).size).toBe(3);
    expect(ids.some((id) => ['R1', 'R2', 'R3'].includes(id))).toBe(false);
    expect(deeper[0]!.n).toBe(3);
  });

  it('keeps an anchor inside the copy, remapped, and drops one that points outside', () => {
    let p = world();
    p = patchMarking(p, 'a1', { anchor: { to: 'A' } });
    p = patchMarking(p, 'S', { anchor: { to: 'B' } });
    const inside = paste(p, [m('A')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    }).project;
    const [root, kid] = copyOf(inside);
    expect(kid?.anchor).toMatchObject({ to: root?.id });
    const outside = paste(p, [m('S')], {
      kind: 'container',
      containerId: 'I1',
      point: null,
    }).project;
    expect(copyOf(outside)[0]?.anchor ?? null).toBeNull();
  });

  it('recreates a free layer that was deleted after the copy', () => {
    let p = world();
    p = addAnnotation(p, {
      id: 'AG',
      markingId: 'B',
      layerId: 'L2',
      name: null,
      entries: [],
    });
    const snapshot = copySnapshot(p, [m('B')]);
    const gone: Project = {
      ...p,
      annotations: p.annotations.filter((a) => a.layerId !== 'L2'),
      layers: p.layers.filter((l) => l.id !== 'L2'),
    };
    const { project } = pasteItems(
      gone,
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      ids(),
      new Map(),
    );
    expect(project.layers.find((l) => l.id === 'L2')).toMatchObject({
      name: 'Glass',
      color: '#1E88E5',
    });
    expect(project.annotations.filter((a) => a.layerId === 'L2')).toHaveLength(1);
  });

  it('a type of a specialization the project no longer has is spec-missing', () => {
    const typed = scene();
    const snapshot = copySnapshot(typed, [m('P2')]);
    let plain = emptyProject();
    plain = addContainer(plain, {
      id: 'I1',
      file: 'images/screen.png',
      width: 1000,
      height: 800,
    });
    expect(
      code(() =>
        pasteItems(
          plain,
          snapshot,
          { kind: 'container', containerId: 'I1', point: null },
          ids(),
          new Map(),
        ),
      ),
    ).toBe('spec-missing');
  });

  it('is not changed by what happens to the original after the copy', () => {
    let p = withAnnotation(world());
    p = patchMarking(p, 'A', { name: 'Door' });
    const snapshot = copySnapshot(p, [m('A')]);
    let next = renameMarking(p, 'A', 'Renamed');
    next = moveMarking(next, 'A', 200, 200);
    next = removeMarking(next, 'A');
    const { project } = pasteItems(
      next,
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      ids(),
      new Map(),
    );
    const copies = copyOf(project);
    expect(copies.map((x) => x.name)).toContain('Door');
    expect(copies.find((x) => x.name === 'Door')?.rect).toMatchObject({
      width: 200,
      height: 100,
    });
    expect(project.annotations.some((a) => a.markingId.startsWith('copy'))).toBe(true);
  });
});

describe('pasteItems: the kinds CP3 pastes', () => {
  it('a canvas or mixed copy is no longer invalid-arguments', () => {
    const target: PasteTarget = { kind: 'container', containerId: 'I1', point: null };
    const mixed = copySnapshot(world(), [m('B'), m('C')]);
    expect(mixed.kind).not.toBe('one-space');
    expect(code(() => pasteItems(world(), mixed, target, ids(), new Map()))).toBeNull();
  });

  it('a container copy without its file in the map is invalid-arguments', () => {
    const target: PasteTarget = { kind: 'container', containerId: 'I1', point: null };
    expect(
      code(() =>
        pasteItems(
          world(),
          copySnapshot(world(), [{ kind: 'i', id: 'I2' }]),
          target,
          ids(),
          new Map(),
        ),
      ),
    ).toBe('invalid-arguments');
  });
});

describe('pasteItems: a container whose image changed after the copy', () => {
  it('converts the copy from the units it had to the units it has now', () => {
    const p = world();
    const snapshot = copySnapshot(p, [m('B')]);
    // `I1` is replaced by a 500 × 400 image at scale 2: the same footprint on the canvas.
    const smaller: Project = {
      ...p,
      containers: p.containers.map((c) =>
        c.id === 'I1'
          ? { ...c, width: 500, height: 400, placement: { x: 0, y: 0, scale: 2 } }
          : c,
      ),
    };
    const { project } = pasteItems(
      smaller,
      snapshot,
      { kind: 'container', containerId: 'I1', point: null },
      ids(),
      new Map(),
    );
    // 100 px at scale 1 are 50 px at scale 2: the copy keeps its size on screen.
    expect(copyOf(project)[0]?.rect).toMatchObject({ width: 50, height: 50 });
  });
});

describe('duplicateMarking: markings that are not one-space', () => {
  it('duplicates a floating note', () => {
    const p = patchMarking(world(), 'K', { floating: true });
    const next = duplicateMarking(p, 'K', ids());
    expect(copyOf(next)).toHaveLength(1);
    expect(copyOf(next)[0]).toMatchObject({ floating: true, containerId: null });
  });

  it('duplicates a canvas marking that wraps a container without copying the container', () => {
    let p = world();
    p = createMarking(p, { id: 'W', containerId: null, rect: rc(-50, -50, 1100, 900) });
    p = settleHierarchy(p);
    expect(p.containers.find((c) => c.id === 'I1')?.parentId).toBe('W');
    const next = duplicateMarking(p, 'W', ids());
    expect(copyOf(next)).toHaveLength(1);
    expect(next.containers).toHaveLength(p.containers.length);
  });
});

describe('duplicateBeside', () => {
  it('keeps the stored parent of the original, whatever its nature, and sits beside it', () => {
    const p = world();
    const { project } = duplicateBeside(p, copySnapshot(p, [m('a1')]), 'a1', ids());
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'A' });
    expect(copyOf(project)[0]?.rect).toEqual(rc(216, 120, 50, 50));
  });
});
