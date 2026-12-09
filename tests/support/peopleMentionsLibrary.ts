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
import { emptyProject } from '../model/fixtures';

// The `people-mentions` fixture library (stage #4149, MN1) loaded as a catalog, with a project that has the applied
// specialization and the container `I1` (1000 × 800). `hug` turns the card's root into a `hug` frame, so its box
// follows the text it draws (the layout tests); without it the card keeps the fixture's fixed size.

const DIR = 'tests/fixtures/people-mentions';
export const SPEC_ID = 'people-mentions';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/** The part of the fixture's specialization file the tests edit. */
export interface SpecJson {
  layers: { annotationTypes: { fields: Record<string, unknown>[] }[] }[];
}

export interface PeopleLibrary {
  readonly catalog: ComponentCatalog;
  readonly base: Project;
}

export function peopleLibrary(
  options: {
    readonly hug?: boolean;
    /** An edit of the specialization file (a field added, …). */
    readonly spec?: (spec: SpecJson) => void;
  } = {},
): PeopleLibrary {
  const raw = JSON.parse(read('people-mentions.spec.json')) as SpecJson;
  options.spec?.(raw);
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const card = JSON.parse(read('components/card.json')) as Record<string, unknown>;
  const edited = options.hug
    ? { ...card, sizing: { width: 'hug', height: 'hug' } }
    : card;
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${SPEC_ID}/${SPEC_ID}.spec.json`,
    1,
    (path) =>
      path === `specs/${SPEC_ID}/components/card.json`
        ? JSON.stringify(edited)
        : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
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

/** A `review-card` marking (marking `id`, annotation `A_<id>`) at `rect`. */
export function addCard(
  lib: PeopleLibrary,
  p: Project,
  id: string,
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
      typeId: 'review-card',
      rect,
      ...extra,
    },
    approximateMeasurer,
  );
}
