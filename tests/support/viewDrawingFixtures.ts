import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { COMPONENTS, SPEC_FILE, SPEC_ID, testSpec } from '../model/componentFixtures';

// A project whose specialization declares token axes (`theme`: light, dark, and `contrast`: normal,
// high), a `text` component whose fill is the token `bg`, and two containers: the drawing-mode tests
// of the person's view (stage #4347) read what each mode paints.

export const TOKEN_COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'text',
  name: 'text',
  size: { width: 100, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    fill: { $token: 'bg' },
    children: [],
  },
};

export const LIGHT = '#ffffff';
export const DARK = '#111111';
export const HIGH = '#000000';

export const AXES_TOKENS = {
  axes: { theme: ['light', 'dark'], contrast: ['normal', 'high'] },
  values: {
    bg: {
      $axis: 'theme',
      light: LIGHT,
      dark: DARK,
    },
  },
};

/** The token `bg` follows the axis `theme`; `contrast` is declared but unused by the fill. */
export function viewSpec(tokens: object = AXES_TOKENS) {
  return { ...testSpec(), formatVersion: 28, tokens };
}

export function viewCatalog(tokens: object = AXES_TOKENS): ComponentCatalog {
  const spec = viewSpec(tokens);
  const texts = new Map(
    Object.entries({ ...COMPONENTS, text: TOKEN_COMPONENT }).map(([id, c]) => [
      `specs/test/components/${id}.json`,
      JSON.stringify(c),
    ]),
  );
  const loaded = loadSpecComponents(spec as never, SPEC_FILE, 1, (path) =>
    texts.get(path),
  );
  return new Map([[SPEC_ID, loaded]]);
}

/** Two containers I1 and I2 (no file: a background color), the spec with the axes applied. */
export function viewProject(tokens: object = AXES_TOKENS): Project {
  let p = applySpecialization(emptyProject(), viewSpec(tokens) as never, {
    newId: (() => {
      let n = 0;
      return () => `LS${++n}`;
    })(),
    packageSpecName: 'test.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 800 });
  p = addContainer(p, { id: 'I2', file: 'images/b.png', width: 1000, height: 800 });
  return p;
}

export function withText(
  p: Project,
  catalog: ComponentCatalog,
  id: string,
  containerId = 'I1',
): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId,
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      rect: { x: 10, y: 10, width: 100, height: 40 },
    },
    approximateMeasurer,
  );
}
