// Stage #4537, C3 (decision 8 and the owner's P3): the viewer passes each instance's values through
// `mentionDrawingValues` with an empty lookup, so a `mentions` field draws a chip with the email and its
// initials, and a field without `mentions` draws the text as given.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { loadLibrary, type Library } from '../../src/model/components/library';
import type { Screen } from '../../src/model/components/screen';
import { M3_FILES } from '../../viewer/samples/samplesMaterial3';
import { type Viewer, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const base = loadLibrary(M3_FILES);
const mounted: Viewer[] = [];

const component: ComponentFile = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'note',
  name: 'Note',
  size: { width: 300, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'text',
        name: 'body',
        anchors: { left: 0, top: 0 },
        width: 300,
        height: 40,
        font: { size: 12, lineHeight: 14, family: 'Roboto' },
        color: '#111111',
        runs: [{ markdown: { $field: 'text' } }],
      },
    ],
  } as ComponentFile['template'],
};

function libraryWith(mentions: boolean): Library {
  return {
    ...base,
    types: [
      {
        id: 'note',
        name: 'Note',
        layerId: 'l',
        layerName: 'L',
        layerColor: '#000000',
        fields: [
          {
            key: 'text',
            label: 'Text',
            type: 'string',
            required: false,
            sources: [],
            ...(mentions ? { mentions: true as const } : {}),
          },
        ],
        component,
        sources: [],
      },
    ],
  } as unknown as Library;
}

const screen: Screen = {
  id: 's',
  name: 'S',
  width: 320,
  height: 80,
  background: '#ffffff',
  instances: [
    {
      id: 'i1',
      typeId: 'note',
      box: { x: 0, y: 0, width: 300, height: 40 },
      values: { text: 'Ping @[ana.souza@example.com] now' },
    },
  ],
} as unknown as Screen;

function draw(library: Library): Viewer {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
  document.body.appendChild(el);
  const viewer = createViewer(el, { measure: approximateMeasurer, library, screen });
  mounted.push(viewer);
  return viewer;
}

const texts = (): string[] =>
  Konva.stages.flatMap((stage) =>
    (stage.find('Text') as Konva.Text[]).map((t) => t.text()),
  );

afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
});

describe('createViewer: mentions', () => {
  it('a screen without any mention keeps its identity', () => {
    const plain = {
      ...screen,
      instances: [{ ...screen.instances[0]!, values: { text: 'no mention' } }],
    } as Screen;
    const el = document.createElement('div');
    document.body.appendChild(el);
    const viewer = createViewer(el, {
      measure: approximateMeasurer,
      library: libraryWith(true),
      screen: plain,
    });
    mounted.push(viewer);
    expect(viewer.screen()).toBe(plain);
  });

  it('a mentions field draws a chip with the email and its initials', () => {
    draw(libraryWith(true));
    const avatars = Konva.stages.flatMap((s) => s.find('.mention-avatar'));
    expect(avatars).toHaveLength(1);
    const initials = Konva.stages.flatMap((s) =>
      s.find('.mention-initials'),
    ) as Konva.Text[];
    expect(initials.map((t) => t.text())).toEqual(['A']);
    expect(texts().join('')).toContain('ana.souza@example.com');
  });

  it('a field without mentions draws the text as given', () => {
    draw(libraryWith(false));
    expect(Konva.stages.flatMap((s) => s.find('.mention-avatar'))).toHaveLength(0);
    expect(texts().join('')).toContain('Ping @[ana.souza@example.com] now');
  });
});
