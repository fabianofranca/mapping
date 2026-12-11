import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/model/catalog';
import { searchCatalog } from '../../src/model/catalogSearch';
import { libraryProofSteps, validateLibrary } from '../../src/model/library';
import { largeLibrary } from '../support/largeLibrary';
import { expectBelow, measureBudget } from '../support/perfReport';

// Budgets of the Catalog build on a large library (stage #4339, CK1). The structural build (levels 1
// and 2, the layers, the entries) is what the list and the page wait for; the drawing proofs run
// after it in short slices. A time measurement on a shared runner, so a retry separates noise from
// regression (as `performance.test.ts`); the fixture checks always run.
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');

const files = largeLibrary();

describe('the large library (the fixture of the Catalog budgets)', () => {
  it('has 80 types, 320 examples, 6 drawing modes and 20 nested components, and no issue', () => {
    const report = validateLibrary({ files });
    expect(report.issues).toEqual([]);
    expect(report.summary).toMatchObject({ types: 80, components: 80, examples: 320 });
    const axes = report.spec?.tokens?.axes ?? {};
    const modes = Object.values(axes).reduce((sum, entries) => sum + entries.length, 0);
    expect(modes).toBe(6);
    const nested = files.filter(
      (f) =>
        f.path.startsWith('components/') &&
        /"type":"component"/.test((f.text ?? '').replace(/\s+/g, '')),
    );
    expect(nested).toHaveLength(20);
  });
});

describe('the structural build and the proof steps of the large library', () => {
  // Measured here (80 types, 320 examples, 6 modes, 20 nested; the median of warmed runs in the cloud
  // container): the full build 166 ms, the structural build 23 ms, that is 13.8% of it
  // (8% cold). Twice that share rounded up to the next 5% is 30%, above the 25% cap: the cap applies.
  budgetIt(
    'the structural build costs under 25% of the full build',
    { retry: 1, timeout: 120_000 },
    () => {
      const options = { warmup: 3, samples: 5, rounds: 3 };
      const full = measureBudget(() => buildCatalog(files), options);
      const structural = measureBudget(
        () => buildCatalog(files, { proofs: false }),
        options,
      );
      expectBelow(
        structural.median,
        full.median * 0.25,
        'structural build vs 25% of the full build',
      );
    },
  );

  // Measured here: the longest of the 481 proof steps takes 0.9 to 1.1 ms of the 117 ms of the proofs
  // (about 1%); twice that share rounded up to the next 5% is 5%, the cap. The first step (levels 1 and
  // 2, 10 ms) is the structural build: the budget above bounds it, and it is not a proof step.
  budgetIt(
    'the longest proof step is under 5% of the whole proofs',
    { retry: 1, timeout: 120_000 },
    () => {
      // Each step's median over a few runs, so one collection inside a step does not decide.
      const runs = 5;
      const perStep: number[][] = [];
      let expectedSteps = 0;
      for (let run = 0; run < runs; run++) {
        const steps = libraryProofSteps({ files });
        steps.next(); // levels 1 and 2: the structural build
        expectedSteps = steps.total - 1; // exact once the first step ran; the proof steps after it
        for (let index = 0; ; index++) {
          const start = performance.now();
          const more = steps.next();
          const elapsed = performance.now() - start;
          if (!more) break;
          (perStep[index] ??= []).push(elapsed);
        }
      }
      const medians = perStep.map((times) => {
        const sorted = [...times].sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)] ?? 0;
      });
      expect(medians.length).toBe(expectedSteps);
      expect(expectedSteps).toBeGreaterThan(0);
      const whole = medians.reduce((sum, ms) => sum + ms, 0);
      expectBelow(
        Math.max(...medians),
        whole * 0.05,
        'longest proof step vs 5% of the proofs',
      );
    },
  );
});

// The search of the Catalog (stage #3658, B2, decision 27): answering a three-word question over the
// large library, with the search entries already built (the first call builds them, the warmup), stays
// within one frame of 16 ms (the median of warmed runs).
describe('the search of the large library', () => {
  const catalog = buildCatalog(files, { proofs: false });

  it('ranks a three-word question on the 80 types', () => {
    const answer = searchCatalog(catalog, 'page indicator label');
    expect(answer.mode).toBe('ranked');
  });

  budgetIt(
    'answers a three-word question within one frame (16 ms)',
    { retry: 1, timeout: 120_000 },
    () => {
      const options = { warmup: 5, samples: 21, rounds: 3 };
      const measure = measureBudget(
        () => searchCatalog(catalog, 'carousel page indicator'),
        options,
      );
      expectBelow(measure.median, 16, 'search of a three-word question vs one frame');
    },
  );
});
