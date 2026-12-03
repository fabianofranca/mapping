// The paste of a one-space copy (stage #3249 CP1, decisions 6, 7 and 11). Fixture: the `slots` library
// (`bar` with the slots `navigationIcon` and `actions`, `rounded-bar` with a single slot `content`, `pin` with
// none) on a 1000 × 800 container `I1`: a `pin` in the `actions` slot of a `bar` plays the item of a list.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  loadSpecComponents,
  parseSpec,
  setMarkingParent,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { copySnapshot } from '../../src/model/copySnapshot';
import { pasteItems } from '../../src/model/pasteItems';
import { emptyProject } from './fixtures';

const DIR = 'tests/fixtures/slots';
const SPEC_FILE = 'specs/slots/slots.spec.json';
const SPEC_ID = 'slots';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function specOf() {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function catalogOf(): ComponentCatalog {
  const texts = new Map(
    ['bar', 'pin', 'rounded-bar'].map((id) => [
      `specs/slots/components/${id}.json`,
      read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(specOf(), SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function baseProject(): Project {
  let n = 0;
  const p = applySpecialization(emptyProject(), specOf(), {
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

const rc = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** A component marking; `parentId` and `slot` are the stored ones (or the creation rule's without them). */
function add(
  p: Project,
  id: string,
  typeId: string,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    catalog,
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

const get = (p: Project, id: string) => {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`no marking ${id}`);
  return m;
};

const set = (
  p: Project,
  id: string,
  target: Parameters<typeof setMarkingParent>[4],
  options?: Parameters<typeof setMarkingParent>[5],
): Project => setMarkingParent(p, catalog, approximateMeasurer, id, target, options);

const ids = () => {
  let n = 0;
  return { newId: () => `copy${++n}` };
};

/** A bar `B` (360 × 56 at 100,100) holding the pin `P1` in its `actions` slot, a loose pin `P2` and a bare marking `O`. */
function scene(): Project {
  let p = baseProject();
  p = createMarking(p, { id: 'O', containerId: 'I1', rect: rc(40, 300, 500, 300) });
  p = add(p, 'B', 'bar', { rect: rc(100, 100, 360, 56) });
  p = add(p, 'P1', 'pin', { rect: rc(130, 110, 24, 24) });
  p = set(p, 'P1', { parentId: 'B', slot: 'actions' });
  p = add(p, 'P2', 'pin', { rect: rc(700, 700, 24, 24) });
  return p;
}

const copyOf = (p: Project) => p.markings.filter((m) => m.id.startsWith('copy'));

describe('pasteItems: the sibling rule (decision 7)', () => {
  it('a pin pasted beside a pin of a slot takes its parent and slot, right after it in the array', () => {
    const p = scene();
    const snapshot = copySnapshot(p, [{ kind: 'm', id: 'P2' }]);
    const { project } = pasteItems(
      p,
      snapshot,
      { kind: 'marking', markingId: 'P1' },
      ids(),
      new Map(),
      {},
    );
    const [copy] = copyOf(project);
    expect(copy).toMatchObject({ parentId: 'B', slot: 'actions', containerId: 'I1' });
    const order = project.markings.map((m) => m.id);
    expect(order.indexOf(copy?.id as string)).toBe(order.indexOf('P1') + 1);
  });
});

describe('pasteItems: a model refusal is a ModelError', () => {
  it('is a ModelError class (sanity)', () => {
    expect(new ModelError('not-found')).toBeInstanceOf(Error);
  });
});
