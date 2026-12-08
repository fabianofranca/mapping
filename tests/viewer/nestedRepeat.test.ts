// Stage #4119, NT6 (decision 22): the viewer draws the issue's `variations` payload (sections, each with its
// options) through a `repeat` inside a `repeat`, from the files it already receives, the same texts and order the
// engine gives the app and the MCP.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import type { FieldValues } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { layoutScreen } from '../../src/model/components/layout';
import { loadLibrary } from '../../src/model/components/library';
import { type Viewer, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 34,
  id: 'vars',
  name: 'Vars',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'variations',
          name: 'Variations',
          component: 'components/variations.json',
          fields: [
            {
              key: 'variations',
              type: 'table',
              columns: [
                { key: 'section', type: 'string' },
                {
                  key: 'options',
                  type: 'table',
                  columns: [{ key: 'value', type: 'string' }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const text = (field: string) => ({
  type: 'text',
  text: { $field: field, default: '' },
  width: 'hug',
  height: 'hug',
  font: { size: 12, lineHeight: 16 },
});

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'variations',
  name: 'Variations',
  size: { width: 200, height: 100 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column', gap: 4 },
    children: [
      {
        type: 'repeat',
        field: 'variations',
        template: {
          type: 'frame',
          layout: { type: 'row', gap: 6 },
          width: 'hug',
          height: 'hug',
          children: [
            text('section'),
            {
              type: 'repeat',
              field: 'options',
              direction: 'row',
              gap: 4,
              template: {
                type: 'frame',
                layout: { type: 'row' },
                width: 'hug',
                height: 'hug',
                children: [text('value')],
              },
            },
          ],
        },
      },
    ],
  },
};

const library = loadLibrary([
  { path: 'vars.spec.json', text: JSON.stringify(SPEC) },
  { path: 'components/variations.json', text: JSON.stringify(COMPONENT) },
]);

const VALUES = {
  variations: [
    {
      _id: 'v1',
      section: 'Color:',
      options: [
        { _id: 'o1', value: 'Black' },
        { _id: 'o2', value: 'White' },
      ],
    },
    {
      _id: 'v2',
      section: 'Size:',
      options: [
        { _id: 'o3', value: 'S' },
        { _id: 'o4', value: 'M' },
      ],
    },
  ],
};

const mounted: Viewer[] = [];
afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
});

function drawn(values: FieldValues): { texts: string[]; tops: number[] } {
  const { screen } = layoutScreen(
    {
      id: 's',
      name: 'S',
      width: 300,
      height: 200,
      background: '#FFF',
      roots: [{ node: { id: 'v', typeId: 'variations', values, children: [] } }],
    },
    library,
    approximateMeasurer,
  );
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
  document.body.appendChild(el);
  mounted.push(createViewer(el, { measure: approximateMeasurer, library, screen }));
  const stage = Konva.stages.find((s) => s.container() === el);
  if (!stage) throw new Error('stage not found');
  const found = stage.find<Konva.Text>('Text');
  return {
    texts: found.map((t) => t.text()),
    tops: found.map((t) => t.getAbsolutePosition().y),
  };
}

describe('createViewer: repeat inside repeat', () => {
  it('draws every section followed by its own options, in order', () => {
    expect(drawn(VALUES).texts).toEqual(['Color:', 'Black', 'White', 'Size:', 'S', 'M']);
  });

  it('a section with no options draws only its own text', () => {
    const { texts } = drawn({
      variations: [{ _id: 'v1', section: 'Color:', options: [] }, VALUES.variations[1]!],
    });
    expect(texts).toEqual(['Color:', 'Size:', 'S', 'M']);
  });

  it('the outer column stacks the sections: the second starts below the first', () => {
    const { tops } = drawn(VALUES);
    expect(tops[3]!).toBeGreaterThan(tops[0]!);
    // The options of one section share its line.
    expect(tops[1]).toBe(tops[2]);
  });
});
