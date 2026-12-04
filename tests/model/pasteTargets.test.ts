// What a paste on a marking becomes (stage #3249 CP2, decision 4): inside a slot that accepts the copy, inside an
// observation marking that contains others, or beside it (CP1). Fixture: the `slots` library (`bar` with the slots
// `navigationIcon` (accepts `pin`, max 1) and `actions` (accepts `pin`, max 3), `rounded-bar` with a single slot
// `content` that declares nothing, `pin` with none) on a 1000 × 800 container `I1`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  loadSpecComponents,
  markingComponent,
  parseSpec,
  setMarkingParent,
  settleHierarchy,
  typeSlots,
  type ComponentCatalog,
  type Marking,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { copySnapshot, type CopyRef } from '../../src/model/copySnapshot';
import {
  duplicateBeside,
  duplicateItems,
  pasteItems,
  type PasteOptions,
  type PasteTarget,
} from '../../src/model/pasteItems';
import { copiesOf as copyOf, getMarking, ids, rc, world } from '../support/pasteWorld';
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

/** The slots of a materialized target as the caller reads them from the catalog (every slot visible). */
const slotsFor: NonNullable<PasteOptions['slotsFor']> = (p, parentId) => {
  const drawn = markingComponent(p, catalog, parentId);
  return drawn === null
    ? null
    : typeSlots(p, drawn.specId, drawn.typeId, drawn.component);
};
const options: PasteOptions = { slotsFor };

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

const inSlot = (p: Project, id: string, parentId: string, slot?: string): Project =>
  setMarkingParent(
    p,
    catalog,
    approximateMeasurer,
    id,
    slot === undefined ? { parentId } : { parentId, slot },
  );

/** A bar `B` (360 × 56 at 100,100) with no children, a second bar `B2`, pins `P2`, `P3`, a rounded bar `R` and an observation marking `O`. */
function scene(): Project {
  let p = baseProject();
  p = createMarking(p, { id: 'O', containerId: 'I1', rect: rc(40, 300, 500, 300) });
  p = add(p, 'B', 'bar', { rect: rc(100, 100, 360, 56) });
  p = add(p, 'B2', 'bar', { rect: rc(100, 700, 360, 56) });
  p = add(p, 'R', 'rounded-bar', { rect: rc(600, 100, 300, 56) });
  p = add(p, 'P2', 'pin', { rect: rc(700, 700, 24, 24) });
  p = add(p, 'P3', 'pin', { rect: rc(760, 700, 24, 24) });
  p = createMarking(p, { id: 'X', containerId: 'I1', rect: rc(800, 300, 60, 40) });
  return p;
}

/** `p` with the pins `Pn1`, … stored in `slot` of `B`. */
function fillSlot(p: Project, slot: string, count: number, prefix: string): Project {
  let next = p;
  for (let i = 1; i <= count; i += 1) {
    const id = `${prefix}${i}`;
    next = add(next, id, 'pin', { rect: rc(130 + i * 30, 110, 24, 24) });
    next = inSlot(next, id, 'B', slot);
  }
  return next;
}

function paste(
  p: Project,
  copy: readonly string[],
  target: PasteTarget,
  opts: PasteOptions = options,
): Project {
  const refs: CopyRef[] = copy.map((id) => ({ kind: 'm', id }));
  return pasteItems(p, copySnapshot(p, refs), target, ids(), new Map(), opts).project;
}

const onMarking = (markingId: string): PasteTarget => ({ kind: 'marking', markingId });

// ---------------------------------------------------------------------------------------------------------------
// A slot that accepts the copy

describe('paste on a materialized marking: into a slot (decision 4)', () => {
  it('a pin pasted on a bar goes into the first slot that accepts it, as a child of the bar', () => {
    const project = paste(scene(), ['P2'], onMarking('B'));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ parentId: 'B', slot: 'navigationIcon' });
    expect(project.markings.find((m) => m.id === 'P2')?.parentId).toBeNull();
  });

  it('goes after the last child of the slot, in the array', () => {
    const p = fillSlot(scene(), 'actions', 2, 'A');
    // `navigationIcon` is full, so the copy goes to `actions`, whose last child is `A2`.
    const full = fillSlot(p, 'navigationIcon', 1, 'N');
    const project = paste(full, ['P2'], onMarking('B'));
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ parentId: 'B', slot: 'actions' });
    const order = project.markings.map((m) => m.id);
    expect(order.indexOf(copy?.id as string)).toBe(order.indexOf('A2') + 1);
  });

  it('keeps the copy inside the target bar, provisionally at the end of the slot', () => {
    const project = paste(fillSlot(scene(), 'actions', 1, 'A'), ['P2'], onMarking('B'));
    const [copy] = copyOf(project);
    const bar = getMarking(project, 'B').rect;
    expect(copy?.rect.x).toBeGreaterThanOrEqual(bar.x);
    expect((copy?.rect.x ?? 0) + (copy?.rect.width ?? 0)).toBeLessThanOrEqual(
      bar.x + bar.width,
    );
  });

  it('a slot with no `accepts` takes the copy; a single slot is never stored', () => {
    const project = paste(scene(), ['P2'], onMarking('R'));
    const [copy] = copyOf(project);
    expect(copy?.parentId).toBe('R');
    expect(copy?.slot).toBeUndefined();
  });

  it('a full slot (`max`) is skipped for the next one that accepts the type', () => {
    const project = paste(
      fillSlot(scene(), 'navigationIcon', 1, 'N'),
      ['P2'],
      onMarking('B'),
    );
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'B', slot: 'actions' });
  });

  it('a child with no stored slot counts against the slot the placement gives it', () => {
    // `N1` has no `slot`: with no geometry it is in `navigationIcon` (the first slot that accepts a pin, max 1).
    const filled = fillSlot(scene(), 'navigationIcon', 1, 'N');
    const loose: Project = {
      ...filled,
      markings: filled.markings.map((m) => {
        if (m.id !== 'N1') return m;
        return { ...m, slot: undefined };
      }),
    };
    expect(getMarking(loose, 'N1').slot).toBeUndefined();
    const project = paste(loose, ['P2'], onMarking('B'));
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'B', slot: 'actions' });
  });

  it('every slot full: the copy goes beside the bar, not inside', () => {
    let p = fillSlot(scene(), 'navigationIcon', 1, 'N');
    p = fillSlot(p, 'actions', 3, 'A');
    const project = paste(p, ['P2'], onMarking('B'));
    const [copy] = copyOf(project);
    expect(copy?.parentId).not.toBe('B');
    expect(copy?.rect.x).toBe(100 + 360 + 16);
  });

  it('a slot that refuses the type: a bar pasted on a bar goes beside it', () => {
    const project = paste(scene(), ['B2'], onMarking('B'));
    const [copy] = copyOf(project);
    expect(copy?.parentId).toBeNull();
    expect(copy?.rect.x).toBe(100 + 360 + 16);
  });

  it('several roots of which one is refused: all go beside, none inside', () => {
    const project = paste(scene(), ['P2', 'B2'], onMarking('B'));
    const copies = copyOf(project);
    expect(copies).toHaveLength(2);
    expect(copies.every((m) => m.parentId !== 'B')).toBe(true);
  });

  it('an observation root is never accepted by a slot: it goes beside', () => {
    const project = paste(scene(), ['X'], onMarking('R'));
    const [copy] = copyOf(project);
    expect(copy?.parentId).toBeNull();
    expect(copy?.rect.x).toBe(600 + 300 + 16);
  });

  it('several roots count against `max`: two pins take `navigationIcon` then `actions`', () => {
    const project = paste(scene(), ['P2', 'P3'], onMarking('B'));
    const slots = copyOf(project).map((m) => [m.parentId, m.slot]);
    expect(slots).toEqual([
      ['B', 'navigationIcon'],
      ['B', 'actions'],
    ]);
  });

  it('several roots that no longer find a free slot go beside together', () => {
    let p = fillSlot(scene(), 'navigationIcon', 1, 'N');
    p = fillSlot(p, 'actions', 2, 'A');
    const project = paste(p, ['P2', 'P3'], onMarking('B'));
    expect(copyOf(project).every((m) => m.parentId !== 'B')).toBe(true);
  });

  it('without the slots of the target (no `slotsFor`) the paste stays beside, as in CP1', () => {
    const project = paste(scene(), ['P2'], onMarking('B'), {});
    const [copy] = copyOf(project);
    expect(copy?.parentId).toBeNull();
    expect(copy?.rect.x).toBe(100 + 360 + 16);
  });

  it('a hidden slot is not a candidate', () => {
    const hideActions: NonNullable<PasteOptions['slotsFor']> = (p, id) =>
      (slotsFor(p, id) ?? []).map((s) =>
        s.id === 'navigationIcon' ? { ...s, visible: false } : s,
      );
    const project = paste(scene(), ['P2'], onMarking('B'), { slotsFor: hideActions });
    expect(copyOf(project)[0]).toMatchObject({ parentId: 'B', slot: 'actions' });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// An observation marking that contains others

/** `O` (40,300,500,300) holds `O1` (60,320,100,100); `X` (800,100,60,40) is a loose observation marking. */
function parentScene(): Project {
  let p = baseProject();
  p = createMarking(p, { id: 'O', containerId: 'I1', rect: rc(40, 300, 500, 300) });
  p = createMarking(p, { id: 'O1', containerId: 'I1', rect: rc(60, 320, 100, 100) });
  p = createMarking(p, { id: 'X', containerId: 'I1', rect: rc(800, 100, 60, 40) });
  p = createMarking(p, { id: 'L', containerId: 'I1', rect: rc(700, 500, 120, 100) });
  return settleHierarchy(p);
}

const onParent = (markingId: string, x?: number, y?: number): PasteTarget => ({
  kind: 'marking',
  markingId,
  point: x === undefined ? null : { x, y: y as number },
});

describe('paste on an observation marking that contains others: inside it (decision 4)', () => {
  it('a copy that fits goes inside, centered on the point, not overlapping a child', () => {
    const project = paste(parentScene(), ['X'], onParent('O', 400, 450), {});
    const [copy] = copyOf(project);
    expect(copy?.rect).toEqual(rc(370, 430, 60, 40));
    expect(copy?.parentId).toBe('O');
    expect(copy?.containerId).toBe('I1');
  });

  it('a point outside the target centers the copy on the target', () => {
    const project = paste(parentScene(), ['X'], onParent('O', 900, 50), {});
    expect(copyOf(project)[0]?.rect).toEqual(rc(260, 430, 60, 40));
  });

  it('no point at all centers the copy on the target', () => {
    const project = paste(parentScene(), ['X'], onParent('O'), {});
    expect(copyOf(project)[0]?.rect).toEqual(rc(260, 430, 60, 40));
  });

  it('a point over a child goes to the nearest free spot, still inside', () => {
    const project = paste(parentScene(), ['X'], onParent('O', 110, 370), {});
    const [copy] = copyOf(project);
    const child = getMarking(project, 'O1').rect;
    const rect = copy?.rect as NonNullable<typeof copy>['rect'];
    const overlaps =
      rect.x < child.x + child.width &&
      rect.x + rect.width > child.x &&
      rect.y < child.y + child.height &&
      rect.y + rect.height > child.y;
    expect(overlaps).toBe(false);
    expect(copy?.parentId).toBe('O');
    expect(rect.x).toBeGreaterThanOrEqual(40);
    expect(rect.y).toBeGreaterThanOrEqual(300);
  });

  it('with no free spot the copy is centered and clamped, and the geometry decides its parent', () => {
    let p = parentScene();
    // A child that leaves no margin a 60 × 40 copy fits in.
    p = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'O1' ? { ...m, rect: rc(41, 301, 498, 298) } : m,
      ),
    };
    const project = paste(settleHierarchy(p), ['X'], onParent('O', 100, 330), {});
    const [copy] = copyOf(project);
    // Centered on the point (100,330) and clamped inside `O`: no free spot is left among the margins of the child.
    expect(copy?.rect).toEqual(rc(70, 310, 60, 40));
    expect(copy?.parentId).toBe('O1');
  });

  it('a copy larger than the target goes beside it', () => {
    let p = parentScene();
    p = createMarking(p, { id: 'TALL', containerId: 'I1', rect: rc(850, 150, 100, 320) });
    const project = paste(settleHierarchy(p), ['TALL'], onParent('O', 400, 450), {});
    const [copy] = copyOf(project);
    // 320 is taller than the 300 of `O`: beside it, tops aligned.
    expect(copy?.rect).toEqual(rc(40 + 500 + 16, 300, 100, 320));
    expect(copy?.parentId).toBeNull();
  });

  it('a leaf goes beside it', () => {
    const project = paste(parentScene(), ['X'], onParent('L', 750, 540), {});
    const [copy] = copyOf(project);
    expect(copy?.rect.x).toBe(700 + 120 + 16);
    expect(copy?.parentId).toBeNull();
  });

  it('a decorative marking is never a parent: the copy goes beside it', () => {
    const p = parentScene();
    const decorative = {
      ...p,
      markings: p.markings.map((m) => (m.id === 'O' ? { ...m, decorative: true } : m)),
    };
    const project = paste(decorative, ['X'], onParent('O', 400, 450), {});
    expect(copyOf(project)[0]?.rect.x).toBe(40 + 500 + 16);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The canvas frame and the conversion between spaces

describe('paste on a canvas marking that wraps a screen', () => {
  function framed(): Project {
    let p = world();
    p = createMarking(p, {
      id: 'F',
      containerId: null,
      rect: rc(-100, -100, 1300, 1000),
    });
    p = createMarking(p, { id: 'Q', containerId: null, rect: rc(3000, -500, 50, 50) });
    return settleHierarchy(p);
  }

  it('goes inside the frame, beside the screen, never in it', () => {
    const p = framed();
    expect(p.containers.find((c) => c.id === 'I1')?.parentId).toBe('F');
    const project = paste(p, ['Q'], onParent('F', 500, 400), {});
    const [copy] = copyOf(project);
    const rect = copy?.rect as Marking['rect'];
    expect(copy?.containerId).toBeNull();
    expect(copy?.parentId).toBe('F');
    // Inside the frame...
    expect(rect.x).toBeGreaterThanOrEqual(-100);
    expect(rect.y).toBeGreaterThanOrEqual(-100);
    expect(rect.x + rect.width).toBeLessThanOrEqual(1200);
    expect(rect.y + rect.height).toBeLessThanOrEqual(900);
    // ...and clear of the screen (0,0,1000,800).
    const overlapsScreen =
      rect.x < 1000 &&
      rect.x + rect.width > 0 &&
      rect.y < 800 &&
      rect.y + rect.height > 0;
    expect(overlapsScreen).toBe(false);
  });
});

describe('paste inside a marking of another space', () => {
  /** `M` (10,10,380,280) holds `C` in `I2` (scale 2, at 1200,0); `W` is a 500 × 500 marking of `I1`. */
  function other(): Project {
    let p = world();
    p = createMarking(p, { id: 'M', containerId: 'I2', rect: rc(10, 10, 380, 280) });
    p = createMarking(p, { id: 'W', containerId: 'I1', rect: rc(300, 300, 500, 500) });
    return settleHierarchy(p);
  }

  it('measures the copy in the target space: the same size on screen', () => {
    const p = other();
    expect(getMarking(p, 'C').parentId).toBe('M');
    // 500 px of `I1` are 250 px of `I2` (scale 2): it fits `M`, which is 380 × 280, though 500 does not.
    const project = paste(p, ['W'], onParent('M', 1200 + 2 * 200, 2 * 150), {});
    // `W` carries the marking `S` it wraps: the root is the copy whose parent is not a copy.
    const copy = copyOf(project).find((m) => !m.parentId?.startsWith('copy'));
    expect(copy).toMatchObject({ containerId: 'I2', parentId: 'M' });
    expect(copy?.rect.width).toBe(250);
    expect(copy?.rect.height).toBe(250);
  });

  it('a copy that is bigger once converted goes beside the marking', () => {
    let p = other();
    p = createMarking(p, { id: 'W2', containerId: 'I1', rect: rc(300, 0, 200, 580) });
    const project = paste(settleHierarchy(p), ['W2'], onParent('M'), {});
    const [copy] = copyOf(project);
    // 580 px of `I1` are 290 px of `I2`: taller than the 280 of `M`, though it fits the image.
    expect(copy?.rect.height).toBe(290);
    expect(copy?.parentId).not.toBe('M');
  });
});

describe('duplicate is always beside the original', () => {
  it('a marking that contains others is duplicated beside itself, not inside', () => {
    let p = parentScene();
    p = createMarking(p, { id: 'PP', containerId: 'I1', rect: rc(600, 650, 100, 100) });
    p = createMarking(p, { id: 'PC', containerId: 'I1', rect: rc(610, 660, 20, 20) });
    p = settleHierarchy(p);
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'PP' }]);
    const { project } = duplicateBeside(p, snapshot, 'PP', ids(), options);
    const root = copyOf(project).find((m) => m.rect.width === 100);
    expect(root?.rect).toEqual(rc(716, 650, 100, 100));
    expect(root?.parentId).toBeNull();
  });

  it('a component whose slot accepts its own type is duplicated beside itself, not into its slot', () => {
    const p = add(scene(), 'P4', 'pin', { rect: rc(700, 600, 24, 24) });
    const { project } = duplicateBeside(
      p,
      copySnapshot(p, [{ kind: 'm', id: 'R' }]),
      'R',
      ids(),
      options,
    );
    expect(copyOf(project)[0]?.parentId).toBeNull();
  });
});

describe('duplicate of a group that is not of one parent (closing review of #3249)', () => {
  const groupOf = (...refs: string[]): CopyRef[] =>
    refs.map((id) => ({ kind: 'm', id }) as const);

  it('lands beside the group, never in the slot of its last marking', () => {
    // `P1` is in a slot of `B`, `R` is at the root: not one parent. `R`'s single slot declares nothing, so it would
    // accept both roots' types as a paste target.
    const p = fillSlot(scene(), 'actions', 1, 'P');
    const { project, roots } = duplicateItems(
      p,
      groupOf('P1', 'R'),
      ids(),
      new Map(),
      options,
    );
    expect(roots).toHaveLength(2);
    for (const r of roots) expect(getMarking(project, r.id).parentId).not.toBe('R');
  });

  it('a root of the canvas level does not join the stored parent of the last marking', () => {
    // `P2` is a pin at the root; `P1` is in the `actions` slot of the bar `B`.
    const p = fillSlot(scene(), 'actions', 1, 'P');
    const { project, roots } = duplicateItems(
      p,
      groupOf('P2', 'P1'),
      ids(),
      new Map(),
      options,
    );
    expect(getMarking(project, roots[0]?.id as string).parentId).toBeNull();
  });
});
