import {
  catalogSurface,
  exampleDrawing,
  findEntry,
  type Catalog,
  type CatalogDrawing,
  type CatalogEntry,
  type CatalogExample,
  type CatalogMode,
} from './catalog';
import type { TextMeasurer } from './components/instantiate';
import {
  IDENTITY,
  baseNode,
  multiply,
  translate,
  type SceneNode,
} from './components/scene';
import { parseFormatColor } from './components/tokens';
import type { FieldValues } from './components/componentFormat';

// The sheet of a library's components (stage #3588, FC4, decisions 16 to 19): the Catalog's own drawings
// laid out in numbered cells, in pages. Pure: no DOM, no files. `mcp/catalogSheet.ts` reads the package,
// calls this and paints the scenes of each page.

/**
 * The layout constants (decision 18), in pixels of the image. The zoom multiplies the drawing of a cell
 * (its size in component units), never these: so a page never goes above `pageMax` on a side.
 */
export const SHEET = {
  /** A cell is drawn at its own size, scaled down to fit this box. */
  cellMax: 360,
  /** The box of a cell is at least this wide. */
  cellMinWidth: 120,
  /** The label line above each cell. */
  labelHeight: 20,
  labelFontSize: 12,
  /** Between cells. */
  gutter: 24,
  /** Around the cells of a page. */
  margin: 24,
  /** A page's largest side. */
  pageMax: 1568,
  maxColumns: 8,
} as const;

/** Most types a request may list. */
export const SHEET_MAX_CELLS = 60;

export const SHEET_BACKGROUND = '#FFFFFF';
const LABEL_ON_LIGHT = '#1A1A1A';
const LABEL_ON_DARK = '#F5F5F5';
/** The relative luminance from which the background counts as light. */
const LIGHT_LUMINANCE = 0.4;
const LABEL_FAMILY = 'sans-serif';

// ---------------------------------------------------------------------------------------
// The cells
// ---------------------------------------------------------------------------------------

/** One requested type: a cell of its `preview`, of those `values` over it, or of one of its `example`s. */
export interface SheetItem {
  readonly typeId: string;
  readonly values?: FieldValues;
  /** The name of one of the type's examples. */
  readonly example?: string;
}

export interface SheetRequest {
  readonly items: readonly SheetItem[];
  /** `all` adds one cell per example of each plain item, after its preview cell (default `first`: none). */
  readonly examples?: 'first' | 'all';
  /** The key of a top-level `enum` field: each listed type that has it gets one cell per option. */
  readonly vary?: string;
  readonly mode?: CatalogMode;
}

export interface SheetCell {
  /** From 1 over the whole sheet, so a number names the same cell on every page. */
  readonly n: number;
  readonly typeId: string;
  readonly typeName: string;
  /** The name of the example the cell draws. */
  readonly example?: string;
  /** The option of the `vary` field the cell draws. */
  readonly option?: string;
  /** The values asked for (`{ type, values }`, or the option of `vary`). */
  readonly values?: FieldValues;
  readonly drawing: CatalogDrawing;
  /** The drawing's size in component units. */
  readonly width: number;
  readonly height: number;
}

/** What could not be drawn, and why; the other cells are drawn. */
export interface SheetNotDrawn {
  readonly type: string;
  readonly example?: string;
  readonly option?: string;
  readonly reason: string;
}

export interface SheetCells {
  readonly cells: readonly SheetCell[];
  readonly notDrawn: readonly SheetNotDrawn[];
}

/** One cell before it is drawn. */
interface CellPlan {
  readonly example?: CatalogExample;
  readonly option?: string;
  readonly values?: FieldValues;
}

const sameName = (a: string, b: string): boolean =>
  a === b || a.trim().toLowerCase() === b.trim().toLowerCase();

function varyOptions(entry: CatalogEntry, vary: string | undefined): readonly string[] {
  if (vary === undefined) return [];
  const field = entry.fields.find((f) => f.key === vary);
  return field?.type === 'enum' ? (field.options ?? []) : [];
}

/** The cells the item asks for, before drawing; `null` with the reason when the example is not there. */
function plansOf(
  entry: CatalogEntry,
  item: SheetItem,
  request: SheetRequest,
): { plans: CellPlan[]; missing?: string } {
  if (item.example !== undefined) {
    const example = entry.examples.find((e) => sameName(e.name, item.example!));
    return example === undefined
      ? { plans: [], missing: `the type has no example named "${item.example}"` }
      : { plans: [{ example }] };
  }
  const options = varyOptions(entry, request.vary);
  const plans: CellPlan[] =
    options.length > 0
      ? options.map((option) => ({
          option,
          values: { ...(item.values ?? {}), [request.vary!]: option },
        }))
      : [item.values === undefined ? {} : { values: item.values }];
  if (request.examples === 'all' && item.values === undefined) {
    for (const example of entry.examples) plans.push({ example });
  }
  return { plans };
}

/** The drawing of a plan: the preview, an example, or the given values over the preview values. */
function drawPlan(
  catalog: Catalog,
  entry: CatalogEntry,
  plan: CellPlan,
  measure: TextMeasurer,
  mode: CatalogMode | undefined,
): CatalogDrawing | null {
  const example: CatalogExample | undefined =
    plan.example ??
    (plan.values === undefined
      ? undefined
      : {
          name: '',
          mode: 'values',
          values: { ...(entry.previewValues ?? {}), ...plan.values },
        });
  return exampleDrawing(catalog, entry, example, measure, undefined, mode);
}

function sizeOf(drawing: CatalogDrawing): { width: number; height: number } {
  const fit = (n: number) => (Number.isFinite(n) && n > 0 ? n : 1);
  return { width: fit(drawing.root.width), height: fit(drawing.root.height) };
}

/** What `sheetCells` collects while it goes through the items. */
interface Collected {
  readonly cells: SheetCell[];
  readonly notDrawn: SheetNotDrawn[];
}

/** Why a type cannot be drawn at all; `undefined` when it has a component. */
function unavailable(entry: CatalogEntry | undefined): string | undefined {
  if (entry === undefined) return 'the type is not in the library';
  if (entry.component !== null) return undefined;
  return entry.componentProblem?.text ?? 'the type has no component';
}

/** The labels of a plan's cell: its example and its option. */
const planLabel = (plan: CellPlan): { example?: string; option?: string } => ({
  ...(plan.example === undefined ? {} : { example: plan.example.name }),
  ...(plan.option === undefined ? {} : { option: plan.option }),
});

/** The cells of one item, drawn; what fails goes to `notDrawn`. */
function collectItem(
  catalog: Catalog,
  item: SheetItem,
  request: SheetRequest,
  measure: TextMeasurer,
  out: Collected,
): void {
  const entry = findEntry(catalog, item.typeId);
  const reason = unavailable(entry);
  if (entry === undefined || reason !== undefined) {
    out.notDrawn.push({ type: item.typeId, reason: reason ?? '' });
    return;
  }
  const { plans, missing } = plansOf(entry, item, request);
  if (missing !== undefined) {
    out.notDrawn.push({
      type: item.typeId,
      ...(item.example === undefined ? {} : { example: item.example }),
      reason: missing,
    });
  }
  for (const plan of plans) {
    const drawing = drawPlan(catalog, entry, plan, measure, request.mode);
    if (drawing === null) {
      out.notDrawn.push({
        type: item.typeId,
        ...planLabel(plan),
        reason: 'the drawing could not be made',
      });
      continue;
    }
    out.cells.push({
      n: out.cells.length + 1,
      typeId: item.typeId,
      typeName: entry.type.name,
      ...planLabel(plan),
      ...(plan.values === undefined ? {} : { values: plan.values }),
      drawing,
      ...sizeOf(drawing),
    });
  }
}

/**
 * The cells of the request, in order, drawn with the Catalog's own functions (what the Gallery shows). A type
 * without a component, an unknown one and a cell whose drawing is `null` go to `notDrawn`.
 */
export function sheetCells(
  catalog: Catalog,
  request: SheetRequest,
  measure: TextMeasurer,
): SheetCells {
  const out: Collected = { cells: [], notDrawn: [] };
  for (const item of request.items) collectItem(catalog, item, request, measure, out);
  return out;
}

// ---------------------------------------------------------------------------------------
// The layout
// ---------------------------------------------------------------------------------------

export interface SheetBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SheetPlacement {
  /** The index of the cell in the list given to `layoutSheet`. */
  readonly index: number;
  /** The cell's box in pixels of the page image (below its label). */
  readonly box: SheetBox;
  readonly label: SheetBox;
  /** The shrink that made the cell fit `cellMax` (1 = none). */
  readonly scale: number;
  /** The size of a component unit in pixels: the zoom times `scale`. */
  readonly drawScale: number;
}

export interface SheetPage {
  readonly page: number;
  readonly width: number;
  readonly height: number;
  readonly placements: readonly SheetPlacement[];
}

export interface SheetLayout {
  readonly columns: number;
  /** More columns were asked than fit in a page, so fewer were used. */
  readonly columnsReduced: boolean;
  readonly pages: readonly SheetPage[];
}

export interface SheetLayoutOptions {
  readonly zoom?: number;
  readonly columns?: number;
}

interface Measured {
  readonly index: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly drawScale: number;
}

/** Rounds up what float error left a hair above a whole number. */
const ceilPx = (n: number): number => Math.max(1, Math.ceil(n - 1e-6));

function measured(
  sizes: readonly { readonly width: number; readonly height: number }[],
  zoom: number,
): Measured[] {
  return sizes.map((size, index) => {
    const w = size.width * zoom;
    const h = size.height * zoom;
    const scale = Math.min(1, SHEET.cellMax / w, SHEET.cellMax / h);
    return {
      index,
      width: Math.max(SHEET.cellMinWidth, ceilPx(w * scale)),
      height: ceilPx(h * scale),
      scale,
      drawScale: zoom * scale,
    };
  });
}

/** The rows of a page: as many as keep it within `pageMax`, at least one; the rest is returned. */
function takeRows(rows: readonly (readonly Measured[])[]): number {
  let height = 2 * SHEET.margin;
  let taken = 0;
  for (const row of rows) {
    const rowHeight = rowHeightOf(row);
    const next = height + rowHeight + (taken > 0 ? SHEET.gutter : 0);
    if (taken > 0 && next > SHEET.pageMax) break;
    height = next;
    taken++;
  }
  return taken;
}

const rowHeightOf = (row: readonly Measured[]): number =>
  Math.max(...row.map((m) => m.height)) + SHEET.labelHeight;

function pageOf(
  page: number,
  rows: readonly (readonly Measured[])[],
  columns: number,
  columnWidth: number,
): SheetPage {
  const placements: SheetPlacement[] = [];
  let y = SHEET.margin;
  for (const row of rows) {
    row.forEach((cell, column) => {
      const x = SHEET.margin + column * (columnWidth + SHEET.gutter);
      placements.push({
        index: cell.index,
        label: { x, y, width: cell.width, height: SHEET.labelHeight },
        box: { x, y: y + SHEET.labelHeight, width: cell.width, height: cell.height },
        scale: cell.scale,
        drawScale: cell.drawScale,
      });
    });
    y += rowHeightOf(row) + SHEET.gutter;
  }
  return {
    page,
    width: 2 * SHEET.margin + columns * columnWidth + (columns - 1) * SHEET.gutter,
    height: y - SHEET.gutter + SHEET.margin,
    placements,
  };
}

/**
 * Lays the cells out in pages (decision 18): a cell drawn at its size (its units times `zoom`) shrunk to fit
 * 360 × 360, in a box at least 120 wide; every column as wide as the widest box and every row as tall as its
 * tallest cell plus the label line; as many columns as fit in a page of 1568 pixels (or `columns`, cut to
 * what fits); a page takes rows while it stays within 1568 pixels, at least one. Every cell is on one page.
 */
export function layoutSheet(
  sizes: readonly { readonly width: number; readonly height: number }[],
  options: SheetLayoutOptions = {},
): SheetLayout {
  const cells = measured(sizes, options.zoom ?? 1);
  const columnWidth = Math.max(SHEET.cellMinWidth, ...cells.map((c) => c.width));
  const fit = Math.max(
    1,
    Math.floor(
      (SHEET.pageMax - 2 * SHEET.margin + SHEET.gutter) / (columnWidth + SHEET.gutter),
    ),
  );
  const wanted = options.columns;
  const asked = Math.min(wanted ?? fit, Math.max(1, cells.length));
  const columns = Math.max(1, Math.min(asked, fit));
  const columnsReduced = columns < asked;
  const rows: Measured[][] = [];
  for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
  const pages: SheetPage[] = [];
  for (let left = rows; left.length > 0;) {
    const taken = takeRows(left);
    pages.push(pageOf(pages.length + 1, left.slice(0, taken), columns, columnWidth));
    left = left.slice(taken);
  }
  if (pages.length === 0) pages.push(pageOf(1, [], columns, columnWidth));
  return { columns, columnsReduced, pages };
}

// ---------------------------------------------------------------------------------------
// Labels, colors and the scene of a page
// ---------------------------------------------------------------------------------------

/** The label of a cell: `<n> <type id>`, plus ` · <example name>` or ` · <option>`, cut with `…` at `width`. */
export function cellLabel(
  cell: Pick<SheetCell, 'n' | 'typeId' | 'example' | 'option'>,
  width: number,
  measure: TextMeasurer,
): string {
  const suffix = cell.example ?? cell.option;
  const full = `${cell.n} ${cell.typeId}${suffix === undefined ? '' : ` · ${suffix}`}`;
  const font = {
    family: LABEL_FAMILY,
    size: SHEET.labelFontSize,
    weight: 400,
    italic: false,
    lineHeight: SHEET.labelHeight,
    letterSpacing: 0,
    wrap: 'none' as const,
  };
  const fits = (text: string): boolean => measure(text, font).width <= width;
  if (fits(full)) return full;
  let end = full.length;
  while (end > 0 && !fits(`${full.slice(0, end).trimEnd()}…`)) end--;
  return `${full.slice(0, end).trimEnd()}…`;
}

/** The relative luminance (WCAG) of a CSS color; `undefined` when it is not a color the format reads. */
function luminanceOf(color: string): number | undefined {
  const rgba = parseFormatColor(color);
  if (rgba === undefined) return undefined;
  const linear = (v: number): number => {
    const c = Math.max(0, Math.min(255, v)) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(rgba.r) + 0.7152 * linear(rgba.g) + 0.0722 * linear(rgba.b);
}

/** The label color for a background: dark on a light one (luminance 0.4 or more), light on a dark one. */
export function labelColorOn(background: string): string {
  const luminance = luminanceOf(background);
  return luminance !== undefined && luminance < LIGHT_LUMINANCE
    ? LABEL_ON_DARK
    : LABEL_ON_LIGHT;
}

/** The page background: the library's surface color in the mode, else white. */
export function sheetBackground(catalog: Catalog, mode: CatalogMode | undefined): string {
  return catalogSurface(catalog, mode) ?? SHEET_BACKGROUND;
}

function labelNode(text: string, box: SheetBox, color: string, id: string): SceneNode {
  return {
    ...baseNode({
      id,
      name: text,
      width: box.width,
      height: box.height,
      transform: translate(box.x, box.y),
      fills: [{ type: 'solid', color }],
    }),
    type: 'text',
    text,
    style: {
      fontFamily: LABEL_FAMILY,
      fontSize: SHEET.labelFontSize,
      fontWeight: 400,
      italic: false,
      lineHeight: SHEET.labelHeight,
      align: 'left',
      verticalAlign: 'middle',
      wrap: 'none',
    },
  };
}

/**
 * The scenes of one page, in drawing order: the root of each cell moved and scaled to its box, then one
 * frame with the labels. Painted at scale 1 onto a raster of the page's size.
 */
export function sheetPageNodes(
  page: SheetPage,
  cells: readonly SheetCell[],
  options: { readonly labelColor: string; readonly measure: TextMeasurer },
): SceneNode[] {
  const roots: SceneNode[] = [];
  const labels: SceneNode[] = [];
  for (const placement of page.placements) {
    const cell = cells[placement.index]!;
    const s = placement.drawScale;
    const { root } = cell.drawing;
    roots.push({
      ...root,
      transform: multiply(
        translate(placement.box.x, placement.box.y),
        multiply([s, 0, 0, s, 0, 0], root.transform ?? IDENTITY),
      ),
    });
    labels.push(
      labelNode(
        cellLabel(cell, placement.label.width, options.measure),
        placement.label,
        options.labelColor,
        `label-${cell.n}`,
      ),
    );
  }
  roots.push({
    ...baseNode({
      id: 'sheet-labels',
      name: 'labels',
      width: page.width,
      height: page.height,
    }),
    type: 'frame',
    clip: false,
    cornerRadius: 0,
    children: labels,
  });
  return roots;
}
