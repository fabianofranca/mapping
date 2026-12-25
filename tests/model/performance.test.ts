import { describe, expect, it } from 'vitest';
import {
  accessibilityAudit,
  addAnnotation,
  arrowRoute,
  addPerspective,
  approximateMeasurer,
  componentPlacement,
  placementIsFree,
  buildPerspective,
  createMarking,
  canMoveItems,
  deserialize,
  getAnnotationIssues,
  getBacklinks,
  hasMirrors,
  mirrorsOf,
  setBackgroundContainer,
  setContainerClass,
  setContainerDensity,
  setContainerDirection,
  itemsDeletionImpact,
  layoutAfterOperation,
  layoutChanged,
  layoutTrees,
  layerDotsByMarking,
  markingVisibility,
  moveItems,
  moveMarking,
  nearestFreeSpot,
  projectIndex,
  projectIssues,
  type Rect,
  rectsOverlap,
  refsOf,
  removeItems,
  serialize,
  setFieldValue,
  settleHierarchy,
  validateProject,
  type ItemRef,
  type Project,
} from '../../src/model';
import {
  isCompletionPatternError,
  matchAtEnd,
  parseCompletionPattern,
  type CompletionPattern,
} from '../../src/model/completionPattern';
import { expectLinearGrowth, GROWTH_OPTIONS } from '../support/growth';
import { expectBelow } from '../support/perfReport';
import { withAccessibility } from './accessibilityFixtures';
import { SPEC_ID, componentProject, testCatalog } from './componentFixtures';
import { crossingGrid } from './arrowAvoidFixture';
import { buildLargeProject } from './largeProject';
import { buildLayoutProject, layoutCatalog, withEveryTreeText } from './layoutProject';
import { buildLargeTypedProject } from './largeTypedProject';

// Loose limits (CI and the phone are slower than the desktop): the goal is
// to catch gross regressions (something turning O(n²) or worse) with 20 images and 500 markings.
const BUDGET_MS = 500;

function time<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = fn();
  return { value, ms: performance.now() - start };
}

describe('large project (20 images, 500 markings)', () => {
  const project = buildLargeProject();

  it('the fixture is valid', () => {
    expect(project.containers).toHaveLength(20);
    expect(project.markings).toHaveLength(500);
    expect(validateProject(project)).toEqual([]);
  });

  it('validates the invariants fast', () => {
    expect(time(() => validateProject(project)).ms).toBeLessThan(BUDGET_MS);
  });

  it('serializes and reads back losslessly, fast', () => {
    const written = time(() => serialize(project));
    const read = time(() => deserialize(written.value));
    expect(written.ms + read.ms).toBeLessThan(BUDGET_MS);
    expect(read.value.ok && serialize(read.value.project)).toBe(written.value);
  });

  it('settling the large project (containment by geometry) is fast and stable', () => {
    const settled = time(() => settleHierarchy({ ...project }));
    expect(settled.ms).toBeLessThan(BUDGET_MS);
    // The fixture is already settled: there is nothing to change and the result is the same, marking by marking.
    expect(settled.value.markings).toEqual(project.markings);
    expect(settled.value.containers).toEqual(project.containers);
    // Settling again is idempotent (returns the same object).
    expect(settleHierarchy(settled.value)).toBe(settled.value);
  });

  it('settling 500 markings in a single container (the worst case, O(n²) per space) fits the budget', () => {
    const dense = buildLargeProject({
      images: 1,
      markingsPerImage: 500,
      imageWidth: 100000,
    });
    expect(dense.markings).toHaveLength(500);
    expect(validateProject(dense)).toEqual([]);
    // Clears every parent: the settle rebuilds the whole hierarchy.
    const scrambled = {
      ...dense,
      markings: dense.markings.map((m) => ({ ...m, parentId: null })),
    };
    const settled = time(() => settleHierarchy(scrambled));
    expect(settled.ms).toBeLessThan(BUDGET_MS);
    expect(settled.value.markings.map((m) => m.parentId)).toEqual(
      dense.markings.map((m) => m.parentId),
    );
  });

  it('multi-selection: moving 20 containers and 500 markings, and deleting the selection, fits the budget', () => {
    const everything: ItemRef[] = [
      ...project.containers.map((c) => ({ kind: 'image' as const, id: c.id })),
      ...project.markings.map((m) => ({ kind: 'marking' as const, id: m.id })),
    ];
    expect(time(() => canMoveItems(project, everything)).ms).toBeLessThan(BUDGET_MS);
    // The markings go with the container: only the 20 containers get an offset.
    const movedAll = time(() => moveItems(project, everything, 7.5, 3.25));
    expect(movedAll.ms).toBeLessThan(BUDGET_MS);
    expect(movedAll.value.containers[0]?.placement.x).toBe(7.5);
    expect(movedAll.value.markings).toEqual(project.markings);

    // Only the 500 markings (100 parents, the children go with them): 12 and 8 image pixels.
    const onlyMarkings = everything.filter((i) => i.kind === 'marking');
    const movedMarkings = time(() => moveItems(project, onlyMarkings, 3, 2));
    expect(movedMarkings.ms).toBeLessThan(BUDGET_MS);
    expect(movedMarkings.value.markings[0]?.rect.x).toBe(
      (project.markings[0]?.rect.x ?? 0) + 12,
    );

    const impact = time(() => itemsDeletionImpact(project, everything));
    expect(impact.ms).toBeLessThan(BUDGET_MS);
    expect(impact.value).toMatchObject({ markings: 500, containers: 20 });
    const removed = time(() => removeItems(project, everything));
    expect(removed.ms).toBeLessThan(BUDGET_MS);
    expect(removed.value.markings).toEqual([]);
    expect(removed.value.annotations).toEqual([]);
    expect(removed.value.containers).toEqual([]);
  });

  it('editing operations stay fast', () => {
    const parent = project.markings.find((m) => m.parentId === null)!;
    const moved = time(() => moveMarking(project, parent.id, 5, 5));
    expect(moved.ms).toBeLessThan(BUDGET_MS);
    const annotated = time(() =>
      addAnnotation(project, {
        id: 'new',
        markingId: parent.id,
        layerId: 'L2',
        name: null,
        entries: [],
      }),
    );
    expect(annotated.ms).toBeLessThan(BUDGET_MS);
  });
});

// Per-frame budgets (docs/ARCHITECTURE.md, "Desempenho"): what the canvas, the panel and the list read on
// every project change. The median of several rounds, each on a new
// project version (without the index or the pending items already computed).
const FRAME_BUDGET_MS = 8;
/** Turned off with `--coverage` (vite.config.ts): instrumented code is slower. */
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');
/**
 * A budget is a time measurement on a shared runner: a busy neighbor exceeds
 * the limit by 1% with no regression at all (deploy of 2026-10-11: 8.108 ms against 8 ms, with the
 * same commit passing 17 min earlier). A retry separates noise from regression: a real
 * regression (something turning O(n²)) exceeds the limit by a lot, both times.
 */
const BUDGET_OPTIONS = { retry: 1 };

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/**
 * The first rounds measure the JIT, not the code: they drop from ~13 ms to ~3 ms until
 * stabilizing (in the app, this happens in the first frames). Warm up until then before
 * measuring; otherwise a slower runner blows the budget during warmup alone.
 */
const WARMUP_RUNS = 12;

function medianMs(fn: (p: Project) => unknown, p: Project, runs = 9): number {
  for (let i = 0; i < WARMUP_RUNS; i++) fn({ ...p });
  return median(Array.from({ length: runs }, () => time(() => fn({ ...p })).ms));
}

describe('large project with typed annotations and references', () => {
  const project = buildLargeTypedProject();
  const typed = project.annotations.filter((a) => a.type !== null);
  const refs = project.annotations.flatMap((a) => refsOf(project, a));

  it('the fixture has the requested size and is valid', () => {
    expect(project.markings).toHaveLength(500);
    expect(project.annotations).toHaveLength(1500);
    expect(typed).toHaveLength(750);
    expect(refs).toHaveLength(500);
    expect(validateProject(project)).toEqual([]);
    const issues = projectIssues(project);
    expect([...issues.values()].flat().map((i) => i.code)).toEqual(
      expect.arrayContaining(['required-empty', 'broken-ref']),
    );
  });

  budgetIt(
    `index + pending items + indicators + visibility in under ${FRAME_BUDGET_MS} ms`,
    BUDGET_OPTIONS,
    () => {
      const ms = medianMs((p) => {
        projectIndex(p);
        projectIssues(p);
        const dots = layerDotsByMarking(p, p.layers);
        markingVisibility(p);
        return dots;
      }, project);
      expectBelow(ms, FRAME_BUDGET_MS);
    },
  );

  budgetIt(
    `accessibility audit + pending items + WCAG 2.5.8 spacing in under ${FRAME_BUDGET_MS} ms (half of the markings in a 3x container)`,
    BUDGET_OPTIONS,
    () => {
      const accessible = withAccessibility(project);
      expect(validateProject(accessible)).toEqual([]);
      const audit = accessibilityAudit({ ...accessible });
      const found = [...audit.values()];
      // The fixture has something to report in both kinds, in density 1 and in the 3x containers.
      expect(found.some((a) => a.issues.length > 0)).toBe(true);
      const codes = new Set(found.flatMap((a) => a.findings.map((f) => f.code)));
      expect(codes).toEqual(new Set(['touch-target-small', 'touch-target-overlap']));
      // Both flavors of the size warning: the WCAG 2.5.8 circle (`spacing`) and the plain minimum.
      const small = found
        .flatMap((a) => a.findings)
        .filter((f) => f.code === 'touch-target-small');
      expect(small.some((f) => f.spacing !== undefined)).toBe(true);
      expect(small.some((f) => f.spacing === undefined)).toBe(true);
      const ms = medianMs((p) => {
        projectIssues(p);
        return accessibilityAudit(p);
      }, accessible);
      expectBelow(ms, FRAME_BUDGET_MS);
    },
  );

  budgetIt('repeated queries on the same version reuse the index', BUDGET_OPTIONS, () => {
    projectIssues(project);
    const queryAll = () => {
      for (const a of project.annotations) {
        getAnnotationIssues(project, a.id);
        getBacklinks(project, a.id);
      }
    };
    queryAll(); // Warms up the JIT.
    const runs = Array.from({ length: 5 }, () => time(queryAll).ms);
    expectBelow(median(runs), FRAME_BUDGET_MS * 4);
  });
});

// Settle growth (#882, phase 1): the shuffled dense space (all `parentId` cleared, the
// settle rebuilds the whole hierarchy) must not be quadratic. Measures 500 and 2,000 markings in a single container.
describe('settling a dense space: growth', () => {
  const denseScrambled = (n: number): Project => {
    const dense = buildLargeProject({
      images: 1,
      markingsPerImage: n,
      imageWidth: 100000,
    });
    return { ...dense, markings: dense.markings.map((m) => ({ ...m, parentId: null })) };
  };

  it('500 → 2,000 markings in a single container: ratio < 6×', GROWTH_OPTIONS, () => {
    expectLinearGrowth('settle dense space', {
      build: denseScrambled,
      run: (p) => settleHierarchy(p),
      n: 500,
    });
  });

  it('2,000 markings in a single container settle in under 50 ms', GROWTH_OPTIONS, () => {
    const scrambled = denseScrambled(2000);
    settleHierarchy({ ...scrambled });
    const times = Array.from(
      { length: 9 },
      () => time(() => settleHierarchy({ ...scrambled })).ms,
    );
    times.sort((a, b) => a - b);
    expect(times[4]).toBeLessThan(50);
  });
});

// Editing in a large project (#882, phase 2): an edit costs the space it touches, not the whole project.
describe('editing: growth and budget', () => {
  /** The i-th new marking of `I0`: outside the fixture's groups, on a 100-column grid. */
  const newRect = (i: number) => ({
    x: (i % 190) * 21 + 5,
    y: 2750 + Math.floor(i / 190) * 22,
    width: 20,
    height: 20,
  });
  /** Creates `count` markings one by one in each of the containers `I0..I(containers-1)`. */
  const createMany = (p: Project, count: number, containers = 1): Project => {
    let next = p;
    for (let c = 0; c < containers; c++) {
      for (let i = 0; i < count; i++) {
        next = createMarking(next, {
          id: `N${c}-${i}`,
          containerId: `I${c}`,
          rect: newRect(i),
        });
      }
    }
    return next;
  };
  /** A `buildLargeProject` project with `n` markings (25 per image). */
  const largeOf = (n: number): Project => buildLargeProject({ images: n / 25 });

  it(
    'creating markings one by one in a container: 250 → 1,000 creations, ratio < 6×',
    // 60 s again (PC1 of stage #3697, after the stop-gap of 120 s of BL3 of stage #3560): under coverage the case took
    // 20 s on BL1's code, 50 s and more with the settle reading the index (BL2), and PC1 brought it back to BL1's cost;
    // the 6× ratio is unchanged.
    { ...GROWTH_OPTIONS, timeout: 60_000 },
    () => {
      // In a project of 20,000 markings: each creation always copies the array and checks the id (cost of the
      // operation, linear in the project), and that cost barely grows when the container gets another thousand.
      // What the ratio measures is the settle of the container that keeps filling up, which cannot cost more each
      // time (settling the whole container on each creation would give more than 10×).
      const project = buildLargeProject({ images: 800 });
      expectLinearGrowth('create one by one', {
        build: (n) => ({ project, count: n }),
        run: ({ project: p, count }) => createMany(p, count),
        prepare: ({ project: p }) => projectIndex(p),
        n: 250,
        warmup: 4,
        runs: 7,
      });
    },
  );

  it(
    'one edit (create, move): 2,500 → 10,000 markings, ratio < 6×',
    GROWTH_OPTIONS,
    () => {
      for (const [label, edit] of [
        [
          'create a marking',
          (p: Project) =>
            createMarking(p, { id: 'N', containerId: 'I0', rect: newRect(0) }),
        ],
        ['move a marking', (p: Project) => moveMarking(p, 'M0-0', 5, 5)],
      ] as const) {
        expectLinearGrowth(`edit: ${label}`, {
          build: largeOf,
          run: edit,
          prepare: (p) => projectIndex(p),
          n: 2500,
        });
      }
    },
  );

  budgetIt('1,000 creations in a container in under 2 s', BUDGET_OPTIONS, () => {
    const project = buildLargeProject();
    const created = time(() => createMany(project, 1000));
    expect(created.value.markings).toHaveLength(1500);
    expectBelow(created.ms, 2000);
  });

  // The stored structure follows what changed (stage #3596, CS1): a plain creation reads the stored parents of the
  // markings it touches, not those of every materialized marking of the project (it took 41× the time of the same
  // creations in a project of observation markings, 9.8 s against 0.24 s for 1,000 of them).
  budgetIt(
    '1,000 plain creations in 10,000 materialized markings cost at most 2× those in 10,000 observation markings',
    { ...BUDGET_OPTIONS, timeout: 180_000 },
    () => {
      const observation = buildLargeProject({ images: 400 });
      const materialized = buildLargeProject({ images: 400, materialized: true });
      expect(materialized.markings).toHaveLength(10000);
      expect(materialized.markings.filter((m) => m.parentId !== null)).toHaveLength(4800);
      const batch = (p: Project) => time(() => createMany({ ...p }, 1000));
      // One warm-up of each, then interleaved rounds so both see the same heap and cache state; medians.
      batch(observation);
      batch(materialized);
      const plain: number[] = [];
      const typed: number[] = [];
      for (let round = 0; round < 7; round++) {
        plain.push(batch(observation).ms);
        typed.push(batch(materialized).ms);
      }
      const ratio = median(typed) / median(plain);
      console.info(
        `[perf] plain creation: materialized ${median(typed).toFixed(0)} ms · observation ${median(plain).toFixed(0)} ms · ratio ${ratio.toFixed(2)}× (limit 2×)`,
      );
      expect(ratio, 'ratio materialized / observation').toBeLessThan(2);
    },
  );

  /** Median of an edit over new project versions whose index is already built (the app reads it every frame). */
  const medianEditMs = (project: Project, edit: (p: Project) => unknown): number => {
    const run = () => {
      const version = { ...project };
      projectIndex(version);
      return time(() => edit(version)).ms;
    };
    for (let i = 0; i < WARMUP_RUNS; i++) run();
    return median(Array.from({ length: 9 }, run));
  };
  const create = (p: Project) =>
    createMarking(p, { id: 'N', containerId: 'I0', rect: newRect(0) });
  const move = (p: Project) => moveMarking(p, 'M0-0', 5, 5);

  budgetIt('one edit with 10,000 markings in under 16 ms', BUDGET_OPTIONS, () => {
    const project = largeOf(10000);
    expect(project.markings).toHaveLength(10000);
    expectBelow(medianEditMs(project, create), 16, 'create');
    expectBelow(medianEditMs(project, move), 16, 'move');
  });

  // With perspectives the reconciliation runs on every edit: it looks only at what the edit touched (decision 6),
  // it does not build the whole project's index (which alone took ~17 ms with 10,000 markings).
  budgetIt(
    'one edit with 10,000 markings and two perspectives in under 16 ms',
    BUDGET_OPTIONS,
    () => {
      let project = largeOf(10000);
      project = addPerspective(
        project,
        buildPerspective(project, { id: 'P1', name: 'All', startFrom: null }),
      );
      project = addPerspective(
        project,
        buildPerspective(project, { id: 'P2', name: 'Empty', startFrom: 'empty' }),
      );
      expect(project.perspectives[0]?.items.length).toBeGreaterThan(100);
      expectBelow(medianEditMs(project, create), 16, 'create');
      expectBelow(medianEditMs(project, move), 16, 'move');
    },
  );
});

// Continuous layout (stage #3136, MZ1): an edit costs the trees whose inputs changed, not the whole project.
describe('layoutChanged: budget', () => {
  const { project, editable } = buildLayoutProject(50, 4, 250);

  it('the fixture is 500 markings, 50 trees, and already laid out', () => {
    expect(project.markings).toHaveLength(500);
    expect(validateProject(project)).toEqual([]);
    expect(layoutTrees(project, layoutCatalog, approximateMeasurer).project).toBe(
      project,
    );
  });

  budgetIt(
    'a value edit in 500 markings and 50 trees lays out one tree in under 16 ms',
    BUDGET_OPTIONS,
    () => {
      const texts = ['Ok', 'A somewhat longer label text'];
      const edits = Array.from({ length: 9 }, (_, i) =>
        setFieldValue(project, editable, 'text', texts[i % 2] as string),
      );
      const laid = layoutChanged(
        project,
        edits[0] as Project,
        layoutCatalog,
        approximateMeasurer,
      );
      const moved = laid.project.markings.filter(
        (m, i) => m.rect !== (project.markings[i] as typeof m).rect,
      );
      // Only the tree that was edited changes: the box and its four labels.
      expect(moved.length).toBeLessThanOrEqual(5);
      const ms = median(
        edits.map(
          (after) =>
            time(() => layoutChanged(project, after, layoutCatalog, approximateMeasurer))
              .ms,
        ),
      );
      expectBelow(ms, 16, 'layoutChanged');
    },
  );
});

// Review speed (stage #3750, RS1): a pass over many changed trees settles once, not once per tree.
describe('layoutAfterOperation: budget of 200 changed trees', () => {
  const trees = 200;
  const { project } = buildLayoutProject(trees, 4, 0);

  it('the fixture is 1,000 markings, 200 trees, and already laid out', () => {
    expect(project.markings).toHaveLength(1000);
    expect(validateProject(project)).toEqual([]);
  });

  budgetIt(
    'a text changed in each of 200 trees (1,000 markings) lays out in under 470 ms',
    // The 15 rounds take ~5.4 s per attempt on the CI runner, above the default 5 s timeout (#5493, owner's request).
    { ...BUDGET_OPTIONS, timeout: 8_000 },
    () => {
      // Measured in the cloud (median of 9 rounds after a warm-up, each on a new version of the project): ~157 ms with
      // the one settle per pass, ~295 ms with the settle per tree. The cap is 3× the measurement; the growth case of
      // `tests/scale/model/modelGrowth.scale.ts` is what pins the shape of the cost.
      // Measured again on 2026-12-21 with the child layout of #5491 (cloud container, 4 CPUs, Intel Xeon 2.10GHz; median of
      // 30 interleaved rounds, #5702 E1): 285 ms, against 271 ms before #5491 on the same machine. The cap is unchanged.
      const texts = ['Ok', 'A somewhat longer label text'];
      const round = (i: number): number => {
        const before = { ...project };
        const after = withEveryTreeText(before, trees, texts[i % 2] as string);
        return time(() =>
          layoutAfterOperation(before, after, layoutCatalog, approximateMeasurer),
        ).ms;
      };
      for (let i = 0; i < 6; i++) round(i);
      const ms = median(Array.from({ length: 9 }, (_, i) => round(i)));
      expectBelow(ms, 470, 'layoutAfterOperation of 200 changed trees');
    },
  );
});

describe('nearestFreeSpot', () => {
  budgetIt('600 obstacles on a tight grid in under 200 ms', BUDGET_OPTIONS, () => {
    // 25 × 24 grid of 100×100 rectangles with a 10 gap: the requested point falls in the middle of it and the
    // nearest free spot is at the edge (the worst case for whoever tests each candidate against each obstacle).
    const obstacles: Rect[] = [];
    for (let i = 0; i < 25; i++) {
      for (let j = 0; j < 24; j++) {
        obstacles.push({ x: i * 110, y: j * 110, width: 100, height: 100 });
      }
    }
    const { value, ms } = time(() =>
      nearestFreeSpot(obstacles, 100, 100, { x: 1300, y: 1300 }),
    );
    expect(
      obstacles.some(
        (o) =>
          o.x < value.x + 100 &&
          value.x < o.x + 100 &&
          o.y < value.y + 100 &&
          value.y < o.y + 100,
      ),
    ).toBe(false);
    expectBelow(ms, 200);
  });
});

describe('placement in free space (#1087)', () => {
  budgetIt(
    'a new piece with 100 siblings that occupy R0 in under 50 ms',
    BUDGET_OPTIONS,
    () => {
      // 10 × 10 grid of 30×30 siblings with a 10 gap around the image center (1000 × 800): R0
      // (450, 380, 100, 40) falls in the middle of it, so the search runs and the free spot lies outside the grid.
      let p = componentProject();
      for (let i = 0; i < 10; i++) {
        for (let j = 0; j < 10; j++) {
          p = createMarking(p, {
            id: `S${i}_${j}`,
            containerId: 'I1',
            rect: { x: 300 + i * 40, y: 200 + j * 40, width: 30, height: 30 },
          });
        }
      }
      const catalog = testCatalog();
      const args = {
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
      } as const;
      componentPlacement(p, catalog, args, approximateMeasurer);
      const { value, ms } = time(() =>
        componentPlacement(p, catalog, args, approximateMeasurer),
      );
      expect(value).not.toEqual({ x: 450, y: 380, width: 100, height: 40 });
      expect(
        placementIsFree(p, catalog, { ...args, rect: value }, approximateMeasurer),
      ).toBe(true);
      expectBelow(ms, 50);
    },
  );

  budgetIt(
    'a new piece with 100 siblings that fill P, going up to the image, in under 50 ms',
    BUDGET_OPTIONS,
    () => {
      // P (a slotless marking, 400 × 400) is tiled by a 10 × 10 grid of 40×40 children: R0 falls in it, no
      // spot exists inside P, so the search goes up to the image and the piece is born outside P (decision 4 of #1891).
      const pRect = { x: 300, y: 200, width: 400, height: 400 };
      let p = createMarking(componentProject(), {
        id: 'P',
        containerId: 'I1',
        rect: pRect,
      });
      for (let i = 0; i < 10; i++) {
        for (let j = 0; j < 10; j++) {
          p = createMarking(p, {
            id: `S${i}_${j}`,
            containerId: 'I1',
            rect: { x: 300 + i * 40, y: 200 + j * 40, width: 40, height: 40 },
          });
        }
      }
      const catalog = testCatalog();
      const args = {
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
      } as const;
      componentPlacement(p, catalog, args, approximateMeasurer);
      const { value, ms } = time(() =>
        componentPlacement(p, catalog, args, approximateMeasurer),
      );
      expect(rectsOverlap(value, pRect)).toBe(false);
      expect(
        placementIsFree(p, catalog, { ...args, rect: value }, approximateMeasurer),
      ).toBe(true);
      expectBelow(ms, 50);
    },
  );
});

/**
 * The completion rules (stage #3166, decision 4): a pattern from a package runs on every
 * keystroke over the last 500 code units, so 32 rules of 200 characters must cost under 4 ms,
 * the ones that hang the native engine (`(a|aa)+#`) included.
 */
describe('completion patterns: 32 rules of 200 characters over 500 characters', () => {
  const WORDS = ['href', 'target', 'class', 'style', 'width', 'height', 'title', 'rel'];

  /** A realistic rule padded with an alternation of other attribute names to `length` characters. */
  function padded(core: string, length: number, seed: number): string {
    let pad = '';
    for (let i = seed; ; i++) {
      const next = `|${WORDS[i % WORDS.length]}${i}`;
      if (core.length + '(?:x)?'.length + pad.length + next.length > length) break;
      pad += next;
    }
    return `${core}(?:x${pad})?`;
  }

  const CORES = [
    '\\sclass="(?:[^"]*\\s)?(\\w*)',
    '<(?<tag>\\w+)[^>]*\\s(\\w*)',
    '<(\\w*)',
    '(?:^|[\\s,;(])(\\p{L}[\\p{L}\\d_]*)\\.(\\w*)',
  ];

  function rules(): CompletionPattern[] {
    const texts: string[] = [];
    for (let i = 0; i < 31; i++)
      texts.push(padded(CORES[i % CORES.length] as string, 200, i));
    // The pattern that hangs a backtracking engine, padded to the same size with a branch that never matches.
    texts.push(`(a|aa)+#|${'z'.repeat(190)}`);
    return texts.map((text) => {
      expect(text.length).toBeLessThanOrEqual(200);
      const result = parseCompletionPattern(text);
      if (isCompletionPatternError(result)) throw new Error(`${text}: ${result.message}`);
      return result;
    });
  }

  const compiled = rules();
  const MARKUP =
    '<div class="card wide" id="main"><a href="x" target="_blank" class="link active">Open</a> <span style="color:red">'
      .repeat(5)
      .slice(0, 500);
  const TEXTS = { 'markup text': MARKUP, '500 a with no #': 'a'.repeat(500) };

  it('has 32 rules of at most 200 characters, and a text of 500', () => {
    expect(compiled).toHaveLength(32);
    expect(MARKUP).toHaveLength(500);
    expect(
      Math.max(...compiled.map((pattern) => pattern.source.length)),
    ).toBeLessThanOrEqual(200);
  });

  function allRules(text: string): number {
    let found = 0;
    for (const pattern of compiled) {
      if (matchAtEnd(pattern, text, { atStart: false }) !== undefined) found++;
    }
    return found;
  }

  for (const [name, text] of Object.entries(TEXTS)) {
    budgetIt(`costs under 4 ms (median) over ${name}`, BUDGET_OPTIONS, () => {
      for (let i = 0; i < WARMUP_RUNS; i++) allRules(text);
      const runs = Array.from({ length: 15 }, () => time(() => allRules(text)).ms);
      expectBelow(median(runs), 4, name);
    });
  }

  it('the pattern that hangs a native RegExp finds no match over 500 `a`', () => {
    const last = compiled[31] as CompletionPattern;
    expect(matchAtEnd(last, 'a'.repeat(500), { atStart: false })).toBeUndefined();
  });
});

// Arrows that go around the screens (stage #5409, A1; decision 15, budget a): a page of 120 screens in 4 columns and 150
// arrows that each cross at least one screen, all routed cold (a new project version: no obstacle list, no memo). The
// measure of the phase is ~56 ms median on the development container (every arrow detours); the budget is twice that,
// and never above 200 ms.
const AROUND_BUDGET_MS = 120;
const AROUND_CEILING_MS = 200;

describe('arrows that go around the screens', () => {
  const page = crossingGrid(30, 150);

  it('the fixture is 120 screens and 150 arrows that each go around one', () => {
    expect(page.containers).toHaveLength(120);
    expect(page.arrows).toHaveLength(150);
    const detours = page.arrows.filter((a) => arrowRoute({ ...page }, a)?.detour);
    expect(detours).toHaveLength(150);
  });

  budgetIt(
    'routes all of them, cold, in at most 120 ms (median of 3)',
    BUDGET_OPTIONS,
    () => {
      const routeAll = (p: Project) => p.arrows.map((a) => arrowRoute(p, a));
      routeAll({ ...page }); // warms up the JIT
      const runs = Array.from({ length: 3 }, () => time(() => routeAll({ ...page })).ms);
      expect(AROUND_BUDGET_MS).toBeLessThanOrEqual(AROUND_CEILING_MS);
      expectBelow(median(runs), AROUND_BUDGET_MS, 'arrows around screens');
    },
  );
});

// Mirrors (stage #5513, decision 21): a project without mirrors pays nothing. Every mirror path of an operation
// starts from the index of `mirrorIndex.ts`, so what a project without mirrors adds to an edit is that lookup on
// each new `containers` array. It is measured against the edits that reach it, interleaved, on 10,000 markings:
// it may not add 5% to them (the ratio of the edits with it to the edits without it stays at 1.05 or under).
describe('mirrors: a project of 10,000 markings without one (decision 21)', () => {
  const large = buildLargeProject({ images: 20, markingsPerImage: 500 });
  const project: Project = {
    ...large,
    containers: large.containers.map((c) => ({
      ...c,
      file: null,
      background: '#FFFFFF',
    })),
  };
  const ROUNDS = 250;

  /** Four edits that reach a mirror path: 4 × `ROUNDS` = 1,000 operations. */
  const edit = (p: Project, i: number): Project => {
    const id = p.containers[i % p.containers.length]!.id;
    let next = setContainerDensity(p, id, i % 2 ? 2 : 3);
    next = setContainerDirection(next, id, i % 2 ? 'rtl' : 'ltr');
    next = setContainerClass(next, id, 'device', i % 2 ? 'phone' : 'tablet');
    const { width } = next.containers.find((c) => c.id === id)!;
    return setBackgroundContainer(next, id, { width: width + 1 }, { settle: false });
  };

  /** What the four edits add without mirrors: the index of a new array and one lookup per edit. */
  const lookups = (p: Project): number => {
    let found = 0;
    for (let k = 0; k < 4; k++) {
      found += mirrorsOf({ containers: [...p.containers] }, p.containers[0]!.id).length;
    }
    return found;
  };

  budgetIt('1,000 operations cost at most 1.05× what they cost without mirrors', () => {
    expect(project.markings).toHaveLength(10_000);
    edit(project, 0);
    lookups(project);
    const edits: number[] = [];
    const extra: number[] = [];
    let p = project;
    for (let i = 0; i < ROUNDS; i++) {
      const before = p;
      const run = time(() => edit(before, i));
      p = run.value;
      edits.push(run.ms);
      extra.push(time(() => lookups(p)).ms);
    }
    expect(hasMirrors(p)).toBe(false);
    const ratio = median(edits) / (median(edits) - median(extra));
    expectBelow(ratio, 1.05, 'mirror ratio');
  });
});
