import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBatch } from '../../mcp/batch';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
import { NOW } from '../model/fixtures';
import { collectGarbage } from '../support/perfReport';

// Retention of a batch of creations inside slots (stage #4157, CM1, decision 3). `createMarkingOp` used to keep the
// arrow `slotLine` in `SlotChildStep.line`; V8 shares one context among the closures of a function, so that arrow
// kept the project version `p` captured by the sibling arrow of `this.rules(...)` alive: one project version per slot
// child until `settleSlotChildren`. The probe reads `signal.aborted` at every operation (`checkpoint`), forces a
// collection every `EVERY` reads and samples the heap. The growth between the sample at N/4 and the last one must not
// depend on N.
//
// Measured here (N = 600 creations, a project of 400 images):
// - the epic's base (`line` closure): +101.7 MB between the sample at N/4 and the last one;
// - with `label`/`tail` data: +2.3 MB;
// the bound (25 MB) is a quarter of the base's growth.
const MATERIALIZED_LIBRARY = resolve('tests/fixtures/materialized-size');
const COUNT = 600;
const EVERY = 50;
const BOXES = 20;
/** A quarter of the growth measured on the epic's base (see the comment above); it does not depend on N. */
const BOUND_MB = 25;

const IO = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'mapping-batch-memory-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function loadLibraryProject(): Promise<LoadedProject> {
  const parsed = parseSpecText(
    readFileSync(join(MATERIALIZED_LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project = applySpecialization(buildLargeProject({ images: 400 }), parsed.spec, {
    packageSpecName: 'materialized-size.spec.json',
  });
  const dir = join(root, 'big');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(MATERIALIZED_LIBRARY, join(dir, 'specs', 'materialized-size'), {
    recursive: true,
  });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([root]);
  return loadProject(roots, await findProject(roots, 'big'));
}

describe('batch memory', () => {
  it('creations inside slots keep no project version alive between operations', async () => {
    const loaded = await loadLibraryProject();
    const built = await runBatch(
      loaded,
      Array.from({ length: BOXES }, (_, i) => ({
        op: 'create_marking',
        as: `$box${i}`,
        container: `mapping://big/i/i${i % 10}`,
        annotation: { type: 'materialized-size/box' },
        rect: { x: 5, y: 2750 + Math.floor(i / 10) * 70, width: 120, height: 60 },
      })) as never,
      IO as never,
    );
    expect(built.errors).toEqual([]);
    const boxes = Array.from(
      { length: BOXES },
      (_, i) => (built.aliases.get(`$box${i}`) as { id: string }).id,
    );
    const base = { ...loaded, project: built.project };

    const samples: number[] = [];
    let reads = 0;
    const signal = {
      get aborted() {
        reads++;
        if (reads % EVERY === 0) {
          collectGarbage();
          samples.push(process.memoryUsage().heapUsed);
        }
        return false;
      },
    } as unknown as AbortSignal;

    const result = await runBatch(
      base,
      Array.from({ length: COUNT }, (_, i) => ({
        op: 'create_marking',
        inside: boxes[i % boxes.length]!,
        annotation: { type: 'materialized-size/label', values: { text: 'Ok' } },
      })) as never,
      { ...IO, signal } as never,
    );
    expect(result.errors).toEqual([]);
    expect(samples.length).toBeGreaterThan(4);
    const from = samples[Math.floor(samples.length / 4)]!;
    const growthMb = (samples[samples.length - 1]! - from) / 1024 / 1024;
    expect(growthMb).toBeLessThan(BOUND_MB);
  }, 120_000);
});
