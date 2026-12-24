// MF3: inherited color in the viewer and lab screens, by `Instance.parentId` (decision 9).
import Konva from 'konva';
import { beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../harness';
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
  warningUnknownType: 'unknown',
  drawWarning: ({ code }) => code,
};

const header = { format: 'mapping-component', formatVersion: 4 };
const slot = (provide?: Record<string, unknown>) => ({
  type: 'slot',
  anchors: { left: 0, right: 0, top: 0, bottom: 0 },
  layout: { type: 'row', gap: 4, padding: 0 },
  ...(provide === undefined ? {} : { provide }),
});
const container = (id: string, provide?: Record<string, unknown>) => ({
  ...header,
  id,
  name: id,
  size: { width: 300, height: 100 },
  template: { type: 'frame', layout: { type: 'none' }, children: [slot(provide)] },
});
const FILES = [
  {
    path: 'prov.spec.json',
    text: JSON.stringify({
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'prov',
      name: 'Prov',
      version: 1,
      layers: [
        {
          id: 'c',
          name: 'C',
          color: '#1E88E5',
          annotationTypes: [
            ['panel', [{ key: 'ink', type: 'string' }]],
            ['shell', []],
            ['label', []],
            ['wrap', []],
            ['duo', []],
            ['dot', []],
            ['holder', []],
            ['reader', []],
          ].map(([id, fields]) => ({
            id,
            name: id,
            component: `components/${id as string}.json`,
            fields,
          })),
        },
      ],
    }),
  },
  {
    path: 'components/panel.json',
    text: JSON.stringify(
      container('panel', { ink: { $field: 'ink', default: '#0000ff' } }),
    ),
  },
  {
    // D1 (#5608): slot `a` offers only to its own children; slot `b` offers marking-wide.
    path: 'components/duo.json',
    text: JSON.stringify({
      ...header,
      formatVersion: 7,
      id: 'duo',
      name: 'duo',
      size: { width: 300, height: 100 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            ...slot({ ink: '#ff0000' }),
            id: 'a',
            provideTo: 'slot',
          },
          { ...slot({ ink: '#0000ff' }), id: 'b' },
        ],
      },
    }),
  },
  {
    path: 'components/shell.json',
    text: JSON.stringify(container('shell')),
  },
  {
    path: 'components/label.json',
    text: JSON.stringify({
      ...header,
      id: 'label',
      name: 'label',
      size: { width: 100, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            type: 'text',
            text: 'x',
            color: { $provided: 'ink', default: '#999999' },
          },
        ],
      },
    }),
  },
  {
    // Draws a `label` through a `component` node: the inner text reads `ink` from the ancestor markings.
    path: 'components/wrap.json',
    text: JSON.stringify({
      ...header,
      id: 'wrap',
      name: 'wrap',
      size: { width: 100, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [{ type: 'component', id: 'label', width: 100, height: 40 }],
      },
    }),
  },
  {
    path: 'components/dot.json',
    text: JSON.stringify({
      ...header,
      id: 'dot',
      name: 'dot',
      size: { width: 20, height: 20 },
      template: { type: 'frame', fill: '#123456' },
    }),
  },
];
// `$slot.*` (A2 of #5493): a number the parent offers sizes the child, marking-wide or only to its slot.
FILES.push(
  {
    path: 'components/holder.json',
    text: JSON.stringify({
      ...header,
      formatVersion: 7,
      id: 'holder',
      name: 'holder',
      size: { width: 300, height: 100 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          { ...slot({ w: 70 }), id: 'a', provideTo: 'slot' },
          { ...slot({ h: 9 }), id: 'b' },
        ],
      },
    }),
  },
  {
    path: 'components/reader.json',
    text: JSON.stringify({
      ...header,
      formatVersion: 7,
      id: 'reader',
      name: 'reader',
      size: { width: 100, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        children: [
          {
            type: 'rect',
            width: { $field: '$slot.w', default: 10 },
            height: { $field: '$slot.h', default: 5 },
            fill: '#123456',
          },
        ],
      },
    }),
  },
);
const library = loadLibrary(FILES);

const box = (x: number) => ({ x, y: 0, width: 100, height: 40 });
const SCREEN: Screen = {
  id: 's',
  name: 's',
  width: 800,
  height: 400,
  background: '#fff',
  instances: [
    {
      id: 'P',
      typeId: 'panel',
      box: { x: 0, y: 0, width: 300, height: 100 },
      values: {},
    },
    {
      id: 'S',
      typeId: 'shell',
      box: { x: 0, y: 0, width: 300, height: 100 },
      values: {},
      parentId: 'P',
    },
    { id: 'L', typeId: 'label', box: box(0), values: {}, parentId: 'S' },
    { id: 'D', typeId: 'dot', box: box(0), values: {}, parentId: 'P' },
    { id: 'Q', typeId: 'label', box: box(400), values: {} },
    { id: 'W', typeId: 'wrap', box: box(100), values: {}, parentId: 'S' },
    { id: 'X', typeId: 'wrap', box: box(500), values: {} },
  ],
};

function setup() {
  const group = new Konva.Group();
  const renderer = new ScreenRenderer(group, {
    labels: LABELS,
    measure: approximateMeasurer,
  });
  const textColor = (id: string): unknown =>
    (renderer.nodeOf(id)?.findOne('Text') as Konva.Text | undefined)?.fill();
  return { renderer, textColor };
}

function withInk(screen: Screen, ink: string): Screen {
  return {
    ...screen,
    instances: screen.instances.map((i) =>
      i.id === 'P' ? { ...i, values: { ...i.values, ink } } : i,
    ),
  };
}

describe('ScreenRenderer: inherited color', () => {
  it('the child reads the value of the ancestor that provides it (the parent that does not provide is crossed)', () => {
    const { renderer, textColor } = setup();
    renderer.update(library, SCREEN);
    expect(textColor('L')).toBe('#0000ff');
    // Without an ancestor that provides it (screen level): the default.
    expect(textColor('Q')).toBe('#999999');
  });

  it("changing the parent's field changes the child's color", () => {
    const { renderer, textColor } = setup();
    renderer.update(library, SCREEN);
    renderer.update(library, withInk(SCREEN, '#ff0000'));
    expect(textColor('L')).toBe('#ff0000');
    expect(textColor('Q')).toBe('#999999');
  });

  it('redraws only the child that reads: the others keep the same group and the same drawing', () => {
    const { renderer } = setup();
    renderer.update(library, SCREEN);
    const before = new Map(
      ['S', 'L', 'D', 'Q'].map((id) => [id, renderer.nodeOf(id)?.children[0]]),
    );
    renderer.update(library, withInk(SCREEN, '#ff0000'));
    // Only `P` (new object) and `L` (new provided value) redraw; the child drawing of S, D and Q is the same.
    expect(renderer.nodeOf('L')?.children[0]).not.toBe(before.get('L'));
    for (const id of ['S', 'D', 'Q'])
      expect(renderer.nodeOf(id)?.children[0]).toBe(before.get(id));
  });
});

describe('ScreenRenderer: inherited color through a component node (decision 10 of #3286)', () => {
  it('the inner component of a node gets the ancestor color (crossing the parent that offers nothing)', () => {
    const { renderer, textColor } = setup();
    renderer.update(library, SCREEN);
    expect(textColor('W')).toBe('#0000ff');
    // Without an ancestor that provides it (screen level): the default.
    expect(textColor('X')).toBe('#999999');
  });

  it("changing the parent's field redraws the marking whose inner component reads it", () => {
    const { renderer, textColor } = setup();
    renderer.update(library, SCREEN);
    const before = renderer.nodeOf('W')?.children[0];
    const sibling = renderer.nodeOf('D')?.children[0];
    renderer.update(library, withInk(SCREEN, '#ff0000'));
    expect(textColor('W')).toBe('#ff0000');
    expect(textColor('X')).toBe('#999999');
    expect(renderer.nodeOf('W')?.children[0]).not.toBe(before);
    expect(renderer.nodeOf('D')?.children[0]).toBe(sibling);
  });
});

describe('ScreenRenderer: provideTo', () => {
  it('a child of the scoped slot draws its color, the others the marking-wide one', () => {
    const { renderer, textColor } = setup();
    const label = (id: string, parentId: string, slotId?: string) => ({
      id,
      typeId: 'label',
      box: box(0),
      values: {},
      parentId,
      ...(slotId === undefined ? {} : { slot: slotId }),
    });
    renderer.update(library, {
      ...SCREEN,
      instances: [
        { id: 'U', typeId: 'duo', box: box(0), values: {} },
        label('LA', 'U', 'a'),
        label('LB', 'U', 'b'),
        { id: 'S2', typeId: 'shell', box: box(0), values: {}, parentId: 'U', slot: 'a' },
        label('G', 'S2'),
      ],
    });
    expect(textColor('LA')).toBe('#ff0000');
    expect(textColor('LB')).toBe('#0000ff');
    expect(textColor('G')).toBe('#ff0000');
  });
});

describe('ScreenRenderer: `$slot.*`', () => {
  const inSlot = (id: string, slotId: string) => ({
    id,
    typeId: 'reader',
    box: box(0),
    values: {},
    parentId: 'H',
    slot: slotId,
  });
  const screen: Screen = {
    ...SCREEN,
    instances: [
      {
        id: 'H',
        typeId: 'holder',
        box: { x: 0, y: 0, width: 300, height: 100 },
        values: {},
      },
      inSlot('A', 'a'),
      inSlot('B', 'b'),
    ],
  };

  it('a child reads what the parent offers: marking-wide, and only to its slot with `provideTo`', () => {
    const { renderer } = setup();
    renderer.update(library, screen);
    const size = (id: string): [number, number] | undefined => {
      const rect = renderer
        .nodeOf(id)
        ?.find('Rect')
        .find((r) => (r as Konva.Rect).fill() === '#123456') as Konva.Rect | undefined;
      return rect && [rect.width(), rect.height()];
    };
    expect(size('A')).toEqual([70, 9]);
    expect(size('B')).toEqual([10, 9]);
  });
});
