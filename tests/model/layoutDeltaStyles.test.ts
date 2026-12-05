// A style is an input of the trees whose annotations use it (stage #4147, TS4): `layoutDelta` names the trees of a
// changed or removed style, so a style edit lays out its users again.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  applyStyle,
  approximateMeasurer,
  deleteStyle,
  detachStyle,
  layoutChanged,
  layoutDelta,
  layoutTrees,
  loadSpecComponents,
  updateStyle,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { addStyle, chipSpec, LAYER, SPEC_ID } from './styleFixtures';

const SPEC_FILE = 'specs/styles/styles.spec.json';
// A hugging text whose content is the `label` field: a style that sets `label` decides the size of the tree.
const CHIP = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'chip',
  name: 'chip',
  size: { width: 80, height: 24 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column' },
    fill: '#E8DEF8',
    children: [
      {
        type: 'text',
        name: 'text',
        text: { $field: 'label', default: '' },
        width: 'fill',
        height: 'hug',
        font: { family: 'Mapping Sans', size: 14, lineHeight: 20 },
      },
    ],
  },
};

function specWithComponent() {
  return chipSpec((s) => {
    s.layers[0].annotationTypes[0].component = 'components/chip.json';
  });
}

function catalogOf(): ComponentCatalog {
  const texts = new Map([['specs/styles/components/chip.json', JSON.stringify(CHIP)]]);
  const loaded = loadSpecComponents(specWithComponent(), SPEC_FILE, 1, (path) =>
    texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();
const SHORT = 'ok';
const LONG = 'a much longer label that makes the hugging chip wider';

/** A laid-out project with one materialized chip `M1`/`A1` that follows the style `S1`, which sets the label. */
function laidOut(): Project {
  let p = applySpecialization(emptyProject(), specWithComponent(), {
    newId: () => LAYER,
  });
  p = addContainer(p, { id: 'I1', file: 'images/s.png', width: 1000, height: 800 });
  p = addComponentMarking(
    p,
    catalog,
    {
      markingId: 'M1',
      annotationId: 'A1',
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'chip',
      rect: { x: 20, y: 20, width: 10, height: 10 },
      values: {},
    },
    approximateMeasurer,
  );
  p = addStyle(p, 'S1', { label: SHORT });
  p = applyStyle(p, 'A1', 'S1');
  return layoutTrees(p, catalog, approximateMeasurer, ['M1']).project;
}
const widthOf = (p: Project): number | undefined =>
  p.markings.find((m) => m.id === 'M1')?.rect.width;

describe('a style is an input of the layout delta', () => {
  it('a style edit names the tree of its users and lays it out like a full layout', () => {
    const laid = laidOut();
    const after = updateStyle(laid, 'S1', { values: { label: LONG } });
    expect([...layoutDelta(laid, after)]).toEqual(['M1']);
    const changed = layoutChanged(laid, after, catalog, approximateMeasurer).project;
    expect(widthOf(changed)).toBeGreaterThan(widthOf(laid) ?? 0);
    expect(changed).toEqual(
      layoutTrees(after, catalog, approximateMeasurer, ['M1']).project,
    );
  });

  it('touches nothing when the style changed has no user', () => {
    const laid = addStyle(laidOut(), 'S2', { label: SHORT });
    const after = updateStyle(laid, 'S2', { values: { label: LONG } });
    expect(layoutDelta(laid, after).size).toBe(0);
  });

  it('a deleted or detached style is named through its annotation', () => {
    const laid = laidOut();
    expect([...layoutDelta(laid, deleteStyle(laid, 'S1'))]).toEqual(['M1']);
    expect([...layoutDelta(laid, detachStyle(laid, 'A1'))]).toEqual(['M1']);
  });
});
