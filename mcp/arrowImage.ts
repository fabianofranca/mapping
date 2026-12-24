import {
  arrowsOfSpace,
  containerBackgroundColor,
  curvePath,
  isBackgroundContainer,
  projectIndex,
  type Arrow,
  type ArrowPoint,
  type SpaceArrow,
} from '../src/model';
import { arrowPointsSpace } from '../src/model/arrows';
import { ToolError } from './errors';
import { encodeImage } from './image/codecs';
import { MARKING_OUTLINE, DEFAULT_MAX_SIZE, compose } from './image/compose';
import { MIME } from './image/formats';
import { OUTLINE_THICKNESS, type PixelRect } from './image/raster';
import { rectJson, urlFields } from './imageTools';
import type { ImageResult, MarkingImageOptions } from './imageTools';
import type { ImageServer } from './imageServer';
import type { Refs } from './items';
import type { Roots } from './paths';
import { shownContainer } from './mirrorViews';
import { MIN_ZOOM, drawContainer } from './renderImage';

// `get_marking_image` on an arrow (stage #4306, MV2, decisions 3 and 12): the crop of the box over the arrow's drawn
// path and both ends, or the whole container with that box outlined, drawn like `render_container` (the file underneath,
// the components, the arrows). An arrow whose ends are not in one container has no image.

/** The error of an arrow with no image: between containers, on the canvas, or with no route. */
export function arrowWithoutImage(): ToolError {
  return new ToolError(
    'arrow',
    'an arrow between containers or on the canvas has no image',
    {
      hint: 'an arrow between containers or on the canvas has no image; render_container of a container draws the arrows whose two ends are in it',
    },
  );
}

/** The arrow's drawn stroke in container pixels (the sampled curve, or the route points). */
function strokeOf(arrow: SpaceArrow): readonly ArrowPoint[] {
  const { points, fromSide, toSide } = arrow.route;
  return arrow.style === 'curve' ? curvePath(points, fromSide, toSide).path : points;
}

/** The box over the arrow's drawn path and both ends' rectangles, in container pixels. */
function boxOver(arrow: SpaceArrow, ends: readonly PixelRect[]): PixelRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of strokeOf(arrow)) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  for (const r of ends) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.width);
    y1 = Math.max(y1, r.y + r.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The box widened by `padding`, clipped to the container; `null` when nothing of it is left. */
function paddedRegion(
  box: PixelRect,
  padding: number,
  container: { width: number; height: number },
): PixelRect | null {
  const x0 = Math.max(0, Math.floor(box.x - padding));
  const y0 = Math.max(0, Math.floor(box.y - padding));
  const x1 = Math.min(container.width, Math.ceil(box.x + box.width + padding));
  const y1 = Math.min(container.height, Math.ceil(box.y + box.height + padding));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/** What the arrow's image is made of: its container, its drawn arrow, the box over it. */
function targetOf(refs: Refs, arrow: Arrow) {
  const index = projectIndex(refs.project);
  const { containerId } = arrowPointsSpace(refs.project, arrow);
  const container = containerId === null ? undefined : index.containers.get(containerId);
  const drawn =
    container === undefined
      ? undefined
      : arrowsOfSpace(refs.project, container.id).find((a) => a.id === arrow.id);
  const from = index.markings.get(arrow.from);
  const to = index.markings.get(arrow.to);
  if (container === undefined || drawn === undefined || !from || !to) {
    throw arrowWithoutImage();
  }
  return { container, drawn, box: boxOver(drawn, [from.rect, to.rect]) };
}

/** The window the image shows: the whole container in `context` mode, else the box widened by `padding`. */
function windowOf(
  mode: 'crop' | 'context',
  box: PixelRect,
  padding: number,
  container: { width: number; height: number },
): PixelRect {
  const region =
    mode === 'context'
      ? { x: 0, y: 0, width: container.width, height: container.height }
      : paddedRegion(box, padding, container);
  if (region === null) {
    throw new ToolError(
      'marking-outside-image',
      'the arrow is outside the container: nothing to crop',
      { container: { width: container.width, height: container.height } },
    );
  }
  return region;
}

/** The response's `warning`: the drawing's own and the one for an `outlineChildren` an arrow cannot have. */
function warningOf(
  drawn: { json: Record<string, unknown>; warning: string | undefined },
  options: MarkingImageOptions,
): { warning?: string } {
  const all = [
    drawn.json.warning,
    drawn.warning,
    options.outlineChildren
      ? '`outlineChildren` is ignored on an arrow: it has no children'
      : undefined,
  ].filter((w): w is string => typeof w === 'string');
  return all.length === 0 ? {} : { warning: all.join('; ') };
}

const NOTE_BACKGROUND =
  'drawing of the components and the arrows, the same as render_container';
const NOTE_FILE =
  "the container's file with the drawing of the components and the arrows over it, the same as render_container";

/** `get_marking_image` of an arrow with both ends in one container. */
export async function arrowImage(
  roots: Roots,
  refs: Refs,
  arrow: Arrow,
  options: MarkingImageOptions,
  images: ImageServer | null = null,
): Promise<ImageResult> {
  const { container, box } = targetOf(refs, arrow);
  const mode = options.mode ?? 'crop';
  const padding = options.padding ?? 0;
  const maxSize = options.maxSize ?? DEFAULT_MAX_SIZE;
  const region = windowOf(mode, box, padding, container);
  // Drawn at the zoom that fits `maxSize` (never above 1), so the arrows keep their on-screen sizes.
  const zoom = Math.max(
    MIN_ZOOM,
    Math.min(1, maxSize / Math.max(region.width, region.height)),
  );
  const format = options.format ?? 'png';
  const drawn = await drawContainer(roots, refs, container, {
    zoom,
    region,
    format,
    arrows: true,
  });
  const scale = drawn.raster.width / drawn.region.width;
  const inOutput = (r: PixelRect): PixelRect => ({
    x: Math.round((r.x - drawn.region.x) * scale),
    y: Math.round((r.y - drawn.region.y) * scale),
    width: Math.max(1, Math.round(r.width * scale)),
    height: Math.max(1, Math.round(r.height * scale)),
  });
  const whole = { x: 0, y: 0, width: drawn.raster.width, height: drawn.raster.height };
  const outlines =
    mode === 'context' ? [{ rect: inOutput(box), color: MARKING_OUTLINE }] : [];
  const composed = compose(drawn.raster, whole, outlines, maxSize);
  const bytes = await encodeImage(composed.raster, format);
  return {
    json: {
      ref: refs.ref('m', arrow.id),
      mode,
      from: refs.ref('m', arrow.from),
      to: refs.ref('m', arrow.to),
      container: {
        ref: refs.ref('i', container.id),
        file: container.file,
        background: container.background,
        resolvedBackground: containerBackgroundColor(refs.project, container.id),
      },
      drawing: 'rendered',
      drawingNote: isBackgroundContainer(shownContainer(refs.project, container))
        ? NOTE_BACKGROUND
        : NOTE_FILE,
      format,
      width: composed.raster.width,
      height: composed.raster.height,
      scale: scale * composed.scale,
      // The region of the container the output shows (container pixels).
      region: rectJson(drawn.region),
      padding,
      arrows: drawn.json.arrows,
      // Where the box over the arrow and its ends ended up in the output (pixels of the returned image).
      markingInOutput: rectJson(inOutput(box)),
      ...(mode === 'context'
        ? { markingOutline: { color: MARKING_OUTLINE, thickness: OUTLINE_THICKNESS } }
        : {}),
      ...warningOf(drawn, options),
      ...(await urlFields(images, bytes, format, arrow.name ?? 'arrow')),
    },
    image: { bytes, mimeType: MIME[format] },
  };
}
