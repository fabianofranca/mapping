// Type styles in the drawing (stage #4147, TS4, decisions 22 to 24): a marking draws the value its style gives to a
// linked field, an override wins, Detach keeps the drawing, an icon of a project pack is `<pack>:<name>`, and a
// project with no styles draws as before.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createDrawingCache,
  createIconPack,
  detachStyle,
  loadSpecComponents,
  setFieldValue,
  type ComponentCatalog,
  type ComponentDrawing,
  type Project,
} from '../../src/model';
import type { IconSet } from '../../src/model/components/icons';
import { walk, type SceneNode } from '../../src/model/components/scene';
import {
  addChip,
  addStyle,
  chipSpec,
  chipProject,
  counter,
  SPEC_ID,
} from './styleFixtures';

const SPEC_FILE = 'specs/styles/styles.spec.json';

const square = { paths: [{ d: 'M0 0h24v24H0z', fill: true }] };
const iconSet = (names: string[]): IconSet =>
  ({
    format: 'mapping-icons',
    formatVersion: 4,
    viewBox: [24, 24],
    icons: Object.fromEntries(names.map((n) => [n, square])),
  }) as unknown as IconSet;

const CHIP = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'chip',
  name: 'chip',
  size: { width: 100, height: 50 },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [
      { type: 'rect', name: 'bar', width: 100, height: 10, fill: { $field: 'tint' } },
      { type: 'icon', name: { $field: 'glyph' }, width: 20, height: 20 },
    ],
  },
};

function catalogOf(): ComponentCatalog {
  const spec = chipSpec((s) => {
    s.icons = 'icons.json';
    s.layers[0].annotationTypes[0].component = 'components/chip.json';
  });
  const texts = new Map<string, string>([
    ['specs/styles/components/chip.json', JSON.stringify(CHIP)],
    ['specs/styles/icons.json', JSON.stringify(iconSet(['home', 'star']))],
  ]);
  const loaded = loadSpecComponents(spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

function draw(p: Project): ComponentDrawing {
  const drawing = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('M1');
  if (drawing === undefined) throw new Error('no drawing');
  return drawing;
}

const named = (d: ComponentDrawing, name: string): SceneNode | undefined =>
  [...walk(d.root)].find((n) => n.name === name);

const barColor = (d: ComponentDrawing): string | undefined => {
  const fill = named(d, 'bar')?.fills[0];
  return fill?.type === 'solid' ? fill.color : undefined;
};

const iconNode = (d: ComponentDrawing): SceneNode | undefined =>
  [...walk(d.root)].find(
    (n) => n.type === 'group' && n.name !== d.root.name && n.name !== '',
  );

describe('a marking with a style', () => {
  const styled = (): Project =>
    addChip(addStyle(chipProject(), 'S1', { tint: '#AABBCC', glyph: 'star' }), 'A1', {
      style: 'S1',
    });

  it('draws the style color and the style icon in the linked fields it stores empty', () => {
    const d = draw(styled());
    expect(barColor(d)).toBe('#AABBCC');
    expect(iconNode(d)?.name).toBe('star');
    expect(d.warnings).toEqual([]);
  });

  it('an override (a stored non-empty value) wins over the style', () => {
    const d = draw(setFieldValue(styled(), 'A1', 'tint', '#010203'));
    expect(barColor(d)).toBe('#010203');
    expect(iconNode(d)?.name).toBe('star');
  });

  it('Detach keeps the drawing identical', () => {
    const before = draw(styled());
    const after = draw(detachStyle(styled(), 'A1', { newId: counter('N') }));
    expect(barColor(after)).toBe(barColor(before));
    expect(iconNode(after)?.name).toBe(iconNode(before)?.name);
    expect(after.root).toEqual(before.root);
  });

  it('a style change redraws the marking', () => {
    const p = styled();
    const cache = createDrawingCache();
    const first = cache(p, catalog, approximateMeasurer, 0).get('M1');
    const next = addStyle(chipProject(), 'S1', { tint: '#334455' });
    const moved = cache(
      addChip(next, 'A1', { style: 'S1' }),
      catalog,
      approximateMeasurer,
      0,
    );
    expect(moved.get('M1')).not.toBe(first);
  });
});

describe('icon packs in the drawing', () => {
  const withPack = (): Project =>
    createIconPack(chipProject(), {
      id: 'brand',
      name: 'Brand',
      icons: iconSet(['logo']),
    });

  it('<pack>:<name> draws the pack icon', () => {
    const p = addChip(withPack(), 'A1');
    const d = draw(setFieldValue(p, 'A1', 'glyph', 'brand:logo'));
    expect(iconNode(d)?.name).toBe('brand:logo');
    expect(d.warnings.map((w) => w.text)).not.toContain('unknown icon: brand:logo');
  });

  it('an icon the pack does not have draws the placeholder with the warning', () => {
    const p = setFieldValue(addChip(withPack(), 'A1'), 'A1', 'glyph', 'brand:nope');
    const d = draw(p);
    expect(d.warnings.map((w) => w.text)).toContain('unknown icon: brand:nope');
    expect(iconNode(d)).toBeUndefined();
  });

  it('a pack that does not exist draws the placeholder with the warning', () => {
    const p = setFieldValue(addChip(chipProject(), 'A1'), 'A1', 'glyph', 'ghost:logo');
    expect(draw(p).warnings.map((w) => w.text)).toContain('unknown icon: ghost:logo');
  });

  it('a plain name still resolves in the library set', () => {
    const p = setFieldValue(addChip(withPack(), 'A1'), 'A1', 'glyph', 'home');
    expect(iconNode(draw(p))?.name).toBe('home');
  });
});

describe('a project with no styles', () => {
  it('draws the stored values as before', () => {
    let p = addChip(chipProject(), 'A1');
    p = setFieldValue(p, 'A1', 'tint', '#445566');
    p = setFieldValue(p, 'A1', 'glyph', 'home');
    const d = draw(p);
    expect(barColor(d)).toBe('#445566');
    expect(iconNode(d)?.name).toBe('home');
    expect(d.warnings).toEqual([]);
  });

  it('an empty linked field draws the field default and no style is read', () => {
    expect(barColor(draw(addChip(chipProject(), 'A1')))).toBe('#112233');
  });
});
