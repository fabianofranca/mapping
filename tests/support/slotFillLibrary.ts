import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  layoutTrees,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

// The `slot-fill` fixture library (stage #3350, SF1) loaded as a catalog, with a project that has the applied
// specialization and the container `I1` (1000 × 800 at the origin, density 1). `slotFillWith` loads it again
// with some component files edited (a root `span`, a `maxWidth`…), for the tests that need a variant of a type.

const DIR = 'tests/fixtures/slot-fill';
export const SPEC_ID = 'slot-fill';
export type FillType =
  | 'list'
  | 'cells'
  | 'stack'
  | 'row'
  | 'panel'
  | 'center'
  | 'bar'
  | 'label'
  | 'dot';
const IDS: readonly FillType[] = [
  'list',
  'cells',
  'stack',
  'row',
  'panel',
  'center',
  'bar',
  'label',
  'dot',
];
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

type Json = Record<string, unknown>;
export type ComponentEdit = (component: Json) => Json;

export interface FillLibrary {
  readonly catalog: ComponentCatalog;
  readonly base: Project;
}

/** The library with `edits[typeId]` applied to that type's component file before loading. */
export function slotFillWith(
  edits: Partial<Record<FillType, ComponentEdit>> = {},
): FillLibrary {
  const parsed = parseSpec(JSON.parse(read('slot-fill.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    IDS.map((id) => {
      const component = JSON.parse(read(`components/${id}.json`)) as Json;
      const edit = edits[id];
      return [
        `specs/${SPEC_ID}/components/${id}.json`,
        JSON.stringify(edit === undefined ? component : edit(component)),
      ];
    }),
  );
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${SPEC_ID}/${SPEC_ID}.spec.json`,
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `SF${++n}`,
    packageSpecName: `${SPEC_ID}.spec.json`,
  });
  const base = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
  return { catalog: new Map([[SPEC_ID, loaded]]), base };
}

const standard = slotFillWith();
export const fillCatalog: ComponentCatalog = standard.catalog;
export const fillBase: Project = standard.base;
export const std: FillLibrary = standard;

/** A marking of the library at `rect` (a wrong rectangle is the point: the layout puts it right). */
export function addFill(
  lib: FillLibrary,
  p: Project,
  id: string,
  typeId: FillType,
  rect: Rect,
  extra: Partial<NewComponentArgs> = {},
): Project {
  return addComponentMarking(
    p,
    lib.catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId,
      rect,
      ...extra,
    },
    approximateMeasurer,
  );
}

export const rectOf = (p: Project, id: string): Rect => {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`marking ${id} not found`);
  return m.rect;
};

export const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

export const layout = (lib: FillLibrary, p: Project): Project =>
  layoutTrees(p, lib.catalog, approximateMeasurer).project;
