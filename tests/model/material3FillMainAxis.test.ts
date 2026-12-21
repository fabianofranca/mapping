// Decision 19 of #5441, measured target: a Material 3 `button` with `width: "fillMaxWidth"` in a `row` 328 wide takes the
// row's width (328 less its padding), where the main axis used to stay the type's own size (136).
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  arrangeMarking,
  loadSpecComponents,
  setFieldValue,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { SPEC_FILE, spec, text } from '../support/material3Library';

const catalog: ComponentCatalog = new Map([
  [
    spec.id,
    loadSpecComponents(spec, SPEC_FILE, spec.version, (path) => {
      const body = text(path);
      return body === '' ? undefined : body;
    }),
  ],
]);

function build(width: 'fillMaxWidth' | 'wrap'): Project {
  let p = applySpecialization(emptyProject(), spec, {
    newId: (() => {
      let n = 0;
      return () => `LM${++n}`;
    })(),
    packageSpecName: 'material3-compose.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: null, width: 360, height: 640 } as never);
  const base = { containerId: 'I1', specId: spec.id } as const;
  p = addComponentMarking(
    p,
    catalog,
    {
      ...base,
      markingId: 'R',
      annotationId: 'A_R',
      parentId: null,
      typeId: 'row',
      rect: { x: 16, y: 16, width: 328, height: 48 },
    },
    approximateMeasurer,
  );
  p = addComponentMarking(
    p,
    catalog,
    { ...base, markingId: 'B', annotationId: 'A_B', parentId: 'R', typeId: 'button' },
    approximateMeasurer,
  );
  // A `hug` row would count the fill child by its content (decision 19): the row is 328 wide on its own.
  p = setFieldValue(p, 'A_R', 'width', 'fixed');
  p = setFieldValue(p, 'A_R', 'fixedWidth', 328);
  return setFieldValue(p, 'A_B', 'width', width);
}

const widthOf = (p: Project): number => p.markings.find((m) => m.id === 'B')!.rect.width;
const arranged = (p: Project): Project =>
  arrangeMarking(p, catalog, 'R', approximateMeasurer).project;

describe('a Material 3 button with a fill width in a row', () => {
  it('takes the row width once arranged', () => {
    const p = arranged(build('fillMaxWidth'));
    expect(widthOf(p)).toBe(328);
  });

  it('a wrap button keeps the width of its content', () => {
    expect(widthOf(arranged(build('wrap')))).toBeLessThan(328);
  });
});
