import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addBackgroundContainer,
  addComponentMarking,
  applySpecialization,
  approximateMeasurer,
  createPerson,
  loadSpecComponents,
  parseSpec,
  personFilePath,
  serialize,
  serializePerson,
  specFiles,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

// The folder of the mentions e2e (stage #4149, MN4): the `people-mentions` fixture library (a `review-card` type with
// a `mentions` summary and a `person` owner) applied to one component marking, and two people (Ana Souza and Bruno
// Lima). Everything is built with the model functions, so the files are what the app would write.

const NOW = '2026-12-09T12:00:00.000Z';
const DIR = 'tests/fixtures/people-mentions';
const SPEC_ID = 'people-mentions';
const SPEC_FILE = `specs/${SPEC_ID}/${SPEC_ID}.spec.json`;
const COMPONENT_FILE = `specs/${SPEC_ID}/components/card.json`;

export const ANA_EMAIL = 'ana@example.com';
export const BRUNO_EMAIL = 'bruno@example.com';

/** The files of the project folder: `mapping.json`, the library under `specs/` and `people/`. */
export function mentionsFiles(): Map<string, string> {
  const spec = JSON.parse(
    readFileSync(join(DIR, `${SPEC_ID}.spec.json`), 'utf8'),
  ) as unknown;
  const componentText = readFileSync(join(DIR, 'components/card.json'), 'utf8');
  const parsed = parseSpec(spec);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const loaded = loadSpecComponents(parsed.spec, SPEC_FILE, 1, (path) =>
    path === COMPONENT_FILE ? componentText : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-0000000007e4',
    name: 'Mentions',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Free', color: '#1e88e5' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
  p = applySpecialization(p, parsed.spec, {
    newId: () => 'LS1',
    packageSpecName: `${SPEC_ID}.spec.json`,
  });
  p = addBackgroundContainer(p, {
    id: 'B1',
    name: 'Screen',
    width: 360,
    height: 640,
    background: '#F5F5F5',
    center: { x: 180, y: 320 },
  });
  p = addComponentMarking(
    p,
    new Map([[SPEC_ID, loaded]]),
    {
      markingId: 'M1',
      annotationId: 'A1',
      containerId: 'B1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'review-card',
      rect: { x: 20, y: 40, width: 300, height: 96 },
    },
    approximateMeasurer,
  );
  const files = new Map<string, string>([['mapping.json', serialize(p)]]);
  for (const [path, body] of specFiles(p)) files.set(path, body);
  files.set(COMPONENT_FILE, componentText);
  for (const [id, name, email] of [
    ['ana', 'Ana Souza', ANA_EMAIL],
    ['bruno', 'Bruno Lima', BRUNO_EMAIL],
  ] as const) {
    const person = createPerson({ id, name, email, role: null, at: NOW });
    files.set(personFilePath(id), serializePerson(person));
  }
  return files;
}
