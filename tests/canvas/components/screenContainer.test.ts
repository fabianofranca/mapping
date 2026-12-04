// SC2 (#3934, stage #2473): the ScreenRenderer draws with the screen's container (`$container.*`) and, when the
// container changes, re-instantiates only the mounted instances whose component reads the changed part.
import Konva from 'konva';
import { beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../harness';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import { loadLibrary } from '../../../src/model/components/library';
import type { Screen } from '../../../src/model/components/screen';
import {
  ScreenRenderer,
  type ScreenRendererLabels,
} from '../../../src/canvas/components/screenRenderer';

beforeAll(() => installFakeCanvas());

const LABELS: ScreenRendererLabels = {
  typeWithoutComponent: (name) => name,
  unknownType: (id) => id,
  warningTypeWithoutComponent: 'no component',
  warningUnknownType: 'unknown type',
  drawWarning: ({ code }) => code,
};

const reader: ComponentFile = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'reader',
  name: 'reader',
  size: { width: 40, height: 20 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'rect',
        name: 'r',
        width: 40,
        height: 20,
        fill: {
          $switch: '$container.window',
          cases: { compact: '#FF0000' },
          default: '#0000FF',
        },
      },
    ],
  },
} as unknown as ComponentFile;

const plain: ComponentFile = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'plain',
  name: 'plain',
  size: { width: 40, height: 20 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [{ type: 'rect', name: 'r', width: 40, height: 20, fill: '#00FF00' }],
  },
} as unknown as ComponentFile;

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'sc',
  name: 'Screen container',
  containerClasses: [
    {
      id: 'window',
      name: 'Window',
      by: 'width',
      classes: [
        { id: 'compact', name: 'Compact', below: 600 },
        { id: 'expanded', name: 'Expanded' },
      ],
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: [reader, plain].map((c) => ({
        id: c.id,
        name: c.id,
        component: `components/${c.id}.json`,
        fields: [],
      })),
    },
  ],
};

const library = loadLibrary([
  { path: 'spec.json', text: JSON.stringify(SPEC) },
  ...[reader, plain].map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

const baseScreen: Screen = {
  id: 's',
  name: 'S',
  width: 400,
  height: 600,
  background: '#FFFFFF',
  instances: [
    {
      id: 'r1',
      typeId: 'reader',
      box: { x: 0, y: 0, width: 40, height: 20 },
      values: {},
    },
    {
      id: 'p1',
      typeId: 'plain',
      box: { x: 0, y: 30, width: 40, height: 20 },
      values: {},
    },
  ],
};

function fillsOf(renderer: ScreenRenderer, id: string): string[] {
  return (renderer.nodeOf(id)?.find<Konva.Rect>('Rect') ?? [])
    .filter((n) => n.name() !== 'hit')
    .map((n) => String(n.fill()));
}

function setup() {
  const group = new Konva.Group();
  const renderer = new ScreenRenderer(group, {
    labels: LABELS,
    measure: approximateMeasurer,
  });
  return renderer;
}

describe('ScreenRenderer with the screen container', () => {
  it('reads $container.<set> from the screen classes', () => {
    const compact = setup();
    compact.update(library, { ...baseScreen, classes: { window: 'compact' } });
    expect(fillsOf(compact, 'r1').map((f) => f.toUpperCase())).toContain('#FF0000');

    const none = setup();
    none.update(library, baseScreen);
    expect(fillsOf(none, 'r1').map((f) => f.toUpperCase())).toContain('#0000FF');
  });

  it('re-instantiates only the instances that read the changed part', () => {
    const renderer = setup();
    const first: Screen = { ...baseScreen, classes: { window: 'expanded' } };
    renderer.update(library, first);
    const readerNode = renderer.nodeOf('r1');
    const plainNode = renderer.nodeOf('p1');
    const readerFills = fillsOf(renderer, 'r1').map((f) => f.toUpperCase());
    expect(readerFills).toContain('#0000FF');

    // Same instance objects, new container: only the reader is redrawn.
    renderer.update(library, { ...first, classes: { window: 'compact' } });
    expect(fillsOf(renderer, 'r1').map((f) => f.toUpperCase())).toContain('#FF0000');
    expect(renderer.nodeOf('r1')).toBe(readerNode);
    expect(renderer.nodeOf('p1')).toBe(plainNode);
    expect(plainNode?.findOne('Rect')).toBeDefined();
  });

  it('does not redraw anything when the container is the same by content', () => {
    const renderer = setup();
    const first: Screen = { ...baseScreen, classes: { window: 'compact' } };
    renderer.update(library, first);
    const changed = renderer.update(library, {
      ...first,
      classes: { window: 'compact' },
    });
    expect(changed).toBe(false);
  });

  it('ignores a change in a set the component does not read', () => {
    const renderer = setup();
    const first: Screen = { ...baseScreen, classes: { window: 'compact' } };
    renderer.update(library, first);
    const changed = renderer.update(library, {
      ...first,
      classes: { window: 'compact', other: 'x' },
    });
    expect(changed).toBe(false);
  });
});
