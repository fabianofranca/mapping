import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addContainer,
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
  setTableCell,
  type Project,
} from '../../src/model';
import { runBatch } from '../../mcp/batch';
import { readSpecInput } from '../../mcp/library';
import type { Operation } from '../../mcp/operations';
import { Roots } from '../../mcp/paths';
import { findProject, loadProject, type LoadedProject } from '../../mcp/projects';
import { NOW } from '../model/fixtures';
import { projectWithLayer } from '../support/projectWithLayer';
import {
  CHILD_SPEC_ID,
  CHILD_SPEC_NAME,
  childMarkingsSpec,
  writeChildMarkingsLibrary,
} from '../support/childMarkingsLibrary';

// A batch `update_specialization` with `rows-to-children` (delivery #5493, A1): the new child markings come out laid
// out, inside their parent, in the slot.

let base: string;
let loaded: LoadedProject;
const roots = () => new Roots([base]);

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'mapping-children-'));
  const folder = join(base, 'kids');
  mkdirSync(join(folder, 'specs', CHILD_SPEC_ID), { recursive: true });
  writeChildMarkingsLibrary(join(folder, 'specs', CHILD_SPEC_ID), 1);
  const spec = parseSpecText(JSON.stringify(childMarkingsSpec(1)));
  if (!spec.ok) throw new Error('invalid library');
  let p: Project = projectWithLayer({
    name: 'Kids',
    now: NOW,
    firstLayer: {
      id: 'cccccccc-0000-4000-8000-000000000001',
      name: 'L',
      color: '#D32F2F',
    },
  });
  p = applySpecialization(p, spec.spec, { packageSpecName: CHILD_SPEC_NAME });
  p = addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 800,
    height: 600,
  });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 0, y: 0, width: 400, height: 100 },
  });
  const layer = p.layers.find((l) => l.spec?.specId === CHILD_SPEC_ID);
  p = addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: layer?.id ?? '',
    type: { specId: CHILD_SPEC_ID, typeId: 'row' },
  });
  for (const [rowId, text] of [
    ['r1', 'One'],
    ['r2', 'Two'],
  ] as const) {
    p = addTableRow(p, 'A1', 'items', rowId);
    p = setTableCell(p, 'A1', 'items', rowId, 'text', text);
  }
  writeFileSync(join(folder, 'mapping.json'), serialize(p));
  loaded = await loadProject(roots(), await findProject(roots(), 'kids'));
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('update_specialization in a batch creates and lays out the children', () => {
  it('two rows become two laid-out children in the slot', async () => {
    const v2 = join(base, 'v2', CHILD_SPEC_ID);
    writeChildMarkingsLibrary(v2, 2);
    const result = await runBatch(
      loaded,
      [{ op: 'update_specialization', file: v2 } as Operation],
      {
        readSource: () => Promise.reject(new Error('no files')),
        readSpecInput: (path) => readSpecInput(roots(), path),
        takenImageFiles: new Set<string>(),
        now: () => new Date(NOW),
      },
    );
    expect(result.errors).toEqual([]);
    const made = result.project.markings.filter((m) => m.parentId === 'M1');
    expect(made).toHaveLength(2);
    expect(made.every((m) => m.slot === 'content')).toBe(true);
    for (const m of made) expect(m.rect.width).toBeGreaterThan(1);
  });
});
