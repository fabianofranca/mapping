import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  SHEET,
  SHEET_MAX_CELLS,
  buildCatalog,
  getSpecialization,
  labelColorOn,
  layoutSheet,
  sheetBackground,
  sheetCells,
  sheetPageNodes,
  type Catalog,
  type FieldValues,
  type SheetCell,
  type SheetCells,
  type SheetItem,
  type SheetLayout,
  type SheetPage,
  type Spec,
} from '../src/model';
import { resolvePath } from '../src/model/components/library';
import { libraryProofSteps } from '../src/model/library';
import type { SceneNode } from '../src/model/components/scene';
import { isImagePath } from '../src/model/components/imagePath';
import { parseFormatColor, type TokenSelection } from '../src/model/components/tokens';
import { checkpoint } from './cancel';
import { findTypeEntry, openPackage } from './componentTools';
import { libraryDrawingMode, type DrawingModeInput } from './drawingModeInput';
import { ToolError } from './errors';
import { encodeImage } from './image/codecs';
import { MIME, type ImageFormat } from './image/formats';
import {
  loadPackageImages,
  imageRefsOf,
  type ImageNeed,
  type PackageImages,
} from './image/packageImages';
import { createRaster, type Raster } from './image/raster';
import { paintScene } from './image/sceneRaster';
import { measurerFor, type FontBook } from './image/textMeasurer';
import { urlFields, type ImageResult } from './imageTools';
import type { ImageServer } from './imageServer';
import {
  listPackageFiles,
  readPackage,
  type PackageSource,
  type ReadPackage,
} from './library';
import type { Roots } from './paths';
import { MAX_ZOOM, MIN_ZOOM } from './renderImage';
import { buildLibraryFonts, readPackageBytes } from './previewFonts';
import type { TextMeasurer } from '../src/model/components/instantiate';

// `render_catalog` (stage #3588, FC4, decisions 16 to 21): a library's components in one labeled image, in pages,
// with a legend. Read-only; it needs no project. It reads the package once, builds the Catalog with the model's
// `buildCatalog`, draws each cell with the model's own functions (`src/model/catalogSheet.ts`, what the app's
// Gallery draws) and paints the page with `paintScene`.

type Json = Record<string, unknown>;

export interface CatalogSheetItem {
  type: string;
  values?: Record<string, unknown> | undefined;
  example?: string | undefined;
}

export interface CatalogSheetArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
  types?: readonly (string | CatalogSheetItem)[] | undefined;
  examples?: 'first' | 'all' | undefined;
  vary?: string | undefined;
  drawingMode?: DrawingModeInput | undefined;
  columns?: number | undefined;
  zoom?: number | undefined;
  page?: number | undefined;
  format?: ImageFormat | undefined;
  signal?: AbortSignal | undefined;
}

/** What a test can swap to count the work: the package reader and the text measurer. */
export interface CatalogSheetDeps {
  readonly readPackage?: typeof readPackage;
  readonly measurer?: (fonts: FontBook) => TextMeasurer;
}

const invalid = (message: string, details?: Record<string, unknown>) =>
  new ToolError('invalid-arguments', message, details);

// ---------------------------------------------------------------------------------------
// The arguments
// ---------------------------------------------------------------------------------------

function checkWhole(name: string, value: number | undefined, min: number, max?: number) {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < min || (max !== undefined && value > max)) {
    throw invalid(
      `\`${name}\` is a whole number ${max === undefined ? `from ${min}` : `from ${min} to ${max}`}`,
    );
  }
}

function checkTypes(types: CatalogSheetArgs['types']): void {
  if (types === undefined) return;
  if (types.length < 1 || types.length > SHEET_MAX_CELLS) {
    throw invalid(`\`types\` has 1 to ${SHEET_MAX_CELLS} items (it has ${types.length})`);
  }
  for (const item of types) {
    if (
      typeof item !== 'string' &&
      item.values !== undefined &&
      item.example !== undefined
    ) {
      throw invalid(
        `\`types\` item ${item.type}: \`values\` and \`example\` cannot go together`,
      );
    }
  }
}

function checkZoom(zoom: number | undefined): void {
  if (zoom === undefined) return;
  if (!(Number.isFinite(zoom) && zoom >= MIN_ZOOM && zoom <= MAX_ZOOM))
    throw invalid(`\`zoom\` is from ${MIN_ZOOM} to ${MAX_ZOOM}`);
}

function checkArguments(args: CatalogSheetArgs): void {
  checkTypes(args.types);
  if (args.vary !== undefined && args.examples === 'all')
    throw invalid('`vary` cannot go with `examples: "all"`');
  checkWhole('columns', args.columns, 1, SHEET.maxColumns);
  checkWhole('page', args.page, 1);
  checkZoom(args.zoom);
}

// ---------------------------------------------------------------------------------------
// The package
// ---------------------------------------------------------------------------------------

interface Opened {
  readonly source: PackageSource;
  readonly pkg: ReadPackage;
  readonly catalog: Catalog;
}

/** The folder of the applied copy must be a package of its own; a single-file copy draws nothing. */
async function checkAppliedPackage(
  roots: Roots,
  args: CatalogSheetArgs,
  opened: Awaited<ReturnType<typeof openPackage>>,
) {
  const loaded = opened.loaded;
  if (loaded === null) return;
  const file = getSpecialization(loaded.project, opened.source.spec.id)?.file;
  if (
    file === undefined ||
    (await listPackageFiles(roots, loaded.location.dir, file)) === null
  ) {
    throw invalid(
      `the applied copy of ${args.specId ?? opened.source.spec.id} is a single file with no package folder: there are no components to draw`,
    );
  }
}

/**
 * The package's catalog (stage #3887, decision 4): built without the level-3 proofs, then the proofs drained step by
 * step with a checkpoint before each one, so a cancel stops between two steps. Deep-equals `buildCatalog(pkg.files)`.
 */
export async function openCatalog(
  pkg: ReadPackage,
  signal: AbortSignal | undefined,
): Promise<Catalog> {
  const catalog = buildCatalog(pkg.files, { proofs: false });
  const steps = libraryProofSteps({ files: pkg.files });
  for (;;) {
    await checkpoint(signal);
    if (!steps.next()) break;
  }
  return { ...catalog, report: steps.report() };
}

async function openLibrary(
  roots: Roots,
  args: CatalogSheetArgs,
  read: typeof readPackage,
): Promise<Opened> {
  const opened = await openPackage(roots, args);
  await checkAppliedPackage(roots, args, opened);
  const { source } = opened;
  const pkg = await read(roots, source.dir, { real: source.dir });
  return { source, pkg, catalog: await openCatalog(pkg, args.signal) };
}

// ---------------------------------------------------------------------------------------
// The request: which cells
// ---------------------------------------------------------------------------------------

/** The enum keys of a type, for the message of a `vary` nobody has. */
const enumKeys = (catalog: Catalog, typeId: string): string[] =>
  catalog.layers
    .flatMap((layer) => layer.entries)
    .filter((entry) => entry.type.id === typeId)
    .flatMap((entry) => entry.fields.filter((f) => f.type === 'enum').map((f) => f.key));

function entryOf(catalog: Catalog, typeId: string) {
  return catalog.layers.flatMap((l) => l.entries).find((e) => e.type.id === typeId);
}

/** One argument item as a sheet item: the type resolved like `get_component`, the example checked. */
function itemOf(spec: Spec, catalog: Catalog, raw: string | CatalogSheetItem): SheetItem {
  const ref = typeof raw === 'string' ? raw : raw.type;
  const { type } = findTypeEntry(spec, ref);
  if (typeof raw === 'string') return { typeId: type.id };
  if (raw.example !== undefined) {
    const names = (entryOf(catalog, type.id)?.examples ?? []).map((e) => e.name);
    if (
      !names.some(
        (n) =>
          n === raw.example ||
          n.trim().toLowerCase() === raw.example!.trim().toLowerCase(),
      )
    ) {
      throw invalid(`type ${type.id} has no example named "${raw.example}"`, {
        type: type.id,
        available: names,
      });
    }
  }
  return {
    typeId: type.id,
    ...(raw.values === undefined ? {} : { values: raw.values as FieldValues }),
    ...(raw.example === undefined ? {} : { example: raw.example }),
  };
}

/** The items to draw: the listed types, or every type with a component in file order. */
function itemsOf(
  spec: Spec,
  catalog: Catalog,
  types: CatalogSheetArgs['types'],
): SheetItem[] {
  if (types !== undefined) return types.map((raw) => itemOf(spec, catalog, raw));
  return catalog.layers
    .flatMap((layer) => layer.entries)
    .filter((entry) => entry.component !== null)
    .map((entry) => ({ typeId: entry.type.id }));
}

/** `vary` must be a top-level `enum` field of at least one listed type that has a component. */
function checkVary(
  catalog: Catalog,
  items: readonly SheetItem[],
  vary: string | undefined,
) {
  if (vary === undefined) return;
  const has = items.some((item) =>
    entryOf(catalog, item.typeId)?.fields.some(
      (f) => f.key === vary && f.type === 'enum',
    ),
  );
  if (has) return;
  const available = [...new Set(items.flatMap((i) => enumKeys(catalog, i.typeId)))];
  throw invalid(
    `\`vary\` names "${vary}", which no listed type has as a top-level \`enum\` field`,
    { vary, available },
  );
}

// ---------------------------------------------------------------------------------------
// Fonts, images and the raster
// ---------------------------------------------------------------------------------------

/** The package images a page cites, from the files already read (no second read of the folder). */
async function pageImages(
  source: PackageSource,
  pkg: ReadPackage,
  roots: SceneNode[],
): Promise<PackageImages | undefined> {
  const refs = imageRefsOf(roots.map((root) => ({ root, specId: source.spec.id })));
  if (refs.length === 0) return undefined;
  const files = new Map(pkg.files.map((f) => [f.path, f]));
  const needs: ImageNeed[] = refs.map(({ specId, asset }) => {
    const path = resolvePath(source.specPath, asset);
    const file = files.get(path);
    if (file === undefined || !isImagePath(path)) return { specId, asset, file: null };
    if (file.bytes === undefined) {
      const real = join(pkg.dir, path);
      return {
        specId,
        asset,
        file: { real, size: file.size ?? 0, stamp: `${real}:${file.size ?? 0}` },
      };
    }
    const hash = createHash('sha256').update(file.bytes).digest('hex');
    return {
      specId,
      asset,
      file: {
        key: `catalog:${source.spec.id}:${path}`,
        size: file.bytes.length,
        stamp: `mem:${hash}`,
        bytes: file.bytes,
      },
    };
  });
  return loadPackageImages(needs);
}

/** A raster of one color. */
function solidRaster(width: number, height: number, css: string): Raster {
  const raster = createRaster(width, height);
  const rgba = parseFormatColor(css) ?? { r: 255, g: 255, b: 255, a: 1 };
  const [r, g, b] = [rgba.r, rgba.g, rgba.b].map((v) =>
    Math.max(0, Math.min(255, Math.round(v))),
  );
  for (let i = 0; i < raster.data.length; i += 4) {
    raster.data[i] = r!;
    raster.data[i + 1] = g!;
    raster.data[i + 2] = b!;
    raster.data[i + 3] = 255;
  }
  return raster;
}

// ---------------------------------------------------------------------------------------
// The answer
// ---------------------------------------------------------------------------------------

const round = (n: number): number => Math.round(n * 1e4) / 1e4;

function legendOf(page: SheetPage, cells: readonly SheetCell[]): Json[] {
  return page.placements.map((placement) => {
    const cell = cells[placement.index]!;
    return {
      n: cell.n,
      type: cell.typeId,
      name: cell.typeName,
      ...(cell.example === undefined ? {} : { example: cell.example }),
      ...(cell.option === undefined ? {} : { option: cell.option }),
      ...(cell.values === undefined ? {} : { values: cell.values }),
      box: { ...placement.box },
      ...(placement.scale < 1 ? { scale: round(placement.scale) } : {}),
    };
  });
}

function cellWarnings(cells: readonly SheetCell[]): string[] {
  const out: string[] = [];
  for (const cell of cells) {
    for (const warning of cell.drawing.warnings) {
      const text = `${cell.n} ${cell.typeId}: ${warning.text}`;
      if (!out.includes(text)) out.push(text);
    }
  }
  return out;
}

function pageOutOfRange(page: number, pages: number): ToolError {
  return invalid(`\`page\` ${page} is outside 1 to ${pages}`, { page, pages });
}

/** Draws the page: the background, the cells and the labels. */
async function paintPage(
  opened: Opened,
  page: SheetPage,
  drawn: SheetCells,
  background: string,
  book: FontBook,
  measure: TextMeasurer,
  signal: AbortSignal | undefined,
): Promise<{ raster: Raster; notes: readonly string[] }> {
  const raster = solidRaster(page.width, page.height, background);
  const nodes = sheetPageNodes(page, drawn.cells, {
    labelColor: labelColorOn(background),
    measure,
  });
  const images = await pageImages(opened.source, opened.pkg, nodes);
  await checkpoint(signal);
  const drawings = nodes.map((root, i) =>
    i < nodes.length - 1 ? { root, specId: opened.source.spec.id } : { root },
  );
  paintScene(raster, drawings, measure, {
    scaleX: 1,
    scaleY: 1,
    clip: { x: 0, y: 0, width: page.width, height: page.height },
    fonts: book,
    ...(images === undefined ? {} : { images }),
  });
  return { raster, notes: images?.notes ?? [] };
}

/** The cells of the request: the items resolved, `vary` and the drawing mode checked, the cells drawn. */
async function drawCells(
  opened: Opened,
  args: CatalogSheetArgs,
  fonts: { readonly book: FontBook },
  deps: CatalogSheetDeps,
): Promise<{
  drawn: SheetCells;
  mode: TokenSelection | undefined;
  measure: TextMeasurer;
}> {
  const { source, catalog } = opened;
  const items = itemsOf(source.spec, catalog, args.types);
  checkVary(catalog, items, args.vary);
  const mode = libraryDrawingMode(source.spec, args.drawingMode);
  const measure = (deps.measurer ?? measurerFor)(fonts.book);
  await checkpoint(args.signal);
  const drawn = sheetCells(
    catalog,
    {
      items,
      ...(args.examples === undefined ? {} : { examples: args.examples }),
      ...(args.vary === undefined ? {} : { vary: args.vary }),
      ...(mode === undefined ? {} : { mode }),
    },
    measure,
  );
  return { drawn, mode, measure };
}

/** The response's JSON for one page. */
function describePage(
  spec: Spec,
  args: CatalogSheetArgs,
  layout: SheetLayout,
  page: SheetPage,
  drawn: SheetCells,
  warnings: readonly string[],
): Json {
  return {
    spec: { id: spec.id, name: spec.name, version: spec.version },
    page: page.page,
    pages: layout.pages.length,
    width: page.width,
    height: page.height,
    zoom: args.zoom ?? 1,
    format: args.format ?? 'png',
    columns: layout.columns,
    drawingMode: args.drawingMode ?? null,
    cells: legendOf(page, drawn.cells),
    notDrawn: drawn.notDrawn,
    warnings,
  };
}

/** `render_catalog`: one page of the sheet of the library's components, with the legend. */
export async function renderCatalog(
  roots: Roots,
  args: CatalogSheetArgs,
  images: ImageServer | null = null,
  deps: CatalogSheetDeps = {},
): Promise<ImageResult> {
  checkArguments(args);
  await checkpoint(args.signal);
  const opened = await openLibrary(roots, args, deps.readPackage ?? readPackage);
  const { source, catalog } = opened;
  const { spec } = source;
  const library = { id: spec.id, file: source.specPath, spec };
  const fonts = await buildLibraryFonts(
    [library],
    (path) => readPackageBytes(roots, source.dir, path),
    [library],
  );
  await checkpoint(args.signal);
  const { drawn, mode, measure } = await drawCells(opened, args, fonts, deps);
  const layout = layoutSheet(drawn.cells, {
    ...(args.zoom === undefined ? {} : { zoom: args.zoom }),
    ...(args.columns === undefined ? {} : { columns: args.columns }),
  });
  const wanted = args.page ?? 1;
  const page = layout.pages[wanted - 1];
  if (page === undefined) throw pageOutOfRange(wanted, layout.pages.length);
  await checkpoint(args.signal);
  const background = sheetBackground(catalog, mode);
  const painted = await paintPage(
    opened,
    page,
    drawn,
    background,
    fonts.book,
    measure,
    args.signal,
  );
  await checkpoint(args.signal);
  const format = args.format ?? 'png';
  const bytes = await encodeImage(painted.raster, format);
  const warnings = [
    ...fonts.warnings,
    ...cellWarnings(page.placements.map((p) => drawn.cells[p.index]!)),
    ...painted.notes,
    ...(layout.columnsReduced
      ? [
          `\`columns\` asked for more than fit in ${SHEET.pageMax} pixels: ${layout.columns} are used`,
        ]
      : []),
  ];
  return {
    json: {
      ...describePage(spec, args, layout, page, drawn, warnings),
      ...(await urlFields(
        images,
        bytes,
        format,
        `${spec.id} catalog, page ${page.page}`,
      )),
    },
    image: { bytes, mimeType: MIME[format] },
  };
}

// ---------------------------------------------------------------------------------------
// The tool
// ---------------------------------------------------------------------------------------

export interface CatalogSheetToolDeps {
  readonly roots: Roots;
  readonly respondWithImage: (
    produce: () => Promise<ImageResult>,
  ) => Promise<{ content: unknown[] }>;
  readonly images: ImageServer | null;
}

export const RENDER_CATALOG_DESCRIPTION =
  "Draws a library's components side by side in one labeled image, so you can choose by looking: no project and no container needed, only the library (`project` + `specId` for the applied copy, or `path` for a package folder or a specialization file inside the roots, applied or not). " +
  "A cell is the Catalog's own drawing of a type, as the app's Gallery shows it: the component with its `preview` values (an empty slot gets the dashed sample blocks), with the library's own fonts, tokens and package images. Above each cell a label reads `<n> <type id>`, plus ` · <example name>` or ` · <option>`; `n` counts the cells of the whole sheet from 1, so a number names the same cell on every page, and the legend of the response (`cells`: `{ n, type, name, example?, option?, values?, box, scale? }`, `box` in pixels of the returned image) says what each number is and where it is. " +
  '`types` (1 to 60 items; each a type id or name, or `{ type, values?, example? }`: those `values` over the preview, or that example by name) limits the sheet; without it every type with a component is drawn, in file order. `examples: "all"` adds one cell per example after each type\'s preview. `vary` is the key of a top-level `enum` field: each listed type that has it gets one cell per option instead of its preview cell (not with `examples: "all"`). `drawingMode` is an entry (set on every token axis of the library that has it) or a map axis → entry, checked against the library\'s own `tokens`, and the page takes that mode\'s surface color. ' +
  `A cell is drawn at its size times \`zoom\` (\`MIN\`–\`MAX\`; default 1), shrunk to fit ${SHEET.cellMax} × ${SHEET.cellMax} (the legend's \`scale\`); \`columns\` (1 to ${SHEET.maxColumns}) fixes the columns, else as many fit. A sheet that does not fit comes in pages of at most ${SHEET.pageMax} pixels a side: \`page\` (from 1) picks one, \`pages\` says how many, and every cell is on exactly one page. ` +
  'A type that cannot be drawn (no component, or its drawing fails) is listed in `notDrawn` with the reason and never fails the call. The result carries the image and, with the local image server, `url` and `markdown` (paste the `markdown` when the client does not show images). ' +
  'After `search_components`, pass its `sheet` block as the arguments to draw its matches in rank order. Read-only. Errors: `invalid-arguments` (the scope, `types` out of 1 to 60, `vary` no listed type has, `vary` with `examples: "all"`, `values` with `example`, `columns`, `zoom` or `page` out of range with `details.pages`, an example or drawing mode the library does not declare with `details.drawingAxes`), `unknown-type` and `ambiguous-type` as get_component, `not-found` for a `specId` that is not applied.';

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export function registerCatalogSheetTool(
  server: McpServer,
  deps: CatalogSheetToolDeps,
): void {
  const { roots, respondWithImage, images } = deps;
  server.registerTool(
    'render_catalog',
    {
      description: RENDER_CATALOG_DESCRIPTION.replace(
        '`MIN`–`MAX`',
        `${MIN_ZOOM}–${MAX_ZOOM}`,
      ),
      inputSchema: {
        project: z
          .string()
          .optional()
          .describe('Project (name or folder) that applies the library; with `specId`.'),
        specId: z
          .string()
          .optional()
          .describe(
            'Id of the applied specialization (needs `project`), see get_project.',
          ),
        path: z
          .string()
          .optional()
          .describe(
            'A package folder or a specialization file inside the roots, for a library not applied yet. Not with `project` or `specId`.',
          ),
        types: z
          .array(
            z.union([
              z.string(),
              z.object({
                type: z.string(),
                values: z.record(z.string(), z.unknown()).optional(),
                example: z.string().optional(),
              }),
            ]),
          )
          .optional()
          .describe(
            `The types to draw (1 to ${SHEET_MAX_CELLS}): an id or name, or { type, values?, example? }. Default: every type with a component.`,
          ),
        examples: z
          .enum(['first', 'all'])
          .optional()
          .describe(
            '`first` (default): one cell per type; `all`: also one cell per example of the type.',
          ),
        vary: z
          .string()
          .optional()
          .describe(
            'The key of a top-level `enum` field: one cell per option for each listed type that has it.',
          ),
        drawingMode: z
          .union([z.string(), z.record(z.string(), z.string())])
          .optional()
          .describe(
            "The library's drawing mode: an entry of its tokens (set on every axis that has it) or a map axis → entry. Absent: the default entry of each axis. One the library does not declare is `invalid-arguments` with its axes in `drawingAxes`.",
          ),
        columns: z
          .number()
          .optional()
          .describe(
            `Columns of the sheet, 1 to ${SHEET.maxColumns} (default: as many as fit).`,
          ),
        zoom: z
          .number()
          .optional()
          .describe(
            `Magnification of each cell (default 1; from ${MIN_ZOOM} to ${MAX_ZOOM}).`,
          ),
        page: z
          .number()
          .optional()
          .describe(
            'The page to draw, from 1 (default 1); the response says how many `pages` there are.',
          ),
        format: z.enum(['png', 'webp', 'jpeg']).optional().describe('Default png.'),
      },
      annotations: READ_ONLY,
    },
    (args, extra) =>
      respondWithImage(() =>
        renderCatalog(roots, { ...args, signal: extra.signal }, images),
      ) as never,
  );
}
