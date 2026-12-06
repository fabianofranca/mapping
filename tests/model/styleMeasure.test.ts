// Type styles in the measurements (stage #4147, TS4): Fit (`fitMarking`) and the other layout paths read the same
// `$style.name` and icon set the drawing reads (they go through `drawOptions`), so the measured size is the drawn one.
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  createIconPack,
  fitMarking,
  loadSpecComponents,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { drawOptions, componentForDrawing } from '../../src/model/drawingMode';
import { addChip, addStyle, chipProject, chipSpec, SPEC_ID } from './styleFixtures';

const SPEC_FILE = 'specs/styles/styles.spec.json';

// The outer chip hugs its content: a nested `inner` component whose own `sizing` reads `$style.name`, which the
// component node passes on. A measurement that drops the style measures the default branch.
const CHIP = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'chip',
  name: 'chip',
  size: { width: 100, height: 50 },
  sizing: { width: 'hug', height: 'hug' },
  template: {
    type: 'frame',
    layout: { type: 'row', padding: 0 },
    children: [{ type: 'component', id: 'inner' }],
  },
};
const INNER = {
  format: 'mapping-component',
  formatVersion: 4,
  id: 'inner',
  name: 'inner',
  size: { width: 30, height: 20 },
  sizing: { width: { $switch: '$style.name', cases: { Wide: 'hug' }, default: 30 } },
  template: {
    type: 'frame',
    layout: { type: 'none' },
    children: [{ type: 'rect', width: 150, height: 10, fill: '#ffffff' }],
  },
};

const square = { paths: [{ d: 'M0 0h24v24H0z', fill: true }] };
const icons = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { home: square },
};

function catalogOf(): ComponentCatalog {
  const spec = chipSpec((s) => {
    s.icons = 'icons.json';
    s.layers[0].annotationTypes[0].component = 'components/chip.json';
    s.layers[0].annotationTypes.push({
      id: 'inner',
      name: 'Inner',
      component: 'components/inner.json',
      fields: [],
    });
  });
  const texts = new Map<string, string>([
    ['specs/styles/components/chip.json', JSON.stringify(CHIP)],
    ['specs/styles/components/inner.json', JSON.stringify(INNER)],
    ['specs/styles/icons.json', JSON.stringify(icons)],
  ]);
  const loaded = loadSpecComponents(spec, SPEC_FILE, 1, (path) => texts.get(path));
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SPEC_ID, loaded]]);
}

const catalog = catalogOf();

const widthAfterFit = (p: Project): number | undefined =>
  fitMarking(p, catalog, 'M1', approximateMeasurer).markings.find((m) => m.id === 'M1')
    ?.rect.width;

describe('the measurements read the marking style like the drawing', () => {
  const styled = (name: string): Project =>
    addChip(addStyle(chipProject(), 'S1', {}, name), 'A1', { style: 'S1' });

  it('Fit measures the nested component with the style name the drawing passes on', () => {
    expect(widthAfterFit(styled('Wide'))).toBe(150);
    expect(widthAfterFit(styled('Other'))).toBe(30);
    expect(widthAfterFit(addChip(chipProject(), 'A1'))).toBe(30);
  });

  it('the options a measurement builds carry the style and the icon set the drawing reads', () => {
    const p = createIconPack(styled('Wide'), {
      id: 'brand',
      name: 'Brand',
      icons: icons as never,
    });
    const annotation = p.annotations.find((a) => a.id === 'A1')!;
    const mc = catalog.get(SPEC_ID)!.byType.get('chip')!;
    const options = drawOptions(componentForDrawing(p, mc, null, SPEC_ID, annotation));
    expect(options.style).toEqual({ name: 'Wide' });
    expect(options.icons).toBeDefined();
    expect(Object.keys(options.icons!.icons)).toContain('brand:home');
    const plain = drawOptions(componentForDrawing(chipProject(), mc, null, SPEC_ID));
    expect('style' in plain).toBe(false);
    expect('icons' in plain).toBe(true);
  });
});
