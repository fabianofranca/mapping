import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog, sheetCells } from '../../src/model';
import { SHEET } from '../../src/model/catalogSheet';
import { renderCatalog, type CatalogSheetArgs } from '../../mcp/catalogSheet';
import { decodeImage } from '../../mcp/image/codecs';
import { createFontBook, measurerFor, type FontBook } from '../../mcp/image/textMeasurer';
import { readPackage } from '../../mcp/library';
import type { DrawingModeInput } from '../../mcp/drawingModeInput';
import { Roots } from '../../mcp/paths';
import { ToolError } from '../../mcp/errors';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../support/screenLibraries';
import { acceptAllAndApply, ok, propose } from './proposalSupport';
import { connect, type Connection } from './workspace';

// `render_catalog` (stage #3588, FC4, decisions 16 to 21) on the two shared libraries of #3584: the whole
// sheet, the vary, the drawing mode and its errors, the applied copy, the limits and the work it does.

type Json = Record<string, unknown>;

interface Cell {
  n: number;
  type: string;
  name: string;
  example?: string;
  option?: string;
  values?: Json;
  box: { x: number; y: number; width: number; height: number };
  scale?: number;
}

interface Sheet {
  spec: { id: string };
  page: number;
  pages: number;
  width: number;
  height: number;
  zoom: number;
  columns: number;
  drawingMode: unknown;
  cells: Cell[];
  notDrawn: { type: string; reason: string; example?: string }[];
  warnings: string[];
}

const UI = SCREEN_LIBRARIES[0] as ScreenLibrary;
const BLOCKS = SCREEN_LIBRARIES[1] as ScreenLibrary;

let root: string;
let roots: Roots;
let mcp: Connection;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'mapping-render-catalog-'));
  mkdirSync(join(root, 'specializations'));
  for (const lib of SCREEN_LIBRARIES)
    cpSync(resolve(lib.dir), join(root, 'specializations', lib.id), { recursive: true });
  roots = new Roots([root]);
  mcp = await connect([root]);
});

afterAll(async () => {
  await mcp?.close();
  rmSync(root, { recursive: true, force: true });
});

async function sheet(args: CatalogSheetArgs, deps = {}) {
  roots.beginCall();
  const result = await renderCatalog(roots, args, null, deps);
  return { json: result.json as unknown as Sheet, bytes: result.image.bytes };
}

const failure = async (args: CatalogSheetArgs): Promise<ToolError> => {
  roots.beginCall();
  try {
    await renderCatalog(roots, args, null);
  } catch (error) {
    if (error instanceof ToolError) return error;
    throw error;
  }
  throw new Error('expected a ToolError');
};

/** Every page of a call, in order. */
async function allPages(args: CatalogSheetArgs) {
  const first = await sheet(args);
  const out = [first];
  for (let page = 2; page <= first.json.pages; page++)
    out.push(await sheet({ ...args, page }));
  return out;
}

const typesWithComponent = (lib: ScreenLibrary): string[] =>
  buildCatalog(libraryFiles(lib))
    .layers.flatMap((layer) => layer.entries)
    .filter((entry) => entry.component !== null)
    .map((entry) => entry.type.id);

/** The luminance of the pixel at (0, 0) of a PNG. */
async function cornerLuminance(bytes: Uint8Array): Promise<number> {
  const { raster } = await decodeImage(bytes);
  const [r, g, b] = [raster.data[0]!, raster.data[1]!, raster.data[2]!];
  return 0.3 * r + 0.59 * g + 0.11 * b;
}

describe('the whole library', () => {
  it.each([UI, BLOCKS])(
    '$id: every type with a component once over the pages, a PNG per page of its size',
    async (lib) => {
      const pages = await allPages({ path: `specializations/${lib.id}` });
      const seen = pages.flatMap((p) => p.json.cells.map((c) => c.type));
      expect([...seen].sort()).toEqual([...typesWithComponent(lib)].sort());
      expect(pages[0]!.json.notDrawn).toEqual([]);
      for (const { json, bytes } of pages) {
        const { raster } = await decodeImage(bytes);
        expect([raster.width, raster.height]).toEqual([json.width, json.height]);
        expect(json.width).toBeLessThanOrEqual(SHEET.pageMax);
        expect(json.height).toBeLessThanOrEqual(SHEET.pageMax);
        expect(json.spec.id).toBe(lib.id);
      }
      // A number names the same cell on every page: they run from 1 without a gap.
      const numbers = pages.flatMap((p) => p.json.cells.map((c) => c.n));
      expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    },
  );

  it('puts every cell inside the image, below its own row of labels', async () => {
    const { json } = await sheet({ path: 'specializations/ui' });
    for (const cell of json.cells) {
      expect(cell.box.x).toBeGreaterThanOrEqual(0);
      expect(cell.box.y).toBeGreaterThanOrEqual(SHEET.margin + SHEET.labelHeight);
      expect(cell.box.x + cell.box.width).toBeLessThanOrEqual(json.width);
      expect(cell.box.y + cell.box.height).toBeLessThanOrEqual(json.height);
    }
  });

  it('gives the same bytes for the same call', async () => {
    const args = { path: 'specializations/ui', types: ['button', 'text', 'card'] };
    const [a, b] = [await sheet(args), await sheet(args)];
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    expect(a.json).toEqual(b.json);
  });
});

describe('types, examples and vary', () => {
  it('draws the listed types in the order given, by id or name', async () => {
    const { json } = await sheet({
      path: 'specializations/ui',
      types: ['text', 'Button'],
    });
    expect(json.cells.map((c) => c.type)).toEqual(['text', 'button']);
    expect(json.cells.map((c) => c.name)).toEqual(['Text', 'Button']);
  });

  it('draws `{ type, values }` and `{ type, example }` as one cell each', async () => {
    const { json } = await sheet({
      path: 'specializations/ui',
      types: [
        { type: 'button', values: { variant: 'ghost' } },
        { type: 'button', example: json0Example },
      ],
    });
    expect(json.cells).toHaveLength(2);
    expect(json.cells[0]!.values).toEqual({ variant: 'ghost' });
    expect(json.cells[1]!.example).toBe(json0Example);
  });

  it('adds the examples of a type after its preview with `examples: "all"`', async () => {
    const { json } = await sheet({
      path: 'specializations/ui',
      types: ['button'],
      examples: 'all',
    });
    expect(json.cells.length).toBeGreaterThan(1);
    expect(json.cells[0]!.example).toBeUndefined();
    expect(json.cells.slice(1).every((c) => c.example !== undefined)).toBe(true);
  });

  it('`ui` button varied by `variant` has three cells: primary, secondary and ghost', async () => {
    const { json } = await sheet({
      path: 'specializations/ui',
      types: ['button'],
      vary: 'variant',
    });
    expect(json.cells.map((c) => c.option)).toEqual(['primary', 'secondary', 'ghost']);
  });

  it('`blocks` action varied by `tone` has solid, outline and plain', async () => {
    const { json } = await sheet({
      path: 'specializations/blocks',
      types: ['action'],
      vary: 'tone',
    });
    expect(json.cells.map((c) => c.option)).toEqual(['solid', 'outline', 'plain']);
  });
});

const json0Example = 'Secondary';

describe('the drawing mode (decision 19)', () => {
  it('`ui` in dark has a darker background than without it', async () => {
    const plain = await sheet({ path: 'specializations/ui', types: ['text'] });
    const dark = await sheet({
      path: 'specializations/ui',
      types: ['text'],
      drawingMode: 'dark',
    });
    expect(await cornerLuminance(dark.bytes)).toBeLessThan(
      await cornerLuminance(plain.bytes),
    );
    const mapped = await sheet({
      path: 'specializations/ui',
      types: ['text'],
      drawingMode: { theme: 'dark' },
    });
    expect(Buffer.from(mapped.bytes).equals(Buffer.from(dark.bytes))).toBe(true);
    expect(mapped.json.drawingMode).toEqual({ theme: 'dark' });
  });

  it('`blocks` declares no tokens: any drawing mode is invalid-arguments with no axes', async () => {
    for (const drawingMode of ['dark', { theme: 'dark' }]) {
      const error = await failure({ path: 'specializations/blocks', drawingMode });
      expect(error.code).toBe('invalid-arguments');
      expect(error.details.drawingAxes).toEqual({});
    }
  });

  it('an entry or an axis the library does not declare lists its axes', async () => {
    const undeclared: DrawingModeInput[] = [
      'sepia',
      { theme: 'sepia' },
      { contrast: 'high' },
    ];
    for (const drawingMode of undeclared) {
      const error = await failure({ path: 'specializations/ui', drawingMode });
      expect(error.code).toBe('invalid-arguments');
      expect(error.details.drawingAxes).toEqual({ theme: ['light', 'dark'] });
    }
  });
});

describe('limits and errors (decisions 16 and 18)', () => {
  const ui = 'specializations/ui';

  it.each<[string, CatalogSheetArgs]>([
    ['no library', {}],
    ['project without specId', { project: 'x' }],
    ['no type', { path: ui, types: [] }],
    ['61 types', { path: ui, types: Array.from({ length: 61 }, () => 'text') }],
    ['vary no listed type has', { path: ui, types: ['divider'], vary: 'variant' }],
    ['vary that is not an enum', { path: ui, types: ['text'], vary: 'content' }],
    ['vary with examples all', { path: ui, vary: 'variant', examples: 'all' }],
    [
      'values with example',
      { path: ui, types: [{ type: 'button', values: {}, example: 'Secondary' }] },
    ],
    [
      'an example the type lacks',
      { path: ui, types: [{ type: 'button', example: 'Nope' }] },
    ],
    ['columns 0', { path: ui, columns: 0 }],
    ['columns 9', { path: ui, columns: 9 }],
    ['zoom 0.01', { path: ui, zoom: 0.01 }],
    ['zoom 9', { path: ui, zoom: 9 }],
    ['page 0', { path: ui, page: 0 }],
  ])('%s is invalid-arguments', async (_name, args) => {
    expect((await failure(args)).code).toBe('invalid-arguments');
  });

  it('an unknown type is `unknown-type` with the available ids, as get_component', async () => {
    const error = await failure({ path: ui, types: ['nope'] });
    expect(error.code).toBe('unknown-type');
    expect(error.details.available).toContain('button');
  });

  it('a page outside 1 to `pages` says how many there are', async () => {
    const { json } = await sheet({ path: ui });
    const error = await failure({ path: ui, page: json.pages + 1 });
    expect(error.code).toBe('invalid-arguments');
    expect(error.details.pages).toBe(json.pages);
  });

  it('an unapplied `specId` is not-found', async () => {
    ok(await mcp.call('create_project', { path: 'projetos/vazio', name: 'vazio' }));
    const error = await failure({ project: 'vazio', specId: 'ui' });
    expect(error.code).toBe('not-found');
  });

  it('forced columns come back cut to what fits, with a warning', async () => {
    const { json } = await sheet({ path: ui, columns: 8, zoom: 3 });
    expect(json.columns).toBeLessThan(8);
    expect(json.warnings.join(' ')).toMatch(/columns/);
  });
});

describe('a type that cannot be drawn', () => {
  it('is listed in `notDrawn` with the reason and the others are drawn', async () => {
    const dir = join(root, 'specializations', 'ui-no-icon');
    cpSync(resolve(UI.dir), dir, { recursive: true });
    const file = join(dir, UI.specFile);
    const spec = JSON.parse(readFileSync(file, 'utf8')) as {
      layers: { annotationTypes: Json[] }[];
    };
    for (const layer of spec.layers)
      for (const type of layer.annotationTypes)
        if (type.id === 'icon') delete type.component;
    writeFileSync(file, JSON.stringify(spec));
    const listed = await sheet({
      path: 'specializations/ui-no-icon',
      types: ['icon', 'text'],
    });
    expect(listed.json.cells.map((c) => c.type)).toEqual(['text']);
    expect(listed.json.notDrawn.map((n) => n.type)).toEqual(['icon']);
    expect(listed.json.notDrawn[0]!.reason.length).toBeGreaterThan(0);
    // Without `types` it is simply not a cell: nothing to report.
    const all = await sheet({ path: 'specializations/ui-no-icon' });
    expect(all.json.notDrawn).toEqual([]);
  });
});

describe('the applied copy (decision 16)', () => {
  it('draws the copy under the project and gives the legend of the folder it came from', async () => {
    const name = 'applied-sheet';
    ok(await mcp.call('create_project', { path: `projetos/${name}`, name }));
    const proposed = await propose(mcp, name, [
      { op: 'apply_specialization', file: 'specializations/ui' },
    ]);
    expect(proposed.valid, JSON.stringify(proposed.errors)).toBe(true);
    const dir = join(root, 'projetos', name);
    acceptAllAndApply(dir, proposed.proposal.id);
    // The harness writes only the spec files; the session also writes the package files next to them.
    cpSync(join(root, 'specializations', 'ui'), join(dir, 'specs', 'ui'), {
      recursive: true,
      force: false,
    });
    const args = { types: ['button', 'text', 'card'], vary: undefined };
    const folder = await sheet({ path: 'specializations/ui', ...args });
    const applied = await sheet({ project: name, specId: 'ui', ...args });
    expect(applied.json.cells).toEqual(folder.json.cells);
    expect(Buffer.from(applied.bytes).equals(Buffer.from(folder.bytes))).toBe(true);
  });
});

describe('what the sheet reads and draws (decision 21)', () => {
  it('reads the package once and draws each cell once', async () => {
    let reads = 0;
    let measures = 0;
    const counting = (book: FontBook) => {
      const real = measurerFor(book);
      return ((...args: Parameters<typeof real>) => {
        measures++;
        return real(...args);
      }) as typeof real;
    };
    const deps = {
      readPackage: ((...args: Parameters<typeof readPackage>) => {
        reads++;
        return readPackage(...args);
      }) as typeof readPackage,
      measurer: counting,
    };
    const first = await sheet({ path: 'specializations/ui' }, deps);
    expect(reads).toBe(1);
    const once = measures;
    expect(once).toBeGreaterThan(0);
    // The same cells drawn by the model alone take about the same measurements: none is drawn twice (the
    // page adds the labels' and the text painter's own few).
    measures = 0;
    const catalog = buildCatalog(libraryFiles(UI));
    const items = typesWithComponent(UI).map((typeId) => ({ typeId }));
    sheetCells(catalog, { items }, counting(createFontBook([])));
    expect(once).toBeLessThanOrEqual(measures + first.json.cells.length * 4);
  });
});
