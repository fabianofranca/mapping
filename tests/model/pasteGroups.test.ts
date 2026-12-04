// The canvas and mixed copies and the duplicate by space (stage #3249 CP3, decisions 8, 9 and 12). Fixture: `world()`
// (`tests/support/pasteWorld.ts`): `I1` (0,0) 1000 × 800; `I2` (1200,0) 800 × 600 on the canvas; `I3` far right; in
// `I1` `A` (holding `a1`), `B`, `S`; in `I2` `C`; on the canvas `K` and `BIG`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  createPage,
  addContainer,
  loadSpecComponents,
  parseSpec,
  setMarkingParent,
  settleHierarchy,
  type ComponentCatalog,
  type NewComponentArgs,
  type Marking,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../../src/model';
import { copySnapshot, type CopyRef } from '../../src/model/copySnapshot';
import { duplicateItems, pasteItems, type PasteTarget } from '../../src/model/pasteItems';
import { getMarking, ids, rc, world } from '../support/pasteWorld';
import { emptyProject } from './fixtures';

const FILES = new Map([
  ['images/one.png', 'images/one-2.png'],
  ['images/two.png', 'images/two-2.png'],
  ['images/three.png', 'images/three-2.png'],
]);
const CANVAS = (x: number, y: number): PasteTarget => ({
  kind: 'canvas',
  pageId: 'PG1',
  point: { x, y },
});
const I = (id: string): CopyRef => ({ kind: 'i', id });
const M = (id: string): CopyRef => ({ kind: 'm', id });

const footprint = (c: ProjectContainer): Rect =>
  rc(
    c.placement.x,
    c.placement.y,
    c.width * c.placement.scale,
    c.height * c.placement.scale,
  );
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
const container = (p: Project, id: string): ProjectContainer =>
  p.containers.find((c) => c.id === id) as ProjectContainer;
const fresh = (p: Project, before: Project): ProjectContainer[] =>
  p.containers.filter((c) => !before.containers.some((o) => o.id === c.id));

/** `world()` with a frame `F` on the canvas that wraps `I1` and `I2`, and a note `N` far from everything. */
function framed(): Project {
  let p = world();
  p = createMarking(p, {
    id: 'F',
    containerId: null,
    rect: rc(-50, -50, 2100, 900),
    name: 'Flow',
  });
  p = createMarking(p, {
    id: 'N',
    containerId: null,
    rect: rc(-900, 1200, 200, 100),
    floating: true,
  });
  return settleHierarchy(p);
}

describe('the canvas copy (decision 8)', () => {
  it('with no target, centers the block on the point and keeps the relative positions and the scales', () => {
    const p = world();
    const snap = copySnapshot(p, [I('I1'), I('I2')]);
    expect(snap.kind).toBe('canvas');
    const { project, roots } = pasteItems(p, snap, CANVAS(6000, 6000), ids(), FILES);
    const [c1, c2] = fresh(project, p);
    expect(roots.map((r) => r.kind)).toEqual(['i', 'i']);
    const a = container(project, roots[0]?.id as string);
    const b = container(project, roots[1]?.id as string);
    expect(a.id).toBe(c1?.id);
    expect(b.id).toBe(c2?.id);
    // The block (I1 and I2: 2000 × 800) is centered on (6000, 6000).
    expect(a.placement.x).toBe(5000);
    expect(a.placement.y).toBe(5600);
    expect(b.placement).toEqual({ x: 6200, y: 5600, scale: 2 });
    expect(a.file).toBe('images/one-2.png');
    expect(b.file).toBe('images/two-2.png');
  });

  it('with a target container, goes to its right at IMAGE_GAP, tops aligned', () => {
    const p = world();
    const snap = copySnapshot(p, [I('I1')]);
    const target: PasteTarget = { kind: 'container', containerId: 'I3', point: null };
    const { project, roots } = pasteItems(p, snap, target, ids(), FILES);
    const copy = container(project, roots[0]?.id as string);
    expect(copy.placement.x).toBe(4300 + 50);
    expect(copy.placement.y).toBe(0);
  });

  it('with a target marking in a container, goes to the right of its container', () => {
    const p = world();
    const snap = copySnapshot(p, [I('I1')]);
    const target: PasteTarget = { kind: 'marking', markingId: 'T' }; // T lives in I3
    const { project, roots } = pasteItems(p, snap, target, ids(), FILES);
    expect(container(project, roots[0]?.id as string).placement).toMatchObject({
      x: 4350,
      y: 0,
    });
  });

  it('pastes inside a canvas frame that contains others, beside its screens', () => {
    let p = world();
    // A wide frame around I3 with room at the right of it.
    p = createMarking(p, { id: 'W', containerId: null, rect: rc(3900, -50, 3000, 600) });
    p = settleHierarchy(p);
    expect(container(p, 'I3').parentId).toBe('W');
    const snap = copySnapshot(p, [I('I2')]);
    const target: PasteTarget = {
      kind: 'marking',
      markingId: 'W',
      point: { x: 6000, y: 250 },
    };
    const { project, roots } = pasteItems(p, snap, target, ids(), FILES);
    const copy = container(project, roots[0]?.id as string);
    const box = footprint(copy);
    expect(box.x).toBeGreaterThanOrEqual(3900);
    expect(box.x + box.width).toBeLessThanOrEqual(6900);
    expect(copy.parentId).toBe('W');
    expect(overlaps(box, footprint(container(project, 'I3')))).toBe(false);
  });

  it('moves the block to the nearest place that overlaps no screen', () => {
    const p = world();
    const snap = copySnapshot(p, [I('I3')]);
    // Centered on the middle of I1: the copy of I3 (300 × 100) would sit inside it.
    const { project, roots } = pasteItems(p, snap, CANVAS(500, 400), ids(), FILES);
    const copy = footprint(container(project, roots[0]?.id as string));
    for (const other of p.containers)
      expect(overlaps(copy, footprint(other))).toBe(false);
  });

  it('a note alone is centered on the point, and never enters a container', () => {
    const p = framed();
    const snap = copySnapshot(p, [M('N')]);
    expect(snap.kind).toBe('canvas');
    const { project, roots } = pasteItems(p, snap, CANVAS(500, 400), ids(), FILES);
    const note = getMarking(project, roots[0]?.id as string);
    expect(note.floating).toBe(true);
    expect(note.containerId).toBeNull();
    expect(note.rect).toEqual(rc(400, 350, 200, 100));
  });

  it('a note with a container keeps their relative positions', () => {
    const p = framed();
    const snap = copySnapshot(p, [M('N'), I('I3')]);
    const { project, roots } = pasteItems(p, snap, CANVAS(8000, 8000), ids(), FILES);
    const note = getMarking(project, roots.find((r) => r.kind === 'm')?.id as string);
    const copy = container(project, roots.find((r) => r.kind === 'i')?.id as string);
    expect(copy.placement.x - note.rect.x).toBe(4000 - -900);
    expect(copy.placement.y - note.rect.y).toBe(0 - 1200);
  });

  it('a canvas marking that wraps two screens carries them with their markings, and parents them', () => {
    const p = framed();
    const snap = copySnapshot(p, [M('F')]);
    expect(snap.kind).toBe('canvas');
    expect(snap.containers.map((c) => c.id).sort()).toEqual(['I1', 'I2']);
    const { project, roots } = pasteItems(p, snap, CANVAS(8000, 8000), ids(), FILES);
    const frame = getMarking(project, roots[0]?.id as string);
    const news = fresh(project, p);
    expect(news).toHaveLength(2);
    expect(news.every((c) => c.parentId === frame.id)).toBe(true);
    expect(news.map((c) => c.file).sort()).toEqual([
      'images/one-2.png',
      'images/two-2.png',
    ]);
    const carried = project.markings.filter((m) =>
      news.some((c) => c.id === m.containerId),
    );
    expect(carried).toHaveLength(5); // A, a1, B, S in I1; C in I2
    // The same relative positions: the screens keep their distance and scale.
    const [a, b] = news;
    expect(
      (b as ProjectContainer).placement.x - (a as ProjectContainer).placement.x,
    ).toBe(1200);
    expect((b as ProjectContainer).placement.scale).toBe(2);
    // No pasted canvas marking enters a screen of the page.
    expect(frame.containerId).toBeNull();
    for (const c of p.containers) expect(overlaps(frame.rect, footprint(c))).toBe(false);
  });

  it('puts the copy of a frame beside the originals when pasted over them', () => {
    const p = framed();
    const snap = copySnapshot(p, [M('F')]);
    const { project, roots } = pasteItems(p, snap, CANVAS(1000, 400), ids(), FILES);
    const frame = getMarking(project, roots[0]?.id as string);
    for (const c of p.containers) expect(overlaps(frame.rect, footprint(c))).toBe(false);
    for (const c of fresh(project, p)) {
      for (const other of p.containers)
        expect(overlaps(footprint(c), footprint(other))).toBe(false);
    }
  });
});

describe('the mixed copy (decision 9)', () => {
  /** Two screens of `P2` with a marking each, so the roots of a mixed copy can land in them. */
  function twoScreens(): Project {
    let p = world();
    p = createPage(p, { id: 'PG2', name: 'Second' });
    return p;
  }

  it('markings of two containers pasted over two screens land in them', () => {
    const p = twoScreens();
    const snap = copySnapshot(p, [M('B'), M('C')]);
    expect(snap.kind).toBe('mixed');
    // B (600,100 in I1) and C (50,50 in I2 at scale 2: canvas 1300,100, 200 × 200). The block's footprints span
    // x 600..1500; centered on (3000, 5000) it lands over empty canvas: with no screen there, both go to the canvas.
    const aside = pasteItems(p, snap, CANVAS(3000, 5000), ids(), FILES);
    for (const r of aside.roots)
      expect(getMarking(aside.project, r.id).containerId).toBeNull();
    // Centered so that B lands on I1 and C on I2: the point is the middle of the footprints' box (600..1500 × 100..300).
    // Shift it onto the screens: B's footprint is at 600,100 and C's at 1300,100 after the move of the block.
    const over = pasteItems(p, snap, CANVAS(1050, 200), ids(), FILES);
    expect(over.roots).toHaveLength(2);
    const [b, c] = over.roots.map((r) => getMarking(over.project, r.id));
    expect(b?.containerId).toBe('I1');
    expect(c?.containerId).toBe('I2');
    // C came from I2 (scale 2) into I2: the same size on screen, so the same pixels.
    expect(c?.rect.width).toBe(100);
    expect(b?.rect.width).toBe(100);
  });

  it('with no screen under a footprint, the root lands on the canvas', () => {
    const p = world();
    const snap = copySnapshot(p, [M('B'), M('S')]);
    const { project, roots } = pasteItems(p, snap, CANVAS(9000, 9000), ids(), FILES);
    for (const r of roots) {
      const m = getMarking(project, r.id);
      expect(m.containerId).toBeNull();
      expect(m.pageId).toBe('PG1');
    }
  });

  it('a canvas marking of the block never lands in a screen', () => {
    const p = framed();
    const snap = copySnapshot(p, [M('B'), M('K')]);
    expect(snap.kind).toBe('mixed');
    // Over I1's middle: B would land there, but K (a canvas marking) must stay off every screen.
    const { project, roots } = pasteItems(p, snap, CANVAS(500, 400), ids(), FILES);
    const k = getMarking(project, roots[1]?.id as string);
    expect(k.containerId).toBeNull();
    for (const c of p.containers) expect(overlaps(k.rect, footprint(c))).toBe(false);
  });

  it('items of two pages land on the open page', () => {
    let p = twoScreens();
    p = createMarking(p, {
      id: 'K2',
      containerId: null,
      pageId: 'PG2',
      rect: rc(100, 100, 300, 100),
    });
    const snap = copySnapshot(p, [M('K'), M('K2')]);
    expect(snap.kind).toBe('mixed');
    const { project, roots } = pasteItems(p, snap, CANVAS(9000, 9000), ids(), FILES);
    for (const r of roots) expect(getMarking(project, r.id).pageId).toBe('PG1');
  });

  it('a pasted container takes the roots of a screen it brings along', () => {
    const p = world();
    const snap = copySnapshot(p, [I('I1'), M('C')]);
    expect(snap.kind).toBe('mixed');
    const { project, roots } = pasteItems(p, snap, CANVAS(9000, 9000), ids(), FILES);
    expect(roots.map((r) => r.kind)).toEqual(['i', 'm']);
    const copy = container(project, roots[0]?.id as string);
    expect(project.markings.filter((m) => m.containerId === copy.id)).toHaveLength(4);
    expect(getMarking(project, roots[1]?.id as string).pageId).toBe('PG1');
  });
});

describe('duplicateItems (decision 12)', () => {
  it('one marking keeps its parent and slot, right after the original', () => {
    const p = world();
    const { project, roots } = duplicateItems(p, [M('a1')], ids(), FILES);
    expect(roots).toHaveLength(1);
    const copy = getMarking(project, roots[0]?.id as string);
    const original = getMarking(p, 'a1');
    expect(copy.containerId).toBe('I1');
    expect(copy.parentId).toBe(original.parentId);
    expect(copy.rect.x).toBeGreaterThan(original.rect.x + original.rect.width);
  });

  it('two groups in two spaces are duplicated each beside itself', () => {
    const p = world();
    const { project, roots } = duplicateItems(p, [M('B'), M('S'), M('C')], ids(), FILES);
    expect(roots).toHaveLength(3);
    const copies = roots.map((r) => getMarking(project, r.id));
    const inI1 = copies.filter((m) => m.containerId === 'I1');
    const inI2 = copies.filter((m) => m.containerId === 'I2');
    expect(inI1).toHaveLength(2);
    expect(inI2).toHaveLength(1);
    // The group (B and S: box 600..720) goes to the right of its own box.
    for (const m of inI1) expect(m.rect.x).toBeGreaterThanOrEqual(720 + 16);
    // The relative positions of the group stay.
    const [b, s] = inI1;
    expect((s as Marking).rect.x - (b as Marking).rect.x).toBe(100);
    expect((s as Marking).rect.y - (b as Marking).rect.y).toBe(200);
  });

  it('a container is duplicated beside itself with its file from the map', () => {
    const p = world();
    const { project, roots } = duplicateItems(p, [I('I1')], ids(), FILES);
    const copy = container(project, roots[0]?.id as string);
    expect(copy.file).toBe('images/one-2.png');
    expect(copy.placement.x).toBeGreaterThanOrEqual(1000 + 50);
    for (const other of p.containers)
      expect(overlaps(footprint(copy), footprint(other))).toBe(false);
    expect(project.markings.filter((m) => m.containerId === copy.id)).toHaveLength(4);
  });

  it('a mixed selection duplicates the container group and the marking group each in its space', () => {
    const p = world();
    const { project, roots } = duplicateItems(p, [I('I3'), M('B')], ids(), FILES);
    expect(roots).toHaveLength(2);
    const kinds = roots.map((r) => r.kind).sort();
    expect(kinds).toEqual(['i', 'm']);
    const mark = getMarking(project, roots.find((r) => r.kind === 'm')?.id as string);
    expect(mark.containerId).toBe('I1');
    const copy = container(project, roots.find((r) => r.kind === 'i')?.id as string);
    expect(copy.placement.x).toBeGreaterThanOrEqual(4300 + 50);
  });

  it('a canvas group is duplicated to the right of its own box, off the screens', () => {
    const p = framed();
    const { project, roots } = duplicateItems(p, [M('K'), M('N')], ids(), FILES);
    expect(roots).toHaveLength(2);
    const [k, n] = roots.map((r) => getMarking(project, r.id));
    expect((k as Marking).rect.x).toBeGreaterThanOrEqual(-200 + 50);
    expect((n as Marking).rect.x - (k as Marking).rect.x).toBe(-900 - -500);
    expect((n as Marking).floating).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Materialized siblings, in the `slots` library (as `pasteItems.test.ts`): a bar `B` with two pins in its `actions` slot.

const DIR = 'tests/fixtures/slots';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function slotsCatalog(): { catalog: ComponentCatalog; spec: ReturnType<typeof specOf> } {
  const spec = specOf();
  const texts = new Map(
    ['bar', 'pin', 'rounded-bar'].map((id) => [
      `specs/slots/components/${id}.json`,
      read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(spec, 'specs/slots/slots.spec.json', 1, (path) =>
    texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return { catalog: new Map([['slots', loaded]]), spec };
}

function specOf() {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function barScene(): Project {
  const { catalog, spec } = slotsCatalog();
  let n = 0;
  let p = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'slots.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: 'images/screen.png', width: 1000, height: 800 });
  const add = (id: string, typeId: string, extra: Partial<NewComponentArgs>): Project =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: null,
        specId: 'slots',
        typeId,
        ...extra,
      },
      approximateMeasurer,
    );
  p = add('B', 'bar', { rect: rc(100, 100, 360, 56) });
  p = add('P1', 'pin', { rect: rc(130, 110, 24, 24) });
  p = setMarkingParent(p, catalog, approximateMeasurer, 'P1', {
    parentId: 'B',
    slot: 'actions',
  });
  p = add('P2', 'pin', { rect: rc(170, 110, 24, 24) });
  return setMarkingParent(p, catalog, approximateMeasurer, 'P2', {
    parentId: 'B',
    slot: 'actions',
  });
}

describe('duplicateItems: materialized siblings keep their parent and slot', () => {
  it('one pin stays in its slot, right after the original', () => {
    const p = barScene();
    const { project, roots } = duplicateItems(p, [M('P1')], ids(), new Map());
    const copy = getMarking(project, roots[0]?.id as string);
    expect(copy).toMatchObject({ parentId: 'B', slot: 'actions', containerId: 'I1' });
    const order = project.markings.map((m) => m.id);
    expect(order.indexOf(copy.id)).toBe(order.indexOf('P1') + 1);
  });

  it('two pins of one slot stay in it, right after the last of them', () => {
    const p = barScene();
    const { project, roots } = duplicateItems(p, [M('P1'), M('P2')], ids(), new Map());
    expect(roots).toHaveLength(2);
    const copies = roots.map((r) => getMarking(project, r.id));
    for (const c of copies) expect(c).toMatchObject({ parentId: 'B', slot: 'actions' });
    const order = project.markings.map((m) => m.id);
    expect(order.indexOf(copies[0]?.id as string)).toBe(order.indexOf('P2') + 1);
    // The group keeps its relative positions (the layout, in the store's hook, places them in the slot).
    expect((copies[1] as Marking).rect.x - (copies[0] as Marking).rect.x).toBe(40);
  });
});

describe('pasting a marking that contains others onto itself (review of CP3)', () => {
  it('goes beside it: the copy does not steal the original’s children', () => {
    const p = world();
    const a = getMarking(p, 'A');
    expect(getMarking(p, 'a1').parentId).toBe('A');
    const snap = copySnapshot(p, [M('A')]);
    const target: PasteTarget = { kind: 'marking', markingId: 'A', point: null };
    const { project, roots } = pasteItems(p, snap, target, ids(), FILES);
    const copy = getMarking(project, roots[0]?.id as string);
    expect(getMarking(project, 'a1').parentId).toBe('A');
    expect(copy.parentId).not.toBe('A');
    expect(overlaps(copy.rect, a.rect)).toBe(false);
  });
});
