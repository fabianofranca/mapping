// RN4 (#4200, decisions 11 and 12 of #4150): the link boxes of a marking's drawing, in image pixels, with the density.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  approximateMeasurer,
  createDrawingCache,
  setContainerDensity,
  type NewComponentArgs,
  type Project,
} from '../../src/model';
import { COMPONENTS, SPEC_ID, componentProject, testCatalog } from './componentFixtures';

/** A `text` type that draws a 40×20 link row at (10, 5) next to its label, pointing at the `url` field. */
const LINKED = {
  ...COMPONENTS.text,
  formatVersion: 4,
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'frame',
        name: 'link',
        width: 40,
        height: 20,
        anchors: { left: 10, top: 5 },
        action: { open: { $field: 'label' } },
      },
    ],
  },
};

const catalog = testCatalog({ ...COMPONENTS, text: LINKED });

function add(p: Project, extra: Partial<NewComponentArgs> = {}): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: 'T',
      annotationId: 'A_T',
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      ...extra,
    },
    approximateMeasurer,
  );
}

const draw = (p: Project) =>
  createDrawingCache()(p, catalog, approximateMeasurer, 0).get('T')!;

describe('the drawing of a marking lists its link boxes', () => {
  it('in image pixels, at the marking position', () => {
    const p = add(componentProject(), {
      rect: { x: 100, y: 200, width: 100, height: 40 },
      values: { label: 'https://example.com' },
    });
    expect(draw(p).links).toEqual([
      { rect: { x: 110, y: 205, width: 40, height: 20 }, href: 'https://example.com' },
    ]);
  });

  it('scaled by the density of the container', () => {
    const base = add(componentProject(), {
      rect: { x: 100, y: 200, width: 300, height: 120 },
      values: { label: 'mapping://proj/m/ab' },
    });
    const p = setContainerDensity(base, 'I1', 3);
    expect(draw(p).links).toEqual([
      { rect: { x: 130, y: 215, width: 120, height: 60 }, href: 'mapping://proj/m/ab' },
    ]);
  });

  it('has none when the value is not a link (and the drawing still warns)', () => {
    const p = add(componentProject(), {
      rect: { x: 100, y: 200, width: 100, height: 40 },
      values: { label: 'plain text' },
    });
    expect(draw(p).links).toBeUndefined();
    expect(draw(p).warnings.map((w) => w.text ?? String(w))).toEqual(
      expect.arrayContaining([expect.stringContaining('invalid value in action.open')]),
    );
  });

  it('a drawing without links has no `links` key at all', () => {
    const plain = componentProject();
    const p = addComponentMarking(
      plain,
      testCatalog(),
      {
        markingId: 'T',
        annotationId: 'A_T',
        containerId: 'I1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 0, y: 0, width: 100, height: 40 },
      },
      approximateMeasurer,
    );
    const d = createDrawingCache()(p, testCatalog(), approximateMeasurer, 0).get('T')!;
    expect('links' in d).toBe(false);
  });
});
