import { getHeapStatistics } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { removeMarking, renameMarking, serialize, type Project } from '../../src/model';
import { collectGarbage, expectBelow } from '../support/perfReport';
import { scenarioProject } from './scenarioProject';

/** The same project with every item a new object: nothing of it is in the per-item cache. */
function coldCopy(p: Project): Project {
  return {
    ...p,
    containers: p.containers.map((c) => ({ ...c })),
    markings: p.markings.map((m) => ({ ...m })),
    arrows: p.arrows.map((a) => ({ ...a })),
    annotations: p.annotations.map((a) => ({ ...a })),
  };
}

// Budget (stage #4083, LP1): after a small edit the save writes only the text of what changed. A time
// measurement on a shared runner, so a retry separates noise from regression (as `performance.test.ts`).
const budgetIt = it.skipIf(process.env.PERF_BUDGETS === 'off');

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function timeOf(run: () => void): number {
  collectGarbage();
  const start = performance.now();
  run();
  return performance.now() - start;
}

describe('re-serialization of a large project', () => {
  budgetIt(
    'after renaming one marking costs under 25% of a cold serialization',
    { retry: 1, timeout: 120_000 },
    () => {
      const base = scenarioProject({ size: 10000, backgrounds: true });
      const ids = base.markings.map((m) => m.id);
      // Warm-up: the cache holds every item of `base`, and the JIT has seen both paths.
      serialize(base);
      for (let i = 0; i < 5; i++) serialize(renameMarking(base, ids[i] ?? '', `w${i}`));
      for (let i = 0; i < 2; i++) serialize(coldCopy(base));

      const cold = Array.from({ length: 7 }, () => {
        const fresh = coldCopy(base);
        return timeOf(() => serialize(fresh));
      });
      // Each run edits another marking: the edited one is the only item not in the cache.
      const warm = Array.from({ length: 15 }, (_, i) => {
        const edited = renameMarking(base, ids[100 + i * 7] ?? '', `renamed ${i}`);
        return timeOf(() => serialize(edited));
      });
      expectBelow(
        median(warm),
        median(cold) * 0.25,
        'warm re-serialization vs 25% of cold',
      );
    },
  );
});

describe('memory of the re-serialization cache', () => {
  budgetIt(
    'the versions an undo history holds do not each keep a copy of the array text',
    { timeout: 120_000 },
    () => {
      let version = scenarioProject({ size: 10000, backgrounds: true });
      serialize(version);
      collectGarbage();
      const before = getHeapStatistics().used_heap_size;
      // Removing the first marking shifts every later item: every block of the array is joined again.
      const history: Project[] = [version];
      for (let i = 0; i < 30; i++) {
        version = removeMarking(version, version.markings[0]?.id ?? '');
        serialize(version);
        history.push(version);
      }
      collectGarbage();
      const grown = getHeapStatistics().used_heap_size - before;
      expect(history).toHaveLength(31);
      // The thirty versions of the model alone hold about 45 MB; with a copy of the array text kept per version the
      // growth was about 440 MB.
      expect(grown).toBeLessThan(150 * 1024 * 1024);
    },
  );
});
