import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

// The `structure` fixture library (`panel`: two slots, `strip`: one clipped slot, `tile`) loaded as a catalog, with
// a project that has the applied specialization and the container `I1` (1000 × 800 at the origin). Shared by the
// MS4 tests of the store, the canvas and the Palette (stage #3087).

const DIR = 'tests/fixtures/structure';
const SPEC_ID = 'structure';
const IDS = ['panel', 'strip', 'tile'] as const;
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function load(): { catalog: ComponentCatalog; project: Project } {
  const parsed = parseSpec(JSON.parse(read('structure.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    IDS.map((id) => [
      `specs/${SPEC_ID}/components/${id}.json`,
      read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${SPEC_ID}/structure.spec.json`,
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'structure.spec.json',
  });
  const project = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
  return { catalog: new Map([[SPEC_ID, loaded]]), project };
}

const loaded = load();

export { SPEC_ID };
export const structureCatalog: ComponentCatalog = loaded.catalog;
export const structureBase: Project = loaded.project;

/** A component marking of the library (`panel`, `strip` or `tile`) in the container `I1`. */
export function addStructured(
  p: Project,
  id: string,
  typeId: 'panel' | 'strip' | 'tile',
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    structureCatalog,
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

/** A bare (observation) marking in the container `I1`. */
export function addObservation(p: Project, id: string, rect: Rect): Project {
  return createMarking(p, { id, containerId: 'I1', rect });
}

export const rectOf = (p: Project, id: string): Rect => {
  const marking = p.markings.find((m) => m.id === id);
  if (!marking) throw new Error(`marking ${id} not found`);
  return marking.rect;
};
