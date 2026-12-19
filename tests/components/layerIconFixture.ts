import { signal } from '@preact/signals';
import {
  addLayer,
  type ComponentCatalog,
  type Layer,
  type Project,
} from '../../src/model';
import { sampleProject } from '../model/fixtures';
import type { Harness } from './harness';

// Fixture of the layer icon components (stage #5127, LM3): a project with a free layer, a specialization "marks" with
// the icon set `bolt`/`star` and a pack "brand" with `heart`.

const set = (names: string[]): string =>
  JSON.stringify({
    format: 'mapping-icons',
    formatVersion: 4,
    viewBox: [24, 24],
    icons: Object.fromEntries(
      names.map((n) => [
        n,
        { paths: [{ d: `M0 0h24v24H0z M${n.length} 1`, fill: '#FF0000' }] },
      ]),
    ),
  });

export const MARKS_SET = set(['bolt', 'star']);

export const catalogWith = (iconsText: string | undefined): ComponentCatalog =>
  new Map([
    [
      'marks',
      {
        specId: 'marks',
        version: 1,
        byType: new Map(),
        problems: [],
        problemMessages: [],
        ...(iconsText === undefined ? {} : { iconsText }),
      },
    ],
  ]);

/** The sample project plus the specialization "marks" (named "Marcadores"), the pack "brand" and a free layer `F1`. */
export function iconProject(
  options: { readonly specs?: boolean; readonly packs?: boolean } = {},
): Project {
  const { specs = true, packs = true } = options;
  const p = addLayer(sampleProject(), { id: 'F1', name: 'Free', color: '#1E88E5' });
  return {
    ...p,
    specializations: specs
      ? [
          ...p.specializations,
          {
            id: 'marks',
            version: 1,
            file: 'specs/marks/marks.spec.json',
            spec: {
              format: 'mapping-spec',
              formatVersion: 44,
              id: 'marks',
              name: 'Marcadores',
              version: 1,
              icons: 'icons/icons.json',
              layers: [],
            } as never,
          },
        ]
      : p.specializations,
    iconPacks: packs
      ? [
          {
            id: 'brand',
            name: 'Brand',
            file: 'icons/brand.json',
            icons: JSON.parse(set(['heart'])) as never,
          },
        ]
      : [],
  } as unknown as Project;
}

/** The harness context with the catalog read for "marks" (the session reads it from disk in the app). */
export function contextWithCatalog(
  harness: Harness,
  iconsText: string | undefined,
): Harness['context'] {
  return {
    ...harness.context,
    derived: { ...harness.context.derived, catalog: signal(catalogWith(iconsText)) },
  };
}

export const freeLayer = (p: Project, id = 'F1'): Layer =>
  p.layers.find((l) => l.id === id) as Layer;
