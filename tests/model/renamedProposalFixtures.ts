// The notes 13 project and a proposal made against it, reviewed after the update to notes 14 (stage #5789,
// decisions 24 to 27): `card` became `noteType`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createStyle,
  parseSpecText,
  setFieldValue,
  updateSpecialization,
  type Project,
  type Proposal,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { propose } from './proposalFixtures';

export function loadSpec(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const v14 = loadSpec(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
const v13 = loadSpec(
  readFileSync(join(__dirname, 'fixtures', 'notes-v13.spec.json'), 'utf8'),
);

export function addNote(p: Project, id: string, markingId: string, x: number): Project {
  const marked = createMarking(p, {
    id: markingId,
    containerId: null,
    rect: { x, y: 0, width: 240, height: 120 },
    floating: true,
  });
  return addTypedAnnotation(marked, {
    id,
    markingId,
    layerId: 'LN',
    type: { specId: NOTES_ID, typeId: 'note' },
  });
}

export const update14 = (p: Project): Project =>
  updateSpecialization(p, v14, { newId: () => 'X' });

export function base13(): Project {
  const p = applySpecialization(emptyProject(), v13, { newId: () => 'LN' });
  return setFieldValue(addNote(p, 'A0', 'M0', 0), 'A0', 'card', 'light');
}

/** A new note asked as `compact`, `A0` changed to `dark` and a new style with `card`. */
export function oldNamesProposal(base: Project): Proposal {
  let after = setFieldValue(base, 'A0', 'card', 'dark');
  after = setFieldValue(addNote(after, 'A1', 'M1', 260), 'A1', 'card', 'compact');
  after = createStyle(after, {
    id: 'S1',
    type: { specId: NOTES_ID, typeId: 'note' },
    name: 'Compact',
    values: { card: 'compact' },
  });
  return propose(base, after);
}
