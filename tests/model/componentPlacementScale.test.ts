// The placement of a slot child stops copying or scanning the whole project (#4508, SC4, decisions 13 and 14): the
// values the placement measures with, and the rect it gives, equal the ones the slow way gives.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  componentPlacement,
  drawingValues,
  initialPlacementValues,
  loadSpecComponents,
  parseSpec,
  projectIndex,
  setFieldValue,
  withTypedAnnotation,
  DEFAULT_LABEL_TEXTS,
  type ComponentCatalog,
  type Project,
  type TypedValues,
} from '../../src/model';
import { emptyProject } from './fixtures';

interface TypeInfo {
  readonly id: string;
  readonly layerId: string;
  readonly fields: readonly { readonly key: string; readonly type: string }[];
  readonly preview: Readonly<Record<string, unknown>>;
}

interface Library {
  readonly specId: string;
  readonly catalog: ComponentCatalog;
  readonly project: () => Project;
  readonly types: readonly TypeInfo[];
}

function library(folder: string, specId: string): Library {
  const dir = `tests/fixtures/${folder}`;
  const raw = JSON.parse(readFileSync(join(dir, `${specId}.spec.json`), 'utf8')) as {
    layers: {
      id: string;
      annotationTypes: {
        id: string;
        component?: string;
        fields?: { key: string; type: string }[];
      }[];
    }[];
  };
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    readdirSync(join(dir, 'components')).map((name) => [
      `specs/${specId}/components/${name}`,
      readFileSync(join(dir, 'components', name), 'utf8'),
    ]),
  );
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${specId}/${specId}.spec.json`,
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  const types: TypeInfo[] = [];
  for (const layer of raw.layers) {
    for (const type of layer.annotationTypes) {
      if (type.component === undefined) continue;
      const component = JSON.parse(readFileSync(join(dir, type.component), 'utf8')) as {
        preview?: Record<string, unknown>;
      };
      types.push({
        id: type.id,
        layerId: layer.id,
        fields: type.fields ?? [],
        preview: component.preview ?? {},
      });
    }
  }
  const project = (): Project => {
    let n = 0;
    const p = applySpecialization(emptyProject(), parsed.spec, {
      newId: () => `LS${++n}`,
      packageSpecName: `${specId}.spec.json`,
    });
    return addContainer(p, {
      id: 'I1',
      file: 'images/screen.png',
      width: 1200,
      height: 4000,
    });
  };
  return { specId, catalog: new Map([[specId, loaded]]), project, types };
}

const libraries = [
  library('materialized-size', 'materialized-size'),
  library('slots', 'slots'),
];

/** The values read the slow way: a throwaway project built version by version, as the placement did before. */
function slowValues(
  lib: Library,
  p: Project,
  type: TypeInfo,
  given: TypedValues | undefined,
  mode: 'all' | 'required',
): unknown {
  const layer = [...projectIndex(p).layersBySpecLayer.entries()].find(
    ([key]) => key === `${lib.specId}\u0000${type.layerId}`,
  )?.[1];
  if (layer === undefined) throw new Error('layer');
  let next: Project = {
    ...p,
    markings: [
      ...p.markings,
      {
        id: '__s',
        containerId: 'I1',
        parentId: null,
        pageId: null,
        name: null,
        rect: { x: 0, y: 0, width: 1, height: 1 },
        needsReview: false,
        locked: false,
        floating: false,
        decorative: false,
        source: null,
      },
    ],
  };
  next = withTypedAnnotation(next, {
    id: '__a',
    markingId: '__s',
    layerId: layer.id,
    type: { specId: lib.specId, typeId: type.id },
  });
  const spec = projectIndex(next).types.get(`${lib.specId}\u0000${type.id}`);
  if (spec === undefined) throw new Error('type');
  for (const field of type.fields) {
    if (given !== undefined && field.key in given) continue;
    if (field.type === 'table' || field.type === 'ref') continue;
    const fieldDef = spec.type.fields.find((f) => f.key === field.key);
    const required =
      fieldDef?.required === true &&
      !(fieldDef && 'default' in fieldDef && fieldDef.default !== undefined);
    if (mode === 'required' && !required) continue;
    const preview = type.preview[field.key];
    if (!(typeof preview === 'string' || typeof preview === 'number' || preview === null))
      continue;
    try {
      next = setFieldValue(next, '__a', field.key, preview);
    } catch {
      // a preview the field refuses stays at the default
    }
  }
  for (const [key, value] of Object.entries(given ?? {})) {
    try {
      next = setFieldValue(next, '__a', key, value);
    } catch {
      // a value the field refuses stays out
    }
  }
  const annotation = projectIndex(next).annotations.get('__a');
  if (annotation === undefined) throw new Error('annotation');
  return drawingValues(next, annotation, spec.type, DEFAULT_LABEL_TEXTS).values;
}

const GIVEN: (TypedValues | undefined)[] = [
  undefined,
  {},
  { text: 'A long label that wants a wide box', title: 'Hello', label: 'x' },
  { text: 'x'.repeat(5000), w: 'not a number', radius: 7, padding: 3, unknown: 1 },
];

describe('the placement values (decision 13)', () => {
  for (const lib of libraries) {
    for (const type of lib.types) {
      for (const [k, given] of GIVEN.entries()) {
        for (const preview of ['all', 'required'] as const) {
          it(`${lib.specId}/${type.id}, given ${k}, preview ${preview}`, () => {
            const p = lib.project();
            const fast = initialPlacementValues(
              p,
              lib.catalog,
              {
                containerId: 'I1',
                parentId: null,
                specId: lib.specId,
                typeId: type.id,
                values: given,
                preview,
              },
              approximateMeasurer,
            );
            expect(fast).toEqual(slowValues(lib, p, type, given, preview));
          });
        }
      }
    }
  }
});

describe('the placement rect (decisions 13 and 14)', () => {
  it('children of a slot placed one by one are where the creation puts them', () => {
    const lib = libraries[1] as Library;
    let p = lib.project();
    p = addComponentMarking(
      p,
      lib.catalog,
      {
        markingId: 'B1',
        annotationId: 'A_B1',
        containerId: 'I1',
        parentId: null,
        specId: lib.specId,
        typeId: 'bar',
      },
      approximateMeasurer,
    );
    for (let i = 0; i < 12; i++) {
      const args = {
        containerId: 'I1',
        parentId: 'B1',
        specId: lib.specId,
        typeId: 'pin',
        values: { label: `pin ${i}` },
      };
      const rect = componentPlacement(p, lib.catalog, args, approximateMeasurer);
      p = addComponentMarking(
        p,
        lib.catalog,
        { ...args, markingId: `P${i}`, annotationId: `A_P${i}` },
        approximateMeasurer,
      );
      const made = p.markings.find((m) => m.id === `P${i}`);
      expect(made?.rect).toEqual(rect);
    }
  });
});
