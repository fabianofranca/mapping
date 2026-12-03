// CF6: the effective mode of each marking picks the drawing tokens; switching the mode (of the project or
// of the container) redraws without reloading the catalog.
import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  loadSpecComponents,
  parseSpec,
  setContainerDrawingMode,
  setProjectDrawingMode,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';
import {
  COMPONENTS,
  SPEC_FILE,
  SPEC_ID,
  componentProject,
  testSpec,
} from './componentFixtures';

const TOKEN_COMPONENT = {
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

function tokenCatalog(): ComponentCatalog {
  const spec = {
    ...testSpec(),
    formatVersion: 15,
    tokens: {
      modes: ['light', 'dark'],
      values: { bg: { light: '#ffffff', dark: '#111111' } },
    },
  };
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

function withText(id: string, containerId = 'I1'): Project {
  return addComponentMarking(
    componentProject(),
    tokenCatalog(),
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

function fillOf(p: Project, catalog: ComponentCatalog, id: string): unknown {
  const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get(id);
  return drawing?.root.fills[0];
}

describe('drawing mode in the drawing of markings', () => {
  it("without a mode, the specialization's first mode; with a mode, its tokens", () => {
    const catalog = tokenCatalog();
    const p = withText('T1');
    const light = JSON.stringify(fillOf(p, catalog, 'T1'));
    expect(light).toContain('#ffffff');
    const dark = JSON.stringify(
      fillOf(setProjectDrawingMode(p, { mode: 'dark' }), catalog, 'T1'),
    );
    expect(dark).toContain('#111111');
  });

  it("the container that sets the mode beats the project's", () => {
    const catalog = tokenCatalog();
    let p = setProjectDrawingMode(withText('T1'), { mode: 'dark' });
    p = setContainerDrawingMode(p, 'I1', { mode: 'light' });
    expect(JSON.stringify(fillOf(p, catalog, 'T1'))).toContain('#ffffff');
  });

  it('an undeclared mode falls back to the first mode', () => {
    const catalog = tokenCatalog();
    const p = setProjectDrawingMode(withText('T1'), { mode: 'solar' });
    expect(JSON.stringify(fillOf(p, catalog, 'T1'))).toContain('#ffffff');
  });

  it('switching the mode redraws only through the cache, with no new catalog, and the same mode reuses', () => {
    const catalog = tokenCatalog();
    const cache = createDrawingCache();
    const p = withText('T1');
    const first = cache(p, catalog, approximateMeasurer, 0).get('T1');
    const dark = cache(
      setProjectDrawingMode(p, { mode: 'dark' }),
      catalog,
      approximateMeasurer,
      0,
    ).get('T1');
    expect(dark).not.toBe(first);
    const again = cache(
      setProjectDrawingMode(setProjectDrawingMode(p, { mode: 'dark' }), { mode: 'dark' }),
      catalog,
      approximateMeasurer,
      0,
    ).get('T1');
    expect(again).toBe(dark);
  });
});

// PM2 (decisions 8 and 11 of #3438): a frame that pins a drawing mode changes nothing in how the drawing is read:
// Arrange, the measured size and the drawing agree, and the drawing cache keys stay as they are.
describe('a pinned frame: Arrange, measurement and the drawing agree', () => {
  const PIN_SPEC = {
    format: 'mapping-spec',
    formatVersion: 28,
    id: 'pin',
    name: 'Pin',
    version: 1,
    tokens: {
      axes: { theme: ['light', 'dark'] },
      values: { pad: { $axis: 'theme', light: 4, dark: 12 } },
    },
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'panel',
            name: 'Panel',
            component: 'components/panel.json',
            fields: [],
            slots: [{ id: 'content', name: 'Content', accepts: ['leaf'] }],
          },
          {
            id: 'plain',
            name: 'Plain',
            component: 'components/plain.json',
            fields: [],
            slots: [{ id: 'content', name: 'Content', accepts: ['leaf'] }],
          },
          { id: 'leaf', name: 'Leaf', component: 'components/leaf.json', fields: [] },
          { id: 'hugbox', name: 'Hug', component: 'components/hugbox.json', fields: [] },
        ],
      },
    ],
  };
  const comp = (id: string, size: object, template: object) => ({
    format: 'mapping-component',
    formatVersion: 4,
    id,
    name: id,
    size,
    template,
  });
  const slot = {
    type: 'slot',
    id: 'content',
    anchors: { left: 0, right: 0, top: 0, bottom: 0 },
    layout: { type: 'row', padding: { $token: 'pad' } },
  };
  const panel = (pin: object | undefined) =>
    comp(
      pin === undefined ? 'plain' : 'panel',
      { width: 200, height: 100 },
      {
        type: 'frame',
        layout: { type: 'none' },
        ...(pin === undefined ? {} : { drawingMode: pin }),
        children: [slot],
      },
    );
  const FILES: Record<string, object> = {
    'components/panel.json': panel({ theme: 'dark' }),
    'components/plain.json': panel(undefined),
    'components/leaf.json': comp(
      'leaf',
      { width: 20, height: 20 },
      { type: 'frame', layout: { type: 'none' }, fill: '#ff0000', children: [] },
    ),
    // the root hugs a frame pinned to dark that hugs its padding (12 each side in dark, 4 in light)
    'components/hugbox.json': {
      ...comp(
        'hugbox',
        { width: 10, height: 10 },
        {
          type: 'frame',
          layout: { type: 'row' },
          width: 'hug',
          height: 'hug',
          children: [
            {
              type: 'frame',
              name: 'box',
              layout: { type: 'row', padding: { $token: 'pad' } },
              width: 'hug',
              height: 'hug',
              drawingMode: { theme: 'dark' },
              children: [{ type: 'rect', width: 10, height: 10 }],
            },
          ],
        },
      ),
      sizing: { width: 'hug', height: 'hug' },
    },
  };

  function setup(): { catalog: ComponentCatalog; base: Project } {
    const parsed = parseSpec(PIN_SPEC);
    if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
    const loaded = loadSpecComponents(
      parsed.spec,
      'specs/pin/pin.spec.json',
      1,
      (path) => {
        const file = FILES[path.replace('specs/pin/', '')];
        return file === undefined ? undefined : JSON.stringify(file);
      },
    );
    if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
    let n = 0;
    const applied = applySpecialization(emptyProject(), parsed.spec, {
      newId: () => `LS${++n}`,
      packageSpecName: 'pin.spec.json',
    });
    return {
      catalog: new Map([['pin', loaded]]),
      base: addContainer(applied, { id: 'I1', file: 'a.png', width: 400, height: 300 }),
    };
  }
  const { catalog, base } = setup();

  const add = (
    p: Project,
    id: string,
    typeId: string,
    rect?: { x: number; y: number; width: number; height: number },
    parentId: string | null = null,
  ): Project => {
    const after = addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId,
        specId: 'pin',
        typeId,
        ...(rect === undefined ? {} : { rect }),
      },
      approximateMeasurer,
    );
    return layoutAfterOperation(p, after, catalog, approximateMeasurer).project;
  };
  const rectOf = (p: Project, id: string) => p.markings.find((m) => m.id === id)?.rect;
  const box = { x: 0, y: 0, width: 200, height: 100 };

  it('Arrange places a slot child with the pinned padding, the project staying in light', () => {
    let pinned = add(base, 'P', 'panel', box);
    pinned = add(pinned, 'K', 'leaf', undefined, 'P');
    expect(rectOf(pinned, 'K')).toMatchObject({ x: 12, y: 12 });
    // the same slot with no pin reads the space's `light`
    let plain = add(base, 'P', 'plain', box);
    plain = add(plain, 'K', 'leaf', undefined, 'P');
    expect(rectOf(plain, 'K')).toMatchObject({ x: 4, y: 4 });
  });

  it('a pin to dark reads dark whatever the space: the space in dark gives the same placement', () => {
    let pinned = setProjectDrawingMode(add(base, 'P', 'panel', box), { theme: 'dark' });
    pinned = add(pinned, 'K', 'leaf', undefined, 'P');
    expect(rectOf(pinned, 'K')).toMatchObject({ x: 12, y: 12 });
  });

  it('the measured size is the drawn size: a pinned frame that hugs its padding', () => {
    const p = add(base, 'H', 'hugbox');
    // measured at creation (no rect): 10 + 2 × 12, the dark `pad`, in a project in light
    expect(rectOf(p, 'H')).toMatchObject({ width: 34, height: 34 });
    const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('H');
    expect(drawing?.root.width).toBe(34);
    expect(drawing?.root.height).toBe(34);
  });

  it('the cache keys do not change: the same inputs return the same drawing, a mode switch redraws', () => {
    const cache = createDrawingCache();
    const p = add(base, 'H', 'hugbox');
    const first = cache(p, catalog, approximateMeasurer, 0).get('H');
    expect(cache(p, catalog, approximateMeasurer, 0).get('H')).toBe(first);
    const dark = setProjectDrawingMode(p, { theme: 'dark' });
    const second = cache(dark, catalog, approximateMeasurer, 0).get('H');
    expect(second).not.toBe(first);
    // pinned either way: the drawn size is the same
    expect(second?.root.width).toBe(34);
  });
});
