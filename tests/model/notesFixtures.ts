import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NOTES_FILES, NOTES_LIBRARY, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addContainer,
  addTypedAnnotation,
  applyBundledLibrary,
  createMarking,
  loadSpecComponents,
  parseSpecText,
  type ComponentCatalog,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';

// Project and catalog with the bundled notes library (type `note`, floating) and a photo I1.
// pt-BR kept: shared fixture data asserted by tests/model, tests/components, tests/ui and tests/store: the spec id 'notes', the type id 'note' and the file name 'images/tela.png'

export const NOTES_SPEC_ID = 'notes';

/** The values that pick each look of a note: its Type and, on the cards, its Theme. */
export const NOTE_LOOKS = {
  sticky: { noteType: 'sticky' },
  light: { noteType: 'card', theme: 'light' },
  dark: { noteType: 'card', theme: 'dark' },
  compact: { noteType: 'compact card', theme: 'light' },
} as const;

/**
 * An earlier version of the notes library, from its frozen copy in `tests/model/fixtures/` (`notas-v<n>.spec.json`,
 * old data: the Portuguese ids stay), with the specialization and the layer renamed to `notes`: what a project
 * holds after `renameSpecialization` and before the update to the English library.
 */
export function frozenNotesSpec(version: 4 | 5 | 6 | 7): Spec {
  const text = readFileSync(
    join(__dirname, 'fixtures', `notas-v${version}.spec.json`),
    'utf8',
  );
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return {
    ...parsed.spec,
    id: NOTES_SPEC_ID,
    layers: parsed.spec.layers.map((layer) => ({ ...layer, id: NOTES_SPEC_ID })),
  };
}

/** Project with the notes library applied and an I1 image of 1000 x 800. */
export function notesProject(): Project {
  const applied = applyBundledLibrary(emptyProject(), NOTES_LIBRARY, {
    newId: () => 'LN',
  });
  return addContainer(applied.project, {
    id: 'I1',
    file: 'images/tela.png',
    width: 1000,
    height: 800,
  });
}

/** The component catalog of the notes library. */
export function notesCatalog(): ComponentCatalog {
  const project = notesProject();
  const entry = project.specializations.find((s) => s.id === NOTES_SPEC_ID);
  if (!entry) throw new Error('missing the notes specialization');
  const parsed = parseSpecText(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const prefix = `specs/${NOTES_SPEC_ID}/`;
  const loaded = loadSpecComponents(parsed.spec, entry.file, entry.version, (path) =>
    NOTES_FILES.get(path.slice(prefix.length)),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[NOTES_SPEC_ID, loaded]]);
}

/**
 * `base` with the notes library applied and a Note instance `id` without a name (floating,
 * as the Palette creates it): its label is the type name, "Nota".
 */
export function withNoteInstance(base: Project, id = 'N1'): Project {
  const applied = applyBundledLibrary(base, NOTES_LIBRARY, { newId: () => 'LN' });
  const marked = createMarking(applied.project, {
    id,
    containerId: null,
    rect: { x: 0, y: 0, width: 240, height: 120 },
    floating: true,
  });
  return addTypedAnnotation(marked, {
    id: `A-${id}`,
    markingId: id,
    layerId: 'LN',
    type: { specId: NOTES_SPEC_ID, typeId: 'note' },
  });
}
