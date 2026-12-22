// CL1 (fix round 1 of #5492): the pending defects of F3 to F5 that touch the Material 3 library files.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { resolveSizing } from '../../src/model/components/sizing';
import { gitShowAtHead } from '../support/gitBaseline';
import { drawIn, files } from '../support/material3Library';
import { drawWithItems } from './material3Children';

const catalog = buildCatalog(files);
type Values = Record<string, unknown>;
const draw = (id: string, values: Values, size?: { width: number; height: number }) =>
  drawIn(catalog, findEntry(catalog, id)!, values as never, 'light', size);

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
const named = (root: SceneNode, name: string) => all(root).filter((n) => n.name === name);
const x = (n: SceneNode) => n.transform[4];
const y = (n: SceneNode) => n.transform[5];
const finite = (n: SceneNode) =>
  [n.width, n.height, ...n.transform].every((v) => Number.isFinite(v));

const ITEMS = [
  { image: 'a', label: 'A' },
  { image: 'b', label: 'B' },
  { image: 'c', label: 'C' },
];

// The items are `carousel-item` children (A6 of #5493).
const drawCarousel = (values: Values) =>
  drawWithItems('carousel', values, 'light', { width: 360, height: 205 });

describe('carousel (CL1.2, CL1.5)', () => {
  it('CL1.2: a maxItemWidth of 0 or -8, with and without spacing, lays out finite, positive items', () => {
    for (const maxItemWidth of [0, -8])
      for (const itemSpacing of [0, 8]) {
        const d = drawCarousel({
          items: ITEMS,
          composable: 'HorizontalCenteredHeroCarousel',
          maxItemWidth,
          itemSpacing,
        });
        for (const n of all(d.root))
          expect(finite(n), `${maxItemWidth}/${itemSpacing} ${n.name}`).toBe(true);
        const item = named(d.root, 'item')[0]!;
        expect(item.width).toBeGreaterThan(0);
      }
  });

  it('CL1.2: a preferred width and a spacing of 0 lay out finite items', () => {
    const d = drawCarousel({ items: ITEMS, preferredItemWidth: 0, itemSpacing: 0 });
    for (const n of all(d.root)) expect(finite(n), n.name).toBe(true);
    expect(named(d.root, 'item')[0]!.width).toBeGreaterThan(0);
  });

  it('CL1.5: the strip is inset by `contentPaddingHorizontal` on both sides, not only on the left', () => {
    for (const composable of [
      'HorizontalMultiBrowseCarousel',
      'HorizontalUncontainedCarousel',
      'HorizontalCenteredHeroCarousel',
    ]) {
      const strip = named(
        draw('carousel', { items: ITEMS, composable, contentPaddingHorizontal: 10 }).root,
        'strip',
      )[0]!;
      expect(x(strip)).toBe(10);
      expect(strip.width).toBe(340);
    }
  });
});

describe('top-app-bar heights (CL1.3)', () => {
  const MIN = 24;
  it('an expandedHeight of 0 or -8 gives the minimum height, in the sizing and in the drawing', () => {
    for (const style of ['small', 'center', 'medium', 'large'])
      for (const expandedHeight of [0, -8]) {
        const values = { title: 'T', style, expandedHeight, height: 'wrap' };
        const sized = resolveSizing(
          findEntry(catalog, 'top-app-bar')!.component!,
          values as never,
        );
        expect(sized.height.spec, `${style} ${expandedHeight}`).toBe(MIN);
        const d = draw('top-app-bar', values, { width: 412, height: MIN });
        for (const n of all(d.root)) expect(finite(n)).toBe(true);
      }
  });
  it('a collapsedHeight of 0 or -8 keeps the collapsed row at the minimum', () => {
    for (const collapsedHeight of [0, -8]) {
      const d = draw(
        'top-app-bar',
        { title: 'T', composable: 'LargeTopAppBar', collapsedHeight },
        { width: 412, height: 152 },
      );
      for (const n of all(d.root)) expect(finite(n)).toBe(true);
      expect(d.root.height).toBe(152);
      const row = all(d.root).find((n) => n.height === MIN);
      expect(row, 'a row at the minimum height').toBeDefined();
    }
  });
});

describe('bottom-app-bar contentPaddingVertical (CL1.6)', () => {
  it('a contentPaddingVertical of 4 draws exactly what an empty one draws', () => {
    const ys = (v: Values) =>
      named(
        draw('bottom-app-bar', { floatingActionButton: 'add', ...v }).root,
        'actions',
      ).map(y);
    const empty = draw('bottom-app-bar', { floatingActionButton: 'add' });
    const four = draw('bottom-app-bar', {
      floatingActionButton: 'add',
      contentPaddingVertical: 4,
    });
    const pos = (d: typeof empty) => all(d.root).map((n) => [n.name, y(n), n.height]);
    expect(pos(four)).toEqual(pos(empty));
    expect(ys({ contentPaddingVertical: 4 })).toEqual(ys({}));
  });
});

describe('search-bar elevation nodes (CL1.8)', () => {
  it('the shadow and the tonal overlay of the collapsed bar stay 56 high in a taller marker', () => {
    const values = {
      composable: 'SearchBar',
      height: 'fill',
      shadowElevation: 3,
      tonalElevation: 3,
      containerColor: 'surface',
    };
    for (const height of [64, 120]) {
      const d = draw('search-bar', values, { width: 360, height });
      const nodes = all(d.root).filter(
        (n) => n.visible && /^(shadow level|tonal elevation)/.test(n.name),
      );
      expect(nodes.length).toBeGreaterThan(0);
      for (const n of nodes) {
        expect(n.height, `${n.name} at ${height}`).toBe(56);
        expect(y(n)).toBe(8);
      }
    }
  });
});

describe('navigation bars descriptions (CL1.10)', () => {
  it('write the multiplication sign itself, not the \\u00d7 escape', () => {
    // A4 (#5493): the destinations moved to the item types, so the sign lives in their descriptions now.
    for (const id of ['short-navigation-bar-item', 'navigation-bar-item']) {
      const text = readFileSync(
        `libraries/material3-compose/components/${id}.json`,
        'utf8',
      );
      expect(text).not.toContain('\\u00d7');
      expect(findEntry(catalog, id)!.component!.description).toContain('×');
    }
  });
});

describe('git baseline of the empty-field tests (CL1.9)', () => {
  it('reads a file that HEAD holds, and fails with a clear message for one it does not', () => {
    expect(
      gitShowAtHead('libraries/material3-compose/components/card.json').length,
    ).toBeGreaterThan(100);
    expect(() =>
      gitShowAtHead('libraries/material3-compose/components/no-such-component.json'),
    ).toThrow(/baseline of the empty-field comparison is missing/);
  });
});
