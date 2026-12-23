import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { effect, signal } from '@preact/signals';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  addBackgroundContainer,
  addContainer,
  createMarking,
  layoutTrees,
  approximateMeasurer,
  projectIndex,
  renameMarking,
  type Project,
} from '../../src/model';
import { createEditorDerived } from '../../src/store/derived';
import { createDesignAudit } from '../../src/store/designAudit';
import { createProjectStore } from '../../src/store/history';
import { projectInPerspective } from '../../src/store/perspectiveShown';
import { createEditorUi } from '../../src/store/ui';
import { propose } from '../model/proposalFixtures';
import { buildLargeProject } from '../model/largeProject';
import { openHarness, type Harness } from './proposalHarness';
import { projectWithLayer } from '../support/projectWithLayer';
import { buildLayoutProject, layoutCatalog } from '../model/layoutProject';
import { addSized, libraryWith } from '../support/materializedSizeLibrary';

beforeEach(() => localStorage.clear());

const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');
/** One repetition separates runner noise from regression (see tests/model/performance.test.ts). */
const BUDGET_OPTIONS = { retry: 1 };

/** An image with `n` markings; the proposal renames all of them and creates an annotation on each. */
function bigScenario(n: number) {
  let base: Project = projectWithLayer({
    name: 'Large',
    now: '2026-09-30T12:00:00.000Z',
    firstLayer: { id: 'L1', name: 'Layer', color: '#D32F2F' },
  });
  base = addContainer(base, {
    id: 'I1',
    file: 'images/a.png',
    width: 20000,
    height: 20000,
  });
  for (let i = 0; i < n; i++) {
    base = createMarking(base, {
      id: `M${i}`,
      containerId: 'I1',
      name: `m${i}`,
      rect: { x: (i % 100) * 150, y: Math.floor(i / 100) * 150, width: 100, height: 100 },
    });
  }
  let after = base;
  for (let i = 0; i < n; i++) {
    after = renameMarking(after, `M${i}`, `new ${i}`);
    after = addAnnotation(after, { id: `A${i}`, markingId: `M${i}`, layerId: 'L1' });
  }
  return { base, proposal: propose(base, after, { id: 'P1' }) };
}

// Large proposal (HANDOFF 5.4): thousands of changes. These limits are wide on purpose:
// they catch a quadratic recomputation (the review would become unusable), not the exact time of the machine.
describe('review of a large proposal', () => {
  budgetIt(
    'opening, deciding and reading the derived state of 2000 changes stays fast',
    BUDGET_OPTIONS,
    async () => {
      const { base, proposal } = bigScenario(1000);
      expect(proposal.changes.length).toBe(2000);
      const { review } = await openHarness({ project: base, proposals: [proposal] });

      let start = performance.now();
      review.open('P1');
      const d = review.derived;
      expect(d.counts.value.total).toBe(2000);
      expect(d.levels.value.get('proposal:')?.total).toBe(2000);
      const open = performance.now() - start;

      start = performance.now();
      for (let i = 0; i < 5; i++) {
        await review.decide({ level: 'item', id: `M${i}` }, 'accepted');
        expect(d.counts.value.accepted).toBeGreaterThan(0);
        expect(d.levels.value.get(`item:M${i}`)?.state).toBe('accepted');
      }
      const decisions = (performance.now() - start) / 5;

      start = performance.now();
      await review.decide({ level: 'proposal', id: null }, 'accepted');
      expect(d.counts.value.accepted).toBe(2000);
      expect(d.canApply.value).toBe(true);
      const batch = performance.now() - start;

      expect(open).toBeLessThan(2000);
      expect(decisions).toBeLessThan(500);
      expect(batch).toBeLessThan(3000);
    },
  );

  // Details in the review (phase 9.6): the "changes by entity and field" index, which the markers
  // and the header read, depends only on the changes. Deciding does not recompute it (the same reference),
  // and building it for thousands of changes costs one pass.
  budgetIt(
    'the per-field index of 2000 changes is built once and does not change on each decision',
    BUDGET_OPTIONS,
    async () => {
      const { base, proposal } = bigScenario(1000);
      const { review } = await openHarness({ project: base, proposals: [proposal] });
      review.open('P1');
      const d = review.derived;

      const start = performance.now();
      const index = d.fieldIndex.value;
      const build = performance.now() - start;
      // 1000 markings renamed and 1000 annotations created.
      expect(index.entities.size).toBe(2000);
      expect(index.annotationsOf.size).toBe(1000);

      let notified = 0;
      const stop = effect(() => {
        void d.fieldIndex.value;
        notified++;
      });
      for (let i = 0; i < 5; i++) {
        await review.decide({ level: 'item', id: `M${i}` }, 'accepted');
        expect(d.fieldIndex.value).toBe(index);
      }
      await review.decide({ level: 'proposal', id: null }, 'accepted');
      expect(d.fieldIndex.value).toBe(index);
      // Only the initial read: no decision notified it again.
      expect(notified).toBe(1);
      stop();
      expect(build).toBeLessThan(1000);
    },
  );

  // The incoming index (stage #5731, decision 89): what a merge brought in with no conflict, read by the Details.
  budgetIt(
    'the incoming index of 2000 changes is built once and does not change on each decision',
    BUDGET_OPTIONS,
    async () => {
      const { base, proposal } = bigScenario(1000);
      const { review } = await openHarness({ project: base, proposals: [proposal] });
      review.open('P1');
      const d = review.derived;
      expect(d.incomingIndex.value.entities.size).toBe(0);
      review.incoming.value = { head: base, changes: proposal.changes };

      const start = performance.now();
      const index = d.incomingIndex.value;
      const build = performance.now() - start;
      expect(index.entities.size).toBe(2000);

      for (let i = 0; i < 5; i++) {
        await review.decide({ level: 'item', id: `M${i}` }, 'accepted');
        expect(d.incomingIndex.value).toBe(index);
      }
      expect(build).toBeLessThan(1000);
    },
  );
});

// Pages (stage #883, PG2, decision 20): the project in view is cut by the open page, so what the
// canvas, the panel and the list derive from it costs about its share of the project, not the
// whole of it. Measured on the large project (20 images; here 2,000 markings, where the constant
// cost of each derived value no longer hides the proportion) split into 4 pages.
describe('derived state of the open page', () => {
  function fourPages(): Project {
    const large = buildLargeProject({ images: 20, markingsPerImage: 100 });
    return {
      ...large,
      pages: ['PG1', 'PG2', 'PG3', 'PG4'].map((id, i) => ({ id, name: `Page ${i + 1}` })),
      containers: large.containers.map((c, i) => ({
        ...c,
        pageId: `PG${(i % 4) + 1}`,
      })),
    };
  }

  const median = (values: number[]): number =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

  /** Reads what the canvas, the panel and the list read. */
  function readAll(d: ReturnType<typeof createEditorDerived>): void {
    void [
      d.issues.value,
      d.annotationsByMarking.value,
      d.layerDots.value,
      d.markingVisibility.value,
      d.incompleteMarkings.value,
      d.listing.value,
      d.incompleteList.value,
      d.incompleteCount.value,
    ];
  }

  /**
   * A new project version reaching the derived state, `pageId` open (none = the whole project).
   * `cut` is the page cut and its index; `derive` is everything the canvas, the panel and the list
   * read from the project in view. The index of the committed project is built before the
   * measurement: both ways pay it, whatever the pages.
   */
  function measure(project: Project, pageId: string | undefined) {
    const store = createProjectStore();
    store.load(project);
    const shown = signal<Project | null>(project);
    const derived = createEditorDerived(store, createEditorUi(), shown);
    const once = () => {
      const version = { ...project };
      projectIndex(version);
      const start = performance.now();
      const view = projectInPerspective(version, null, pageId);
      projectIndex(view);
      const cut = performance.now();
      shown.value = view;
      readAll(derived);
      return { cut: cut - start, derive: performance.now() - cut };
    };
    for (let i = 0; i < 12; i++) once();
    const runs = Array.from({ length: 21 }, once);
    return {
      cut: median(runs.map((r) => r.cut)),
      derive: median(runs.map((r) => r.derive)),
    };
  }

  it('the 4 pages hold the whole project, 5 images and 500 markings each', () => {
    const project = fourPages();
    for (const id of ['PG1', 'PG2', 'PG3', 'PG4']) {
      const view = projectInPerspective(project, null, id);
      expect(view.containers).toHaveLength(5);
      expect(view.markings).toHaveLength(500);
    }
  });

  budgetIt(
    'deriving the open page costs at most a third of deriving the whole project, cut included it still costs less',
    BUDGET_OPTIONS,
    () => {
      const project = fourPages();
      const whole = measure(project, undefined);
      const page = measure(project, 'PG1');
      console.info(
        `[perf] derived state: whole ${whole.derive.toFixed(2)} ms; one of 4 pages ${page.derive.toFixed(2)} ms ` +
          `(ratio ${(page.derive / whole.derive).toFixed(2)}) + cut ${page.cut.toFixed(2)} ms`,
      );
      expect(page.derive).toBeLessThan(whole.derive / 3);
      expect(page.cut + page.derive).toBeLessThan(whole.derive);
    },
  );
});

// Materialized components (stage #3750, RS3, decision 8): the synthetic scenario above has observation markings only,
// so its preview layout does nothing and it could not catch the cost of laying out every tree the proposal creates
// (the real project: 1,915 changes, about 200 trees). The session harness over a folder with the `materialized-size`
// library in `specs/`, about 100 Boxes of 4 labels in the project, and a proposal of 200 new Boxes of 4 labels in
// 10 new containers (2,010 changes). Accepting leaves the previewed project as it was, so the preview is the same
// object; only a reject changes it and lays out again.
describe('review of a large proposal with materialized components', () => {
  const LIBRARY = 'tests/fixtures/materialized-size';
  const LABELS = 4;
  const NEW_CONTAINERS = 10;
  const BOXES_PER_CONTAINER = 20;
  /**
   * Each cap is 3× the cloud measurement (median of three runs, 2,010 changes): open 200 ms, a single accept
   * 23 ms (median of 5), accept all 36 ms, one reject 166 ms, apply 150 ms (the click to the end, the proposal
   * written). Before the preview was keyed on its inputs, an accept laid every tree out again.
   */
  const CAPS = { open: 600, accept: 70, acceptAll: 110, reject: 500, apply: 450 };

  /** The library's files as the folder holds them (`specs/materialized-size/…`). */
  function libraryFiles(): Record<string, string> {
    const files: Record<string, string> = {};
    const names = [
      'materialized-size.spec.json',
      ...['label', 'box', 'bar', 'sized'].map((id) => `components/${id}.json`),
    ];
    for (const name of names)
      files[`specs/materialized-size/${name}`] = readFileSync(
        join(LIBRARY, name),
        'utf8',
      );
    return files;
  }

  /** About 100 Boxes of 4 labels (500 markings) and the proposal that adds 200 Boxes of 4 labels in new containers. */
  function scenario() {
    const base = buildLayoutProject(100, LABELS).project;
    const lib = libraryWith({}, { container: { width: 60000, height: 60000 } });
    let after = base;
    for (let c = 0; c < NEW_CONTAINERS; c++)
      after = addBackgroundContainer(after, {
        id: `N${c}`,
        background: '#FFFFFF',
        width: 8000,
        height: 1000,
      });
    for (let c = 0; c < NEW_CONTAINERS; c++) {
      for (let b = 0; b < BOXES_PER_CONTAINER; b++) {
        const id = `NB${c}_${b}`;
        const at = { containerId: `N${c}` };
        // The cell of the box in its container (1,400 × 200, as `buildLayoutProject` lays them).
        const x = 20 + (b % 5) * 1400;
        const y = 20 + Math.floor(b / 5) * 200;
        after = addSized(lib, after, id, 'box', { x, y, width: 20, height: 20 }, at);
        for (let l = 0; l < LABELS; l++)
          after = addSized(
            lib,
            after,
            `${id}_L${l}`,
            'label',
            { x: x + 4 + l, y: y + 4, width: 10, height: 10 },
            { ...at, parentId: id },
          );
      }
    }
    after = layoutTrees(after, layoutCatalog, approximateMeasurer).project;
    return { base, proposal: propose(base, after, { id: 'P1' }) };
  }

  /** Holds the next write of `proposal.json` until `release()`. */
  function holdWrite(h: Harness) {
    const original = h.storage.writeProposal.bind(h.storage);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reachedNow: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      reachedNow = resolve;
    });
    vi.spyOn(h.storage, 'writeProposal').mockImplementationOnce(async (id, text) => {
      reachedNow();
      await held;
      return original(id, text);
    });
    return { reached, release };
  }

  budgetIt(
    'opens, decides and applies a proposal of 200 new Boxes without rebuilding the preview on an accept',
    { ...BUDGET_OPTIONS, timeout: 60_000 },
    async () => {
      const { base, proposal } = scenario();
      expect(proposal.changes.length).toBeGreaterThanOrEqual(2000);
      const h = await openHarness({
        project: base,
        proposals: [proposal],
        files: libraryFiles(),
      });
      await h.session.components.whenIdle();
      expect(h.session.components.catalog.value.size).toBeGreaterThan(0);
      const { review, session } = h;
      const d = review.derived;
      /** What the canvas, the panel and the list read after a decision. */
      const read = () =>
        void [
          d.preview.value,
          d.proposedBase.value,
          d.proposedProject.value,
          d.fullPreview.value,
          d.replacements.value,
          d.validation.value,
          d.counts.value,
        ];
      const time = async (run: () => unknown): Promise<number> => {
        const start = performance.now();
        await run();
        read();
        return performance.now() - start;
      };

      const open = await time(() => review.open('P1'));
      expect(d.counts.value.total).toBe(proposal.changes.length);
      const preview = d.preview.value;
      expect(preview?.project.markings).toHaveLength(base.markings.length + 1000);
      // Nothing rejected: the full preview is the preview's own result.
      expect(d.fullPreview.value).toBe(preview?.project);

      const accepts: number[] = [];
      for (let b = 0; b < 5; b++) {
        accepts.push(
          await time(() => review.decide({ level: 'item', id: `NB0_${b}` }, 'accepted')),
        );
        expect(d.counts.value.accepted).toBeGreaterThan(0);
        expect(d.preview.value).toBe(preview);
      }

      const acceptAll = await time(() =>
        review.decide({ level: 'proposal', id: null }, 'accepted'),
      );
      expect(d.counts.value.accepted).toBe(proposal.changes.length);
      expect(d.preview.value).toBe(preview);
      expect(d.canApply.value).toBe(true);

      // A label (a leaf: no tree hangs from it) is rejected: the previewed project changes and is laid out again.
      const reject = await time(() =>
        review.decide({ level: 'item', id: 'NB0_0_L0' }, 'rejected'),
      );
      expect(d.counts.value.rejected).toBeGreaterThan(0);
      expect(d.preview.value).not.toBe(preview);
      expect(d.canApply.value).toBe(true);
      const rejectedPreview = d.preview.value;
      expect(d.fullPreview.value).toBe(preview?.project);

      const hold = holdWrite(h);
      const start = performance.now();
      const applying = review.apply();
      await hold.reached;
      read();
      const applyClick = performance.now() - start;
      expect(d.applying.value).toBe(true);
      // The project already has the accepted changes and the proposal does not give them as applied yet.
      expect(d.preview.value).toBe(rejectedPreview);
      hold.release();
      expect(await applying).toMatchObject({ ok: true });
      await session.proposals.settled();
      read();
      const apply = performance.now() - start;
      expect(d.applying.value).toBe(false);
      // Nothing is left to preview (the rejected one stays out): the preview is the committed project.
      expect(d.preview.value?.project).toBe(session.store.committed.value);

      const acceptMedian = [...accepts].sort((a, b) => a - b)[2] as number;
      console.info(
        `[perf] review with components (${proposal.changes.length} changes): open ${open.toFixed(0)} ms; ` +
          `accept ${acceptMedian.toFixed(0)} ms (median of 5); accept all ${acceptAll.toFixed(0)} ms; ` +
          `reject ${reject.toFixed(0)} ms; apply ${apply.toFixed(0)} ms (until the write is held ${applyClick.toFixed(0)} ms)`,
      );
      expect(open).toBeLessThan(CAPS.open);
      expect(acceptMedian).toBeLessThan(CAPS.accept);
      expect(acceptAll).toBeLessThan(CAPS.acceptAll);
      expect(reject).toBeLessThan(CAPS.reject);
      expect(apply).toBeLessThan(CAPS.apply);
    },
  );
});

// On-demand design audits (stage #3637, phase A3, decision 20): the review's Design group over the file's large proposal
// and a container's section over a large container. Budgets: about twice the measure (see the logged lines).
describe('on-demand design audits', () => {
  budgetIt(
    "the review's Design group of 2000 changes is built once, then read from the memo",
    BUDGET_OPTIONS,
    async () => {
      const { base, proposal } = bigScenario(1000);
      const { review, session } = await openHarness({
        project: base,
        proposals: [proposal],
      });
      review.open('P1');
      const derived = createEditorDerived(
        session.store,
        createEditorUi(),
        review.derived.shownProject,
        review.components,
      );
      const design = createDesignAudit({
        committed: session.store.committed,
        proposalId: review.proposalId,
        preview: review.derived.preview,
        shown: review.derived.shownProject,
        catalog: review.components.catalog,
        drawingsOf: derived.drawingsOf,
      });
      let start = performance.now();
      const first = design.proposalDesign();
      const build = performance.now() - start;
      start = performance.now();
      for (let i = 0; i < 100; i++) expect(design.proposalDesign()).toBe(first);
      const memo = performance.now() - start;
      console.info(
        `[perf] design group (2000 changes): build ${build.toFixed(0)} ms; 100 memo reads ${memo.toFixed(1)} ms`,
      );
      expect(build).toBeLessThan(2000);
      expect(memo).toBeLessThan(50);
    },
  );

  budgetIt(
    "a container's Design section on a large container is audited once per project version",
    BUDGET_OPTIONS,
    () => {
      const project = buildLargeProject({ images: 1, markingsPerImage: 2000 });
      const store = createProjectStore();
      store.load(project);
      const derived = createEditorDerived(store, createEditorUi(), store.committed);
      const design = createDesignAudit({
        committed: store.committed,
        proposalId: signal<string | null>(null),
        preview: signal(null),
        shown: store.committed,
        catalog: signal(new Map()),
        drawingsOf: derived.drawingsOf,
      });
      const id = project.containers[0]!.id;
      let start = performance.now();
      const first = design.containerDesign(id);
      const build = performance.now() - start;
      start = performance.now();
      for (let i = 0; i < 100; i++) expect(design.containerDesign(id)).toBe(first);
      const memo = performance.now() - start;
      console.info(
        `[perf] container design (2000 markings): build ${build.toFixed(0)} ms; 100 memo reads ${memo.toFixed(1)} ms`,
      );
      expect(build).toBeLessThan(1000);
      expect(memo).toBeLessThan(50);
    },
  );
});
