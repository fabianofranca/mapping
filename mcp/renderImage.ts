import {
  containerBackgroundColor,
  isBackgroundContainer,
  layoutAfterOperation,
  paletteFor,
  projectIndex,
  type ReadingDirection,
  type Marking,
  type ProjectContainer,
} from '../src/model';
import {
  builtinFontBook,
  measurerFor,
  missingGlyphText,
  takeMissingGlyphs,
} from './image/textMeasurer';
import type { TokenSelection } from '../src/model/components/tokens';
import { ToolError } from './errors';
import { checkpoint } from './cancel';
import { encodeImage } from './image/codecs';
import { hexToRgb } from './image/compose';
import {
  paintContainerDrawingsWithImages,
  withDirection,
} from './image/containerDrawing';
import { drawingModeToPin, type DrawingModeInput } from './drawingModeInput';
import { MAX_PIXELS, MIME, type ImageFormat } from './image/formats';
import {
  clampRect,
  createRaster,
  crop,
  resize,
  type PixelRect,
  type Raster,
} from './image/raster';
import { loadImage, rectJson, scaleRect, sizeWarning, urlFields } from './imageTools';
import type { ImageResult, ImageSource, ImagesResult } from './imageTools';
import type { ImageServer } from './imageServer';
import { Refs } from './items';
import type { Roots } from './paths';
import { drawingImageResolver, drawingPhotoResolver } from './projects';
import { shownContainer } from './mirrorViews';

// `render_marking` and `render_container` (decision 32): the components' drawing as PNG, with real
// text, at the requested zoom and mode. It is the server's drawing, not a capture of the app.

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 8;

export interface RenderOptions {
  readonly zoom?: number;
  /** A map axis -> entry (the listed axes are pinned) or one entry for every axis that declares it. */
  readonly drawingMode?: DrawingModeInput;
  /** Pins the reading direction in the image (like `drawingMode`); absent = each container's effective one. */
  readonly direction?: ReadingDirection;
  /** `image` (default): the container's file (or the background color, without a file); `none`: transparent. */
  readonly background?: 'image' | 'none';
  /** Margin around the marking, in container pixels (`render_marking` only). */
  readonly padding?: number;
  /** A window of the container, in container pixels (`render_container` only; clipped to the container). */
  readonly region?: PixelRect;
  readonly format?: ImageFormat;
  /**
   * Draws the arrows whose two ends are in the drawn space (default `true`; stage #4306, decision 2): `false` draws
   * none. The response's `arrows` is how many were drawn.
   */
  readonly arrows?: boolean;
  /** The request's signal (stage #3560, decision 11): the render stops at its next stage when it is aborted. */
  readonly signal?: AbortSignal | undefined;
}

/** The ids of the marking and of all its descendants. */
function subtree(refs: Refs, marking: Marking): Set<string> {
  const children = projectIndex(refs.project).children;
  const ids = new Set<string>();
  const visit = (id: string) => {
    ids.add(id);
    for (const child of children.get(id) ?? []) visit(child.id);
  };
  visit(marking.id);
  return ids;
}

/** The background of the region: the container's file cropped and scaled, the background color or nothing. */
async function backdrop(
  roots: Roots,
  refs: Refs,
  container: ProjectContainer,
  region: PixelRect,
  size: { width: number; height: number },
  background: 'image' | 'none',
  imageSource: ImageSource | undefined,
  pinned: TokenSelection | undefined,
) {
  const out = createRaster(size.width, size.height);
  if (background === 'none') return { raster: out, warning: undefined };
  const shown = shownContainer(refs.project, container);
  if (isBackgroundContainer(shown)) {
    const [r, g, b] = hexToRgb(
      containerBackgroundColor(refs.project, container.id, pinned) ?? '#FFFFFF',
    );
    for (let i = 0; i < out.data.length; i += 4) {
      out.data[i] = r;
      out.data[i + 1] = g;
      out.data[i + 2] = b;
      out.data[i + 3] = 255;
    }
    return { raster: out, warning: undefined };
  }
  const loaded = await loadImage(roots, refs, shown, imageSource, pinned);
  const warning = sizeWarning(loaded, shown).warning;
  const scaled = scaleRect(region, loaded);
  const source = clampRect(scaled, loaded.raster);
  if (source === null) return { raster: out, warning };
  const cut = crop(loaded.raster, source);
  // The fractional window inside the whole-pixel crop: the background aligns with the drawing at any scale.
  const area = {
    x: scaled.x - source.x,
    y: scaled.y - source.y,
    width: Math.min(scaled.width, source.width - (scaled.x - source.x)),
    height: Math.min(scaled.height, source.height - (scaled.y - source.y)),
  };
  const raster = resize(cut, size.width, size.height, area);
  return { raster, warning };
}

/** Refuses output with too many pixels or a transparent background in JPEG. */
function checkLimits(
  size: { width: number; height: number; zoom: number },
  background: 'image' | 'none',
  format: ImageFormat,
): void {
  if (size.width * size.height > MAX_PIXELS) {
    throw new ToolError(
      'image-too-large',
      `image with too many pixels (${size.width}×${size.height}; maximum ${MAX_PIXELS}): reduce the zoom or the region`,
      size,
    );
  }
  if (background === 'none' && format === 'jpeg') {
    throw new ToolError(
      'invalid-arguments',
      'a transparent background (`background: "none"`) requires png or webp: jpeg has no transparency',
    );
  }
}

/** The map a `drawingMode` option pins (checked against the declared axes); absent without the option. */
function pinnedMode(refs: Refs, mode: DrawingModeInput | undefined) {
  return mode === undefined ? undefined : drawingModeToPin(refs.project, mode);
}

/**
 * The arrow palette of the drawn background (decision 8): the container's resolved background color in the effective
 * drawing mode; a file, or `background: "none"`, takes the light one.
 */
export function arrowPaletteOf(
  refs: Refs,
  container: ProjectContainer,
  background: 'image' | 'none',
  pinned: TokenSelection | undefined,
) {
  const color =
    background === 'none' ||
    !isBackgroundContainer(shownContainer(refs.project, container))
      ? null
      : containerBackgroundColor(refs.project, container.id, pinned);
  return paletteFor(color);
}

/** The `arrows` paint option: the arrows with the drawn background's palette, unless the call said `arrows: false`. */
function arrowOption(
  options: RenderOptions,
  refs: Refs,
  container: ProjectContainer,
  background: 'image' | 'none',
  pinned: TokenSelection | undefined,
) {
  return options.arrows === false
    ? {}
    : { arrows: { palette: arrowPaletteOf(refs, container, background, pinned) } };
}

/** A drawn window of a container: the raster before `encodeImage` and the fields of the response. */
interface DrawnRegion {
  readonly raster: Raster;
  readonly format: ImageFormat;
  /** The response fields, without the image's `url`/`markdown` (they depend on the encoded bytes). */
  readonly json: Record<string, unknown>;
}

async function drawRegion(
  roots: Roots,
  refs: Refs,
  container: ProjectContainer,
  region: PixelRect,
  options: RenderOptions,
  markingIds: ReadonlySet<string> | undefined,
  source: ImageSource | undefined,
): Promise<DrawnRegion> {
  const pinned = pinnedMode(refs, options.drawingMode);
  const zoom = options.zoom ?? 1;
  const width = Math.max(1, Math.round(region.width * zoom));
  const height = Math.max(1, Math.round(region.height * zoom));
  const background = options.background ?? 'image';
  const format = options.format ?? 'png';
  checkLimits({ width, height, zoom }, background, format);
  const { raster, warning } = await backdrop(
    roots,
    refs,
    container,
    region,
    { width, height },
    background,
    source,
    pinned,
  );
  await checkpoint(options.signal);
  // Characters noted before this drawing (a batch's layout, another container) are not this drawing's (CL1, P6).
  glyphNotes(refs);
  const scaleX = width / region.width;
  const scaleY = height / region.height;
  const drawn = await paintContainerDrawingsWithImages(
    raster,
    {
      project: refs.project,
      catalog: refs.loaded.catalog,
      fonts: refs.loaded.fonts,
      people: refs.loaded.people,
      images: drawingImageResolver(roots, refs.loaded),
      personPhotos: drawingPhotoResolver(roots, refs.loaded),
    },
    container.id,
    {
      scaleX,
      scaleY,
      originX: -region.x * scaleX,
      originY: -region.y * scaleY,
      clip: { x: 0, y: 0, width, height },
    },
    {
      ...(markingIds === undefined ? {} : { markingIds }),
      ...(pinned === undefined ? {} : { drawingMode: pinned }),
      ...(options.direction === undefined ? {} : { direction: options.direction }),
      ...arrowOption(options, refs, container, background, pinned),
      signal: options.signal,
    },
  );
  await checkpoint(options.signal);
  const glyphs = glyphNotes(refs);
  const warnings = [warning, ...drawn.notes, ...glyphs].filter((w) => w !== undefined);
  return {
    raster,
    format,
    json: {
      container: { ref: refs.ref('i', container.id), file: container.file },
      format,
      width,
      height,
      zoom,
      background,
      drawingMode: options.drawingMode ?? null,
      direction: options.direction ?? null,
      region: rectJson(region),
      drawings: drawn.count,
      arrows: drawn.arrows,
      ...(warnings.length === 0 ? {} : { warning: warnings.join('; ') }),
      note: "the server's drawing (bundled free font or the library's), not a capture of the app; the images of the library package are drawn from its files; a remote image becomes a placeholder",
    },
  };
}

/**
 * `refs` with the project laid out in the `direction` the image pins, as the app lays it: the child markings of a
 * slot move with the slot they are drawn in.
 */
function inDirection(refs: Refs, direction: ReadingDirection | undefined): Refs {
  if (direction === undefined) return refs;
  const { catalog, fonts, people } = refs.loaded;
  const { project } = layoutAfterOperation(
    refs.project,
    withDirection(refs.project, direction),
    catalog,
    measurerFor(fonts ?? builtinFontBook()),
    true,
    undefined,
    people,
  );
  return new Refs({ ...refs.loaded, project });
}

async function renderRegion(
  roots: Roots,
  refs: Refs,
  container: ProjectContainer,
  region: PixelRect,
  options: RenderOptions,
  markingIds: ReadonlySet<string> | undefined,
  images: ImageServer | null,
  source: ImageSource | undefined,
): Promise<{ json: Record<string, unknown>; image: ImageResult['image'] }> {
  const drawn = await drawRegion(
    roots,
    refs,
    container,
    region,
    options,
    markingIds,
    source,
  );
  await checkpoint(options.signal);
  const bytes = await encodeImage(drawn.raster, drawn.format);
  return {
    json: { ...drawn.json, ...(await urlFields(images, bytes, drawn.format, 'drawing')) },
    image: { bytes, mimeType: MIME[drawn.format] },
  };
}

/** `render_marking`: the drawing of the marking and its subtree. */
export async function renderMarking(
  roots: Roots,
  asked: Refs,
  stored: Marking,
  options: RenderOptions,
  images: ImageServer | null = null,
  source?: ImageSource,
): Promise<ImageResult> {
  const refs = inDirection(asked, options.direction);
  const marking = projectIndex(refs.project).markings.get(stored.id) ?? stored;
  const container =
    marking.containerId === null
      ? undefined
      : projectIndex(refs.project).containers.get(marking.containerId);
  if (!container)
    throw new ToolError('not-found', "the marking's container was not found");
  const padding = options.padding ?? 0;
  const region = clampRect(
    {
      x: marking.rect.x - padding,
      y: marking.rect.y - padding,
      width: marking.rect.width + 2 * padding,
      height: marking.rect.height + 2 * padding,
    },
    container,
  );
  if (!region) {
    throw new ToolError(
      'marking-outside-image',
      'the marking is outside the container: nothing to draw',
      {
        rect: rectJson(marking.rect),
        container: { width: container.width, height: container.height },
      },
    );
  }
  const result = await renderRegion(
    roots,
    refs,
    container,
    region,
    options,
    subtree(refs, marking),
    images,
    source,
  );
  return {
    json: { ref: refs.ref('m', marking.id), ...result.json },
    image: result.image,
  };
}

/**
 * The window `render_container` draws: the whole container, or the asked `region` clipped to it
 * (with a warning when it was clipped); a region that does not touch the container is refused.
 */
function containerRegion(
  container: ProjectContainer,
  asked: PixelRect | undefined,
): { region: PixelRect; warning?: string } {
  const whole = { x: 0, y: 0, width: container.width, height: container.height };
  if (asked === undefined) return { region: whole };
  const region = clampRect(asked, container);
  if (!region) {
    throw new ToolError(
      'region-outside-container',
      'the region does not touch the container: nothing to draw',
      {
        region: rectJson(asked),
        container: { width: container.width, height: container.height },
      },
    );
  }
  const clipped =
    region.x !== asked.x ||
    region.y !== asked.y ||
    region.width !== asked.width ||
    region.height !== asked.height;
  return clipped
    ? {
        region,
        warning: `the region was clipped to the container (${container.width} × ${container.height})`,
      }
    : { region };
}

/** A container drawn to a raster (nothing encoded): what `render_container` and the compare share. */
export interface DrawnContainer {
  readonly raster: Raster;
  readonly format: ImageFormat;
  /** The fields of the response before the image's `url`/`markdown`, without the region's `warning`. */
  readonly json: Record<string, unknown>;
  /** The window that was drawn, in container pixels (the whole container without `region`). */
  readonly region: PixelRect;
  /** The warning of a clipped `region`. */
  readonly warning: string | undefined;
}

/** The `missing-glyph` lines of the characters the drawing found no font for (decision 23 of #4002). */
function glyphNotes(refs: Refs): string[] {
  return takeMissingGlyphs(refs.loaded.fonts ?? builtinFontBook()).map(
    (g) => `missing-glyph: ${missingGlyphText(g)}`,
  );
}

/** The drawing of the components of the container (all of it, or a `region`), as a raster. */
export async function drawContainer(
  roots: Roots,
  refs: Refs,
  container: ProjectContainer,
  options: RenderOptions,
  source?: ImageSource,
): Promise<DrawnContainer> {
  const { region, warning } = containerRegion(container, options.region);
  const drawn = await drawRegion(
    roots,
    inDirection(refs, options.direction),
    container,
    region,
    options,
    undefined,
    source,
  );
  return { ...drawn, region, warning };
}

/** `render_container`: the drawing of the components of the container (all of it, or a `region`). */
export async function renderContainer(
  roots: Roots,
  refs: Refs,
  container: ProjectContainer,
  options: RenderOptions,
  images: ImageServer | null = null,
  source?: ImageSource,
): Promise<ImageResult> {
  const drawn = await drawContainer(roots, refs, container, options, source);
  await checkpoint(options.signal);
  const bytes = await encodeImage(drawn.raster, drawn.format);
  const json: Record<string, unknown> = {
    ref: refs.ref('i', container.id),
    ...drawn.json,
    ...(await urlFields(images, bytes, drawn.format, 'drawing')),
  };
  const warnings = [json.warning, drawn.warning].filter((w) => w !== undefined);
  return {
    json: { ...json, ...(warnings.length === 0 ? {} : { warning: warnings.join('; ') }) },
    image: { bytes, mimeType: MIME[drawn.format] },
  };
}

/** The most containers one `render_container` call draws with `refs` (decision 20 of #4002). */
export const MAX_RENDER_REFS = 12;
export const MIN_RENDER_REFS = 2;

/** A container of a `refs` call, with what the preview knows about the reference that named it. */
export interface RenderedEntry {
  readonly container: ProjectContainer;
  /** The `$alias` the call cited (a container the batch creates). */
  readonly alias?: string | undefined;
  readonly provisional?: true | undefined;
}

/**
 * `render_container` with `refs`: each container drawn as a single `ref` draws it, in order, over the same
 * `refs` (the batch was prepared once by the caller). The answer lists `containers` (`ref`, `alias`, size and
 * `warnings`, plus `url`/`markdown` when served) and carries one image per container.
 */
export async function renderContainers(
  roots: Roots,
  refs: Refs,
  entries: readonly RenderedEntry[],
  options: RenderOptions,
  images: ImageServer | null = null,
  source?: ImageSource,
): Promise<ImagesResult> {
  const containers: Record<string, unknown>[] = [];
  const pictures: ImagesResult['images'][number][] = [];
  for (const entry of entries) {
    const one = await renderContainer(
      roots,
      refs,
      entry.container,
      options,
      images,
      source,
    );
    const { warning, ...fields } = one.json;
    containers.push({
      ref: fields.ref,
      ...(entry.alias === undefined ? {} : { alias: entry.alias }),
      ...(entry.provisional === undefined ? {} : { provisional: true }),
      width: fields.width,
      height: fields.height,
      ...(fields.url === undefined ? {} : { url: fields.url }),
      ...(fields.markdown === undefined ? {} : { markdown: fields.markdown }),
      warnings: typeof warning === 'string' ? warning.split('; ') : [],
    });
    pictures.push(one.image);
  }
  return { json: { containers }, images: pictures };
}
