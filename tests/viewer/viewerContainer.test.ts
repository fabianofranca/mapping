// SC2 (#3934, stage #2473): `classes` in createViewer/update chooses the container classes of the screen computed
// from `source` (compared by content); a ready-made `screen` ignores it and uses its own `Screen.classes`.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import { loadLibrary } from '../../src/model/components/library';
import type { Screen } from '../../src/model/components/screen';
import { type Viewer, type ViewerOptions, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const block = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'block',
  name: 'block',
  size: { width: 40, height: 20 },
  template: { type: 'frame', layout: { type: 'none' } },
} as unknown as ComponentFile;

/** A holder whose only slot pads its row by the platform class: 16 on android, 4 otherwise. */
const holder = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'holder',
  name: 'holder',
  size: { width: 300, height: 80 },
  sizing: { width: 'fill', height: 80 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      {
        type: 'slot',
        anchors: { left: 0, right: 0, top: 0, bottom: 0 },
        layout: {
          type: 'row',
          padding: { $switch: '$container.platform', cases: { android: 16 }, default: 4 },
        },
      },
    ],
  },
} as unknown as ComponentFile;

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'sc',
  name: 'Screen container',
  containerClasses: [
    {
      id: 'platform',
      name: 'Platform',
      classes: [
        { id: 'android', name: 'Android' },
        { id: 'web', name: 'Web' },
      ],
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#1E88E5',
      annotationTypes: [block, holder].map((c) => ({
        id: c.id,
        name: c.id,
        component: `components/${c.id}.json`,
        fields: [],
        sources: [{ system: 'sdui', name: c.id }],
      })),
    },
  ],
  origins: [
    {
      system: 'sdui',
      node: { type: 'type', props: 'props', children: 'children' },
      screen: { width: { path: 'w' }, height: { path: 'h' }, roots: [{ path: 'root' }] },
    },
  ],
};

const library = loadLibrary([
  { path: 'spec.json', text: JSON.stringify(SPEC) },
  ...[block, holder].map((c) => ({
    path: `components/${c.id}.json`,
    text: JSON.stringify(c),
  })),
]);

const source = {
  w: 400,
  h: 600,
  root: { type: 'holder', children: [{ type: 'block' }] },
};

const mounted: Viewer[] = [];

function make(options: ViewerOptions): Viewer {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: 800, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 600, configurable: true });
  document.body.appendChild(el);
  const viewer = createViewer(el, { measure: approximateMeasurer, ...options });
  mounted.push(viewer);
  return viewer;
}

afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const blockX = (viewer: Viewer): number | undefined =>
  viewer.screen()?.instances.find((i) => i.typeId === 'block')?.box.x;

describe('viewer `classes`', () => {
  it('the test library loads without problems', () => {
    expect(library.problems).toEqual([]);
  });

  it('a chosen class reaches the screen computed from source', () => {
    const viewer = make({ library, source, classes: { platform: 'android' } });
    expect(viewer.screen()?.classes).toEqual({ platform: 'android' });
    expect(blockX(viewer)).toBe(16);
    expect(blockX(make({ library, source }))).toBe(4);
  });

  it('update({ classes }) recomputes the screen', () => {
    const viewer = make({ library, source });
    expect(blockX(viewer)).toBe(4);
    viewer.update({ classes: { platform: 'android' } });
    expect(blockX(viewer)).toBe(16);
    viewer.update({ classes: { platform: 'web' } });
    expect(blockX(viewer)).toBe(4);
  });

  it('compares the classes by content, not by identity', () => {
    const onSource = vi.fn();
    const viewer = make({ library, source, classes: { platform: 'android' }, onSource });
    const calls = onSource.mock.calls.length;
    viewer.update({ classes: { platform: 'android' } });
    expect(onSource.mock.calls.length).toBe(calls);
    viewer.update({ classes: { platform: 'web' } });
    expect(onSource.mock.calls.length).toBe(calls + 1);
  });

  it('a ready-made screen ignores the option and keeps its own classes', () => {
    const screen: Screen = {
      id: 's',
      name: 'S',
      width: 400,
      height: 600,
      background: '#FFFFFF',
      classes: { platform: 'web' },
      instances: [],
    };
    const viewer = make({ library, screen, classes: { platform: 'android' } });
    expect(viewer.screen()).toBe(screen);
    viewer.update({ classes: { platform: 'web' } });
    expect(viewer.screen()).toBe(screen);
    expect(viewer.screen()?.classes).toEqual({ platform: 'web' });
  });
});
