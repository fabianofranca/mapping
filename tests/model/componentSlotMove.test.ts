// A child moved to another slot of the same parent (`setMarkingParent` with `slot`, rect unchanged) is drawn
// in the stored slot and raises no false overflow (CL1, F1 of the tester round on #3143).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  loadSpecComponents,
  parseSpec,
  setMarkingParent,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

const DIR = 'tests/fixtures/slots';
const SPEC_FILE = 'specs/slots/slots.spec.json';
const SPEC_ID = 'slots';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function catalogOf(overrides: Record<string, string> = {}): ComponentCatalog {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    ['bar', 'pin', 'rounded-bar'].map((id) => [
      `specs/slots/components/${id}.json`,
      overrides[id] ?? read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function baseProject(): Project {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let n = 0;
  const p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'slots.spec.json',
  });
  return addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
}

function add(
  p: Project,
  cat: ComponentCatalog,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    cat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId,
      ...extra,
    },
    approximateMeasurer,
  );
}

const draw = (p: Project, cat: ComponentCatalog = catalog) =>
  createDrawingCache()(p, cat, approximateMeasurer, 0);

/** Bar `B` with pin `PA` in `navigationIcon` and `PB` in `actions`, as R28.8 leaves them. */
function barWithPins(): Project {
  let p = add(baseProject(), catalog, 'B', 'bar', {
    rect: { x: 100, y: 100, width: 360, height: 56 },
  });
  p = add(p, catalog, 'PA', 'pin', { parentId: 'B', slot: 'navigationIcon' });
  p = add(p, catalog, 'PB', 'pin', { parentId: 'B', slot: 'actions' });
  return p;
}

describe('a child moved to another slot of the same parent (F1)', () => {
  it('stays in the stored slot, wherever its rectangle is, and the bar reports no overflow', () => {
    const p = barWithPins();
    const before = draw(p).get('B')!;
    expect(before.overflow).toBe(false);
    const moved = setMarkingParent(p, catalog, approximateMeasurer, 'PA', {
      parentId: 'B',
      slot: 'actions',
    });
    const bar = draw(moved).get('B')!;
    expect(bar.slotOf.get('PA')).toBe('actions');
    expect(bar.shortfalls).toEqual({});
    expect(bar.overflow).toBe(false);
  });
});
