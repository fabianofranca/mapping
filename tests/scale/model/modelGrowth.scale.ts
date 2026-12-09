import { describe, expect, it } from 'vitest';
import {
  accessibilityAudit,
  approximateMeasurer,
  buildListing,
  deserialize,
  layerDotsByMarking,
  layoutAfterOperation,
  layoutChanged,
  layoutTrees,
  markingVisibility,
  perspectiveView,
  projectIndex,
  projectIssues,
  serialize,
  setFieldValue,
  validateProject,
  type Project,
} from '../../../src/model';
import { withAccessibility } from '../../model/accessibilityFixtures';
import {
  buildLayoutProject,
  layoutCatalog,
  withEveryTreeText,
} from '../../model/layoutProject';
import { buildScaleProject } from '../../model/scaleProject';
import { GROWTH_OPTIONS, expectLinearGrowth } from '../../support/growth';

// Model cases of the growth test (#881): the same operation with 1,250 and 5,000 markings, ratio < 6×.
// The fixture is settled once; each round measures a new version of the project (`{ ...p }`).
const build = (markings: number): Project => buildScaleProject({ markings });

describe('model growth (n = 1,250, 4n = 5,000 markings)', () => {
  it('validates the invariants', GROWTH_OPTIONS, () => {
    expectLinearGrowth('validateProject', {
      build,
      run: (p) => {
        const issues = validateProject(p);
        if (issues.length > 0) throw new Error('the fixture should be valid');
        return issues;
      },
      // A few ms per round: more rounds so the median does not fluctuate.
      runs: 41,
    });
  });

  it('serializes and reads back without losses', GROWTH_OPTIONS, () => {
    const written = serialize(build(1250));
    const read = deserialize(written);
    expect(read.ok && serialize(read.project)).toBe(written);
    expectLinearGrowth('serialize + deserialize', {
      build,
      run: (p) => deserialize(serialize(p)),
    });
  });

  it(
    'builds the index, the pending items, the indicators and the visibility',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('index + pending items + indicators + visibility', {
        build,
        run: (p) => {
          projectIndex(p);
          projectIssues(p);
          layerDotsByMarking(p, p.layers);
          return markingVisibility(p);
        },
        runs: 41,
      });
    },
  );

  it('builds the list', GROWTH_OPTIONS, () => {
    expectLinearGrowth('buildListing', {
      build,
      run: (p) => {
        const listing = buildListing(p, p.layers, { showEmpty: true });
        if (listing.length === 0) throw new Error('the list must not be empty');
        return listing;
      },
      runs: 41,
    });
  });
});

describe('accessibility growth (n = 2,500, 4n = 10,000 markings)', () => {
  // `accessibilityAudit` takes ~1.1 ms at 1,250 markings and 2.4-2.9 ms at 2,500, so its sample reaches the 2 ms minimum with k = 1 or 2 fresh
  // versions (stage #4724); before that, one preemption of the scheduler on a shared runner weighed the most (8.5-8.9× under saturation,
  // #2296). Its center does not depend on n (4.1-4.6× at 1,250, 2,500 and 5,000), so the case keeps 2,500 and 10,000 (stage #2300), where the
  // ratio is 4.0-5.0× idle. A loaded runner is handled by the reference load measured in the same rounds and the adaptive batches of the helper,
  // not by a larger n or `runs`.
  it(
    'audits accessibility (labels, parts, touch targets, their overlaps and the spacing circles)',
    GROWTH_OPTIONS,
    () => {
      expectLinearGrowth('accessibilityAudit', {
        build: (markings) => {
          const p = withAccessibility(build(markings));
          // The fixture reports the three kinds of finding, the circle of the spacing included (a copy: the memo of `p` stays empty for the rounds).
          const findings = [...accessibilityAudit({ ...p }).values()].flatMap(
            (a) => a.findings,
          );
          const codes = new Set(findings.map((f) => f.code));
          if (!codes.has('touch-target-small') || !codes.has('touch-target-overlap')) {
            throw new Error('the audit must find small touch areas and overlaps');
          }
          if (!findings.some((f) => f.code === 'touch-target-small' && f.spacing)) {
            throw new Error('the audit must find a blocked spacing circle');
          }
          return p;
        },
        n: 2500,
        // The index of the new version is already measured in the index case: here only the audit.
        prepare: projectIndex,
        run: (p) => {
          const audit = accessibilityAudit(p);
          if (audit.size === 0) throw new Error('the audit must find something');
          return audit;
        },
        runs: 41,
      });
    },
  );
});

describe('perspective growth (n = 2,500, 4n = 10,000 markings)', () => {
  // `perspectiveView` is a memory-bound linear pass: it reads the roots by position from the index (stage #2674) instead of hashing each
  // id and reading each annotation, and takes ~0.3 ms at 2,500 markings and ~1.6 ms at 10,000 on an idle CI runner. A sample that short is
  // dominated by the timer and by one preemption, so the helper times k fresh versions per sample (k = clamp(ceil(2 / median), 1, 32), the same
  // at both sizes, stage #4724) and measures a reference load in the same rounds; a case at 6× or more gets up to two more batches. The n stays
  // 2,500 and 10,000 (stage #1968) and `runs` 41: a larger n does not help, because the ratio itself grows with n (4.9× at 1,250, 5.4× at 2,500,
  // 9.0× at 5,000, 7.4× at 10,000). Its center is 4.6-5.3× idle (pairwise third quartile ~5.4-5.7×), the memory effect that `projectIndex` itself
  // shows, not an algorithm (#2674 tracks the ratio that rises with n). The other cases keep 1,250 and 5,000, except `accessibilityAudit`, which has
  // its own describe above at 2,500 and 10,000.
  it.each([0, 1])('builds the perspective %i', GROWTH_OPTIONS, (which) => {
    expectLinearGrowth(`perspectiveView #${which + 1}`, {
      build,
      n: 2500,
      // The index of the new version is already measured in the index case: here only the view.
      prepare: projectIndex,
      run: (p) => {
        const view = perspectiveView(p, p.perspectives[which]!);
        // The view has only the roots of the perspective: half of the markings (root with the group).
        if (view.markings.length === 0)
          throw new Error('the perspective must not be empty');
        return view;
      },
      // Around a millisecond per round: more rounds so the median does not fluctuate.
      runs: 41,
    });
  });
});

describe('container overlap (n = 1,250, 4n = 5,000 containers)', () => {
  // Small containers scattered without overlap, plus one 1,024 times larger placed apart (64 times larger would be about the width of the 5,000-container grid, so the
  // check would stay linear even with the old single grid): a grid with the cell of the largest
  // container would put every small one in one cell and the overlap check would be quadratic (code review of stage #1971).
  const SMALL = 100;
  const template = buildScaleProject().containers[0]!;
  const buildContainers = (n: number): Project => {
    const base = buildScaleProject();
    const cols = Math.ceil(Math.sqrt(n));
    const containers = Array.from({ length: n }, (_, i) => ({
      ...template,
      id: `X${i}`,
      file: `images/x${i}.png`,
      width: SMALL,
      height: SMALL,
      placement: {
        x: (i % cols) * (SMALL * 2),
        y: Math.floor(i / cols) * (SMALL * 2),
        scale: 1,
      },
    }));
    containers.push({
      ...template,
      id: 'XBIG',
      file: 'images/big.png',
      width: SMALL * 1024,
      height: SMALL * 1024,
      placement: { x: -SMALL * 2000, y: 0, scale: 1 },
    });
    return {
      ...base,
      containers,
      markings: [],
      annotations: [],
      arrows: [],
      arrivals: [],
      perspectives: [],
    };
  };

  it('checks that the containers do not overlap', GROWTH_OPTIONS, () => {
    expectLinearGrowth('validateProject (container overlap)', {
      build: buildContainers,
      run: (p) => {
        const issues = validateProject(p);
        if (issues.some((i) => i.code === 'images-overlap'))
          throw new Error('the fixture should have no overlap');
        return issues;
      },
      runs: 41,
    });
  });
});

// Continuous layout (stage #3136, MZ1): trees of a box and four labels (5 markings), already laid out.
describe('materialized layout growth (n = 1,250, 4n = 5,000 markings)', () => {
  const trees = (markings: number): Project =>
    buildLayoutProject(Math.ceil(markings / 5)).project;

  it('lays a value edit out in the one tree it changed', GROWTH_OPTIONS, () => {
    expectLinearGrowth('layoutChanged after a value edit', {
      build: trees,
      run: (p) =>
        layoutChanged(
          p,
          setFieldValue(p, 'A_L0', 'text', 'A somewhat longer label text'),
          layoutCatalog,
          approximateMeasurer,
        ),
      runs: 41,
    });
  });

  // Review speed (stage #3750, RS1): every tree changed. The case above lays out trees that are already laid out:
  // they change nothing and never reach the settle, which is why the per-tree settle (O(trees × project)) went
  // unseen. Here every tree reaches it, from the laid-out project to a version with a text changed in each tree.
  it('lays every changed tree out in one pass', GROWTH_OPTIONS, () => {
    interface Pass {
      readonly base: Project;
      readonly trees: number;
      before: Project;
      after: Project;
    }
    const build = (markings: number): Pass => {
      const trees = Math.ceil(markings / 5);
      const base = buildLayoutProject(trees).project;
      return { base, trees, before: base, after: base };
    };
    expectLinearGrowth('layoutAfterOperation of every changed tree', {
      build,
      // A fresh `before` and its edited `after` each round (the index is memoized per version), outside the timing.
      prepare: (pass) => {
        pass.before = { ...pass.base };
        pass.after = withEveryTreeText(
          pass.before,
          pass.trees,
          'A somewhat longer label text',
        );
      },
      run: (pass) =>
        layoutAfterOperation(pass.before, pass.after, layoutCatalog, approximateMeasurer),
      n: 1250,
      warmup: 2,
      runs: 5,
    });
  });

  it('lays every tree out (n = 250, 4n = 1,000 markings)', GROWTH_OPTIONS, () => {
    expectLinearGrowth('layoutTrees of every tree', {
      build: trees,
      run: (p) => layoutTrees(p, layoutCatalog, approximateMeasurer),
      n: 250,
      warmup: 6,
      runs: 11,
    });
  });
});
