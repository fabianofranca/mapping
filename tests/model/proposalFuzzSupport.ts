import {
  addContainer,
  addPerspective,
  approximateMeasurer,
  buildPerspective,
  createMarking,
  moveMarking,
  moveRootsInPerspective,
  projectIndex,
  removeMarking,
  removePerspective,
  removeRootsFromPerspective,
  renamePerspective,
  reorderMarking,
  sendRootsToPerspective,
  setMarkingParent,
  setMarkingRect,
  siblingPosition,
  wrapItems,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../../src/model';
import { simulateApplied } from '../../src/model/proposalAnchors';
import {
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';

// Helpers of the proposal fuzz tests (fidelity, #549; revision, #644): deterministic generator,
// small grid of rectangles (to force ties), the shape of the project (parents and order among
// siblings) and the predicate of the known limit #625.

/** Deterministic pseudorandom generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Rand = () => number;
export const int = (r: Rand, n: number) => Math.floor(r() * n);
export const pick = <T>(r: Rand, list: readonly T[]): T => list[int(r, list.length)] as T;

/** An interval [a, b) of the grid `0, step, …, steps·step`. */
function span(r: Rand, steps: number, step: number): [number, number] {
  const a = int(r, steps);
  const b = a + 1 + int(r, steps - a);
  return [a * step, (b - a) * step];
}

/** Rectangle on the container grid (100×100, step 25) or the canvas grid (200×200, step 50). */
export function gridRect(r: Rand, inContainer: boolean): Rect {
  const [steps, step] = inContainer ? [4, 25] : [4, 50];
  const [x, width] = span(r, steps, step);
  const [y, height] = span(r, steps, step);
  return { x, y, width, height };
}

export const CONTAINER: ProjectContainer = {
  id: 'C',
  name: null,
  file: null,
  width: 100,
  height: 100,
  placement: { x: 0, y: 0, scale: 1 },
  parentId: null,
  pageId: 'PG1',
  markingColor: null,
  locked: false,
  source: null,
  background: '#FFFFFF',
};

/** Applies the operation; if the model refuses it, returns the project as it was. */
export function tryOp(p: Project, op: () => Project): Project {
  try {
    return op();
  } catch {
    return p;
  }
}

export function create(p: Project, r: Rand, id: string): Project {
  const inContainer = r() < 0.7;
  return tryOp(p, () =>
    createMarking(p, {
      id,
      containerId: inContainer ? 'C' : null,
      rect: gridRect(r, inContainer),
    }),
  );
}

const byId = (entries: [string, string | null][]) =>
  Object.fromEntries(entries.sort(([a], [b]) => a.localeCompare(b)));

/** Parents of the markings and containers, and the siblings (same space and same parent) in order. */
export function shape(p: Project) {
  const groups = new Map<string, string[]>();
  for (const m of p.markings) {
    const key = `${m.containerId ?? ''}|${m.parentId ?? ''}|${String(m.floating)}`;
    groups.set(key, [...(groups.get(key) ?? []), m.id]);
  }
  return {
    markings: byId(p.markings.map((m) => [m.id, m.parentId])),
    // The stored slot of a materialized child (stage #3087): part of the structure the guarantee covers.
    slots: byId(p.markings.map((m) => [m.id, m.slot ?? null])),
    containers: byId(p.containers.map((c) => [c.id, c.parentId])),
    siblings: Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b))),
  };
}

export const same = (a: Project, b: Project) =>
  JSON.stringify(shape(a)) === JSON.stringify(shape(b));

export const sameParents = (a: Project, b: Project) => {
  const [sa, sb] = [shape(a), shape(b)];
  return (
    JSON.stringify([sa.markings, sa.containers]) ===
    JSON.stringify([sb.markings, sb.containers])
  );
};

/**
 * No anchor reproduces the proposed parents: the tie was decided by a step of the batch that the
 * proposal does not record (the "Guarantee" exception in docs/PROPOSAL-FORMAT.md, limit #625). Proof
 * by brute force: every choice of `insertBefore` of the created ones, in the array and in the
 * applier's settle.
 */
export function unexpressible({
  base,
  after,
}: {
  readonly base: Project;
  readonly after: Project;
}): boolean {
  const afterIds = new Set(after.markings.map((m) => m.id));
  const baseIds = new Set(base.markings.map((m) => m.id));
  const slots = base.markings.filter((m) => afterIds.has(m.id)).map((m) => m.id);
  const created = after.markings.filter((m) => !baseIds.has(m.id)).map((m) => m.id);
  const total = (slots.length + 1) ** created.length;
  if (total > 100_000) throw new Error('case too large for brute force');
  for (let k = 0; k < total; k++) {
    const anchors = new Map<string, string>();
    let rest = k;
    for (const id of created) {
      const at = rest % (slots.length + 1);
      rest = Math.floor(rest / (slots.length + 1));
      if (at < slots.length) anchors.set(id, slots[at] as string);
    }
    if (sameParents(simulateApplied(base, after, anchors), after)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Materialized markings with a stored structure (stage #3087, MS5): the `structure` library's `panel` (two
// slots), `strip` and `tile` on the 1000 × 800 container `I1`, with observation markings among them.

const SLOT_IDS = ['left', 'right'] as const;
const KINDS = ['panel', 'strip', 'tile'] as const;

/** The project every structured case starts from: the container `I1` and the applied library. */
export const STRUCTURED_BASE: Project = structureBase;

/** A random rectangle on the `I1` grid (step 100 × 50). */
function structuredRect(r: Rand): Rect {
  const x = int(r, 8) * 100;
  const y = int(r, 8) * 50;
  return { x, y, width: 100 * (1 + int(r, 2)), height: 50 * (1 + int(r, 3)) };
}

/** Creates an observation or a materialized marking; a materialized one may name its parent and slot. */
export function structuredCreate(p: Project, r: Rand, id: string): Project {
  const kind = int(r, 4);
  if (kind === 0) {
    return tryOp(p, () =>
      createMarking(p, { id, containerId: 'I1', rect: structuredRect(r) }),
    );
  }
  const type = pick(r, KINDS);
  const center = { x: 100 + int(r, 800), y: 100 + int(r, 600) };
  const parent = p.markings.length > 0 && kind === 3 ? pick(r, p.markings) : null;
  return tryOp(p, () =>
    addStructured(p, id, type, {
      center,
      ...(parent === null ? {} : { parentId: parent.id, slot: pick(r, SLOT_IDS) }),
    }),
  );
}

/** A random structure operation: set the parent (or make it loose), place, move, reorder, remove or create. */
export function structuredOp(
  p: Project,
  r: Rand,
  tag: string,
  nextId: () => string,
): Project {
  if (p.markings.length === 0 || r() < 0.2) {
    return structuredCreate(p, r, `${tag}${nextId()}`);
  }
  const m = pick(r, p.markings);
  switch (int(r, 6)) {
    case 0:
    case 1: {
      const other = pick(r, p.markings);
      const target = r() < 0.2 ? null : { parentId: other.id, slot: pick(r, SLOT_IDS) };
      return tryOp(p, () =>
        setMarkingParent(p, structureCatalog, approximateMeasurer, m.id, target),
      );
    }
    case 2:
      return tryOp(p, () => setMarkingRect(p, m.id, structuredRect(r)));
    case 3:
      return tryOp(p, () =>
        moveMarking(p, m.id, (int(r, 3) - 1) * 50, (int(r, 3) - 1) * 50),
      );
    case 4: {
      const { count } = siblingPosition(p, m.id);
      return tryOp(p, () => reorderMarking(p, m.id, int(r, count)));
    }
    default:
      return tryOp(p, () => removeMarking(p, m.id));
  }
}

/** A base with a few markings of both natures. */
export function structuredBaseProject(r: Rand): Project {
  let p = STRUCTURED_BASE;
  const size = 3 + int(r, 4);
  for (let i = 0; i < size; i++) p = structuredCreate(p, r, `B${i}`);
  return p;
}

/** `ops` random structure operations over `p`. */
export function structuredOps(p: Project, r: Rand, tag: string, ops: number): Project {
  let n = 0;
  const nextId = () => `${n++}`;
  let out = p;
  for (let i = 0; i < ops; i++) out = structuredOp(out, r, tag, nextId);
  return out;
}

/** A base with a container, canvas markings and two perspectives (the first starts from Full). */
export function perspectiveBaseProject(r: Rand, emptyBase: Project): Project {
  let p: Project = { ...emptyBase, containers: [CONTAINER] };
  p = addContainer(p, { id: 'C2', file: 'images/c2.jpg', width: 80, height: 80 });
  for (let i = 0; i < 2 + int(r, 3); i++) {
    p = tryOp(p, () =>
      createMarking(p, { id: `K${i}`, containerId: null, rect: gridRect(r, false) }),
    );
  }
  p = addPerspective(p, buildPerspective(p, { id: 'P0', name: 'Zero', startFrom: null }));
  return addPerspective(
    p,
    buildPerspective(p, { id: 'P1', name: 'One', startFrom: 'empty' }),
  );
}

const rootsOf = (p: Project): string[] =>
  [...projectIndex(p).rootOf].filter(([id, root]) => id === root).map(([id]) => id);

/** A random project or perspective operation (the ones that reach the roots of the perspectives). */
export function perspectiveOp(p: Project, r: Rand, nextId: () => string): Project {
  const roots = rootsOf(p);
  const target = p.perspectives.length > 0 ? pick(r, p.perspectives) : undefined;
  const some = roots.filter(() => r() < 0.5);
  const kind = int(r, 9);
  if (kind === 0 || target === undefined) {
    const id = nextId();
    const start = pick(r, [null, 'empty', ...p.perspectives] as const);
    return tryOp(p, () =>
      addPerspective(
        p,
        buildPerspective(p, { id: `PN${id}`, name: `Name ${id}`, startFrom: start }),
      ),
    );
  }
  switch (kind) {
    case 1:
      return tryOp(p, () => renamePerspective(p, target.id, `Name ${nextId()}`));
    case 2:
      return tryOp(p, () => removePerspective(p, target.id));
    case 3:
    case 4:
      return tryOp(p, () => sendRootsToPerspective(p, target.id, some, null));
    case 5:
      return tryOp(p, () => removeRootsFromPerspective(p, target.id, some));
    case 6:
      return tryOp(p, () =>
        moveRootsInPerspective(
          p,
          target.id,
          target.items
            .filter(() => r() < 0.5)
            .map((i) => ({ root: i.root, dx: 10 * (1 + int(r, 5)), dy: 0 })),
        ),
      );
    case 7: {
      const refs = p.markings
        .filter((m) => m.containerId === null && r() < 0.6)
        .map((m) => ({ kind: 'marking' as const, id: m.id }));
      return tryOp(p, () =>
        wrapItems(p, { id: `W${nextId()}`, items: refs }, { settle: true }),
      );
    }
    default: {
      const canvas = p.markings.filter((m) => m.containerId === null);
      const m = canvas.length > 0 ? pick(r, canvas) : undefined;
      if (m !== undefined && r() < 0.5) return tryOp(p, () => removeMarking(p, m.id));
      return tryOp(p, () =>
        addContainer(p, {
          id: `D${nextId()}`,
          file: 'images/d.jpg',
          width: 50,
          height: 50,
        }),
      );
    }
  }
}
