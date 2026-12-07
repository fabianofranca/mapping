import { describe, expect, it } from 'vitest';
import { imageCanvasRect, materializedIds } from '../../src/model';
import type { Arrow, Marking, Project, ProjectContainer, Rect } from '../../src/model';
import type { Size } from '../../src/model/geometry';
import {
  enclosingAmong,
  settleHierarchy,
  type SettleOptions,
} from '../../src/model/hierarchySettle';
import {
  referenceEnclosingAmong,
  referenceSettleHierarchy,
} from '../support/settleReference';
import { materialize, plainTyped } from '../support/structureFixtures';
import { componentProject } from './componentFixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Equivalence by random draw (#882, decision 1): `settleHierarchy` and `enclosingAmong` must give
// EXACTLY the same result as the frozen reference (`tests/support/settleReference.ts`,
// the settle from before the spatial index), ties and object identity included. The projects
// come from a deterministic generator (mulberry32) with the seed below; a failure shows the seed and
// the case index, and each case reproduces on its own (`makeRng(SEED + index * STEP)`).

const SEED = 20261108;
const CASES = 500;
const SEED_STEP = 7919;

// ---------------------------------------------------------------------------------------------
// Pseudo-random generator
// ---------------------------------------------------------------------------------------------

interface Rng {
  float(): number;
  /** Integer in [lo, hi]; `lo` if `hi < lo`. */
  int(lo: number, hi: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
}

function makeRng(seed: number): Rng {
  let state = seed >>> 0;
  const float = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number): number =>
    hi < lo ? lo : lo + Math.floor(float() * (hi - lo + 1));
  return {
    float,
    int,
    chance: (p) => float() < p,
    pick: <T>(items: readonly T[]): T => items[int(0, items.length - 1)] as T,
  };
}

// ---------------------------------------------------------------------------------------------
// Rectangles
// ---------------------------------------------------------------------------------------------

type RectKind = 'nested' | 'equal' | 'swap' | 'random' | 'inside' | 'over' | 'overflow';

interface SpaceCtx {
  readonly rng: Rng;
  readonly pool: Rect[];
  readonly area: Rect;
  readonly maxSize: number;
  /** Container rectangles on the canvas (only in the canvas space). */
  readonly targets: readonly Rect[];
  readonly kinds: readonly RectKind[];
}

const CANVAS_KINDS: readonly RectKind[] = [
  'nested',
  'nested',
  'equal',
  'swap',
  'random',
  'inside',
  'inside',
  'over',
];
const CONTAINER_KINDS: readonly RectKind[] = [
  'nested',
  'nested',
  'equal',
  'swap',
  'random',
  'overflow',
];

function randomRect(c: SpaceCtx): Rect {
  const width = c.rng.int(4, Math.max(4, Math.min(c.maxSize, c.area.width)));
  const height = c.rng.int(4, Math.max(4, Math.min(c.maxSize, c.area.height)));
  return {
    x: c.rng.int(c.area.x, c.area.x + c.area.width - width),
    y: c.rng.int(c.area.y, c.area.y + c.area.height - height),
    width,
    height,
  };
}

const baseRect = (c: SpaceCtx): Rect =>
  c.pool.length > 0 ? c.rng.pick(c.pool) : randomRect(c);

function nestedRect(c: SpaceCtx): Rect {
  const b = baseRect(c);
  const dx1 = c.rng.int(0, Math.floor(b.width / 3));
  const dx2 = c.rng.int(0, Math.floor(b.width / 3));
  const dy1 = c.rng.int(0, Math.floor(b.height / 3));
  const dy2 = c.rng.int(0, Math.floor(b.height / 3));
  return {
    x: b.x + dx1,
    y: b.y + dy1,
    width: b.width - dx1 - dx2,
    height: b.height - dy1 - dy2,
  };
}

function swapRect(c: SpaceCtx): Rect {
  const b = baseRect(c);
  return { x: b.x, y: b.y, width: b.height, height: b.width };
}

/** A whole-number rectangle inside `t` (which may have decimal coordinates). */
function insideOf(c: SpaceCtx, t: Rect): Rect {
  const x0 = Math.ceil(t.x);
  const y0 = Math.ceil(t.y);
  const x1 = Math.floor(t.x + t.width);
  const y1 = Math.floor(t.y + t.height);
  const width = c.rng.int(1, Math.max(1, x1 - x0));
  const height = c.rng.int(1, Math.max(1, y1 - y0));
  return {
    x: c.rng.int(x0, x1 - width),
    y: c.rng.int(y0, y1 - height),
    width,
    height,
  };
}

function insideRect(c: SpaceCtx): Rect {
  return c.targets.length > 0 ? insideOf(c, c.rng.pick(c.targets)) : randomRect(c);
}

function overRect(c: SpaceCtx): Rect {
  if (c.targets.length === 0) return randomRect(c);
  const t = c.rng.pick(c.targets);
  const m = c.rng.pick([0, 5, 40]);
  const x = Math.floor(t.x) - m;
  const y = Math.floor(t.y) - m;
  return {
    x,
    y,
    width: Math.ceil(t.x + t.width) + m - x,
    height: Math.ceil(t.y + t.height) + m - y,
  };
}

/** Leaves through the right edge of the space (a container marking that leaves the container). */
function overflowRect(c: SpaceCtx): Rect {
  const width = c.rng.int(10, 80);
  const height = c.rng.int(10, 60);
  return {
    x: c.area.x + c.area.width - c.rng.int(1, width - 1),
    y: c.rng.int(c.area.y, c.area.y + c.area.height - height),
    width,
    height,
  };
}

const RECT_MAKERS: Record<RectKind, (c: SpaceCtx) => Rect> = {
  nested: nestedRect,
  equal: (c) => ({ ...baseRect(c) }),
  swap: swapRect,
  random: randomRect,
  inside: insideRect,
  over: overRect,
  overflow: overflowRect,
};

function nextRect(c: SpaceCtx): Rect {
  const rect = RECT_MAKERS[c.rng.pick(c.kinds)](c);
  c.pool.push(rect);
  return rect;
}

// ---------------------------------------------------------------------------------------------
// Containers, spaces and markings
// ---------------------------------------------------------------------------------------------

const MISSING_CONTAINER = 'CX';

function genContainers(rng: Rng, count: number): ProjectContainer[] {
  return Array.from({ length: count }, (_, k) => ({
    id: `C${k}`,
    name: null,
    file: null,
    width: rng.int(120, 300),
    height: rng.int(100, 240),
    // Each container has 1000 canvas units just for itself: they never overlap.
    placement: {
      x: k * 1000 + rng.int(0, 100),
      y: rng.int(0, 200),
      scale: rng.pick([0.5, 1, 2]),
    },
    // Stage #2210: a density other than 1 in about half of the containers.
    ...(rng.chance(0.5) ? { density: rng.pick([0.5, 1.5, 2, 3]) } : {}),
    parentId: null,
    pageId: 'PG1',
    markingColor: null,
    locked: false,
    source: null,
    background: '#FFFFFF',
  }));
}

function buildSpaces(
  rng: Rng,
  containers: readonly ProjectContainer[],
): Map<string | null, SpaceCtx> {
  const spaces = new Map<string | null, SpaceCtx>();
  spaces.set(null, {
    rng,
    pool: [],
    area: { x: -200, y: -100, width: 5200, height: 1000 },
    maxSize: 700,
    targets: containers.map((c) => imageCanvasRect(c, c.placement)),
    kinds: CANVAS_KINDS,
  });
  const ids = [...containers.map((c) => c.id), MISSING_CONTAINER];
  for (const id of ids) {
    const own = containers.find((c) => c.id === id);
    const area = { x: 0, y: 0, width: own?.width ?? 200, height: own?.height ?? 150 };
    spaces.set(id, {
      rng,
      pool: [],
      area,
      maxSize: 200,
      targets: [],
      kinds: CONTAINER_KINDS,
    });
  }
  return spaces;
}

function genMarking(
  rng: Rng,
  i: number,
  keys: readonly (string | null)[],
  spaces: ReadonlyMap<string | null, SpaceCtx>,
): Marking {
  const containerId = rng.pick(keys);
  const ctx = spaces.get(containerId) as SpaceCtx;
  const floating = rng.chance(0.1);
  return {
    id: `M${i}`,
    containerId,
    parentId: null,
    pageId: containerId === null ? 'PG1' : null,
    name: null,
    rect: nextRect(ctx),
    needsReview: false,
    locked: false,
    floating,
    // Decorative (v25): a child like any marking, never a parent.
    decorative: !floating && rng.chance(0.12),
    source: null,
  };
}

const rectKey = (m: Marking): string =>
  `${m.containerId}|${m.rect.x},${m.rect.y},${m.rect.width},${m.rect.height}`;

/** Markings with an equal rectangle in the same space, in groups of 2 or more. */
function equalBuckets(markings: readonly Marking[]): Marking[][] {
  const buckets = new Map<string, Marking[]>();
  for (const m of markings) {
    const list = buckets.get(rectKey(m));
    if (list) list.push(m);
    else buckets.set(rectKey(m), [m]);
  }
  return [...buckets.values()].filter((b) => b.length >= 2);
}

function randomParent(
  rng: Rng,
  markings: readonly Marking[],
  self: string,
): string | null {
  const roll = rng.float();
  if (roll < 0.4) return null;
  if (roll < 0.5) return `ghost-${rng.int(0, 9)}`;
  const other = rng.pick(markings);
  return other.id === self ? null : other.id;
}

/** Drawn current `parentId`s: null, valid or not, from another space, nonexistent. */
function assignParents(rng: Rng, markings: readonly Marking[]): Marking[] {
  const parents = new Map<string, string | null>();
  for (const m of markings) parents.set(m.id, randomParent(rng, markings, m.id));
  for (const bucket of equalBuckets(markings)) applyChain(rng, bucket, parents);
  return markings.map((m) => ({ ...m, parentId: parents.get(m.id) ?? null }));
}

/** Chain (the parent first) or cycle inside a group of equal rectangles, or nothing. */
function applyChain(
  rng: Rng,
  bucket: readonly Marking[],
  parents: Map<string, string | null>,
): void {
  const roll = rng.float();
  if (roll > 0.8) return;
  const order = roll < 0.3 ? [...bucket].reverse() : bucket;
  order.forEach((m, k) => {
    const previous = order[k - 1];
    parents.set(m.id, previous ? previous.id : null);
  });
  if (roll >= 0.45) return;
  // cycle: the first of the chain gets the last one as its parent
  const first = order[0] as Marking;
  const last = order[order.length - 1] as Marking;
  parents.set(first.id, last.id);
}

function containerParent(rng: Rng, markings: readonly Marking[]): string | null {
  const roll = rng.float();
  if (roll < 0.35) return null;
  if (roll < 0.45) return `ghost-${rng.int(0, 9)}`;
  const canvas = markings.filter((m) => m.containerId === null);
  return canvas.length > 0 ? rng.pick(canvas).id : null;
}

function genArrows(rng: Rng, markings: readonly Marking[]): Arrow[] {
  if (markings.length < 2) return [];
  return Array.from({ length: rng.int(0, 3) }, (_, k) => {
    const from = rng.pick(markings);
    const to = rng.pick(markings.filter((m) => m.id !== from.id));
    return {
      id: `R${k}`,
      from: from.id,
      to: to.id,
      fromSide: rng.pick([null, 'top' as const, 'left' as const]),
      toSide: rng.pick([null, 'bottom' as const, 'right' as const]),
      points: rng.chance(0.85)
        ? Array.from({ length: rng.int(1, 2) }, () => ({
            x: rng.int(0, 500),
            y: rng.int(0, 500),
          }))
        : [],
      style: 'curve',
      name: null,
      locked: false,
    };
  });
}

function genProject(rng: Rng): Project {
  const containers = genContainers(rng, rng.int(0, 4));
  const keys: (string | null)[] = [null, null, ...containers.map((c) => c.id)];
  if (rng.chance(0.1)) keys.push(MISSING_CONTAINER);
  const spaces = buildSpaces(rng, containers);
  const raw = Array.from({ length: rng.int(3, 40) }, (_, i) =>
    genMarking(rng, i, keys, spaces),
  );
  const markings = assignParents(rng, raw);
  const base = projectWithLayer({
    id: 'equivalence',
    name: 'Equivalence',
    now: '2026-11-08T00:00:00.000Z',
    firstLayer: { id: 'L1', name: 'Layer', color: '#E53935' },
  });
  return {
    ...base,
    containers: containers.map((c) => ({
      ...c,
      parentId: containerParent(rng, markings),
    })),
    markings,
    arrows: genArrows(rng, markings),
  };
}

// ---------------------------------------------------------------------------------------------
// Natures (stage #3087, decision 4): the same projects, with materialized markings and stored parents
// ---------------------------------------------------------------------------------------------

/** Salt of the generator of the natures: a separate stream, so the plain cases stay what they were. */
const NATURE_SALT = 3087;
const NATURE_SHARE = 0.55;

let natureBase: Project | null = null;

/**
 * The project with the component specialization applied, `text` annotations (materialized) on a
 * share of the markings, `plain` ones (typed, but observation) on a few, and a `slot` on some
 * children of those. Every `parentId` already drawn stays as it is: valid, nonexistent, in a cycle.
 */
function withNatures(rng: Rng, p: Project): Project {
  natureBase ??= componentProject();
  let out: Project = {
    ...natureBase,
    containers: p.containers,
    markings: p.markings,
    arrows: p.arrows,
  };
  const share = rng.pick([0.15, 0.3, 0.6]);
  for (const m of p.markings) {
    if (rng.chance(share)) out = materialize(out, m.id);
    else if (rng.chance(0.1)) out = plainTyped(out, m.id);
  }
  const ids = materializedIds(out);
  return {
    ...out,
    markings: out.markings.map((m) =>
      m.parentId !== null && ids.has(m.id) && rng.chance(0.4)
        ? { ...m, slot: 'body' }
        : m,
    ),
  };
}

/** A `before` in which some markings had another nature (the annotation was not there yet). */
function natureBefore(rng: Rng, p: Project, before: Project): Project {
  if (!rng.chance(0.5)) return { ...before, annotations: p.annotations };
  return { ...before, annotations: p.annotations.filter(() => rng.chance(0.5)) };
}

// ---------------------------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------------------------

interface Case {
  readonly index: number;
  readonly project: Project;
  readonly minSizeOf: (id: string) => Size | null;
  readonly before: Project;
  readonly enclosing: readonly EnclosingQuery[];
}

interface EnclosingQuery {
  readonly containerId: string | null;
  readonly candidates: ReadonlySet<string>;
  readonly current: string | null;
}

/** Drawn minimum size per marking (`null` = no minimum), stable across calls. */
function genMinSizes(rng: Rng, p: Project): (id: string) => Size | null {
  const sizes = new Map<string, Size | null>();
  for (const m of p.markings) {
    sizes.set(
      m.id,
      rng.chance(0.5) ? { width: rng.int(1, 30), height: rng.int(1, 30) } : null,
    );
  }
  return (id) => sizes.get(id) ?? null;
}

/** A `before` different from the project: without some parents and without some markings. */
function genBefore(rng: Rng, p: Project): Project {
  return {
    ...p,
    markings: p.markings
      .filter(() => rng.chance(0.9))
      .map((m) => (rng.chance(0.3) ? { ...m, parentId: null } : m)),
  };
}

function genEnclosingQuery(rng: Rng, p: Project): EnclosingQuery {
  const containerId = rng.pick<string | null>([
    null,
    null,
    ...p.containers.map((c) => c.id),
    MISSING_CONTAINER,
  ]);
  const inSpace = p.markings.filter((m) => m.containerId === containerId);
  const pool = inSpace.length > 0 && rng.chance(0.8) ? inSpace : p.markings;
  const candidates = new Set(pool.filter(() => rng.chance(0.5)).map((m) => m.id));
  if (rng.chance(0.1)) candidates.add('ghost-0');
  const currentRoll = rng.float();
  let current: string | null = null;
  if (currentRoll < 0.1) current = 'ghost-1';
  else if (currentRoll < 0.7 && pool.length > 0) current = rng.pick(pool).id;
  return { containerId, candidates, current };
}

function buildCase(index: number): Case {
  const rng = makeRng(SEED + index * SEED_STEP);
  let project = genProject(rng);
  // Some of the cases already come settled: the "nothing changes returns the same object" path must show up.
  if (rng.chance(0.15)) project = referenceSettleHierarchy(project);
  const minSizeOf = genMinSizes(rng, project);
  let before = genBefore(rng, project);
  const enclosing = [genEnclosingQuery(rng, project), genEnclosingQuery(rng, project)];
  const natures = makeRng(SEED + index * SEED_STEP + NATURE_SALT);
  if (natures.chance(NATURE_SHARE)) {
    project = withNatures(natures, project);
    before = natureBefore(natures, project, before);
  }
  return { index, project, minSizeOf, before, enclosing };
}

let cached: readonly Case[] | null = null;
function allCases(): readonly Case[] {
  cached ??= Array.from({ length: CASES }, (_, i) => buildCase(i));
  return cached;
}

// ---------------------------------------------------------------------------------------------
// Checking
// ---------------------------------------------------------------------------------------------

function expectSameSettle(p: Project, options: SettleOptions | undefined, label: string) {
  const got = settleHierarchy(p, options);
  const want = referenceSettleHierarchy(p, options);
  expect(got, label).toStrictEqual(want);
  expect(Object.is(got, p), `${label} (identity)`).toBe(Object.is(want, p));
  // Idempotent: settling the result returns the same object.
  expect(settleHierarchy(got), `${label} (idempotence)`).toBe(got);
}

function expectSameCase(c: Case): void {
  const label = `seed ${SEED} case ${c.index}`;
  expectSameSettle(c.project, undefined, `${label} without options`);
  expectSameSettle(c.project, { minSizeOf: c.minSizeOf }, `${label} with minSizeOf`);
  expectSameSettle(c.project, { before: c.before }, `${label} with before`);
  expectSameSettle(
    c.project,
    { minSizeOf: c.minSizeOf, before: c.before },
    `${label} with minSizeOf and before`,
  );
  c.enclosing.forEach((q, k) => {
    const got = enclosingAmong(c.project, q.containerId, q.candidates, q.current);
    const want = referenceEnclosingAmong(
      c.project,
      q.containerId,
      q.candidates,
      q.current,
    );
    expect(got, `${label} enclosingAmong ${k}`).toBe(want);
  });
}

// ---------------------------------------------------------------------------------------------
// Sanity: the generator really exercises the categories
// ---------------------------------------------------------------------------------------------

type Category =
  | 'changed'
  | 'unchanged'
  | 'changedSpace'
  | 'rectConverted'
  | 'equalRects'
  | 'equalChain'
  | 'parentIdCycle'
  | 'sameAreaOtherRect'
  | 'floating'
  | 'containerParentDecided'
  | 'markingParentChanged'
  | 'arrowCleared'
  | 'missingContainer'
  | 'missingParent'
  | 'leavesContainer'
  | 'enclosingAnswered'
  | 'unitsScaled'
  | 'materialized'
  | 'storedParentKept'
  | 'storedParentDropped'
  | 'slotKept'
  | 'slotDropped'
  | 'natureChangedBefore';

const rectsEqual = (a: Rect, b: Rect): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

function hasParentCycle(p: Project): boolean {
  const parentOf = new Map(p.markings.map((m) => [m.id, m.parentId]));
  return p.markings.some((m) => {
    const seen = new Set<string>();
    let id: string | null = m.id;
    while (id !== null && !seen.has(id)) {
      seen.add(id);
      id = parentOf.get(id) ?? null;
    }
    return id !== null;
  });
}

function hasSameAreaDifferentRect(p: Project): boolean {
  return p.markings.some((a) =>
    p.markings.some(
      (b) =>
        a.id < b.id &&
        a.containerId === b.containerId &&
        a.rect.width * a.rect.height === b.rect.width * b.rect.height &&
        !rectsEqual(a.rect, b.rect),
    ),
  );
}

function spaceCategories(p: Project, settled: Project): Category[] {
  const out: Category[] = [];
  const ids = new Set(p.markings.map((m) => m.id));
  const containerIds = new Set(p.containers.map((c) => c.id));
  const pairs = p.markings.map((m, i) => [m, settled.markings[i] as Marking] as const);
  if (pairs.some(([a, b]) => a.containerId !== b.containerId)) out.push('changedSpace');
  if (
    pairs.some(([a, b]) => a.containerId !== b.containerId && !rectsEqual(a.rect, b.rect))
  ) {
    out.push('rectConverted');
  }
  if (
    p.markings.some((m) => m.containerId !== null && !containerIds.has(m.containerId))
  ) {
    out.push('missingContainer');
  }
  if (p.markings.some((m) => m.parentId !== null && !ids.has(m.parentId))) {
    out.push('missingParent');
  }
  if (pairs.some(([a, b]) => a.parentId !== b.parentId)) out.push('markingParentChanged');
  return out;
}

/** Categories of the stored structure: materialized markings keep a valid stored parent. */
function natureCategories(c: Case, settled: Project): Category[] {
  const p = c.project;
  const ids = materializedIds(p);
  if (ids.size === 0) return [];
  const out: Category[] = ['materialized'];
  const pairs = p.markings.map((m, i) => [m, settled.markings[i] as Marking] as const);
  const stored = pairs.filter(([a]) => ids.has(a.id) && a.parentId !== null);
  if (stored.some(([a, b]) => b.parentId === a.parentId)) out.push('storedParentKept');
  if (stored.some(([, b]) => b.parentId === null)) out.push('storedParentDropped');
  if (pairs.some(([a, b]) => a.slot !== undefined && b.slot === a.slot)) {
    out.push('slotKept');
  }
  if (pairs.some(([a, b]) => a.slot !== undefined && b.slot === undefined)) {
    out.push('slotDropped');
  }
  if (materializedIds(c.before) !== ids) out.push('natureChangedBefore');
  return out;
}

function categoriesOf(c: Case): Category[] {
  const p = c.project;
  const settled = settleHierarchy(p);
  const out = spaceCategories(p, settled);
  out.push(...natureCategories(c, settled));
  out.push(settled === p ? 'unchanged' : 'changed');
  const buckets = equalBuckets(p.markings.filter((m) => !m.floating));
  if (buckets.length > 0) out.push('equalRects');
  if (buckets.some((b) => b.some((m) => b.some((o) => o.id === m.parentId)))) {
    out.push('equalChain');
  }
  if (hasParentCycle(p)) out.push('parentIdCycle');
  if (hasSameAreaDifferentRect(p)) out.push('sameAreaOtherRect');
  if (p.markings.some((m) => m.floating)) out.push('floating');
  if (
    p.containers.some(
      (x, i) => x.parentId !== (settled.containers[i] as typeof x).parentId,
    )
  ) {
    out.push('containerParentDecided');
  }
  const cleared = p.arrows.some(
    (a, i) => a.points.length > 0 && (settled.arrows[i] as Arrow).points.length === 0,
  );
  if (cleared) out.push('arrowCleared');
  const byId = new Map(p.containers.map((x) => [x.id, x]));
  const leaves = p.markings.some((m) => {
    const own = m.containerId === null ? undefined : byId.get(m.containerId);
    return (
      own !== undefined &&
      (m.rect.x + m.rect.width > own.width || m.rect.y + m.rect.height > own.height)
    );
  });
  if (leaves) out.push('leavesContainer');
  const answered = c.enclosing.some(
    (q) => enclosingAmong(p, q.containerId, q.candidates, q.current) !== null,
  );
  if (answered) out.push('enclosingAnswered');
  // Stage #2210: the rule of the units really changed a converted `rect` (against the plain settle).
  const withUnits = settleHierarchy(p, { minSizeOf: c.minSizeOf });
  if (
    withUnits.markings.some(
      (m, i) => !rectsEqual(m.rect, (settled.markings[i] as Marking).rect),
    )
  ) {
    out.push('unitsScaled');
  }
  return out;
}

function countCategories(): Map<Category, number> {
  const counts = new Map<Category, number>();
  for (const c of allCases()) {
    for (const cat of categoriesOf(c)) counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return counts;
}

const REQUIRED: readonly Category[] = [
  'changed',
  'unchanged',
  'changedSpace',
  'rectConverted',
  'equalRects',
  'equalChain',
  'parentIdCycle',
  'sameAreaOtherRect',
  'floating',
  'containerParentDecided',
  'markingParentChanged',
  'arrowCleared',
  'missingContainer',
  'missingParent',
  'leavesContainer',
  'enclosingAnswered',
  'unitsScaled',
  'materialized',
  'storedParentKept',
  'storedParentDropped',
  'slotKept',
  'slotDropped',
  'natureChangedBefore',
];

describe('settle equivalence with the frozen reference', () => {
  it('settleHierarchy and enclosingAmong give the same result across hundreds of random projects', () => {
    for (const c of allCases()) expectSameCase(c);
  });

  it('the generator really exercises each category (the test does not pass vacuously)', () => {
    const counts = countCategories();
    const summary = Object.fromEntries(
      REQUIRED.map((cat) => [cat, counts.get(cat) ?? 0]),
    );
    for (const cat of REQUIRED) {
      expect(
        counts.get(cat) ?? 0,
        `${cat}: ${JSON.stringify(summary)}`,
      ).toBeGreaterThanOrEqual(10);
    }
    expect(allCases()).toHaveLength(CASES);
  });
});

// Stage #4157 (CM3), decision 10: the local scan looks up the materialized set only for what passes the geometry. A
// `before` that lacks a few markings makes those the changed ones, so the scan visits the rest of the space, with the
// materialized markings among them, and the result must still be the frozen reference's.
describe('the local settle with materialized markings in the visited space', () => {
  /** `p` as it was before `count` of its markings (chosen by `rng`) existed. */
  function withoutSome(rng: Rng, p: Project, count: number): Project {
    const drop = new Set<string>();
    for (let k = 0; k < count && p.markings.length > 0; k++) {
      drop.add(rng.pick(p.markings).id);
    }
    return { ...p, markings: p.markings.filter((m) => !drop.has(m.id)) };
  }

  it('gives the reference result when 1 to 3 markings are new and the space holds materialized ones', () => {
    let withMaterialized = 0;
    for (const c of allCases()) {
      if (materializedIds(c.project).size === 0) continue;
      withMaterialized++;
      const rng = makeRng(SEED + c.index * SEED_STEP + 4157);
      const label = `seed ${SEED} case ${c.index} (materialized)`;
      for (const count of [1, 2, 3]) {
        const before = withoutSome(rng, c.project, count);
        expectSameSettle(c.project, { before }, `${label} without ${count}`);
        expectSameSettle(
          c.project,
          { before, minSizeOf: c.minSizeOf },
          `${label} without ${count}, with minSizeOf`,
        );
      }
    }
    expect(withMaterialized).toBeGreaterThanOrEqual(50);
  });
});
