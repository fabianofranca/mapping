import {
  addTypedAnnotation,
  setFieldValue,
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

// A specialization with relation-like arrow types (delivery #4300, A1): `rel` is an arrow-only type with a `kind`
// enum that picks the look; `plainrel` declares a single look with a literal color; `mixed` applies to markings
// and arrows. Colors come from the tokens `accent` and `muted`, which differ in `light` and `dark`.

export const REL_SPEC_ID = 'rels';

function relSpec() {
  const parsed = parseSpec({
    format: 'mapping-spec',
    formatVersion: 40,
    id: REL_SPEC_ID,
    name: 'Rels',
    version: 1,
    tokens: {
      modes: ['light', 'dark'],
      values: {
        accent: { light: '#7F52FF', dark: '#A98BFF' },
        muted: { light: '#64748B', dark: '#94A3B8' },
      },
    },
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'rel',
            name: 'Relation',
            appliesTo: ['arrow'],
            fields: [
              {
                key: 'kind',
                label: 'Kind',
                type: 'enum',
                options: ['composition', 'dependency', 'other'],
                default: 'dependency',
              },
            ],
            arrows: {
              end: 'open-arrow',
              color: { $token: 'muted' },
              variants: {
                field: 'kind',
                cases: {
                  composition: { start: 'diamond', color: { $token: 'accent' } },
                  dependency: { line: 'dashed', start: 'dot' },
                },
              },
            },
          },
          {
            id: 'plainrel',
            name: 'Plain relation',
            appliesTo: ['arrow'],
            fields: [],
            arrows: { start: 'hollow-diamond', color: '#112233' },
          },
          {
            id: 'mixed',
            name: 'Mixed',
            appliesTo: ['marking', 'arrow'],
            fields: [{ key: 'kind', label: 'Kind', type: 'enum', options: ['x', 'y'] }],
            arrows: {
              line: 'dashed',
              start: 'dot',
              variants: { field: 'kind', cases: { y: { end: 'none' } } },
            },
          },
        ],
      },
    ],
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.spec;
}

/** `p` with the relations specialization applied. */
export function withRelSpec(p: Project): Project {
  return applySpecialization(p, relSpec(), { newId: idGen('RL') });
}

/** Annotates a marking or an arrow (`markingId` is any item id) with the relation type `typeId`, with `kind`. */
export function withRel(
  p: Project,
  itemId: string,
  typeId: string,
  kind?: string,
): Project {
  const id = `rel${++counter}`;
  const added = addTypedAnnotation(p, {
    id,
    markingId: itemId,
    layerId: layerOf(p, REL_SPEC_ID, 'ui'),
    type: { specId: REL_SPEC_ID, typeId },
  });
  return kind === undefined ? added : setFieldValue(added, id, 'kind', kind);
}
