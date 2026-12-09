import {
  addTypedAnnotation,
  applySpecialization,
  parseSpec,
  type Project,
} from '../../src/model';
import { idGen, layerOf } from './specFixtures';

// A specialization whose types declare `arrows` (stage #4150, RN3), for the look of the arrows: `plain` declares
// none, `dash` a dashed line, `dot` a dot end, `both` a dashed line with a dot end and `bare` no head.

export const LOOKS_SPEC_ID = 'looks';

const type = (id: string, arrows?: Record<string, string>) => ({
  id,
  name: id,
  fields: [],
  ...(arrows ? { arrows } : {}),
});

function looksSpec() {
  const parsed = parseSpec({
    format: 'mapping-spec',
    formatVersion: 36,
    id: LOOKS_SPEC_ID,
    name: 'Looks',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          type('plain'),
          type('dash', { line: 'dashed' }),
          type('dot', { end: 'dot' }),
          type('both', { line: 'dashed', end: 'dot' }),
          type('bare', { end: 'none' }),
        ],
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.spec;
}

/** `p` with the looks specialization applied. */
export function withLooksSpec(p: Project): Project {
  return applySpecialization(p, looksSpec(), { newId: idGen('LK') });
}

let counter = 0;

/** Annotates the marking with the looks type `typeId`, after the annotations it already has. */
export function withLook(p: Project, markingId: string, typeId: string): Project {
  return addTypedAnnotation(p, {
    id: `look${++counter}`,
    markingId,
    layerId: layerOf(p, LOOKS_SPEC_ID, 'ui'),
    type: { specId: LOOKS_SPEC_ID, typeId },
  });
}
