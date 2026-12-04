// SC1 (#3933, stage #2473): a screen is its own container. `screenContainer` hands `$container.*` to the
// engine (`layoutScreen` sizing, weight, slot layout and instantiate), `screenClasses` resolves the classes
// of the library's sets, and `Screen.classes` is read and written by the screen JSON.
import { describe, expect, it } from 'vitest';
import type { ComponentFile } from '../../../src/model/components/componentFormat';
import {
  containerFieldValues,
  screenClasses,
  screenContainer,
} from '../../../src/model/components/container';
import { approximateMeasurer } from '../../../src/model/components/instantiate';
import {
  type LayoutNode,
  type LayoutScreen,
  layoutScreen,
} from '../../../src/model/components/layout';
import { loadLibrary } from '../../../src/model/components/library';
import { screenFromSource } from '../../../src/model/components/origin';
import {
  type Screen,
  parseScreen,
  serializeScreen,
} from '../../../src/model/components/screen';
import {
  type SpecContainerClassSet,
  computedClassOf,
} from '../../../src/model/containerClasses';

const WINDOW_SET: SpecContainerClassSet = {
  id: 'window',
  name: 'Window',
  by: 'width',
  classes: [
    { id: 'compact', name: 'Compact', below: 600 },
    { id: 'expanded', name: 'Expanded' },
  ],
};
const TALL_SET: SpecContainerClassSet = {
  id: 'tall',
  name: 'Tall',
  by: 'height',
  classes: [
    { id: 'short', name: 'Short', below: 500 },
    { id: 'long', name: 'Long' },
  ],
};
const PLATFORM_SET: SpecContainerClassSet = {
  id: 'platform',
  name: 'Platform',
  classes: [
    { id: 'android', name: 'Android' },
    { id: 'web', name: 'Web' },
  ],
};
const SETS = [WINDOW_SET, TALL_SET, PLATFORM_SET];

const block: ComponentFile = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'block',
  name: 'block',
  size: { width: 40, height: 20 },
  template: { type: 'frame', layout: { type: 'none' } },
} as ComponentFile;

/** A holder whose only slot pads its row by the window class: 16 in compact, 4 otherwise. */
const holder: ComponentFile = {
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
          padding: {
            $switch: '$container.window',
            cases: { compact: 16 },
            default: 4,
          },
        },
      },
    ],
  },
} as ComponentFile;

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 21,
  id: 'sc',
  name: 'Screen container',
  containerClasses: SETS,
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
      screen: {
        width: { path: 'w' },
        height: { path: 'h' },
        roots: [{ path: 'root' }],
      },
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

const tree: LayoutNode = {
  id: 'h',
  typeId: 'holder',
  values: {},
  children: [{ id: 'b', typeId: 'block', values: {}, children: [] }],
};

function run(width: number, extra: Partial<LayoutScreen> = {}) {
  return layoutScreen(
    {
      id: 's',
      name: 'Screen',
      width,
      height: 600,
      background: '#FFF',
      roots: [{ node: tree }],
      ...extra,
    },
    library,
    approximateMeasurer,
  );
}

const boxOf = (screen: Screen, id: string) => {
  const instance = screen.instances.find((i) => i.id === id);
  if (!instance) throw new Error(`no instance ${id}`);
  return instance.box;
};

it('the test library loads without problems', () => {
  expect(library.problems).toEqual([]);
  expect(library.containerClasses?.map((s) => s.id)).toEqual([
    'window',
    'tall',
    'platform',
  ]);
});

describe('screenContainer', () => {
  it('is the screen size and its classes', () => {
    const screen: Screen = {
      id: 's',
      name: 'S',
      width: 412,
      height: 800,
      background: '#FFF',
      classes: { window: 'compact' },
      instances: [],
    };
    expect(screenContainer(screen)).toEqual({
      width: 412,
      height: 800,
      classes: { window: 'compact' },
    });
  });

  it('a screen without classes has none', () => {
    const screen: Screen = {
      id: 's',
      name: 'S',
      width: 10,
      height: 20,
      background: '#FFF',
      instances: [],
    };
    expect(screenContainer(screen)).toEqual({ width: 10, height: 20, classes: {} });
  });
});

describe('screenClasses', () => {
  it('computes a set by its axis and takes a chosen set from the choice', () => {
    expect(screenClasses(SETS, 412, 800, { platform: 'web' })).toEqual({
      window: 'compact',
      tall: 'long',
      platform: 'web',
    });
    expect(screenClasses(SETS, 900, 400, {})).toEqual({
      window: 'expanded',
      tall: 'short',
    });
  });

  it('drops an undeclared set or class, silently', () => {
    expect(
      screenClasses(SETS, 412, 800, { platform: 'ios', ghost: 'x', window: 'expanded' }),
    ).toEqual({ window: 'compact', tall: 'long' });
  });

  it('no sets, no classes', () => {
    expect(screenClasses([], 412, 800, { platform: 'web' })).toEqual({});
  });
});

describe('layoutScreen reads $container.* (test first: it used the default)', () => {
  it('a 412-wide screen lays the children out with the compact padding', () => {
    const { screen } = run(412);
    expect(boxOf(screen, 'b').x).toBe(16);
    expect(screen.classes).toEqual({ window: 'compact', tall: 'long' });
  });

  it('a 900-wide screen lays them out with the other value', () => {
    const { screen } = run(900);
    expect(boxOf(screen, 'b').x).toBe(4);
    expect(screen.classes).toEqual({ window: 'expanded', tall: 'long' });
  });

  it('carries a chosen set through LayoutScreen.classes', () => {
    const { screen } = run(412, { classes: { platform: 'android', window: 'expanded' } });
    expect(screen.classes).toEqual({
      window: 'compact',
      tall: 'long',
      platform: 'android',
    });
  });
});

describe('screenFromSource', () => {
  const json = {
    w: 412,
    h: 800,
    root: {
      type: 'holder',
      props: {},
      children: [{ type: 'block', props: {}, children: [] }],
    },
  };
  const options = { measure: approximateMeasurer };
  const blockX = (screen: Screen | undefined) =>
    screen === undefined ? undefined : screen.instances.find((i) => i.parentId)?.box.x;

  it('lays out with the screen as the container and carries the chosen classes', () => {
    const result = screenFromSource(library, json, {
      ...options,
      classes: { platform: 'web' },
    });
    expect(result.error).toBeUndefined();
    expect(blockX(result.screen)).toBe(16);
    expect(result.screen?.classes).toEqual({
      window: 'compact',
      tall: 'long',
      platform: 'web',
    });
  });

  it('container none passes nothing: the default applies and the screen has no classes', () => {
    const result = screenFromSource(library, json, {
      ...options,
      classes: { platform: 'web' },
      container: 'none',
    });
    expect(result.error).toBeUndefined();
    expect(blockX(result.screen)).toBe(4);
    expect(result.screen).not.toHaveProperty('classes');
  });
});

describe('Screen.classes in the screen JSON', () => {
  const base: Screen = {
    id: 's',
    name: 'S',
    width: 100,
    height: 200,
    background: '#FFF',
    instances: [],
  };

  it('is written only when non-empty and read back', () => {
    expect(JSON.parse(serializeScreen(base))).not.toHaveProperty('classes');
    expect(JSON.parse(serializeScreen({ ...base, classes: {} }))).not.toHaveProperty(
      'classes',
    );
    const written = JSON.parse(
      serializeScreen({ ...base, classes: { window: 'compact' } }),
    );
    expect(written.classes).toEqual({ window: 'compact' });
    expect(parseScreen(written).classes).toEqual({ window: 'compact' });
    expect(written.formatVersion).toBe(1);
  });

  it('writes classes before instances, so serialize and parse round-trip with the same key order', () => {
    const screen: Screen = { ...base, classes: { window: 'compact' } };
    const text = serializeScreen(screen);
    expect(Object.keys(JSON.parse(text))).toEqual([
      'format',
      'formatVersion',
      'id',
      'name',
      'width',
      'height',
      'background',
      'classes',
      'instances',
    ]);
    expect(serializeScreen(parseScreen(JSON.parse(text)))).toBe(text);
  });

  it('keeps only string to string entries and ignores the rest', () => {
    const raw = JSON.parse(serializeScreen(base));
    const mixed = {
      ...raw,
      classes: { window: 'compact', bad: 3, worse: null, nested: { a: 'b' } },
    };
    expect(parseScreen(mixed).classes).toEqual({ window: 'compact' });
    expect(parseScreen({ ...raw, classes: ['compact'] }).classes).toBeUndefined();
    expect(parseScreen({ ...raw, classes: { bad: 3 } })).not.toHaveProperty('classes');
  });
});

describe('the engine container (SC1 review)', () => {
  it('a class set named like a reserved field never overwrites $container.width or .height', () => {
    const fields = containerFieldValues({
      width: 100,
      height: 200,
      classes: { width: 'compact', height: 'tall' },
    });
    expect(fields['$container.width']).toBe(100);
    expect(fields['$container.height']).toBe(200);
  });

  it('the screen resolves a computed class exactly as computedClassOf does', () => {
    for (const units of [0, 359, 360, 599, 600, 839, 840, 5000]) {
      const resolved = screenClasses([WINDOW_SET], units, units, undefined);
      expect(resolved.window).toBe(computedClassOf(WINDOW_SET, units)?.id);
    }
  });
});
