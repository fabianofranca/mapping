import {
  createDrawingCache,
  type DrawingModeMap,
  type ComponentCatalog,
  type ComponentDrawing,
  type PeopleLookup,
  type Project,
  type ReadingDirection,
} from '../../src/model';
import { splitOverlay } from '../../src/model/components/overlay';
import { checkpoint } from '../cancel';
import { imageRefsOf, type ImageResolver, type PackageImages } from './packageImages';
import {
  personPhotoRefsOf,
  type PersonPhotoResolver,
  type PersonPhotos,
} from './personPhotos';
import type { Raster } from './raster';
import { paintScene, type SceneView } from './sceneRaster';
import type { TextMeasurer } from '../../src/model/components/instantiate';
import { builtinFontBook, measurerFor, type FontBook } from './textMeasurer';

// The drawing of a container's components onto a raster: the same for `get_marking_image`
// (container without a file), `render_marking` and `render_container`.

export interface DrawingSource {
  readonly project: Project;
  readonly catalog: ComponentCatalog;
  readonly fonts?: FontBook;
  /** The people's names the drawing reads (`LoadedProject.people`): a mention draws `@Name`. */
  readonly people?: PeopleLookup;
  /** Finds and decodes the package images the drawings cite; absent = every package image is the placeholder. */
  readonly images?: ImageResolver;
  /** Finds and decodes the people's photos the mention chips cite; absent = every avatar draws its initials. */
  readonly personPhotos?: PersonPhotoResolver;
}

export interface PaintOptions {
  /** Only these markings (and no others); absent = all those of the container. */
  readonly markingIds?: ReadonlySet<string>;
  /** Pins the drawing mode across the whole container; absent = each one's effective mode. */
  readonly drawingMode?: DrawingModeMap;
  /** Pins the reading direction across the whole container; absent = each one's effective direction. */
  readonly direction?: ReadingDirection;
  /** The request's signal (stage #3560, decision 11): the paint stops, between its stages, when it is aborted. */
  readonly signal?: AbortSignal | undefined;
}

const caches = new WeakMap<FontBook, ReturnType<typeof createDrawingCache>>();

/**
 * The project with the axes of `mode` pinned everywhere (on the project and on the containers that pin their
 * own); the other axes stay as each container's effective mode has them.
 */
export function withDrawingMode(p: Project, mode: DrawingModeMap): Project {
  return {
    ...p,
    drawingMode: { ...p.drawingMode, ...mode },
    containers: p.containers.map((c) =>
      c.drawingMode == null ? c : { ...c, drawingMode: { ...c.drawingMode, ...mode } },
    ),
  };
}

/** The project with `direction` everywhere (the project's and that of the containers that pin their own). */
export function withDirection(p: Project, direction: ReadingDirection): Project {
  return {
    ...p,
    direction,
    containers: p.containers.map((c) => (c.direction == null ? c : { ...c, direction })),
  };
}

interface Selected {
  /** In painting order: the bases, then the overlays (more entries than `count` when some drawing has an overlay). */
  readonly drawings: ComponentDrawing[];
  /** How many markings have a drawing (the overlays do not count twice). */
  readonly count: number;
  readonly measure: TextMeasurer;
  readonly fonts: FontBook;
}

/**
 * The drawings in painting order: each one without its `overlay` nodes (the bases, in drawing order), then the
 * overlay of each one that has some (same `specId`, `clip` and `clipShape` as its drawing), so they land above
 * every child marking of the container. A drawing with no overlay is returned as it is.
 */
function withOverlays(drawings: readonly ComponentDrawing[]): ComponentDrawing[] {
  const bases: ComponentDrawing[] = [];
  const overlays: ComponentDrawing[] = [];
  for (const drawing of drawings) {
    const { base, overlay } = splitOverlay(drawing.root);
    bases.push(base === drawing.root ? drawing : { ...drawing, root: base });
    if (overlay !== undefined) overlays.push({ ...drawing, root: overlay });
  }
  return [...bases, ...overlays];
}

/** The drawings of the container's components that `options` asks for, in drawing order. */
function selectDrawings(
  source: DrawingSource,
  containerId: string,
  options: PaintOptions,
): Selected {
  const fonts = source.fonts ?? builtinFontBook();
  const measure = measurerFor(fonts);
  let cache = caches.get(fonts);
  if (cache === undefined) {
    cache = createDrawingCache();
    caches.set(fonts, cache);
  }
  const moded =
    options.drawingMode === undefined
      ? source.project
      : withDrawingMode(source.project, options.drawingMode);
  const project =
    options.direction === undefined ? moded : withDirection(moded, options.direction);
  // Only this container's drawings are built (stage #3560, decision 10): a render does not pay for its siblings.
  const selected = [
    ...cache(
      project,
      source.catalog,
      measure,
      0,
      undefined,
      containerId,
      source.people,
    ).values(),
  ].filter(
    (d) =>
      d.containerId === containerId &&
      // What sits in a slot hidden by `visible`, or under one, is not drawn (as in the app).
      d.hidden !== true &&
      (options.markingIds === undefined || options.markingIds.has(d.markingId)),
  );
  return { drawings: withOverlays(selected), count: selected.length, measure, fonts };
}

/**
 * Paints onto `raster` the drawing of the components of the markings of `containerId`, in drawing order.
 * Without the package images (a package image is the placeholder); `paintContainerDrawingsWithImages`
 * decodes them first.
 */
export function paintContainerDrawings(
  raster: Raster,
  source: DrawingSource,
  containerId: string,
  view: Omit<SceneView, 'fonts' | 'images' | 'photos'>,
  options: PaintOptions = {},
): number {
  const { drawings, count, measure, fonts } = selectDrawings(
    source,
    containerId,
    options,
  );
  paintScene(raster, drawings, measure, { ...view, fonts });
  return count;
}

/** What `paintContainerDrawingsWithImages` did: the drawings painted and why an image was not drawn. */
export interface PaintedContainer {
  readonly count: number;
  /** One line for each package image that is the placeholder (missing, corrupt, over a limit). */
  readonly notes: readonly string[];
}

/** The package images the drawings cite, decoded; `undefined` without a resolver or a citation. */
async function loadImages(
  source: DrawingSource,
  drawings: readonly ComponentDrawing[],
): Promise<PackageImages | undefined> {
  const refs = source.images === undefined ? [] : imageRefsOf(drawings);
  return source.images !== undefined && refs.length > 0 ? source.images(refs) : undefined;
}

/** The photos the mention chips cite, decoded (stage #4537, C4); `undefined` without a resolver or a citation. */
async function loadPhotos(
  source: DrawingSource,
  drawings: readonly ComponentDrawing[],
): Promise<PersonPhotos | undefined> {
  const refs = source.personPhotos === undefined ? [] : personPhotoRefsOf(drawings);
  return source.personPhotos !== undefined && refs.length > 0
    ? source.personPhotos(refs)
    : undefined;
}

/**
 * `paintContainerDrawings` with the package images: the ones the drawings cite are decoded
 * (`source.images`: cached by file stamp, within the limits of decision 12) before painting.
 */
export async function paintContainerDrawingsWithImages(
  raster: Raster,
  source: DrawingSource,
  containerId: string,
  view: Omit<SceneView, 'fonts' | 'images' | 'photos'>,
  options: PaintOptions = {},
): Promise<PaintedContainer> {
  const { drawings, count, measure, fonts } = selectDrawings(
    source,
    containerId,
    options,
  );
  await checkpoint(options.signal);
  const images = await loadImages(source, drawings);
  const photos = await loadPhotos(source, drawings);
  paintScene(raster, drawings, measure, {
    ...view,
    fonts,
    ...(images === undefined ? {} : { images }),
    ...(photos === undefined ? {} : { photos }),
  });
  return { count, notes: images?.notes ?? [] };
}
