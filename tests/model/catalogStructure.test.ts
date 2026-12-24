// Decision 17 of stage #3300: the Catalog draws three sample blocks in an empty layout container.
import { describe, expect, it } from 'vitest';
import {
  buildCatalog,
  drawEntry,
  exampleDrawing,
  findEntry,
  fittedSize,
} from '../../src/model/catalog';
import { addSampleBlocks, structureContent } from '../../src/model/catalogStructure';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { parseComponent } from '../../src/model/components/parseComponent';
import { type SceneNode, walk } from '../../src/model/components/scene';
import { files } from '../support/material3Library';

const catalog = buildCatalog(files);
const measure = approximateMeasurer;

function samples(root: SceneNode): SceneNode[] {
  return [...walk(root)].filter((n) => n.name === 'sample' && n.type === 'unknown');
}

function draw(id: string, values: Record<string, string | number> = {}) {
  const entry = findEntry(catalog, id);
  if (entry === undefined) throw new Error(`no ${id}`);
  const preview = { ...(entry.previewValues ?? {}), ...values };
  const size = fittedSize(entry, preview, measure);
  const drawing = exampleDrawing(
    catalog,
    { ...entry, previewValues: preview },
    undefined,
    measure,
  );
  return { entry, size, root: drawing?.root as SceneNode };
}

function absolute(root: SceneNode, nodes: SceneNode[]) {
  // The samples hang from the frame that holds the slot: sum the translations down the tree.
  const out = new Map<string, { x: number; y: number }>();
  const visit = (n: SceneNode, ox: number, oy: number) => {
    const x = ox + n.transform[4];
    const y = oy + n.transform[5];
    out.set(n.id, { x, y });
    if ('children' in n) for (const c of n.children) visit(c, x, y);
  };
  visit(root, 0, 0);
  return nodes.map((n) => ({ ...out.get(n.id)!, width: n.width, height: n.height }));
}

describe('structure preview of empty layout containers', () => {
  const CONTAINERS = [
    'surface',
    'box',
    'row',
    'column',
    'lazy-row',
    'lazy-vertical-grid',
    'flow-row',
  ];

  it.each(CONTAINERS)('%s has three 48 × 32 sample slot blocks', (id) => {
    const { root } = draw(id);
    const found = samples(root);
    expect(found).toHaveLength(3);
    for (const node of found) {
      expect(node.type === 'unknown' && node.sourceType).toBe('slot');
      expect([node.width, node.height]).toEqual([48, 32]);
    }
  });

  it('horizontal-pager samples are pages as wide as the pager (#5569)', () => {
    const found = samples(draw('horizontal-pager').root);
    expect(found.map((n) => [n.width, n.height])).toEqual(Array(3).fill([360, 32]));
  });

  it('lays them out in a row, a column and a grid', () => {
    const row = absolute(draw('row').root, samples(draw('row').root));
    expect(new Set(row.map((b) => b.y)).size).toBe(1);
    expect(new Set(row.map((b) => b.x)).size).toBe(3);
    const column = absolute(draw('column').root, samples(draw('column').root));
    expect(new Set(column.map((b) => b.x)).size).toBe(1);
    expect(new Set(column.map((b) => b.y)).size).toBe(3);
    const grid = absolute(
      draw('lazy-vertical-grid').root,
      samples(draw('lazy-vertical-grid').root),
    );
    expect(new Set(grid.map((b) => b.x)).size).toBeGreaterThan(1);
  });

  it('a hugging slot grows to hold them', () => {
    const { size } = draw('row');
    expect(size.height).toBeGreaterThanOrEqual(32);
    expect(draw('column').size.height).toBeGreaterThanOrEqual(3 * 32);
  });

  it('puts the row blocks `horizontalArrangementSpacedBy` apart', () => {
    for (const spacing of [8, 24]) {
      const { root } = draw('row', { horizontalArrangementSpacedBy: spacing });
      const [a, b] = absolute(root, samples(root));
      expect(b!.x - (a!.x + a!.width)).toBe(spacing);
    }
  });

  it('scaffold draws sample blocks in its column slots (library version 24), none in the absolute ones', () => {
    const { root } = draw('scaffold');
    expect(samples(root).length).toBeGreaterThan(0);
  });

  it.each(['switch', 'swipe-to-dismiss', 'lazy-column', 'pull-to-refresh'])(
    '%s draws as before',
    (id) => {
      expect(samples(draw(id).root)).toHaveLength(0);
    },
  );

  it('top-app-bar draws sample blocks only in its `actions` row slot', () => {
    // B3 (#5565): the two `actionIcon` fields became icon-button children of the `actions` slot.
    const { root } = draw('top-app-bar');
    expect(samples(root)).toHaveLength(3);
  });

  it('bottom-sheet draws sample blocks in its `content` slot, empty since its items are children', () => {
    // A6 (#5493): the `items` table became list-item children of `content`.
    expect(samples(draw('bottom-sheet').root)).toHaveLength(3);
  });

  it('bottom-app-bar draws sample blocks only in its `actions` row slot', () => {
    // B2 (#5564): the four `actionIcon` fields became icon-button children of the `actions` slot.
    const { root } = draw('bottom-app-bar');
    expect(samples(root)).toHaveLength(3);
  });

  it('a marking on the canvas has no blocks', () => {
    const row = findEntry(catalog, 'row')!;
    const { root } = instantiate(
      row.component!,
      row.previewValues ?? {},
      { x: 0, y: 0, width: 380, height: 48 },
      { measure },
    );
    expect(samples(root)).toHaveLength(0);
  });
});

describe('structure preview off (children drawn by the caller)', () => {
  it('drawEntry adds no blocks to an empty layout container when asked not to', () => {
    const column = findEntry(catalog, 'column')!;
    const values = column.previewValues ?? {};
    const size = fittedSize(column, values, measure);
    const on = drawEntry(column, values, measure, size);
    const off = drawEntry(column, values, measure, size, undefined, { structure: false });
    expect(samples(on!.root).length).toBeGreaterThan(0);
    expect(samples(off!.root)).toHaveLength(0);
  });
});

// A `"fill"` itemSize in a slot whose main axis hugs has no extent to give: the sample blocks keep their own size,
// as the materialized layout does (`layoutChildren` decides it for every caller).
describe('structure preview of a hugging pager slot', () => {
  const component = parseComponent({
    format: 'mapping-component',
    formatVersion: 4,
    id: 'hug-pager',
    name: 'Hug pager',
    size: { width: 120, height: 60 },
    sizing: { width: 'hug', height: 'hug' },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'slot',
          id: 'items',
          anchors: { left: 0, right: 0, top: 0, bottom: 0 },
          layout: { type: 'row', gap: 8, padding: 0, itemSize: 'fill' },
        },
      ],
    },
  });

  it('keeps each block at its own width', () => {
    if (!component.ok) throw new Error(component.errors.join('\n'));
    const parsed = component.component;
    const box = { x: 0, y: 0, width: 120, height: 60 };
    const content = structureContent(parsed, {}, box, measure);
    expect(content).toBeDefined();
    const size = content!.get('items')!;
    const sized = { x: 0, y: 0, width: size.width, height: size.height };
    const { root } = instantiate(parsed, {}, sized, { measure, slotContent: content });
    const blocks = samples(addSampleBlocks(root, parsed, {}, content!));
    expect(blocks.map((b) => b.width)).toEqual([48, 48, 48]);
  });
});
