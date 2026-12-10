import {
  addContainer,
  applySpecialization,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type PeopleLookup,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';

// A test-local materialized component for the people's names (stage #4752, B1): `bar` hugs a `mentions` text field and
// keeps a minimum width that follows the text it draws (`minWidth` = 8 × the length of the note), between two slots.
// The note holds `@[a-very-long-address@corp.example]` and the lookup names that person `Ana`, so the drawing shows
// `@Ana` and the email would be far wider. Shared by the model test and the MCP one.

export const BAR_SPEC = 'bar-names';
export const BAR_EMAIL = 'a-very-long-address@corp.example';
export const BAR_LOOKUP: PeopleLookup = new Map([[BAR_EMAIL, 'Ana']]);
export const BAR_MENTION = `@[${BAR_EMAIL}]`;

export const BAR_SPEC_JSON = {
  format: 'mapping-spec',
  formatVersion: 39,
  id: BAR_SPEC,
  name: 'Bar',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'Interface',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'bar',
          name: 'Bar',
          component: 'components/bar.json',
          fields: [{ key: 'note', type: 'string', label: 'Note', mentions: true }],
          slots: [
            { id: 'before', name: 'Before' },
            { id: 'after', name: 'After' },
          ],
        },
      ],
    },
  ],
};

export const BAR_COMPONENT_JSON = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'bar',
  name: 'Bar',
  size: { width: 200, height: 40 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'row', gap: 0, align: 'center' },
    minWidth: { $mul: [{ $length: { $field: 'note' } }, 8] },
    children: [
      { type: 'slot', id: 'before', name: 'before', width: 40, height: 30 },
      {
        type: 'text',
        text: { $field: 'note', default: 'note' },
        font: { size: 14 },
        width: 'hug',
      },
      { type: 'slot', id: 'after', name: 'after', width: 40, height: 30 },
    ],
  },
  preview: { note: 'note' },
};

/** The library loaded as a catalog, and a project that has the applied specialization and the container `I1` (1000 × 800). */
export function barLibrary(): { catalog: ComponentCatalog; base: Project } {
  const parsed = parseSpec(BAR_SPEC_JSON);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${BAR_SPEC}/${BAR_SPEC}.spec.json`,
    1,
    (path) =>
      path === `specs/${BAR_SPEC}/components/bar.json`
        ? JSON.stringify(BAR_COMPONENT_JSON)
        : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: `${BAR_SPEC}.spec.json`,
  });
  const base = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
  return { catalog: new Map([[BAR_SPEC, loaded]]), base };
}
