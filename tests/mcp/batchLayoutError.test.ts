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
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { runBatch } from '../../mcp/batch';
import { ToolError } from '../../mcp/errors';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { buildLargeProject } from '../model/largeProject';
import { NOW } from '../model/fixtures';

// Attribution of a deferred layout error (stage #4157, CM6, decisions 16 and 17). A flush lays out the trees that
// changed since the last one, so the error names the first operation since the last flush that changed the project
// (`index`) and, when the flush ran on a later operation, that one (`flushedAt`).

const layout = { fail: false };

vi.mock('../../src/model', async (importOriginal) => {
  const model = await importOriginal<typeof import('../../src/model')>();
  return {
    ...model,
    layoutAfterOperationSteps: (
      ...args: Parameters<typeof model.layoutAfterOperationSteps>
    ) => {
      if (layout.fail) throw new ToolError('duplicate-alias', 'layout boom');
      return model.layoutAfterOperationSteps(...args);
    },
  };
});

const LIBRARY = resolve('tests/fixtures/materialized-size');
const IO = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

let root = '';
let loaded: LoadedProject;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-batch-layout-error-'));
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project = applySpecialization(buildLargeProject({ images: 4 }), parsed.spec, {
    packageSpecName: 'materialized-size.spec.json',
  });
  const dir = join(root, 'small');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'materialized-size'), { recursive: true });
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([root]);
  loaded = await loadProject(roots, await findProject(roots, 'small'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const box = (x: number) => ({
  op: 'create_marking',
  container: 'mapping://small/i/i0',
  annotation: { type: 'materialized-size/box' },
  rect: { x, y: 2750, width: 120, height: 60 },
});

describe('batch layout error attribution', () => {
  it('names the first operation that left the trees pending and the one that flushed', async () => {
    layout.fail = true;
    try {
      const result = await runBatch(
        loaded,
        [
          { op: 'delete_marking', marking: 'mapping://small/m/nope' }, // 0: fails, changes nothing
          box(5), // 1: dirties a tree
          { op: 'create_layer', name: 'Extra' }, // 2: blind, the tree stays pending
          box(200), // 3: reads geometry: flushes first
        ] as never,
        IO as never,
      );
      const layoutErrors = result.errors.filter((e) => e.op === 'layout');
      // The flush before operation 3, then the final flush (operation 3 pending and flushed by itself).
      expect(layoutErrors).toHaveLength(2);
      expect(layoutErrors[1]).toMatchObject({ index: 3 });
      expect(layoutErrors[1]).not.toHaveProperty('flushedAt');
      expect(layoutErrors[0]).toMatchObject({ index: 1, op: 'layout', flushedAt: 3 });
    } finally {
      layout.fail = false;
    }
  });

  it('carries no flushedAt when the first pending operation is the one that flushes', async () => {
    layout.fail = true;
    try {
      const result = await runBatch(loaded, [box(5)] as never, IO as never);
      const layoutErrors = result.errors.filter((e) => e.op === 'layout');
      expect(layoutErrors).toHaveLength(1);
      expect(layoutErrors[0]).toMatchObject({ index: 0, op: 'layout' });
      expect(layoutErrors[0]).not.toHaveProperty('flushedAt');
    } finally {
      layout.fail = false;
    }
  });
});
