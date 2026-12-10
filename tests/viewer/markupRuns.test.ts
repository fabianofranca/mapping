// B3 of #4300 (workstream B, #4558): the viewer draws a `markup` run item through the library it loaded. The viewer
// gets its library from `loadLibrary` (`loadLibraryFromUrl` ends there), which attaches the inline formats to every
// component, so the scene it draws for a tagged text holds the same runs the app's scene does.
import Konva from 'konva';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installFakeCanvas } from '../canvas/harness';
import { loadSpecComponents } from '../../src/model/componentCatalog';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { loadLibrary } from '../../src/model/components/library';
import { walk, type TextNode } from '../../src/model/components/scene';
import { parseSpecText } from '../../src/model';
import { ScreenRenderer } from '../../src/canvas/components/screenRenderer';
import { type Viewer, createViewer } from '../../viewer';

beforeAll(() => installFakeCanvas());

const SPEC = {
  format: 'mapping-spec',
  formatVersion: 40,
  id: 'lib',
  name: 'Lib',
  version: 1,
  icons: 'icons.json',
  inlineFormats: [
    {
      id: 'html',
      entities: true,
      tags: {
        b: { style: { weight: 700 } },
        img: { icon: { icon: 'star', size: 16 } },
      },
    },
  ],
  layers: [
    {
      id: 'l',
      name: 'L',
      color: '#112233',
      annotationTypes: [
        {
          id: 'decorated-text',
          name: 'Decorated text',
          component: 'components/decorated-text.json',
          fields: [{ key: 'body', type: 'string' }],
        },
      ],
    },
  ],
};

const ICONS = {
  format: 'mapping-icons',
  formatVersion: 1,
  viewBox: [24, 24],
  icons: { star: { paths: [{ d: 'M0 0L24 24' }] } },
};

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'decorated-text',
  name: 'Decorated text',
  size: { width: 200, height: 40 },
  template: {
    type: 'frame',
    layout: { type: 'column' },
    children: [
      {
        type: 'text',
        width: 180,
        height: 'hug',
        runs: [{ markup: { $field: 'body' }, format: 'html' }],
        font: { size: 12, lineHeight: 16 },
      },
    ],
  },
};

const FILES = [
  { path: 'lib.spec.json', text: JSON.stringify(SPEC) },
  { path: 'icons.json', text: JSON.stringify(ICONS) },
  { path: 'components/decorated-text.json', text: JSON.stringify(COMPONENT) },
];

const BODY = 'Read <b>the terms</b> <img>';

/** The runs of the first text node `instantiate` draws for the component (what both scenes are built from). */
function runsOf(component: Parameters<typeof instantiate>[0]): unknown[] {
  const options = { measure: approximateMeasurer };
  const values = { body: BODY };
  const { height } = measureComponent(
    component,
    values,
    { width: 200, height: null },
    options,
  );
  const { root } = instantiate(
    component,
    values,
    { x: 0, y: 0, width: 200, height },
    options,
  );
  const text = [...walk(root)].find((n): n is TextNode => n.type === 'text');
  return [...(text?.runs ?? [])];
}

const mounted: Viewer[] = [];
afterEach(() => {
  for (const viewer of mounted.splice(0)) viewer.dispose();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('the viewer draws a markup item', () => {
  it('the viewer library draws the same runs as the app catalog load', () => {
    const library = loadLibrary(FILES);
    const viaViewer = runsOf(library.types[0]!.component!);
    const parsed = parseSpecText(FILES[0]!.text);
    if (!parsed.ok) throw new Error('invalid spec');
    const texts = new Map(FILES.map((f) => [`lib/${f.path}`, f.text]));
    const loaded = loadSpecComponents(parsed.spec, 'lib/lib.spec.json', 1, (p) =>
      texts.get(p),
    );
    const viaApp = runsOf(loaded.byType.get('decorated-text')!);
    expect(viaViewer).toEqual(viaApp);
    expect(
      viaViewer.some((run) => (run as Record<string, unknown>).fontWeight === 700),
    ).toBe(true);
    expect(viaViewer.some((run) => 'icon' in (run as object))).toBe(true);
  });

  it('the viewer scene holds the tagged text (bold words), not the raw markup', () => {
    const spy = vi.spyOn(ScreenRenderer.prototype, 'update');
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 400, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: 300, configurable: true });
    document.body.appendChild(el);
    const viewer = createViewer(el, {
      measure: approximateMeasurer,
      library: loadLibrary(FILES),
      screen: {
        id: 's',
        name: 'S',
        width: 300,
        height: 200,
        background: '#ffffff',
        instances: [
          {
            id: 'i1',
            typeId: 'decorated-text',
            box: { x: 10, y: 10, width: 200, height: 40 },
            values: { body: BODY },
          },
        ],
      },
    });
    mounted.push(viewer);
    const renderer = spy.mock.contexts[0] as ScreenRenderer;
    spy.mockRestore();
    const group = renderer.nodeOf('i1') as Konva.Group;
    const drawn = group
      .find('Text')
      .map((node) => (node as Konva.Text).text())
      .join('|');
    expect(drawn).not.toContain('<b>');
    expect(drawn).toContain('the terms');
  });
});
