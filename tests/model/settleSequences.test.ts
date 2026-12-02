import { describe, expect, it, vi } from 'vitest';
import {
  EMPTY_CATALOG,
  addContainer,
  addPerspective,
  addTypedAnnotation,
  approximateMeasurer,
  duplicateMarking,
  setMarkingParent,
  adjustMarkingRect,
  applyAccepted,
  arriveInPrincipal,
  buildPerspective,
  createMarking,
  moveContainer,
  moveItems,
  moveMarking,
  moveRootsInPerspective,
  nudgeItems,
  materializedIds,
  ModelError,
  removeAnnotation,
  removeContainer,
  removeItems,
  removeMarking,
  removePerspective,
  reorderMarking,
  resizeContainer,
  setContainerDensity,
  sendRootsToPerspective,
  setMarkingFloating,
  setMarkingRect,
  setMarkingSpace,
  wrapItems,
} from '../../src/model';
import type { ItemRef, Marking, Project, Rect } from '../../src/model';
import { settleFrom, settleHierarchy } from '../../src/model/hierarchySettle';
import type { SettleOptions } from '../../src/model/hierarchySettle';
import { COMPONENT_LAYER, materialize } from '../support/structureFixtures';
import { SPEC_ID, componentProject } from './componentFixtures';
import { AT, decided, propose } from './proposalFixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Equivalence by sequences of public operations (#882, decision 5): for each operation that settles,
// what `settleFrom` returns is EQUAL to the whole settle (`settleHierarchy(next, { before })`) of the same
// `next`, perspectives and "Came from…" marks included. The check lives in `settleFrom` (replaced
// by the mock below): every call, from inside any operation (a composite calls others), is
// compared with the whole one. The projects and sequences come from a deterministic generator (mulberry32);
// a failure shows the seed, the sequence and the step, and each sequence reproduces on its own
// (`runSequence(SEED + index * STEP)`).

const SEED = 20261109;
const SEQUENCES = 60;
const STEPS = 45;
const SEED_STEP = 104729;

const check = vi.hoisted(() => ({
  context: '',
  calls: 0,
  partial: 0,
  /** Stage #2210 variant: containers with density and scale, and `minSizeOf` injected into every settle. */
  units: false,
  /** Stage #3087 variant: the component specialization is applied and operations change natures and stored parents. */
  natures: false,
  /** Settles of the natures variant that ran with a materialized marking in the project. */
  materialized: 0,
  /** Settles of the natures variant in which a marking changed nature between `before` and `next`. */
  natureFlips: 0,
  /** Settles of the natures variant that kept a stored parent on a materialized marking. */
  storedKept: 0,
  /** Settles of the variant whose `rect`s differ from the settle without `minSizeOf` (the rule really ran). */
  scaled: 0,
  /** How many times each operation changed the project (and was not refused). */
  changed: {} as Record<string, number>,
}));

/** Which markings draw a component in the units variant: two out of three, by a hash of the id (stable). */
function componentOf(id: string): { width: number; height: number } | null {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 3 === 0 ? null : { width: 1 + (h % 5), height: 1 + (h % 7) };
}

function countNatures(before: Project, next: Project, got: Project): void {
  const ids = materializedIds(next);
  if (ids.size > 0) check.materialized++;
  if (ids.size !== materializedIds(before).size) check.natureFlips++;
  if (got.markings.some((m) => m.parentId !== null && ids.has(m.id))) check.storedKept++;
}

vi.mock('../../src/model/hierarchySettle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/model/hierarchySettle')>();
  return {
    ...real,
    settleFrom: (before: Project, next: Project, given?: SettleOptions): Project => {
      // The public operations pass no `minSizeOf`: the variant injects it, as the store does.
      const options = check.units ? { minSizeOf: componentOf, ...given } : given;
      const got = real.settleFrom(before, next, options);
      if (options?.settle === false) return got;
      if (check.units) {
        const plain = real.settleFrom(before, next, { ...given, minSizeOf: undefined });
        if (got.markings.some((m, i) => m.rect !== (plain.markings[i] as Marking).rect)) {
          check.scaled++;
        }
      }
      if (check.natures) countNatures(before, next, got);
      const full = real.settleHierarchy(next, { before, ...options });
      check.calls++;
      if (got !== next) check.partial++;
      const why = `settleFrom ≠ whole settle · ${check.context}`;
      expect(got, why).toEqual(full);
      // Nothing changes: the same object; and what the whole one does not touch the clipped one does not either.
      if (full === next) expect(got, `${why} · identity`).toBe(next);
      full.markings.forEach((m, i) => {
        if (m === next.markings[i])
          expect(got.markings[i], `${why} · marking ${m.id}`).toBe(m);
      });
      return got;
    },
  };
});

// ---------------------------------------------------------------------------------------------
// Pseudo-random generator
// ---------------------------------------------------------------------------------------------

interface Rng {
  float(): number;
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

interface Ctx {
  readonly rng: Rng;
  readonly p: Project;
  /** Counter of new ids. */
  next(prefix: string): string;
}

type Op = (c: Ctx) => Project;

// ---------------------------------------------------------------------------------------------
// Rectangles and choices
// ---------------------------------------------------------------------------------------------

/** A rectangle in the `containerId` space: nested in an existing one of the space, equal, loose or over a container. */
function rectIn(c: Ctx, containerId: string | null): Rect {
  const { rng, p } = c;
  const container = p.containers.find((x) => x.id === containerId);
  const space = p.markings.filter((m) => m.containerId === containerId && !m.floating);
  const kind = rng.pick(['nested', 'nested', 'equal', 'random', 'over'] as const);
  const base = space.length > 0 ? rng.pick(space).rect : null;
  if (base && kind === 'nested' && base.width > 30 && base.height > 30) {
    const cutX = Math.floor((base.width - 24) / 3);
    const cutY = Math.floor((base.height - 24) / 3);
    const dx = rng.int(0, cutX);
    const dy = rng.int(0, cutY);
    return {
      x: base.x + dx,
      y: base.y + dy,
      width: base.width - dx - rng.int(0, cutX),
      height: base.height - dy - rng.int(0, cutY),
    };
  }
  if (base && kind === 'equal') return { ...base };
  if (containerId === null && kind === 'over' && p.containers.length > 0) {
    const target = rng.pick(p.containers);
    const s = target.placement.scale;
    const x = Math.floor(target.placement.x) - rng.pick([0, 5, 40]);
    const y = Math.floor(target.placement.y) - rng.pick([0, 5, 40]);
    return {
      x,
      y,
      width: Math.ceil(target.width * s) + rng.pick([0, 10, 80]),
      height: Math.ceil(target.height * s) + rng.pick([0, 10, 80]),
    };
  }
  const area = container
    ? { x: 0, y: 0, width: container.width, height: container.height }
    : { x: -100, y: -50, width: 3600, height: 600 };
  const width = rng.int(24, Math.max(24, Math.min(area.width, 160)));
  const height = rng.int(24, Math.max(24, Math.min(area.height, 120)));
  return {
    x: rng.int(area.x, area.x + area.width - width),
    y: rng.int(area.y, area.y + area.height - height),
    width,
    height,
  };
}

const spaceKeys = (p: Project): (string | null)[] => [
  null,
  ...p.containers.map((x) => x.id),
];

function anyMarking(c: Ctx): Marking | null {
  return c.p.markings.length > 0 ? c.rng.pick(c.p.markings) : null;
}

/** Selection items: 1 to 3 markings (and, sometimes, a container). */
function someItems(c: Ctx): ItemRef[] {
  const items: ItemRef[] = [];
  const count = c.rng.int(1, 3);
  for (let i = 0; i < count && c.p.markings.length > 0; i++) {
    items.push({ kind: 'marking', id: c.rng.pick(c.p.markings).id });
  }
  if (c.p.containers.length > 0 && c.rng.chance(0.2)) {
    items.push({ kind: 'image', id: c.rng.pick(c.p.containers).id });
  }
  return items;
}

const smallDelta = (c: Ctx): number => c.rng.int(-30, 30);

// ---------------------------------------------------------------------------------------------
// Public model operations
// ---------------------------------------------------------------------------------------------

const OPS: Record<string, { weight: number; run: Op }> = {
  createMarking: {
    weight: 6,
    run: (c) => {
      const containerId = c.rng.pick(spaceKeys(c.p));
      const floating = containerId === null && c.rng.chance(0.1);
      return createMarking(c.p, {
        id: c.next('M'),
        containerId,
        rect: rectIn(c, containerId),
        floating,
      });
    },
  },
  moveMarking: {
    weight: 5,
    run: (c) => {
      const m = anyMarking(c);
      return m ? moveMarking(c.p, m.id, smallDelta(c), smallDelta(c)) : c.p;
    },
  },
  resizeMarking: {
    weight: 4,
    run: (c) => {
      const m = anyMarking(c);
      if (!m) return c.p;
      const field = c.rng.pick(['x', 'y', 'width', 'height'] as const);
      return adjustMarkingRect(c.p, m.id, field, m.rect[field] + c.rng.int(-20, 20));
    },
  },
  setMarkingRect: {
    weight: 3,
    run: (c) => {
      const m = anyMarking(c);
      return m ? setMarkingRect(c.p, m.id, rectIn(c, m.containerId)) : c.p;
    },
  },
  setMarkingSpace: {
    weight: 3,
    run: (c) => {
      const m = anyMarking(c);
      if (!m) return c.p;
      const containerId = m.floating ? null : c.rng.pick(spaceKeys(c.p));
      return setMarkingSpace(c.p, m.id, containerId, rectIn(c, containerId));
    },
  },
  setMarkingFloating: {
    weight: 2,
    run: (c) => {
      const m = anyMarking(c);
      return m ? setMarkingFloating(c.p, m.id, !m.floating) : c.p;
    },
  },
  removeMarking: {
    weight: 3,
    run: (c) => {
      const m = anyMarking(c);
      return m ? removeMarking(c.p, m.id) : c.p;
    },
  },
  reorderMarking: {
    weight: 4,
    run: (c) => {
      const m = anyMarking(c);
      return m ? reorderMarking(c.p, m.id, c.rng.int(0, 5)) : c.p;
    },
  },
  wrapItems: {
    weight: 3,
    run: (c) => wrapItems(c.p, { id: c.next('W'), items: someItems(c) }),
  },
  moveItems: {
    weight: 3,
    run: (c) => moveItems(c.p, someItems(c), smallDelta(c), smallDelta(c)),
  },
  nudgeItems: {
    weight: 2,
    run: (c) => nudgeItems(c.p, someItems(c), c.rng.int(-9, 9), c.rng.int(-9, 9)),
  },
  removeItems: {
    weight: 2,
    run: (c) => removeItems(c.p, someItems(c)),
  },
  moveContainer: {
    weight: 3,
    run: (c) => {
      if (c.p.containers.length === 0) return c.p;
      const x = c.rng.pick(c.p.containers);
      return moveContainer(
        c.p,
        x.id,
        x.placement.x + c.rng.int(-150, 150),
        x.placement.y + c.rng.int(-80, 80),
      );
    },
  },
  resizeContainer: {
    weight: 2,
    run: (c) => {
      if (c.p.containers.length === 0) return c.p;
      const x = c.rng.pick(c.p.containers);
      return resizeContainer(c.p, x.id, {
        ...x.placement,
        scale: c.rng.pick([0.5, 0.75, 1, 1.5, 2]),
      });
    },
  },
  addContainer: {
    weight: 2,
    run: (c) => {
      const id = c.next('C');
      return addContainer(c.p, {
        id,
        file: `images/${id}.png`,
        width: c.rng.int(80, 300),
        height: c.rng.int(80, 240),
        center: { x: c.rng.int(0, 3500), y: c.rng.int(0, 600) },
      });
    },
  },
  removeContainer: {
    weight: 1,
    run: (c) =>
      c.p.containers.length > 0
        ? removeContainer(c.p, c.rng.pick(c.p.containers).id)
        : c.p,
  },
  applyProposal: {
    weight: 2,
    run: (c) => {
      const m = anyMarking(c);
      if (!m) return c.p;
      const containerId = c.rng.pick(spaceKeys(c.p));
      let after = createMarking(c.p, {
        id: c.next('PM'),
        containerId,
        rect: rectIn(c, containerId),
      });
      after = moveMarking(after, m.id, smallDelta(c), smallDelta(c));
      const proposal = decided(
        propose(c.p, after),
        c.p,
        { level: 'proposal', id: null },
        'accepted',
      );
      const applied = applyAccepted(c.p, proposal, AT);
      return applied.ok ? applied.project : c.p;
    },
  },
  addPerspective: {
    weight: 2,
    run: (c) => {
      const id = c.next('P');
      const from = c.p.perspectives.length > 0 && c.rng.chance(0.4);
      return addPerspective(
        c.p,
        buildPerspective(c.p, {
          id,
          name: `Perspective ${id}`,
          startFrom: from
            ? c.rng.pick(c.p.perspectives)
            : c.rng.chance(0.5)
              ? null
              : 'empty',
        }),
      );
    },
  },
  sendRoots: {
    weight: 2,
    run: (c) => {
      if (c.p.perspectives.length === 0) return c.p;
      const roots = [
        ...c.p.containers.map((x) => x.id),
        ...c.p.markings.map((m) => m.id),
      ];
      const rootIds = Array.from({ length: c.rng.int(1, 3) }, () => c.rng.pick(roots));
      return sendRootsToPerspective(c.p, c.rng.pick(c.p.perspectives).id, rootIds, null);
    },
  },
  moveRootsInPerspective: {
    weight: 2,
    run: (c) => {
      const withItems = c.p.perspectives.filter((x) => x.items.length > 0);
      if (withItems.length === 0) return c.p;
      const target = c.rng.pick(withItems);
      const item = c.rng.pick(target.items);
      return moveRootsInPerspective(c.p, target.id, [
        { root: item.root, dx: c.rng.int(-40, 40), dy: c.rng.int(-40, 40) },
      ]);
    },
  },
  arriveInPrincipal: {
    weight: 2,
    run: (c) => {
      const withItems = c.p.perspectives.filter((x) => x.items.length > 0);
      if (withItems.length === 0) return c.p;
      const from = c.rng.pick(withItems);
      return arriveInPrincipal(c.p, c.rng.pick(from.items).root, from).project;
    },
  },
  removePerspective: {
    weight: 1,
    run: (c) =>
      c.p.perspectives.length > 0
        ? removePerspective(c.p, c.rng.pick(c.p.perspectives).id)
        : c.p,
  },
  addArrival: {
    weight: 2,
    // "Came from…" mark (v16) placed by hand: the file may carry it; the settle clears it if the root moves.
    run: (c) => {
      const roots = [
        ...c.p.containers.map((x) => x.id),
        ...c.p.markings.map((m) => m.id),
      ];
      if (roots.length === 0) return c.p;
      const root = c.rng.pick(roots);
      if (c.p.arrivals.some((a) => a.root === root)) return c.p;
      return {
        ...c.p,
        arrivals: [...c.p.arrivals, { root, from: 'P0', fromName: 'Origin' }],
      };
    },
  },
  toggleNature: {
    weight: 4,
    // Stage #3087: a `text` annotation (a type that declares a component) turns a marking into a
    // materialized one; removing it turns it back. Only in the natures variant.
    run: (c) => {
      const m = check.natures ? anyMarking(c) : null;
      if (!m) return c.p;
      const own = c.p.annotations.find((a) => a.markingId === m.id && a.type !== null);
      // An annotation operation of the store ends in the clipped settle, which sees the nature flip.
      const next = own ? removeAnnotation(c.p, own.id) : materialize(c.p, m.id);
      return settleFrom(c.p, next);
    },
  },
  typeMarking: {
    weight: 3,
    // The real nature change of the model (`addTypedAnnotation`, `removeAnnotation`): the creation rule stores the
    // parent the geometry gives, and the settle that ends it is the clipped one.
    run: (c) => {
      const m = check.natures ? anyMarking(c) : null;
      if (!m) return c.p;
      const own = c.p.annotations.find((a) => a.markingId === m.id && a.type !== null);
      if (own) return removeAnnotation(c.p, own.id);
      return addTypedAnnotation(c.p, {
        id: c.next('A'),
        markingId: m.id,
        layerId: COMPONENT_LAYER,
        type: { specId: SPEC_ID, typeId: 'text' },
      });
    },
  },
  setParent: {
    weight: 4,
    // Setting the stored parent of a materialized marking: another marking (an observation one, as no catalog is at
    // hand to name a slot), or none. It converts the space when the parent is elsewhere.
    run: (c) => {
      if (!check.natures) return c.p;
      const ids = materializedIds(c.p);
      const own = c.p.markings.filter((m) => ids.has(m.id));
      if (own.length === 0) return c.p;
      const m = c.rng.pick(own);
      const parent = c.rng.chance(0.25) ? null : c.rng.pick(c.p.markings);
      return setMarkingParent(
        c.p,
        EMPTY_CATALOG,
        approximateMeasurer,
        m.id,
        parent === null ? null : { parentId: parent.id },
      );
    },
  },
  duplicate: {
    weight: 2,
    run: (c) => {
      const m = check.natures ? anyMarking(c) : null;
      if (!m || m.floating) return c.p;
      let n = 0;
      return duplicateMarking(
        c.p,
        m.id,
        { newId: () => c.next(`D${n++}`) },
        { dx: c.rng.int(-30, 30), dy: c.rng.int(-30, 30) },
      );
    },
  },
  storeParent: {
    weight: 4,
    // The file may carry any `parentId` on a materialized marking (hand-written, an old version, a
    // merge): valid, nonexistent, its own or in a cycle. The settle decides what survives.
    run: (c) => {
      if (!check.natures) return c.p;
      const ids = materializedIds(c.p);
      const own = c.p.markings.filter((m) => ids.has(m.id));
      if (own.length === 0) return c.p;
      const m = c.rng.pick(own);
      const roll = c.rng.float();
      const parentId =
        roll < 0.2
          ? null
          : roll < 0.3
            ? 'ghost'
            : roll < 0.4
              ? m.id
              : c.rng.pick(c.p.markings).id;
      // Loading the file settles it whole, so the next operations start from a settled project.
      return settleHierarchy({
        ...c.p,
        markings: c.p.markings.map((x) =>
          x.id === m.id
            ? {
                ...x,
                parentId,
                ...(parentId !== null && c.rng.chance(0.4) ? { slot: 'body' } : {}),
              }
            : x,
        ),
      });
    },
  },
};

const OP_NAMES = Object.keys(OPS);
const WEIGHTED = OP_NAMES.flatMap((name) =>
  Array.from({ length: (OPS[name] as { weight: number }).weight }, () => name),
);

// ---------------------------------------------------------------------------------------------
// Sequence
// ---------------------------------------------------------------------------------------------

/** Stage #2210 variant: the container gets a density and a scale other than 1, around the same center. */
function withUnits(rng: Rng, p: Project, id: string): Project {
  const density = rng.pick([0.5, 1.5, 2, 3]);
  const scale = rng.pick([0.5, 1, 2, 3]);
  const dense = setContainerDensity(p, id, density);
  return {
    ...dense,
    containers: dense.containers.map((c) => {
      if (c.id !== id) return c;
      const cx = c.placement.x + c.width / 2;
      const cy = c.placement.y + c.height / 2;
      return {
        ...c,
        placement: {
          x: Math.round(cx - (c.width * scale) / 2),
          y: Math.round(cy - (c.height * scale) / 2),
          scale,
        },
      };
    }),
  };
}

/** Initial project: 3 containers, scattered markings (created by `createMarking`) and two perspectives. */
function startProject(rng: Rng, seed: number): { p: Project; counter: { n: number } } {
  const counter = { n: 0 };
  const next = (prefix: string): string => `${prefix}${seed}-${counter.n++}`;
  let p = check.natures
    ? componentProject()
    : projectWithLayer({
        name: 'Sequences',
        now: '2026-11-09T12:00:00.000Z',
        firstLayer: { id: 'L1', name: 'Layer', color: '#D32F2F' },
      });
  for (let k = 0; k < 3; k++) {
    p = addContainer(p, {
      id: `C${k}`,
      file: `images/c${k}.png`,
      width: rng.int(150, 320),
      height: rng.int(120, 240),
      center: { x: 400 + k * 1000, y: 150 },
    });
    if (check.units) p = withUnits(rng, p, `C${k}`);
  }
  const ctx: Ctx = { rng, p, next };
  for (let i = 0; i < 10; i++) {
    const containerId = rng.pick(spaceKeys(p));
    p = createMarking(p, {
      id: next('S'),
      containerId,
      rect: rectIn({ ...ctx, p }, containerId),
    });
  }
  p = addPerspective(
    p,
    buildPerspective(p, { id: 'P0', name: 'Main+', startFrom: null }),
  );
  p = addPerspective(
    p,
    buildPerspective(p, { id: 'P1', name: 'Empty', startFrom: 'empty' }),
  );
  return { p, counter };
}

function runSequence(seed: number): void {
  const rng = makeRng(seed);
  let { p } = startProject(rng, seed);
  // Previous versions: undo goes back to one of them and the next operation comes out of a new branch.
  const history: Project[] = [p];
  let n = 0;
  const next = (prefix: string): string => `${prefix}${seed}x${n++}`;
  for (let step = 0; step < STEPS; step++) {
    if (rng.chance(0.1)) p = rng.pick(history);
    const name = rng.pick(WEIGHTED);
    check.context = `seed ${seed} · step ${step} · ${name}`;
    try {
      const result = (OPS[name] as { run: Op }).run({ rng, p, next });
      if (result !== p) check.changed[name] = (check.changed[name] ?? 0) + 1;
      p = result;
      history.push(p);
    } catch (error) {
      // Operation refused by the model (locked, overlapping, outside the container…): the step becomes a no-op.
      if (!(error instanceof ModelError)) throw error;
    }
  }
}

const NATURE_ONLY = new Set([
  'toggleNature',
  'storeParent',
  'typeMarking',
  'setParent',
  'duplicate',
]);

describe('clipped settle: equivalence by sequences of public operations (#882)', () => {
  it(`the natures variant (#3087): ${SEQUENCES} sequences with materialized markings and stored parents`, () => {
    check.natures = true;
    check.calls = 0;
    check.partial = 0;
    check.materialized = 0;
    check.natureFlips = 0;
    check.storedKept = 0;
    check.changed = {};
    try {
      for (let i = 0; i < SEQUENCES; i++) runSequence(SEED + i * SEED_STEP);
    } finally {
      check.natures = false;
    }
    expect(check.calls).toBeGreaterThan(SEQUENCES * STEPS * 0.4);
    expect(check.partial).toBeGreaterThan(check.calls * 0.1);
    // The natures really took part (otherwise the variant proves nothing).
    expect(check.materialized).toBeGreaterThan(check.calls * 0.3);
    expect(check.natureFlips).toBeGreaterThan(20);
    expect(check.storedKept).toBeGreaterThan(20);
    for (const name of NATURE_ONLY) {
      expect(check.changed[name] ?? 0, `the operation ${name} never ran`).toBeGreaterThan(
        0,
      );
    }
  });

  it(`the units variant (#2210): ${SEQUENCES} sequences with density, scale and minSizeOf`, () => {
    check.units = true;
    check.calls = 0;
    check.partial = 0;
    check.scaled = 0;
    check.changed = {};
    try {
      for (let i = 0; i < SEQUENCES; i++) runSequence(SEED + i * SEED_STEP);
    } finally {
      check.units = false;
    }
    expect(check.calls).toBeGreaterThan(SEQUENCES * STEPS * 0.4);
    expect(check.partial).toBeGreaterThan(check.calls * 0.1);
    // The rule of the units really ran (otherwise the variant proves nothing).
    expect(check.scaled).toBeGreaterThan(20);
  });

  it(`${SEQUENCES} sequences of ${STEPS} operations: each settle equals the whole one`, () => {
    check.calls = 0;
    check.partial = 0;
    check.changed = {};
    for (let i = 0; i < SEQUENCES; i++) runSequence(SEED + i * SEED_STEP);
    // The draw must really settle and change things, otherwise it proves nothing.
    expect(check.calls).toBeGreaterThan(SEQUENCES * STEPS * 0.4);
    expect(check.partial).toBeGreaterThan(check.calls * 0.1);
    for (const name of OP_NAMES.filter((n) => !NATURE_ONLY.has(n))) {
      expect(
        check.changed[name] ?? 0,
        `the operation ${name} never changed the project`,
      ).toBeGreaterThan(0);
    }
    console.info(
      `clipped settle: ${check.calls} settles checked, ${check.partial} changed the project`,
    );
  });
});
