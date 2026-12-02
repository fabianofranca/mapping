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
import {
  addContainer,
  applySpecialization,
  parseSpecText,
  serialize,
} from '../../src/model';
import { runBatch, type BatchResult } from '../../mcp/batch';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';

// Decision 24: a marking with an annotation of a type WITH a component has a minimum of 1 px (the component
// `minSize`, if any, still rules); the plain marking keeps 8 px.

const LIBRARY = resolve('tests/fixtures/material3');
const PHOTO = 'bbbbbbbb-0000-4000-8000-000000000001';
const LAYER = 'cccccccc-0000-4000-8000-000000000001';

let base: string;
let loaded: LoadedProject;

beforeAll(async () => {
  const parsed = parseSpecText(
    readFileSync(join(LIBRARY, 'material3.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error('invalid material3');
  let p = projectWithLayer({
    name: 'Screens',
    now: NOW,
    firstLayer: { id: LAYER, name: 'Layer 1', color: '#D32F2F' },
  });
  p = addContainer(p, { id: PHOTO, file: 'images/foto.png', width: 200, height: 100 });
  p = applySpecialization(p, parsed.spec, { packageSpecName: 'material3.spec.json' });
  base = mkdtempSync(join(tmpdir(), 'mapping-min-one-'));
  const dir = join(base, 'telas');
  mkdirSync(join(dir, 'specs'), { recursive: true });
  cpSync(LIBRARY, join(dir, 'specs', 'material3'), { recursive: true });
  // The `m3-box` without `minSize`: its minimum becomes that of any component (1×1).
  const boxPath = join(dir, 'specs', 'material3', 'components', 'm3-box.json');
  const box = JSON.parse(readFileSync(boxPath, 'utf8')) as Record<string, unknown>;
  delete box.minSize;
  writeFileSync(boxPath, JSON.stringify(box, null, 2));
  writeFileSync(join(dir, 'mapping.json'), serialize(p));
  const roots = new Roots([base]);
  loaded = await loadProject(roots, await findProject(roots, 'telas'));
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

const run = (operations: Operation[]): Promise<BatchResult> =>
  runBatch(loaded, operations, io);

const SMALL = { x: 10, y: 10, width: 3, height: 3 };
const BOX: Operation = {
  op: 'create_marking',
  as: '$box',
  container: PHOTO,
  rect: SMALL,
  annotation: { type: 'material3/m3-box' },
};

describe('minimum of 1 px with a component', () => {
  it('create_marking 3×3 with a component without minSize is accepted', async () => {
    const result = await run([BOX]);
    expect(result.errors).toEqual([]);
    const marking = result.project.markings.find((m) => m.containerId === PHOTO);
    // Accepted (no `rect-too-small`); the layout then materializes the box: it fills the width from x = 10
    // to the container edge (200) and hugs its empty slot, down to the 1 px floor of a component with no `minSize`.
    expect(marking?.rect).toEqual({ x: 10, y: 10, width: 190, height: 1 });
  });

  it('update_marking 3×3 on a marking with a component without minSize is accepted', async () => {
    const result = await run([
      { ...BOX, rect: { x: 0, y: 0, width: 50, height: 50 } },
      { op: 'update_marking', marking: '$box', rect: SMALL },
    ]);
    expect(result.errors).toEqual([]);
    // The 3×3 passes the minimum check; the box then lays out as in the creation test above (fill × hug, floor 1).
    expect(result.project.markings.find((m) => m.containerId === PHOTO)?.rect).toEqual({
      x: 10,
      y: 10,
      width: 190,
      height: 1,
    });
  });

  it('without a component 3×3 stays refused, with minimum 8×8', async () => {
    const result = await run([{ op: 'create_marking', container: PHOTO, rect: SMALL }]);
    expect(result.errors[0]).toMatchObject({
      code: 'rect-too-small',
      detail: 'received 3×3 px; minimum 8×8 px',
    });
  });

  it('the component minSize (48×40) is the floor of its materialized size, not an error on rect', async () => {
    const result = await run([
      {
        op: 'create_marking',
        container: PHOTO,
        rect: SMALL,
        annotation: { type: 'material3/m3-button' },
      },
    ]);
    // `rect` gives only the position (#3136, decision 23): the 3×3 is ignored, so there is no `rect-too-small`.
    expect(result.errors).toEqual([]);
    const rect = result.project.markings.find((m) => m.containerId === PHOTO)!.rect;
    expect(rect).toMatchObject({ x: 10, y: 10 });
    expect(rect.width).toBeGreaterThanOrEqual(48);
    expect(rect.height).toBeGreaterThanOrEqual(40);
  });
});
