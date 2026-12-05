// FC4 (#3588, decisions 17 to 19): the sheet of a library's components, in the model. The cells are the
// Catalog's own drawings; the layout is pure (boxes, labels, pages) and pinned here.
import { describe, expect, it } from 'vitest';
import { buildCatalog, findEntry, type Catalog } from '../../src/model/catalog';
import {
  SHEET,
  SHEET_MAX_CELLS,
  cellLabel,
  labelColorOn,
  layoutSheet,
  sheetBackground,
  sheetCells,
  sheetPageNodes,
  type SheetCell,
} from '../../src/model/catalogSheet';
import { approximateMeasurer } from '../../src/model/components/instantiate';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../support/screenLibraries';

const lib = (id: string): ScreenLibrary => SCREEN_LIBRARIES.find((l) => l.id === id)!;
const ui = buildCatalog(libraryFiles(lib('ui')));
const blocks = buildCatalog(libraryFiles(lib('blocks')));
const measure = approximateMeasurer;

describe('the layout constants of the sheet (decision 18)', () => {
  it('are the ones of the decision', () => {
    expect(SHEET).toMatchObject({
      cellMax: 360,
      cellMinWidth: 120,
      labelHeight: 20,
      labelFontSize: 12,
      gutter: 24,
      margin: 24,
      pageMax: 1568,
      maxColumns: 8,
    });
    expect(SHEET_MAX_CELLS).toBe(60);
  });
});

describe('layoutSheet', () => {
  const sizes = [
    { width: 200, height: 100 },
    { width: 400, height: 200 },
    { width: 50, height: 50 },
  ];

  it('pins the boxes of three cells of different sizes in two columns', () => {
    const layout = layoutSheet(sizes, { columns: 2 });
    expect(layout.columns).toBe(2);
    expect(layout.pages).toHaveLength(1);
    const [page] = layout.pages;
    expect(page).toMatchObject({ page: 1, width: 792, height: 342 });
    const byIndex = (i: number) => page!.placements.find((p) => p.index === i)!;
    // A fits as it is; B (400 wide) is scaled down to fit 360; C gets the minimum width of the box.
    expect(byIndex(0)).toMatchObject({
      box: { x: 24, y: 44, width: 200, height: 100 },
      label: { x: 24, y: 24, width: 200, height: 20 },
      scale: 1,
    });
    expect(byIndex(1)).toMatchObject({
      box: { x: 408, y: 44, width: 360, height: 180 },
      label: { x: 408, y: 24, width: 360, height: 20 },
      scale: 0.9,
    });
    expect(byIndex(2)).toMatchObject({
      box: { x: 24, y: 268, width: 120, height: 50 },
      label: { x: 24, y: 248, width: 120, height: 20 },
      scale: 1,
    });
  });

  it('multiplies the drawing by the zoom and keeps the constants in pixels', () => {
    const layout = layoutSheet([{ width: 100, height: 50 }], { zoom: 2 });
    const placement = layout.pages[0]!.placements[0]!;
    expect(placement.box).toMatchObject({ width: 200, height: 100 });
    expect(placement.scale).toBe(1);
    expect(placement.drawScale).toBe(2);
    // The cap is in pixels: a cell that the zoom makes larger than 360 is shrunk back.
    const big = layoutSheet([{ width: 300, height: 100 }], { zoom: 4 }).pages[0]!
      .placements[0]!;
    expect(big.box.width).toBe(360);
    expect(big.scale).toBe(0.3);
    expect(big.drawScale).toBeCloseTo(1.2, 10);
  });

  it('fits as many columns as a page of 1568 pixels holds, or the forced ones', () => {
    const cells = Array.from({ length: 9 }, () => ({ width: 100, height: 40 }));
    // The columns are 120 wide: (1568 - 48 + 24) / (120 + 24) = 10.7, so 10 fit; 9 cells use 9.
    expect(layoutSheet(cells, {}).columns).toBe(9);
    expect(layoutSheet(cells, { columns: 3 }).columns).toBe(3);
    const wide = Array.from({ length: 9 }, () => ({ width: 360, height: 40 }));
    // 360-wide columns: (1568 - 48 + 24) / 384 = 4.
    expect(layoutSheet(wide, {}).columns).toBe(4);
    // More columns than fit are cut to what fits, and it says so.
    const forced = layoutSheet(wide, { columns: 8 });
    expect(forced.columns).toBe(4);
    expect(forced.columnsReduced).toBe(true);
  });

  it('never makes a page taller or wider than 1568 pixels, with at least one row', () => {
    const tall = Array.from({ length: 30 }, () => ({ width: 360, height: 360 }));
    const layout = layoutSheet(tall, {});
    expect(layout.pages.length).toBeGreaterThan(1);
    for (const page of layout.pages) {
      expect(page.width).toBeLessThanOrEqual(1568);
      expect(page.height).toBeLessThanOrEqual(1568);
      expect(page.placements.length).toBeGreaterThan(0);
    }
  });

  it('puts every cell of a 60-cell request on exactly one page', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      width: 40 + i * 7,
      height: 30 + ((i * 13) % 300),
    }));
    for (const options of [{}, { columns: 1 }, { columns: 2 }, { zoom: 2 }]) {
      const layout = layoutSheet(many, options);
      const seen = layout.pages.flatMap((p) => p.placements.map((q) => q.index));
      expect([...seen].sort((a, b) => a - b)).toEqual(many.map((_, i) => i));
      layout.pages.forEach((p, i) => expect(p.page).toBe(i + 1));
    }
  });

  it('gives an empty sheet one empty page', () => {
    const layout = layoutSheet([], {});
    expect(layout.pages).toHaveLength(1);
    expect(layout.pages[0]!.placements).toEqual([]);
  });
});

describe('cellLabel', () => {
  const wide = (text: string) => ({ width: text.length * 7, height: 14 }) as never;
  const measurer = ((text: string) => wide(text)) as typeof measure;

  it('is `<n> <type id>`, plus the example or the option', () => {
    expect(cellLabel({ n: 3, typeId: 'button' }, 1000, measurer)).toBe('3 button');
    expect(
      cellLabel({ n: 12, typeId: 'button', example: 'With icon' }, 1000, measurer),
    ).toBe('12 button · With icon');
    expect(cellLabel({ n: 1, typeId: 'button', option: 'ghost' }, 1000, measurer)).toBe(
      '1 button · ghost',
    );
  });

  it('is cut with an ellipsis at the width of the box', () => {
    const label = cellLabel(
      { n: 1, typeId: 'button', example: 'A very long example name' },
      100,
      measurer,
    );
    expect(label.endsWith('…')).toBe(true);
    expect(label.length * 7).toBeLessThanOrEqual(100);
    expect(label.startsWith('1 button')).toBe(true);
  });
});

describe('sheetCells', () => {
  const typeNames = (cells: readonly SheetCell[]) => cells.map((c) => c.typeId);

  it('draws one cell per listed type, its preview, numbered from 1', () => {
    const { cells, notDrawn } = sheetCells(
      ui,
      { items: [{ typeId: 'button' }, { typeId: 'text' }, { typeId: 'divider' }] },
      measure,
    );
    expect(notDrawn).toEqual([]);
    expect(typeNames(cells)).toEqual(['button', 'text', 'divider']);
    expect(cells.map((c) => c.n)).toEqual([1, 2, 3]);
    for (const cell of cells) {
      expect(cell.width).toBeGreaterThan(0);
      expect(cell.height).toBeGreaterThan(0);
    }
  });

  it('adds the examples of the type after its preview with `examples: "all"`', () => {
    const entry = findEntry(ui, 'button')!;
    const { cells } = sheetCells(
      ui,
      { items: [{ typeId: 'button' }, { typeId: 'text' }], examples: 'all' },
      measure,
    );
    const buttons = cells.filter((c) => c.typeId === 'button');
    expect(buttons).toHaveLength(1 + entry.examples.length);
    expect(buttons.slice(1).map((c) => c.example)).toEqual(
      entry.examples.map((e) => e.name),
    );
    // The type's cells are together, in order, before the next type.
    expect(cells.findIndex((c) => c.typeId === 'text')).toBe(buttons.length);
  });

  it('draws `{ type, values }` as one cell with those values over the preview values', () => {
    const plain = sheetCells(ui, { items: [{ typeId: 'button' }] }, measure).cells[0]!;
    const { cells } = sheetCells(
      ui,
      { items: [{ typeId: 'button', values: { variant: 'ghost' } }] },
      measure,
    );
    expect(cells).toHaveLength(1);
    expect(cells[0]!.values).toEqual({ variant: 'ghost' });
    expect(JSON.stringify(cells[0]!.drawing.root)).not.toBe(
      JSON.stringify(plain.drawing.root),
    );
  });

  it('draws `{ type, example }` as that example only', () => {
    const entry = findEntry(ui, 'button')!;
    const name = entry.examples[1]!.name;
    const { cells, notDrawn } = sheetCells(
      ui,
      { items: [{ typeId: 'button', example: name }] },
      measure,
    );
    expect(notDrawn).toEqual([]);
    expect(cells.map((c) => c.example)).toEqual([name]);
  });

  it('lists an unknown example in `notDrawn` and still draws the rest', () => {
    const { cells, notDrawn } = sheetCells(
      ui,
      { items: [{ typeId: 'button', example: 'Nope' }, { typeId: 'text' }] },
      measure,
    );
    expect(typeNames(cells)).toEqual(['text']);
    expect(notDrawn).toHaveLength(1);
    expect(notDrawn[0]).toMatchObject({ type: 'button', example: 'Nope' });
    expect(notDrawn[0]!.reason).toMatch(/example/);
  });

  it('puts one cell per option of the `vary` field in place of the preview cell', () => {
    const { cells } = sheetCells(
      ui,
      { items: [{ typeId: 'button' }, { typeId: 'divider' }], vary: 'variant' },
      measure,
    );
    const buttons = cells.filter((c) => c.typeId === 'button');
    expect(buttons.map((c) => c.option)).toEqual(['primary', 'secondary', 'ghost']);
    expect(buttons.map((c) => c.values)).toEqual([
      { variant: 'primary' },
      { variant: 'secondary' },
      { variant: 'ghost' },
    ]);
    // A type without that field keeps its preview cell.
    expect(cells.filter((c) => c.typeId === 'divider')).toHaveLength(1);
    expect(cells.map((c) => c.n)).toEqual(cells.map((_, i) => i + 1));
  });

  it('draws a component with an empty slot with the sample blocks, as the Gallery does', () => {
    const { cells } = sheetCells(blocks, { items: [{ typeId: 'pane' }] }, measure);
    const root = cells[0]!.drawing.root;
    expect(root.children.length).toBeGreaterThan(0);
  });

  it('lists a type without a component, and an unknown one, in `notDrawn` and draws the others', () => {
    const noComponent: Catalog = {
      ...ui,
      layers: ui.layers.map((layer) => ({
        ...layer,
        entries: layer.entries.map((entry) =>
          entry.type.id === 'icon' ? { ...entry, component: null } : entry,
        ),
      })),
    };
    const { cells, notDrawn } = sheetCells(
      noComponent,
      { items: [{ typeId: 'icon' }, { typeId: 'ghost-type' }, { typeId: 'text' }] },
      measure,
    );
    expect(typeNames(cells)).toEqual(['text']);
    expect(cells[0]!.n).toBe(1);
    expect(notDrawn.map((n) => n.type)).toEqual(['icon', 'ghost-type']);
    for (const item of notDrawn) expect(item.reason.length).toBeGreaterThan(0);
  });
});

describe('sheetPageNodes', () => {
  it('draws the cells of one page at their boxes, and a label above each', () => {
    const { cells } = sheetCells(
      ui,
      { items: [{ typeId: 'button' }, { typeId: 'text' }] },
      measure,
    );
    const layout = layoutSheet(cells, { columns: 2 });
    const nodes = sheetPageNodes(layout.pages[0]!, cells, {
      labelColor: '#1A1A1A',
      measure,
    });
    // One root per cell, then the labels.
    expect(nodes).toHaveLength(cells.length + 1);
    const labels = nodes[nodes.length - 1]!;
    expect(labels.type).toBe('frame');
    const texts = (labels.type === 'frame' ? labels.children : []).map((c) =>
      c.type === 'text' ? c.text : '',
    );
    expect(texts[0]).toMatch(/^1 button/);
    expect(texts[1]).toMatch(/^2 text/);
  });
});

describe('the background and the label color (decision 18)', () => {
  it('is the library surface in the mode, else white', () => {
    expect(sheetBackground(ui, undefined).toUpperCase()).toBe('#FFFFFF');
    expect(sheetBackground(ui, { theme: 'dark' }).toUpperCase()).toBe('#121212');
    expect(sheetBackground(blocks, undefined)).toBe('#FFFFFF');
  });

  it('puts a dark label on a light background and a light one on a dark one', () => {
    expect(labelColorOn('#FFFFFF')).toBe('#1A1A1A');
    expect(labelColorOn('#121212')).toBe('#F5F5F5');
    expect(labelColorOn('rgb(250, 250, 250)')).toBe('#1A1A1A');
    // The threshold is a relative luminance of 0.4: #767676 (0.18) is dark, #BDBDBD (0.51) is light.
    expect(labelColorOn('#767676')).toBe('#F5F5F5');
    expect(labelColorOn('#BDBDBD')).toBe('#1A1A1A');
  });
});
