import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  cpSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import * as materializedLayout from '../../src/model/materializedLayout';
import { runBatch } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Stage #3596 (decision 1): a `create_marking` with `inside` a component's slot is blind, so a batch of them does not lay
// out the target's tree once per creation (the model's `laidOutRect` is the call that did, for the step line's x/y).

vi.mock('../../src/model/materializedLayout', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/model/materializedLayout')>();
  return { ...actual, layoutTrees: vi.fn(actual.layoutTrees) };
});

const FIXTURE = resolve('tests/fixtures/materialized-size');
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-blind-'));
  const dir = join(base, 'blind');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(FIXTURE, join(dir, 'specs', 'materialized-size'), { recursive: true });
  const parsed = parseSpecText(
    readFileSync(join(FIXTURE, 'materialized-size.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid materialized-size');
  const project = applySpecialization(
    projectWithLayer({
      name: 'Blind',
      now: NOW,
      firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
    }),
    parsed.spec,
    { packageSpecName: 'materialized-size.spec.json' },
  );
  writeFileSync(join(dir, 'mapping.json'), serialize(project));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'blind'));
});

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

const io = {
  readSource: () => Promise.reject(new Error('no files')),
  readSpecInput: () => Promise.reject(new Error('no files')),
  takenImageFiles: new Set<string>(),
  now: () => new Date(NOW),
};

const op = (value: Record<string, unknown>): Operation => value as unknown as Operation;

/** A screen, a Box and `children` labels created inside it. */
function inOneBox(children: number): Operation[] {
  return [
    op({
      op: 'add_container',
      as: '$screen',
      name: 'Screen',
      width: 1000,
      height: 300,
      background: '#FFFFFF',
    }),
    op({
      op: 'create_marking',
      as: '$box',
      container: '$screen',
      annotation: { type: 'materialized-size/box' },
      rect: { x: 20, y: 20, width: 20, height: 20 },
    }),
    ...Array.from({ length: children }, (_, i) =>
      op({
        op: 'create_marking',
        inside: '$box',
        annotation: { type: 'materialized-size/label', values: { text: `Label ${i}` } },
      }),
    ),
  ];
}

describe('a creation inside a component slot is blind (stage #3596)', () => {
  it('lays out the target tree no more often for 40 children than for 4', async () => {
    const layoutTrees = vi.mocked(materializedLayout.layoutTrees);
    layoutTrees.mockClear();
    const few = await runBatch(loaded, inOneBox(4), io);
    expect(few.errors).toEqual([]);
    const callsForFew = layoutTrees.mock.calls.length;
    layoutTrees.mockClear();
    const many = await runBatch(loaded, inOneBox(40), io);
    expect(many.errors).toEqual([]);
    // Only the Box creation (a `rect` in a container) reads a laid-out rectangle: the children read none.
    expect(layoutTrees.mock.calls.length).toBe(callsForFew);
    expect(callsForFew).toBeLessThanOrEqual(2);
  });

  it('writes a child line with its final size and no position', async () => {
    const result = await runBatch(loaded, inOneBox(3), io);
    expect(result.errors).toEqual([]);
    const lines = result.steps.slice(2).map((s) => s.description);
    for (const line of lines) {
      expect(line).toMatch(
        /^Create the marking ".*" \(\d+×\d+, placed by the slot's layout, initial size of the component\) with the annotation materialized-size\/label$/,
      );
    }
    // The size in the line is the one the marking has in the final project.
    const created = result.created.filter((c) => c.kind === 'm' && c.index >= 2);
    for (const [i, item] of created.entries()) {
      const rect = result.project.markings.find((m) => m.id === item.id)!.rect;
      expect(lines[i]).toContain(`(${rect.width}×${rect.height},`);
    }
  });
});
