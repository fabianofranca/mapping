import {
  SPEC_FIELD_RESOURCES_FORMAT_VERSION,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  type Project,
  type Spec,
  type Tag,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

// A project with a `note` type that has a `topics` tag set field, for the store and UI tests of the Tags field and
// the List's Tags menu (stage #5100, C3).

export const TAG_SPEC_ID = 'notes';
export const TAG_LAYER = 'LNOTES';
export const NOTE_TYPE = { specId: TAG_SPEC_ID, typeId: 'note' } as const;

function noteSpec(): Spec {
  const parsed = parseSpecText(
    JSON.stringify({
      format: 'mapping-spec',
      formatVersion: SPEC_FIELD_RESOURCES_FORMAT_VERSION,
      id: TAG_SPEC_ID,
      name: 'Notes',
      version: 1,
      layers: [
        {
          id: 'ui',
          name: 'Interface',
          color: '#6750A4',
          annotationTypes: [
            {
              id: 'note',
              name: 'Note',
              fields: [
                { key: 'title', type: 'string' },
                { key: 'topics', type: 'tagSet', set: 'topics' },
              ],
            },
          ],
        },
      ],
    }),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** Notes A1..An on markings M1..Mn, with `tags` in the project. */
export function tagProject(count: number, tags: readonly Tag[] = []): Project {
  let p = applySpecialization(emptyProject(), noteSpec(), { newId: () => TAG_LAYER });
  for (let n = 1; n <= count; n++) {
    p = createMarking(p, {
      id: `M${n}`,
      containerId: null,
      rect: { x: 200 * n, y: 0, width: 100, height: 50 },
    });
    p = addTypedAnnotation(p, {
      id: `A${n}`,
      markingId: `M${n}`,
      layerId: TAG_LAYER,
      type: NOTE_TYPE,
    });
  }
  return tags.length === 0 ? p : { ...p, tags: [...tags] };
}

export const TAGS: readonly Tag[] = [
  { id: 'T1', set: 'topics', name: 'Navigation', color: '#D32F2F' },
  { id: 'T2', set: 'topics', name: 'Caf\u00e9', color: '#1E88E5' },
  { id: 'T3', set: 'topics', name: 'Error', color: '#388E3C' },
];
