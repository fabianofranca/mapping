// Stage #4557, OB5: the viewer draws an `object` field's value (`variant`) through dotted `$field`s and a `$switch`
// on `variant.kind`, from the files it already receives: the same texts the engine gives the app and the MCP, and
// another kind draws another text.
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
  formatVersion: 35,
  id: 'objs',
  name: 'Objs',
  version: 1,
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'avatar',
          name: 'Avatar',
          component: 'components/avatar.json',
          fields: [
            {
              key: 'variant',
              type: 'object',
              fields: [
                {
                  key: 'kind',
                  type: 'enum',
                  options: ['initial', 'photo'],
                  default: 'initial',
                },
                { key: 'category', type: 'string' },
                { key: 'label', type: 'string' },
                { key: 'url', type: 'string' },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const text = (value: unknown) => ({
  type: 'text',
  text: value,
  width: 'hug',
  height: 'hug',
  font: { size: 12, lineHeight: 16 },
});

const COMPONENT = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'avatar',
  name: 'Avatar',
  size: { width: 200, height: 100 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'column', gap: 4 },
    children: [
      text({ $field: 'variant.category', default: '' }),
      text({
        $switch: 'variant.kind',
        cases: {
          initial: { $field: 'variant.label', default: '' },
          photo: { $field: 'variant.url', default: '' },
        },
        default: '',
      }),
    ],
  },
};

const library = loadLibrary([
  { path: 'objs.spec.json', text: JSON.stringify(SPEC) },
  { path: 'components/avatar.json', text: JSON.stringify(COMPONENT) },
]);

const VARIANT = { kind: 'initial', category: 'Team', label: 'Ana', url: 'a.png' };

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
      roots: [{ node: { id: 'a', typeId: 'avatar', values, children: [] } }],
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

describe('createViewer: object field', () => {
  it('the library loads with the object type', () => {
    expect(library.types.map((t) => t.id)).toEqual(['avatar']);
  });

  it('draws the inner values by dotted path, switching on variant.kind', () => {
    expect(drawn({ variant: VARIANT }).texts).toEqual(['Team', 'Ana']);
    expect(drawn({ variant: { ...VARIANT, kind: 'photo' } }).texts).toEqual([
      'Team',
      'a.png',
    ]);
  });

  it('an absent object draws the defaults', () => {
    expect(drawn({ variant: null }).texts).toEqual(['', '']);
  });
});
