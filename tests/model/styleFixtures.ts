// Shared fixture of the type style tests (stage #4147, TS2): one specialization (format 31) whose type `chip` has a
// field of each kind, a project with it applied, a marking, and helpers to build annotations and styles.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createStyle,
  parseSpecText,
  type Annotation,
  type JsonValue,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';

export const SPEC_ID = 'styles';
export const TYPE = { specId: SPEC_ID, typeId: 'chip' } as const;
export const LAYER = 'LSTYLE';

export function specText(edit?: (spec: Record<string, any>) => void): string {
  const spec: Record<string, any> = {
    format: 'mapping-spec',
    formatVersion: 31,
    id: SPEC_ID,
    name: 'Styles',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'chip',
            name: 'Chip',
            fields: [
              { key: 'tint', type: 'color', default: '#112233' },
              { key: 'glyph', type: 'icon' },
              { key: 'size', type: 'enum', options: ['s', 'm', 'l'] },
              { key: 'weight', type: 'number' },
              { key: 'label', type: 'string' },
              { key: 'target', type: 'ref', accepts: { tags: ['x'] } },
              {
                key: 'rows',
                type: 'table',
                columns: [
                  { key: 'text', type: 'string' },
                  { key: 'tone', type: 'color' },
                ],
              },
              {
                key: 'frame',
                type: 'table',
                appearance: true,
                columns: [{ key: 'width', type: 'number' }],
              },
              { key: 'caption', type: 'string', appearance: true },
            ],
          },
          { id: 'other', name: 'Other', fields: [{ key: 'tint', type: 'color' }] },
        ],
      },
    ],
  };
  edit?.(spec);
  return JSON.stringify(spec);
}

export function chipSpec(edit?: (spec: Record<string, any>) => void): Spec {
  const parsed = parseSpecText(specText(edit));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A project with the specialization applied and the marking M1 (no annotations, no styles). */
export function chipProject(spec: Spec = chipSpec()): Project {
  let p = applySpecialization(emptyProject(), spec, { newId: () => LAYER });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  return p;
}

export function addChip(
  p: Project,
  id: string,
  extra: { style?: string; typeId?: string; newRowId?: () => string } = {},
): Project {
  return addTypedAnnotation(p, {
    id,
    markingId: 'M1',
    layerId: LAYER,
    type: { specId: SPEC_ID, typeId: extra.typeId ?? 'chip' },
    ...(extra.style === undefined ? {} : { style: extra.style }),
    ...(extra.newRowId === undefined ? {} : { newRowId: extra.newRowId }),
  });
}

export function addStyle(
  p: Project,
  id: string,
  values: Record<string, JsonValue>,
  name = id,
  typeId = 'chip',
): Project {
  return createStyle(
    p,
    { id, type: { specId: SPEC_ID, typeId }, name, values },
    { newId: counter('ROW') },
  );
}

export function counter(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

export function ann(p: Project, id: string): Annotation {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(`annotation ${id} not found`);
  return a;
}
