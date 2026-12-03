import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type NewComponentArgs,
  type Project,
  type Rect,
} from '../../src/model';
import type { SpecComponents } from '../../src/model/componentCatalog';
import { emptyProject } from '../model/fixtures';

// The `materialized-size` fixture library (stage #3136, MZ1: `label`, `box`, `bar`, `sized`) loaded as a
// catalog, with a project that has the applied specialization and the container `I1` (1000 × 800 at the
// origin, density 1). `libraryWith` loads it again with some component files edited (a `minSize`, a root
// `maxWidth`, a `sizing`…), for the tests that need a variant of one type.

const DIR = 'tests/fixtures/materialized-size';
export const SPEC_ID = 'materialized-size';
export type SizeType = 'label' | 'box' | 'bar' | 'sized';
const IDS: readonly SizeType[] = ['label', 'box', 'bar', 'sized'];
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

type Json = Record<string, unknown>;
export type ComponentEdit = (component: Json) => Json;

export interface LibraryOptions {
  /** The image of the container `I1` (default 1000 × 800). */
  readonly container?: { readonly width: number; readonly height: number };
  /** The density of `I1` (default none = 1). */
  readonly density?: number;
  /** An edit of the specialization file (a field, a type…). */
  readonly spec?: (spec: Json) => Json;
  /** The library's `version` (default 1): written to the specialization and given to the catalog. */
  readonly version?: number;
}

export interface SizeLibrary {
  readonly catalog: ComponentCatalog;
  readonly base: Project;
}

/** The library with `edits[typeId]` applied to that type's component file before loading. */
export function libraryWith(
  edits: Partial<Record<SizeType, ComponentEdit>> = {},
  options: LibraryOptions = {},
): SizeLibrary {
  const {
    container = { width: 1000, height: 800 },
    density,
    spec,
    version = 1,
  } = options;
  const raw = JSON.parse(read('materialized-size.spec.json')) as Json;
  const edited = spec === undefined ? raw : spec(raw);
  const parsed = parseSpec(version === 1 ? edited : { ...edited, version });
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
    version,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: `${SPEC_ID}.spec.json`,
  });
  const added = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: container.width,
    height: container.height,
  });
  const base =
    density === undefined
      ? added
      : {
          ...added,
          containers: added.containers.map((c) =>
            c.id === 'I1' ? { ...c, density } : c,
          ),
        };
  return { catalog: new Map([[SPEC_ID, loaded]]), base };
}

/** A catalog entry as the entries built by hand have it: without the texts the files were read from. */
export function withoutTexts(catalog: ComponentCatalog): ComponentCatalog {
  return new Map(
    [...catalog].map(([id, entry]) => [
      id,
      Object.fromEntries(
        Object.entries(entry).filter(([key]) => key !== 'componentTexts'),
      ) as unknown as SpecComponents,
    ]),
  );
}

const standard = libraryWith();
export const sizeCatalog: ComponentCatalog = standard.catalog;
export const sizeBase: Project = standard.base;

/** A marking of the library at `rect` (a wrong rectangle is the point: the layout puts it right). */
export function addSized(
  lib: SizeLibrary,
  p: Project,
  id: string,
  typeId: SizeType,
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
