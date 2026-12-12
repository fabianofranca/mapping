// Shared fixture of the custom-columns tests (stage #5100, A1): one specialization (format 41) whose type `chip` has a
// `customColumns` table `items` with sections (a fixed required `name` column and a `qty` number) and a plain table.
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  type Annotation,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';

export const SPEC_ID = 'cols';
export const LAYER = 'LCOLS';
export const FIELD = 'items';

export function specText(edit?: (spec: Record<string, any>) => void): string {
  const spec: Record<string, any> = {
    format: 'mapping-spec',
    formatVersion: 41,
    id: SPEC_ID,
    name: 'Columns',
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
              {
                key: FIELD,
                type: 'table',
                customColumns: true,
                sections: true,
                columns: [
                  { key: 'name', type: 'string', fixed: true, required: true },
                  { key: 'qty', type: 'number' },
                ],
              },
              {
                key: 'plain',
                type: 'table',
                columns: [{ key: 'text', type: 'string' }],
              },
            ],
          },
        ],
      },
    ],
  };
  edit?.(spec);
  return JSON.stringify(spec);
}

export function colsSpec(edit?: (spec: Record<string, any>) => void): Spec {
  const parsed = parseSpecText(specText(edit));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A project with the specialization applied, the marking M1 and one `chip` annotation `A1`. */
export function colsProject(spec: Spec = colsSpec()): Project {
  let p = applySpecialization(emptyProject(), spec, { newId: () => LAYER });
  p = createMarking(p, {
    id: 'M1',
    containerId: null,
    rect: { x: 0, y: 0, width: 100, height: 50 },
  });
  return addTypedAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: LAYER,
    type: { specId: SPEC_ID, typeId: 'chip' },
  });
}

export function ann(p: Project, id = 'A1'): Annotation {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(`annotation ${id} not found`);
  return a;
}

/** The project with the annotation's `values.items` replaced. */
export function withItems(p: Project, items: unknown[], id = 'A1'): Project {
  return {
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === id ? { ...a, values: { ...a.values, [FIELD]: items as never } } : a,
    ),
  };
}

export function counter(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}
