import {
  arrowLook,
  flowGraph,
  paletteFor,
  projectIndex,
  type Arrow,
  type Page,
  type Project,
  type ProjectContainer,
  type Rect,
  type SpaceArrow,
} from '../src/model';
import { arrowPointsSpace, arrowRoute } from '../src/model/arrows';
import { arrowDrawing } from './image/arrowDrawing';
import { baseNode, translate, type GroupNode } from '../src/model/components/scene';
import { checkpoint } from './cancel';
import { ToolError } from './errors';
import { encodeImage } from './image/codecs';
import { MAX_PIXELS, MIME, type ImageFormat } from './image/formats';
import { createRaster, type Raster } from './image/raster';
import { paintScene } from './image/sceneRaster';
import { builtinFontBook, measurerFor } from './image/textMeasurer';
import type { DrawingModeInput } from './drawingModeInput';
import type { ImageResult, ImageSource } from './imageTools';
import { rectJson, urlFields } from './imageTools';
import type { ImageServer } from './imageServer';
import type { Refs } from './items';
import type { Roots } from './paths';
import { MAX_ZOOM, MIN_ZOOM, drawContainer } from './renderImage';

// `render_page` (stage #4002, E1, decision 34): every container of a page drawn as `render_container` draws it, at its
// place on the page's canvas, with every arrow of the page and the container names, in one image. The arrows inside
// one container are drawn by the container's own drawing; the ones between containers, or to a canvas marking, are
// drawn here, in canvas space. The image is fitted under the pixel limit: by default its largest side is 2,048 px.

/** The default largest side of the image, in pixels. */
export const PAGE_FIT_SIZE = 2048;
/** The blank margin around the drawn page, in output pixels. */
const MARGIN = 16;
/** The room over the screens for their names, in output pixels. */
const LABEL_ROOM = 28;
const CANVAS_COLOR = '#FFFFFF';

export interface PageImageOptions {
  /** Output pixels per canvas unit; absent = the largest side of the image at `PAGE_FIT_SIZE`. */
  readonly zoom?: number | undefined;
  readonly drawingMode?: DrawingModeInput | undefined;
  /** The container names over the screens (default `true`). */
  readonly labels?: boolean | undefined;
  readonly format?: ImageFormat | undefined;
  readonly signal?: AbortSignal | undefined;
}

/** What the drawing reads from the project, as the preview or the disk hands it. */
export interface PageSource {
  readonly refs: Refs;
  readonly source?: ImageSource | undefined;
  /** The alias of a created item, by id (a batch preview). */
  readonly aliasOf?: ReadonlyMap<string, string>;
}

const union = (rects: readonly Rect[]): Rect => {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

/** The page's arrows that no container's own drawing draws: between containers, or to a canvas marking. */
function canvasArrows(p: Project, pageId: string): readonly Arrow[] {
  const index = projectIndex(p);
  return p.arrows.filter(
    (a) =>
      index.pageOf.get(a.id) === pageId && arrowPointsSpace(p, a).containerId === null,
  );
}

/** An arrow in canvas units, as `arrowScene` takes it (its route is already on the canvas). */
function inCanvas(p: Project, arrow: Arrow): SpaceArrow | null {
  const route = arrowRoute(p, arrow);
  if (route === null) return null;
  return {
    id: arrow.id,
    from: arrow.from,
    to: arrow.to,
    name: arrow.name,
    style: arrow.style,
    route,
    look: arrowLook(p, arrow),
  };
}

/** Everything the image has to show, in canvas units: the screens, the canvas ends and the waypoints of the arrows. */
function boundsOf(p: Project, pageId: string, arrows: readonly SpaceArrow[]): Rect {
  const [flow] = flowGraph(p, pageId);
  const rects = (flow?.nodes ?? []).map((n) => n.rect);
  const points = arrows.flatMap((a) => a.route.points);
  if (points.length > 0) {
    const xs = points.map((pt) => pt.x);
    const ys = points.map((pt) => pt.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    rects.push({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y });
  }
  return union(rects);
}

/** The container name over its screen: a small chip, in output pixels. */
function nameChip(id: string, text: string, x: number, y: number): GroupNode {
  const size = 14;
  const pad = 6;
  const width = Math.min(240, Math.ceil(text.length * size * 0.6) + 2 * pad);
  const height = size + 8;
  return {
    ...baseNode({ id: `page:${id}:name`, name: `page:${id}:name` }),
    type: 'group',
    transform: translate(x, y),
    width,
    height,
    children: [
      {
        ...baseNode({ id: `page:${id}:name:box`, name: `page:${id}:name:box` }),
        type: 'rect',
        cornerRadius: 4,
        width,
        height,
        fills: [{ type: 'solid', color: '#212121' }],
      },
      {
        ...baseNode({ id: `page:${id}:name:text`, name: `page:${id}:name:text` }),
        type: 'text',
        transform: translate(pad, 4),
        width: width - 2 * pad,
        height: size,
        fills: [{ type: 'solid', color: '#FFFFFF' }],
        text,
        style: {
          fontFamily: 'sans-serif',
          fontSize: size,
          fontWeight: 500,
          italic: false,
          lineHeight: size + 2,
          align: 'left',
          verticalAlign: 'top',
          wrap: 'none',
          ellipsis: true,
        },
      },
    ],
  } as GroupNode;
}

/** Copies `part` into `page` with its top-left at (`x`, `y`), clipped to the page. */
function paste(page: Raster, part: Raster, x: number, y: number): void {
  for (let row = 0; row < part.height; row++) {
    const py = y + row;
    if (py < 0 || py >= page.height) continue;
    const from = Math.max(0, -x);
    const to = Math.min(part.width, page.width - x);
    if (to <= from) continue;
    const source = (row * part.width + from) * 4;
    page.data.set(
      part.data.subarray(source, source + (to - from) * 4),
      (py * page.width + x + from) * 4,
    );
  }
}

const containerLabel = (c: ProjectContainer, ref: string): string =>
  c.name ?? c.file?.split('/').pop() ?? ref;

/** Where the image puts the page: its size, its zoom and the canvas window it shows. */
interface PageLayout {
  readonly width: number;
  readonly height: number;
  readonly zoom: number;
  /** The canvas window the whole image shows, in canvas units: its top-left is the image's origin. */
  readonly region: Rect;
}

/** The size, zoom and canvas window of the image; `image-too-large` when it would pass the pixel limit. */
function layoutOf(bounds: Rect, labels: boolean, asked: number | undefined): PageLayout {
  const top = MARGIN + (labels ? LABEL_ROOM : 0);
  const zoom =
    asked ??
    Math.min(
      MAX_ZOOM,
      (PAGE_FIT_SIZE - 2 * MARGIN) / Math.max(1, bounds.width),
      (PAGE_FIT_SIZE - top - MARGIN) / Math.max(1, bounds.height),
    );
  const width = Math.max(1, Math.round(bounds.width * zoom) + 2 * MARGIN);
  const height = Math.max(1, Math.round(bounds.height * zoom) + top + MARGIN);
  if (width * height > MAX_PIXELS) {
    throw new ToolError(
      'image-too-large',
      `image with too many pixels (${width}×${height}; maximum ${MAX_PIXELS}): reduce the zoom, or leave it out to fit the page`,
      { width, height, zoom },
    );
  }
  const region = {
    x: bounds.x - MARGIN / zoom,
    y: bounds.y - top / zoom,
    width: width / zoom,
    height: height / zoom,
  };
  return { width, height, zoom, region };
}

/** What the containers' drawing left: the answer's `containers`, the names to paint and what was said on the way. */
interface DrawnScreens {
  readonly containers: Record<string, unknown>[];
  readonly names: GroupNode[];
  readonly arrows: number;
  readonly warnings: string[];
}

/** Draws each container as `render_container` does and pastes it at its canvas place. */
async function drawScreens(
  roots: Roots,
  from: PageSource,
  containers: readonly ProjectContainer[],
  layout: PageLayout,
  raster: Raster,
  options: PageImageOptions,
): Promise<DrawnScreens> {
  const { refs } = from;
  const { zoom, region } = layout;
  const out: DrawnScreens = { containers: [], names: [], arrows: 0, warnings: [] };
  let arrows = 0;
  for (const container of containers) {
    await checkpoint(options.signal);
    const scale = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, zoom * container.placement.scale),
    );
    const result = await drawContainer(
      roots,
      refs,
      container,
      {
        zoom: scale,
        drawingMode: options.drawingMode,
        format: options.format ?? 'png',
        arrows: true,
        signal: options.signal,
      },
      from.source,
    );
    const at = {
      x: Math.round((container.placement.x - region.x) * zoom),
      y: Math.round((container.placement.y - region.y) * zoom),
    };
    paste(raster, result.raster, at.x, at.y);
    arrows += Number(result.json.arrows ?? 0);
    out.warnings.push(
      ...[result.json.warning, result.warning].filter(
        (w): w is string => typeof w === 'string',
      ),
    );
    const ref = refs.ref('i', container.id);
    const alias = from.aliasOf?.get(container.id);
    out.containers.push({
      ref,
      ...(alias === undefined ? {} : { alias }),
      name: container.name,
      rect: rectJson({
        x: container.placement.x,
        y: container.placement.y,
        width: container.width * container.placement.scale,
        height: container.height * container.placement.scale,
      }),
      image: {
        x: at.x,
        y: at.y,
        width: result.raster.width,
        height: result.raster.height,
      },
    });
    out.names.push(
      nameChip(container.id, containerLabel(container, ref), at.x, at.y - LABEL_ROOM + 4),
    );
  }
  return { ...out, arrows };
}

/** Paints the arrows between containers (canvas space) and, with `labels`, the container names; returns the arrows drawn. */
function paintOverlay(
  raster: Raster,
  layout: PageLayout,
  between: readonly SpaceArrow[],
  names: readonly GroupNode[] | null,
): number {
  const { width, height, zoom, region } = layout;
  const fonts = builtinFontBook();
  const measure = measurerFor(fonts);
  const view = {
    scaleX: 1,
    scaleY: 1,
    originX: -region.x * zoom,
    originY: -region.y * zoom,
    clip: { x: 0, y: 0, width, height },
    fonts,
  };
  const drawn = arrowDrawing(between, paletteFor(CANVAS_COLOR), zoom, measure);
  if (drawn.count > 0) paintScene(raster, drawn.drawings, measure, view);
  if (names !== null) {
    const roots = names.map((root) => ({ root }));
    paintScene(raster, roots, measure, { ...view, originX: 0, originY: 0 });
  }
  return drawn.count;
}

/** The page's containers, or the error of a page that has none. */
function containersOf(p: Project, page: Page): ProjectContainer[] {
  const containers = p.containers.filter((c) => c.pageId === page.id);
  if (containers.length > 0) return containers;
  throw new ToolError(
    'invalid-arguments',
    `the page "${page.name}" has no container to draw`,
    {
      page: { id: page.id, name: page.name },
      hint: 'add a container to the page (add_container), or draw another page; see `pages` in get_project',
    },
  );
}

/** `render_page`: the page's containers at their canvas places, the arrows between them and the names. */
export async function renderPage(
  roots: Roots,
  from: PageSource,
  page: Page,
  options: PageImageOptions,
  images: ImageServer | null = null,
): Promise<ImageResult> {
  const p = from.refs.project;
  const containers = containersOf(p, page);
  const labels = options.labels ?? true;
  const format = options.format ?? 'png';
  const between = canvasArrows(p, page.id)
    .map((a) => inCanvas(p, a))
    .filter((a): a is SpaceArrow => a !== null);
  const layout = layoutOf(boundsOf(p, page.id, between), labels, options.zoom);
  const raster = createRaster(layout.width, layout.height);
  raster.data.fill(255);
  const screens = await drawScreens(roots, from, containers, layout, raster, options);
  await checkpoint(options.signal);
  const across = paintOverlay(raster, layout, between, labels ? screens.names : null);
  const bytes = await encodeImage(raster, format);
  const { warnings } = screens;
  return {
    json: {
      page: { id: page.id, name: page.name },
      format,
      width: layout.width,
      height: layout.height,
      zoom: layout.zoom,
      scale: layout.zoom,
      labels,
      drawingMode: options.drawingMode ?? null,
      // The canvas window the image shows (canvas units): a point `(x, y)` is at `((x - region.x) * scale, (y - region.y) * scale)`.
      region: rectJson(layout.region),
      containers: screens.containers,
      arrows: screens.arrows + across,
      ...(warnings.length === 0 ? {} : { warning: [...new Set(warnings)].join('; ') }),
      note: "the server's drawing of each container, as render_container draws it, placed at its place on the page's canvas; the arrows between containers are drawn over them",
      ...(await urlFields(images, bytes, format, `page ${page.name}`)),
    },
    image: { bytes, mimeType: MIME[format] },
  };
}
