import {
  followOriginal,
  mirrorsOf,
  requireNotMirror,
  withMirrorIds,
} from './mirrorIndex';
import { arrowIdsAttachedTo, withoutArrows } from './arrows';
import { withMovedPerspectivePoints } from './perspectiveArrows';
import { normalizedContainerClasses } from './containerClasses';
import {
  checkVariantGroup,
  pruneLoneVariantGroups,
  variantGroupsOf,
} from './containerVariants';
import { MAX_DENSITY, MIN_DENSITY, withoutDensity } from './density';
import { mayLieOutside } from './edgeRule';
import { fail } from './errors';
import { TOKEN_NAME_PATTERN } from './components/tokens';
import { HEX_COLOR_RE } from './hexColor';
import { idInUse } from './projectIndex';
import {
  MIN_MARKING_SIZE,
  bottom,
  clamp,
  EPSILON,
  containsRect,
  effectiveMinSize,
  imageCanvasRect,
  imagePixelRect,
  rectsOverlap,
  right,
  snapPlacement,
  snapScale,
  type Size,
} from './geometry';
import { settleFrom, type SettleOptions } from './hierarchySettle';
import {
  canDeleteImage,
  canEditImagePlacement,
  canReplaceImage,
  requireUnlocked,
} from './locks';
import { findById, normalizeOptionalName, updateById } from './project';
import { countBrokenRefs } from './refs';
import { containersOfPage, firstPageId, requirePage } from './spaces';
import type {
  ContainerBackground,
  Marking,
  Placement,
  Project,
  ProjectContainer,
  Rect,
} from './types';

/** Longest side of a newly added image, in canvas units. */
export const INITIAL_IMAGE_SIZE = 1000;
/** Space between the new image and the rightmost image, in canvas units. */
export const IMAGE_GAP = 50;
/** Gap between a new piece and the obstacles, in the space's units (image or canvas pixels). */
export const PLACEMENT_GAP = 8;
/** Largest aspect-ratio difference considered "the same" when replacing an image. */
export const ASPECT_TOLERANCE = 0.01;

/** Largest side (width or height) of a container without a file, in pixels. */
export const MAX_CONTAINER_SIZE = 20000;

export interface ImageFile {
  readonly file: string;
  readonly width: number;
  readonly height: number;
}

function checkDimensions({
  width,
  height,
}: {
  readonly width: number;
  readonly height: number;
}): void {
  const ok = (n: number) => Number.isInteger(n) && n > 0;
  if (!ok(width) || !ok(height)) fail('invalid-dimensions');
}

/**
 * Valid background: `#RRGGBB` (returned in uppercase) or a token reference `{ $token }` whose name matches
 * `[a-z0-9][a-z0-9-]*`. Whether the token is declared is not checked here (the MCP layer does).
 */
function checkBackground(background: ContainerBackground): ContainerBackground {
  if (typeof background === 'string') {
    if (!HEX_COLOR_RE.test(background)) fail('invalid-color');
    return background.toUpperCase();
  }
  const name: unknown = background.$token;
  if (typeof name !== 'string' || !TOKEN_NAME_PATTERN.test(name)) fail('invalid-color');
  return { $token: background.$token };
}

function sameBackground(
  a: ContainerBackground | null,
  b: ContainerBackground | null,
): boolean {
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    return a.$token === b.$token;
  }
  return a === b;
}

/** Dimensions of a container without a file: integers from 1 to `MAX_CONTAINER_SIZE`. */
function checkBackgroundDimensions(size: {
  readonly width: number;
  readonly height: number;
}): void {
  checkDimensions(size);
  if (size.width > MAX_CONTAINER_SIZE || size.height > MAX_CONTAINER_SIZE) {
    fail('invalid-dimensions');
  }
}

/** `true` if the image is a container without a file (no file, only a background color). */
export function isBackgroundContainer(image: Pick<ProjectContainer, 'file'>): boolean {
  return image.file === null;
}

export function checkPlacement({ x, y, scale }: Placement): void {
  if (![x, y, scale].every(Number.isFinite) || scale <= 0) fail('invalid-placement');
}

/** Free position to the right of all images (except `excludeId`). */
export function placementAtRight(
  p: Project,
  scale: number,
  excludeId?: string,
  pageId?: string,
): Placement {
  const others = containersOfPage(p, pageId).filter((i) => i.id !== excludeId);
  const rects = others.map((i) => imageCanvasRect(i, i.placement));
  if (rects.length === 0) return snapPlacement({ x: 0, y: 0, scale });
  const rightmost = rects.reduce((a, b) => (right(b) > right(a) ? b : a));
  return snapPlacement({ x: right(rightmost) + IMAGE_GAP, y: rightmost.y, scale });
}

/** Open interval of `y` (from the top edge) that overlaps an obstacle. */
type YSpan = readonly [number, number];

/** Intervals of `y` blocked by the obstacles crossing the column from `x` to `x + width`, sorted and merged. */
function forbiddenYs(
  obstacles: readonly Rect[],
  x: number,
  width: number,
  height: number,
): YSpan[] {
  const spans: [number, number][] = [];
  for (const o of obstacles) {
    if (!rectsOverlap({ x, y: o.y, width, height: o.height }, o)) continue;
    spans.push([o.y - height + EPSILON, bottom(o) - EPSILON]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] < last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

/** `y` falls inside some open interval (binary search over the merged intervals). */
function isBlocked(spans: readonly YSpan[], y: number): boolean {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [from, to] = spans[mid] as YSpan;
    if (y <= from) hi = mid - 1;
    else if (y >= to) lo = mid + 1;
    else return true;
  }
  return false;
}

/**
 * The nearest free spot to `wanted` (top-left corner) for a rectangle of
 * `width` × `height` that does not overlap any of the `obstacles`. Tests the requested point and
 * the fits against the obstacles' edges (with the `gap`); the smallest distance wins and the
 * first one breaks ties. There is always one (to the right of all the obstacles). Valid for any
 * canvas space: serves `placementNear` and the arrival of perspectives.
 */
export function nearestFreeSpot(
  obstacles: readonly Rect[],
  width: number,
  height: number,
  wanted: { readonly x: number; readonly y: number },
  gap: number = IMAGE_GAP,
): { x: number; y: number } {
  const xs = [wanted.x];
  const ys = [wanted.y];
  for (const o of obstacles) {
    xs.push(right(o) + gap, o.x - gap - width);
    ys.push(o.y + o.height + gap, o.y - gap - height);
  }
  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  for (const x of xs) {
    // Only the obstacles crossing the column [x, x + width) block any y; each one blocks the
    // open interval of y where the rectangle would overlap it.
    const blocked = forbiddenYs(obstacles, x, width, height);
    for (const y of ys) {
      if (isBlocked(blocked, y)) continue;
      const distance = Math.hypot(x - wanted.x, y - wanted.y);
      if (distance < bestDistance) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  if (best) return best;
  if (obstacles.length === 0) return { x: wanted.x, y: wanted.y };
  const rightmost = obstacles.reduce((a, b) => (right(b) > right(a) ? b : a));
  return { x: right(rightmost) + gap, y: rightmost.y };
}

/**
 * Is the rectangle free? It fits in `area` (when there is one) and overlaps none of the `obstacles`
 * (`rectsOverlap`, positive area: touching is not overlapping).
 */
export function isFreeRect(
  rect: Rect,
  obstacles: readonly Rect[],
  area: Rect | null,
): boolean {
  if (area !== null && !containsRect(area, rect)) return false;
  return !obstacles.some((o) => rectsOverlap(rect, o));
}

/** Candidate coordinates of one axis, integers and always away from the obstacle (ceiling ahead, floor behind). */
function spotAxis(
  wanted: number,
  size: number,
  gap: number,
  edges: readonly (readonly [number, number])[],
  bounds: readonly [number, number] | null,
): number[] {
  const values = [wanted];
  if (bounds !== null) values.push(Math.ceil(bounds[0]), Math.floor(bounds[1] - size));
  for (const [low, high] of edges) {
    values.push(Math.ceil(high + gap), Math.floor(low - gap - size));
  }
  // No duplicates (grids and repeated pieces give the same edge several times); the order of
  // first appearance stays, and it breaks distance ties.
  const unique = [...new Set(values)];
  return bounds === null
    ? unique
    : unique.filter((v) => v >= bounds[0] && v + size <= bounds[1]);
}

/**
 * The nearest free spot to `wanted` (top-left corner) for a rectangle of
 * `width` × `height` that does not overlap any of the `obstacles`, **inside `area`** (when
 * there is one). The candidates are `wanted` itself, the fits against the obstacles' edges
 * (with the `gap`) and the edges of `area` (no gap: the piece may touch them); only what fits in the
 * area and is free counts. The smallest distance wins and the first one breaks ties. With `area`,
 * returns `null` when there is no valid candidate; without `area` there is always one (to the
 * right of all). Integer coordinates.
 */
export function nearestFreeSpotIn(
  obstacles: readonly Rect[],
  width: number,
  height: number,
  wanted: { readonly x: number; readonly y: number },
  area: Rect | null,
  gap: number = PLACEMENT_GAP,
): { x: number; y: number } | null {
  const xs = spotAxis(
    wanted.x,
    width,
    gap,
    obstacles.map((o) => [o.x, right(o)] as const),
    area === null ? null : [area.x, right(area)],
  );
  const ys = spotAxis(
    wanted.y,
    height,
    gap,
    obstacles.map((o) => [o.y, bottom(o)] as const),
    area === null ? null : [area.y, bottom(area)],
  );
  return nearestOf(obstacles, width, height, wanted, xs, ys);
}

/**
 * The nearest free candidate of `xs` × `ys` to `wanted` (the smallest distance wins; the first of `xs` then `ys` breaks
 * ties). The columns go from the nearest to `wanted.x` outward and the search stops at the first one farther than the best
 * spot found (no spot of a farther column is nearer), so the columns that cannot win never pay for `forbiddenYs`: a slot
 * with many siblings costs about what a slot with few does. A column at exactly the best distance still counts, and the
 * tie goes to the one that comes first in `xs`, so the result is the one of trying every column in order.
 */
function nearestOf(
  obstacles: readonly Rect[],
  width: number,
  height: number,
  wanted: { readonly x: number; readonly y: number },
  xs: readonly number[],
  ys: readonly number[],
): { x: number; y: number } | null {
  const columns = xs
    .map((x, order) => ({ x, order, away: Math.abs(x - wanted.x) }))
    .sort((a, b) => a.away - b.away || a.order - b.order);
  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  let bestOrder = Infinity;
  for (const { x, order, away } of columns) {
    if (away > bestDistance) break;
    const blocked = forbiddenYs(obstacles, x, width, height);
    for (const y of ys) {
      if (isBlocked(blocked, y)) continue;
      const distance = Math.hypot(x - wanted.x, y - wanted.y);
      if (distance < bestDistance || (distance === bestDistance && order < bestOrder)) {
        best = { x, y };
        bestDistance = distance;
        bestOrder = order;
      }
    }
  }
  return best;
}

/**
 * The rectangles of the non-floating canvas markings of the page (all pages when `pageId` is
 * `undefined`) that a new container of `width` × `height` would take in by containment: the
 * obstacles of an image's placement. A marking at least as large as the container is not one (the
 * container may be dropped inside it, as a child), and neither is any when `avoid` is false (a
 * background container may wrap canvas markings on purpose).
 */
function canvasMarkingRects(
  p: Project,
  pageId: string | undefined,
  width: number,
  height: number,
  avoid: boolean,
): Rect[] {
  if (!avoid) return [];
  return p.markings
    .filter(
      (m) =>
        m.containerId === null &&
        !m.floating &&
        (pageId === undefined || m.pageId === pageId) &&
        !(m.rect.width >= width && m.rect.height >= height),
    )
    .map((m) => m.rect);
}

/**
 * Free position nearest to `center` (canvas point where the image's
 * center should be). Tests the requested point and the fits against the edges
 * of the other images; one always exists (to the right of all).
 */
export function placementNear(
  p: Project,
  size: { readonly width: number; readonly height: number },
  scale: number,
  center: { readonly x: number; readonly y: number },
  excludeId?: string,
  pageId?: string,
  avoidCanvasMarkings = false,
): Placement {
  const w = size.width * scale;
  const h = size.height * scale;
  const wanted = { x: center.x - w / 2, y: center.y - h / 2 };
  const others = [
    ...containersOfPage(p, pageId)
      .filter((i) => i.id !== excludeId)
      .map((i) => imageCanvasRect(i, i.placement)),
    ...canvasMarkingRects(p, pageId, w, h, avoidCanvasMarkings),
  ];
  return snapPlacement({ ...nearestFreeSpot(others, w, h, wanted), scale });
}

/**
 * The first container **of the same page** that the image, at `placement`, would start to
 * overlap; `null` if none. It is the "other" of `image-overlap`.
 */
export function overlappingContainer(
  p: Project,
  containerId: string,
  placement: Placement,
): ProjectContainer | null {
  const image = findById(p.containers, containerId);
  const rect = imageCanvasRect(image, placement);
  return (
    p.containers.find(
      (other) =>
        other.id !== containerId &&
        other.pageId === image.pageId &&
        rectsOverlap(rect, imageCanvasRect(other, other.placement)),
    ) ?? null
  );
}

function failOverlap(other: ProjectContainer): never {
  fail('image-overlap', undefined, { containerId: other.id });
}

/** Files of the images (a container without a file has none), in the images' order. */
export function imageFileNames(
  images: readonly Pick<ProjectContainer, 'file'>[],
): string[] {
  const files: string[] = [];
  for (const image of images) if (image.file !== null) files.push(image.file);
  return files;
}

/** Project file at the root of the folder/zip (app and MCP server). */
export const MAPPING_FILE = 'mapping.json';
/** Folder of the images, relative to the project root (app and MCP server). */
export const IMAGES_DIR = 'images';

/**
 * Comparison key for file names: NFC and lowercase. On NTFS/APFS `Foto.jpg` and
 * `foto.jpg` are the same file, and the decomposed name (an accented letter written as the letter + a combining accent) becomes the composed one
 * when written; the uniqueness of the names the app and the MCP create is decided by this key. The
 * stored name keeps the case it came with.
 */
export function fileNameKey(path: string): string {
  return path.normalize('NFC').toLowerCase();
}

const sameFile = (a: string, b: string): boolean => fileNameKey(a) === fileNameKey(b);

/**
 * Free name in `images/`: `foto.jpg`, `foto-2.jpg`, `foto-3.jpg`… without distinguishing upper
 * and lower case (`fileNameKey`). `taken` lists paths occupied outside the project (files already
 * existing in the folder).
 */
export function uniqueImageFile(
  p: Project,
  fileName: string,
  taken: ReadonlySet<string> = new Set(),
): string {
  const used = new Set<string>();
  for (const path of taken) used.add(fileNameKey(path));
  for (const i of p.containers) if (i.file !== null) used.add(fileNameKey(i.file));
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  let candidate = `${IMAGES_DIR}/${fileName}`;
  for (let n = 2; used.has(fileNameKey(candidate)); n++) {
    candidate = `${IMAGES_DIR}/${base}-${n}${ext}`;
  }
  return candidate;
}

/**
 * Place and scale of a new container beside `besideId`: to its right (right edge plus
 * `IMAGE_GAP`), with the top aligned and the same `scale`; if occupied, it goes to the nearest free
 * space, keeping the scale. A nonexistent `besideId` fails with `not-found`.
 */
export function placementBeside(
  p: Project,
  size: { readonly width: number; readonly height: number },
  besideId: string,
  avoidCanvasMarkings: boolean,
): Placement {
  const reference = p.containers.find((c) => c.id === besideId);
  if (!reference) fail('not-found', besideId);
  const { scale } = reference.placement;
  const referenceRect = imageCanvasRect(reference, reference.placement);
  const wanted = { x: right(referenceRect) + IMAGE_GAP, y: referenceRect.y };
  const obstacles = [
    ...containersOfPage(p, reference.pageId).map((c) => imageCanvasRect(c, c.placement)),
    ...canvasMarkingRects(
      p,
      reference.pageId,
      size.width * scale,
      size.height * scale,
      avoidCanvasMarkings,
    ),
  ];
  return snapPlacement({
    ...nearestFreeSpot(obstacles, size.width * scale, size.height * scale, wanted),
    scale,
  });
}

/**
 * The page of a new container: the one asked for (`not-found` if it does not exist), the
 * page of `beside`, or the first page. `beside` and `pageId` on different pages are
 * contradictory (`invalid-placement`).
 */
function newContainerPage(
  p: Project,
  args: { readonly pageId?: string; readonly beside?: string },
): string {
  if (args.pageId !== undefined) requirePage(p, args.pageId);
  if (args.beside === undefined) return args.pageId ?? firstPageId(p);
  const reference = p.containers.find((c) => c.id === args.beside);
  if (!reference) fail('not-found', args.beside);
  if (args.pageId !== undefined && args.pageId !== reference.pageId) {
    fail('invalid-placement');
  }
  return reference.pageId;
}

/** Scale and place of a new container: beside `beside`, near `center` or to the right of all (on its page). */
function newContainerPlacement(
  p: Project,
  size: { readonly width: number; readonly height: number },
  args: {
    readonly center?: { readonly x: number; readonly y: number };
    readonly beside?: string;
  },
  pageId: string,
  avoidCanvasMarkings: boolean,
): Placement {
  if (args.beside !== undefined) {
    return placementBeside(p, size, args.beside, avoidCanvasMarkings);
  }
  const scale = INITIAL_IMAGE_SIZE / Math.max(size.width, size.height);
  return args.center
    ? placementNear(p, size, scale, args.center, undefined, pageId, avoidCanvasMarkings)
    : placementAtRight(p, scale, undefined, pageId);
}

/**
 * Adds the image, with the longest side measuring `INITIAL_IMAGE_SIZE` units of the
 * canvas: near `center`, if given; otherwise to the right of the rightmost image. It is born
 * without a parent (`parentId: null`); the settle decides whether some canvas marking contains it.
 */
export function addContainer(
  p: Project,
  args: ImageFile & {
    readonly id: string;
    /** Where the image's center should be (goes to the nearest free space). */
    readonly center?: { readonly x: number; readonly y: number };
    /** Id of a container: the new one is born to its right, with the same scale. */
    readonly beside?: string;
    /** Page of the new container (default: the page of `beside`, else the first page). */
    readonly pageId?: string;
    /** Chosen container classes (v23): set id → class id; an empty map writes no key. */
    readonly classes?: Readonly<Record<string, string>> | null;
    /** Variant group (v26): the new container joins the variants that share it. */
    readonly variantGroup?: string | null;
  },
  options?: SettleOptions,
): Project {
  if (idInUse(p, args.id)) fail('duplicate-id', args.id);
  checkDimensions(args);
  const pageId = newContainerPage(p, args);
  const classes = normalizedContainerClasses(args.classes);
  if (p.containers.some((i) => i.file !== null && sameFile(i.file, args.file))) {
    fail('duplicate-file');
  }
  const image: ProjectContainer = {
    id: args.id,
    name: null,
    parentId: null,
    pageId,
    markingColor: null,
    locked: false,
    source: null,
    file: args.file,
    background: null,
    width: args.width,
    height: args.height,
    placement: newContainerPlacement(p, args, args, pageId, true),
    ...(classes === undefined ? {} : { classes }),
    ...(args.variantGroup == null
      ? {}
      : { variantGroup: checkVariantGroup(args.variantGroup) }),
  };
  return settleFrom(p, { ...p, containers: [...p.containers, image] }, options);
}

/**
 * Adds a container without a file (image without a file, only a background color), with the same
 * placement as `addContainer`: longest side of `INITIAL_IMAGE_SIZE` canvas units.
 */
export function addBackgroundContainer(
  p: Project,
  args: {
    readonly id: string;
    readonly name?: string | null;
    readonly width: number;
    readonly height: number;
    /** Background: `#RRGGBB` or a color token reference (`{ $token }`). */
    readonly background: ContainerBackground;
    /** Where the image's center should be (goes to the nearest free space). */
    readonly center?: { readonly x: number; readonly y: number };
    /** Id of a container: the new one is born to its right, with the same scale. */
    readonly beside?: string;
    /** Page of the new container (default: the page of `beside`, else the first page). */
    readonly pageId?: string;
    /** Chosen container classes (v23): set id → class id; an empty map writes no key. */
    readonly classes?: Readonly<Record<string, string>> | null;
    /** Variant group (v26): the new container joins the variants that share it. */
    readonly variantGroup?: string | null;
  },
  options?: SettleOptions,
): Project {
  if (idInUse(p, args.id)) fail('duplicate-id', args.id);
  checkBackgroundDimensions(args);
  const pageId = newContainerPage(p, args);
  const classes = normalizedContainerClasses(args.classes);
  const background = checkBackground(args.background);
  const name = normalizeOptionalName(args.name ?? null);
  const image: ProjectContainer = {
    id: args.id,
    name,
    parentId: null,
    pageId,
    markingColor: null,
    locked: false,
    source: null,
    file: null,
    background,
    width: args.width,
    height: args.height,
    placement: newContainerPlacement(p, args, args, pageId, false),
    ...(classes === undefined ? {} : { classes }),
    ...(args.variantGroup == null
      ? {}
      : { variantGroup: checkVariantGroup(args.variantGroup) }),
  };
  return settleFrom(p, { ...p, containers: [...p.containers, image] }, options);
}

export interface BackgroundContainerChanges {
  readonly width?: number;
  readonly height?: number;
  readonly background?: ContainerBackground;
}

/**
 * The new size fits the container and its mirrors: each one is unlocked, keeps its markings inside
 * (`rect-out-of-image`, naming the container) and overlaps no other one (`image-overlap`).
 */
function requireResizable(
  p: Project,
  containerId: string,
  size: { readonly width: number; readonly height: number },
): void {
  const ids = withMirrorIds(p, new Set([containerId]));
  const bounds = imagePixelRect(size);
  for (const id of ids) requireUnlocked(canEditImagePlacement(p, id));
  // One pass for the container and all its mirrors.
  const outside = p.markings.find(
    (m) =>
      ids.has(m.containerId ?? '') &&
      !containsRect(bounds, m.rect) &&
      !mayLieOutside(p, m),
  );
  if (outside) {
    fail('rect-out-of-image', outside.id, { containerId: outside.containerId as string });
  }
  const resized = {
    ...p,
    containers: p.containers.map((c) => (ids.has(c.id) ? { ...c, ...size } : c)),
  };
  for (const c of resized.containers) {
    if (!ids.has(c.id)) continue;
    const overlap = overlappingContainer(resized, c.id, c.placement);
    if (overlap) failOverlap(overlap);
  }
}

/**
 * Edits the container without a file: size and/or background color. Changing the size is geometry
 * (a locked image refuses with `locked`), keeps the `placement` scale and refuses if some
 * marking stops fitting (`rect-out-of-image`) or if the image starts overlapping another
 * (`image-overlap`). Only valid for a container without a file (`container-has-file`). The mirrors
 * follow the size, under the same rules; a mirror refuses (`mirror-follows-original`).
 */
export function setBackgroundContainer(
  p: Project,
  containerId: string,
  changes: BackgroundContainerChanges,
  options?: SettleOptions,
): Project {
  const image = findById(p.containers, containerId);
  requireNotMirror(image);
  if (!isBackgroundContainer(image)) fail('container-has-file');
  const background =
    changes.background === undefined
      ? image.background
      : checkBackground(changes.background);
  const width = changes.width ?? image.width;
  const height = changes.height ?? image.height;
  const resized = width !== image.width || height !== image.height;
  if (resized) {
    checkBackgroundDimensions({ width, height });
    requireResizable(p, containerId, { width, height });
  }
  if (!resized && sameBackground(background, image.background)) return p;
  return settleFrom(
    p,
    followOriginal(
      {
        ...p,
        containers: updateById(p.containers, containerId, (i) => ({
          ...i,
          width,
          height,
          background,
        })),
      },
      containerId,
    ),
    options,
  );
}

/** Display name of the image; empty becomes `null` (the app shows the file name). */
export function renameContainer(
  p: Project,
  containerId: string,
  name: string | null,
): Project {
  const normalized = normalizeOptionalName(name);
  return {
    ...p,
    containers: updateById(p.containers, containerId, (i) => ({
      ...i,
      name: normalized,
    })),
  };
}

/** Color suggestions for the markings' border (high contrast over light and dark photos). */
export const MARKING_COLOR_PALETTE: readonly string[] = [
  '#FFFFFF',
  '#000000',
  '#FFEB3B',
  '#00E5FF',
  '#76FF03',
  '#FF4081',
  '#FF6D00',
  '#E53935',
];

/** Border color of the image's markings (`#RRGGBB`); `null` goes back to the theme color. */
export function setContainerMarkingColor(
  p: Project,
  containerId: string,
  color: string | null,
): Project {
  if (color !== null && !HEX_COLOR_RE.test(color)) fail('invalid-color');
  const normalized = color === null ? null : color.toUpperCase();
  return {
    ...p,
    containers: updateById(p.containers, containerId, (i) => ({
      ...i,
      markingColor: normalized,
    })),
  };
}

/**
 * Sets position and scale (move or resize). Fails if it overlaps another image or if the
 * container (or the canvas marking that contains it) is locked. Settles at the end (unless
 * `settle: false`, from gesture previews): the container enters or leaves a canvas marking,
 * and the canvas markings that now fit entirely inside it become its own.
 */
export function setContainerPlacement(
  p: Project,
  containerId: string,
  placement: Placement,
  options?: SettleOptions,
): Project {
  checkPlacement(placement);
  requireUnlocked(canEditImagePlacement(p, containerId));
  // The floating-point noise vanishes in `snapPlacement`, whose docblock lists the doors that write the `placement`.
  const copy = snapPlacement(placement);
  const overlap = overlappingContainer(p, containerId, copy);
  if (overlap) failOverlap(overlap);
  // Placement equal to the current one: nothing changed (a drag with no effect); returns the same project so
  // the gesture does not record an empty undo entry.
  // Compares with the already-cleaned current one: an old file with a tail does not become a write on a no-effect drag.
  const current = snapPlacement(findById(p.containers, containerId).placement);
  if (current.x === copy.x && current.y === copy.y && current.scale === copy.scale) {
    return p;
  }
  return settleFrom(
    p,
    {
      ...p,
      containers: updateById(p.containers, containerId, (i) => ({
        ...i,
        placement: copy,
      })),
    },
    options,
  );
}

export function moveContainer(
  p: Project,
  containerId: string,
  x: number,
  y: number,
  options?: SettleOptions,
): Project {
  const { placement } = findById(p.containers, containerId);
  return setContainerPlacement(p, containerId, { ...placement, x, y }, options);
}

/** Default space between the cells of `arrangeContainers`, in canvas units. */
export const ARRANGE_GAP = 200;

export interface ArrangeContainersArgs {
  /** The containers in the order they take the cells, row by row. */
  readonly containers: readonly string[];
  /** Cells per row (a whole number, 1 or more). */
  readonly columns: number;
  /** Space between cells, in canvas units (default `ARRANGE_GAP`). */
  readonly gap?: number;
  /** Top-left of the grid (default: the top-left of the first container). */
  readonly origin?: { readonly x: number; readonly y: number };
  /** The page the containers must be on (default: the page of the first one). */
  readonly pageId?: string;
}

function arrangeArgumentError(message: string): never {
  return fail('invalid-arguments', message);
}

/** The containers of an arrangement: each one exists, once, on the one page. */
function arrangedContainers(p: Project, args: ArrangeContainersArgs): ProjectContainer[] {
  if (args.containers.length === 0) arrangeArgumentError('`containers` is empty');
  if (!Number.isInteger(args.columns) || args.columns < 1) {
    arrangeArgumentError('`columns` is a whole number from 1');
  }
  if (args.gap !== undefined && !(Number.isFinite(args.gap) && args.gap >= 0)) {
    arrangeArgumentError('`gap` is a number from 0');
  }
  if (args.pageId !== undefined) requirePage(p, args.pageId);
  const seen = new Set<string>();
  const list = args.containers.map((id) => {
    if (seen.has(id)) arrangeArgumentError(`the container "${id}" is repeated`);
    seen.add(id);
    return findById(p.containers, id);
  });
  const pageId = args.pageId ?? list[0]!.pageId;
  const stray = list.find((c) => c.pageId !== pageId);
  if (stray) {
    arrangeArgumentError(
      `the container "${stray.id}" is on another page than "${pageId}"`,
    );
  }
  return list;
}

/** Top-left of each cell: the widest of its column and the tallest of its row, `gap` apart. */
function arrangedCells(
  list: readonly ProjectContainer[],
  columns: number,
  gap: number,
  origin: { readonly x: number; readonly y: number },
): { x: number; y: number }[] {
  const sizes = list.map((c) => imageCanvasRect(c, c.placement));
  const widths: number[] = [];
  const heights: number[] = [];
  sizes.forEach((r, i) => {
    const col = i % columns;
    const row = Math.floor(i / columns);
    widths[col] = Math.max(widths[col] ?? 0, r.width);
    heights[row] = Math.max(heights[row] ?? 0, r.height);
  });
  const left = (col: number) =>
    origin.x + widths.slice(0, col).reduce((sum, w) => sum + w + gap, 0);
  const top = (row: number) =>
    origin.y + heights.slice(0, row).reduce((sum, h) => sum + h + gap, 0);
  return list.map((_, i) => ({ x: left(i % columns), y: top(Math.floor(i / columns)) }));
}

/**
 * Lays the containers out in a grid (stage #4002, decision 35): row by row in the given order, `columns` per
 * row, each cell as wide as the widest container of its column and as tall as the tallest of its row, `gap`
 * canvas units apart, from `origin` (default: the first container's top-left). Each container goes to its
 * cell's top-left, keeping its scale, so the arrows keep their ends and routes.
 *
 * It does what `moveContainer` does for each one (the lock, the overlap, the snap, one settle at the end), but
 * on the final placements at once: moved one by one, a container would meet another that has not left its
 * cell yet. A container of another page, a repeated one or an unknown one is `invalid-arguments`/`not-found`;
 * a locked one fails with `locked`; one that would land over a container outside the list fails with
 * `image-overlap`. Nothing moves unless the caller asks.
 */
export function arrangeContainers(
  p: Project,
  args: ArrangeContainersArgs,
  options?: SettleOptions,
): Project {
  const list = arrangedContainers(p, args);
  for (const c of list) requireUnlocked(canEditImagePlacement(p, c.id));
  const gap = args.gap ?? ARRANGE_GAP;
  const origin = args.origin ?? { x: list[0]!.placement.x, y: list[0]!.placement.y };
  checkPlacement({ ...origin, scale: 1 });
  const cells = arrangedCells(list, args.columns, gap, origin);
  const placements = new Map(
    list.map((c, i) => [
      c.id,
      snapPlacement({ ...c.placement, x: cells[i]!.x, y: cells[i]!.y }),
    ]),
  );
  for (const other of p.containers) {
    if (placements.has(other.id) || other.pageId !== list[0]!.pageId) continue;
    const otherRect = imageCanvasRect(other, other.placement);
    for (const c of list) {
      if (rectsOverlap(imageCanvasRect(c, placements.get(c.id)!), otherRect)) {
        failOverlap(other);
      }
    }
  }
  const changed = list.some((c) => {
    const now = snapPlacement(c.placement);
    const next = placements.get(c.id)!;
    return now.x !== next.x || now.y !== next.y;
  });
  if (!changed) return p;
  return settleFrom(
    p,
    {
      ...p,
      containers: p.containers.map((c) =>
        placements.has(c.id) ? { ...c, placement: placements.get(c.id)! } : c,
      ),
    },
    options,
  );
}

/** Proportional resize: new scale with the given corner (`x`, `y`). */
export function resizeContainer(
  p: Project,
  containerId: string,
  placement: Placement,
  options?: SettleOptions,
): Project {
  return setContainerPlacement(p, containerId, placement, options);
}

export function containerDeletionImpact(
  p: Project,
  containerId: string,
): {
  markings: number;
  /** How many of the markings that go away are locked (they will be deleted along with it). */
  lockedMarkings: number;
  /** Annotations that go away: those of the markings and those of the arrows attached to them. */
  annotations: number;
  /** Arrows attached to some marking that goes away (as source or target): they go along. */
  arrows: number;
  brokenRefs: number;
  /** Mirrors of the container, which go away with it. */
  mirrors: number;
  /** The mirrors' own markings. */
  mirrorMarkings: number;
} {
  findById(p.containers, containerId);
  const removed = withMirrorIds(p, new Set([containerId]));
  const gone = p.markings.filter(
    (m) => m.containerId !== null && removed.has(m.containerId),
  );
  const ids = new Set(gone.map((m) => m.id));
  const arrowIds = arrowIdsAttachedTo(p, ids);
  const own = gone.filter((m) => m.containerId === containerId).length;
  return {
    markings: own,
    lockedMarkings: gone.filter((m) => m.locked).length,
    annotations: p.annotations.filter(
      (a) => ids.has(a.markingId) || arrowIds.has(a.markingId),
    ).length,
    arrows: arrowIds.size,
    brokenRefs: countBrokenRefs(p, cascadeRemoveImage(p, containerId)),
    mirrors: removed.size - 1,
    mirrorMarkings: gone.length - own,
  };
}

/**
 * Deletes the image with its markings (locked or not), the arrows attached to them and the annotations of
 * all of that, and its mirrors with theirs (locked or not). Fails only if the image itself is locked. The
 * canvas markings stay and the settle redoes membership.
 */
export function removeContainer(
  p: Project,
  containerId: string,
  options?: SettleOptions,
): Project {
  findById(p.containers, containerId);
  requireUnlocked(canDeleteImage(p, containerId));
  const groups = variantGroupsOf(p, new Set([containerId]));
  return settleFrom(
    p,
    pruneLoneVariantGroups(cascadeRemoveImage(p, containerId), groups),
    options,
  );
}

/** The deletion itself, without the lock: also serves to count the impact. */
function cascadeRemoveImage(p: Project, containerId: string): Project {
  const removed = withMirrorIds(p, new Set([containerId]));
  const ids = new Set(
    p.markings
      .filter((m) => m.containerId !== null && removed.has(m.containerId))
      .map((m) => m.id),
  );
  return withoutArrows(
    {
      ...p,
      containers: p.containers.filter((i) => !removed.has(i.id)),
      markings: p.markings.filter((m) => !ids.has(m.id)),
      annotations: p.annotations.filter((a) => !ids.has(a.markingId)),
    },
    arrowIdsAttachedTo(p, ids),
  );
}

/** `true` if the replacement keeps the aspect ratio (difference ≤ 1%). */
export function isSameAspect(
  old: Pick<ProjectContainer, 'width' | 'height'>,
  next: Pick<ImageFile, 'width' | 'height'>,
): boolean {
  const sx = next.width / old.width;
  const sy = next.height / old.height;
  return Math.abs(sx / sy - 1) <= ASPECT_TOLERANCE;
}

/**
 * Rescales an interval [start, end) rounding the edges. Since the rounding
 * is monotonic, containment between parent and child and the image bounds are preserved.
 */
function scaleSpan(start: number, size: number, factor: number): [number, number] {
  const a = Math.round(start * factor);
  const b = Math.round((start + size) * factor);
  return [a, b - a];
}

/** The rectangle rescaled from `from` to `to`, without the minimum (the proposal compares with it). */
export function scaleRect(r: Rect, from: Size, to: Size): Rect {
  const [x, width] = scaleSpan(r.x, r.width, to.width / from.width);
  const [y, height] = scaleSpan(r.y, r.height, to.height / from.height);
  return { x, y, width, height };
}

/**
 * Ensures the minimum size by growing the small side around the center, without leaving
 * [min, max). The result always contains the original interval; if the minimum does not fit,
 * the side takes up the whole interval.
 */
function growSpan(
  start: number,
  size: number,
  min: number,
  max: number,
  least: number,
): [number, number] {
  if (size >= least) return [start, size];
  if (least >= max - min) return [min, max - min];
  const grown = clamp(start - Math.floor((least - size) / 2), min, max - least);
  return [grown, least];
}

/** One marking scaled by `sx` and `sy`; a laid-out child (`outside`, the edge rule, D1) is not pulled back inside `bounds`. */
function rescaledOne(
  m: Marking,
  scale: { readonly sx: number; readonly sy: number },
  bounds: Rect,
  least: Size,
  needsReview: boolean,
  outside: boolean,
): Marking {
  const [x0, w0] = scaleSpan(m.rect.x, m.rect.width, scale.sx);
  const [y0, h0] = scaleSpan(m.rect.y, m.rect.height, scale.sy);
  if (outside) {
    const rect = {
      x: x0,
      y: y0,
      width: Math.max(w0, least.width),
      height: Math.max(h0, least.height),
    };
    return { ...m, rect, needsReview: needsReview || m.needsReview };
  }
  const [x, width] = growSpan(x0, w0, bounds.x, right(bounds), least.width);
  const [y, height] = growSpan(y0, h0, bounds.y, bottom(bounds), least.height);
  const grew = width !== w0 || height !== h0;
  return {
    ...m,
    rect: { x, y, width, height },
    needsReview: needsReview || grew || m.needsReview,
  };
}

/**
 * Rescales each marking of the image on its own (rounded edges, attached to the new image), without
 * depending on the parent: the parent is derived from geometry, and the settle redoes membership afterwards.
 * At the same scale the rectangle stays as it is. The side only grows if the rescale left it below the
 * marking's effective minimum (`minSizeOf`: the component's `minSize`, or 8 px on a marking
 * plain one); whatever grew because of this stopped being proportional and gets `needsReview`.
 */
function rescaleMarkings(
  markings: readonly Marking[],
  image: ProjectContainer,
  next: Pick<ImageFile, 'width' | 'height'>,
  needsReview: boolean,
  minSizeOf?: (markingId: string) => Size | null,
  /** A laid-out child (the edge rule, D1): scaled with the rest, but not pulled back inside the new image. */
  lieOutside: (m: Marking) => boolean = () => false,
): Map<string, Marking> {
  const sx = next.width / image.width;
  const sy = next.height / image.height;
  const bounds = imagePixelRect(next);
  const result = new Map<string, Marking>();
  for (const m of markings) {
    if (sx === 1 && sy === 1) {
      result.set(m.id, { ...m, needsReview: needsReview || m.needsReview });
      continue;
    }
    const least = effectiveMinSize(minSizeOf?.(m.id) ?? null);
    result.set(
      m.id,
      rescaledOne(m, { sx, sy }, bounds, least, needsReview, lieOutside(m)),
    );
  }
  return result;
}

export interface ReplaceContainerOptions extends SettleOptions {
  /** The user confirmed the replacement by an image with a different aspect ratio. */
  readonly confirmAspectChange?: boolean;
  /**
   * Minimum of a marking of the container at a given density, in image pixels. The rescale calls it
   * with the density the replacement stores, so a component that keeps its size in units is not
   * grown by the minimum of the old density. Without it, `minSizeOf` applies (stage #1891).
   */
  readonly minSizeAt?: (markingId: string, density: number) => Size | null;
}

/**
 * Density after replacing the file: the ratio of the widths multiplies it (a component keeps its size
 * in units), clamped to `MIN_DENSITY`–`MAX_DENSITY`; 1 is the absent key (`undefined`). The same width
 * keeps what was stored.
 */
function replacedDensity(image: ProjectContainer, next: ImageFile): number | undefined {
  if (next.width === image.width) return image.density ?? undefined;
  const scaled = snapScale(((image.density ?? 1) * next.width) / image.width);
  const density = clamp(scaled, MIN_DENSITY, MAX_DENSITY);
  return density === 1 ? undefined : density;
}

/** The container with the replaced file's dimensions and the density that follows them. */
function withReplacedFile(
  image: ProjectContainer,
  next: ImageFile,
  placement: Placement,
): ProjectContainer {
  const density = replacedDensity(image, next);
  const base = withoutDensity(image);
  return {
    ...base,
    ...(density === undefined ? {} : { density }),
    file: next.file,
    background: null,
    width: next.width,
    height: next.height,
    placement,
  };
}

/** What a replacement does to one container (the one replaced, then each of its mirrors). */
interface Resize {
  readonly next: ImageFile;
  readonly sameAspect: boolean;
  readonly options: ReplaceContainerOptions;
  /** `null` on a mirror: it has no file of its own. */
  readonly file: string | null;
}

/** Scale and place that keep the displayed width; free space to the right if that overlaps. */
function replacedPlacement(
  p: Project,
  image: ProjectContainer,
  next: Pick<ImageFile, 'width' | 'height'>,
): Placement {
  const scale = (image.placement.scale * image.width) / next.width;
  const placement: Placement = snapPlacement({ ...image.placement, scale });
  const candidate = imageCanvasRect(next, placement);
  const overlaps = p.containers.some(
    (o) =>
      o.id !== image.id &&
      o.pageId === image.pageId &&
      rectsOverlap(candidate, imageCanvasRect(o, o.placement)),
  );
  return overlaps ? placementAtRight(p, scale, image.id, image.pageId) : placement;
}

/** The waypoints of the arrows with both ends among `ids` follow the new pixels. */
function rescaledRoutes(
  p: Project,
  ids: ReadonlySet<string>,
  sx: number,
  sy: number,
): Pick<Project, 'arrows' | 'perspectives'> {
  const scaled =
    sx === 1 && sy === 1 ? [] : p.arrows.filter((a) => ids.has(a.from) && ids.has(a.to));
  const scaledIds = new Set(scaled.map((a) => a.id));
  const move = (pt: { readonly x: number; readonly y: number }) => ({
    x: pt.x * sx,
    y: pt.y * sy,
  });
  const arrows =
    scaledIds.size === 0
      ? p.arrows
      : p.arrows.map((a) =>
          a.points.length > 0 && scaledIds.has(a.id)
            ? { ...a, points: a.points.map(move) }
            : a,
        );
  // The perspectives' own layouts of those arrows are in the same pixels (v28).
  return {
    arrows,
    perspectives: withMovedPerspectivePoints(p.perspectives, scaledIds, move),
  };
}

/**
 * A mirror that a proposal resizes through its original, with no change of its own (a mirror created after the
 * proposal): the markings `markingIds`, still in its old pixels, are converted as `replaceContainer` converts
 * them. Locks are not asked, as nowhere else in a proposal; `followOriginals` copies the settings afterwards.
 */
export function rescaledMirrorSpace(
  p: Project,
  mirrorId: string,
  next: Pick<ImageFile, 'width' | 'height'>,
  markingIds: ReadonlySet<string>,
  minSizeOf?: (markingId: string) => Size | null,
): Project {
  const mirror = findById(p.containers, mirrorId);
  const own = p.markings.filter((m) => markingIds.has(m.id));
  const rescaled = rescaleMarkings(
    own,
    mirror,
    next,
    !isSameAspect(mirror, next),
    minSizeOf,
    (m) => mayLieOutside(p, m),
  );
  const placement = replacedPlacement(p, mirror, next);
  const { width, height } = next;
  return {
    ...p,
    containers: updateById(p.containers, mirrorId, (c) => ({
      ...c,
      width,
      height,
      placement,
    })),
    markings: p.markings.map((m) => rescaled.get(m.id) ?? m),
    ...rescaledRoutes(p, markingIds, width / mirror.width, height / mirror.height),
  };
}

/** One container with its markings and arrows in the pixels of the new file. */
function resizedSpace(p: Project, containerId: string, to: Resize): Project {
  const { next, sameAspect, options } = to;
  const image = findById(p.containers, containerId);
  requireUnlocked(canReplaceImage(p, containerId, next));
  const own = p.markings.filter((m) => m.containerId === containerId);
  if (
    own.length > 0 &&
    (next.width < MIN_MARKING_SIZE || next.height < MIN_MARKING_SIZE)
  ) {
    fail('image-too-small');
  }
  const { minSizeAt } = options;
  const density = replacedDensity(image, next) ?? 1;
  const rescaled = rescaleMarkings(
    own,
    image,
    next,
    !sameAspect,
    minSizeAt === undefined ? options.minSizeOf : (id) => minSizeAt(id, density),
    (m) => mayLieOutside(p, m),
  );
  const placement = replacedPlacement(p, image, next);
  // The replacement may move the image on the canvas (scale and place): a lock above also prevents it.
  requireUnlocked(canReplaceImage(p, containerId, { ...next, placement }));
  const updated = { ...withReplacedFile(image, next, placement), file: to.file };
  return {
    ...p,
    containers: p.containers.map((i) => (i.id === containerId ? updated : i)),
    markings: p.markings.map((m) => rescaled.get(m.id) ?? m),
    ...rescaledRoutes(
      p,
      new Set(own.map((m) => m.id)),
      next.width / image.width,
      next.height / image.height,
    ),
  };
}

/**
 * Replaces the image's file keeping the markings (rescaled). With a different
 * aspect ratio, requires confirmation and marks all markings with `needsReview`.
 * Keeps `x`/`y` and the displayed width; if it starts overlapping another image,
 * it goes to a free space to the right. The mirrors follow the new size, each one
 * with its own markings rescaled by the same rules; a mirror refuses
 * (`mirror-follows-original`).
 */
export function replaceContainer(
  p: Project,
  containerId: string,
  next: ImageFile,
  options: ReplaceContainerOptions = {},
): Project {
  checkDimensions(next);
  const image = findById(p.containers, containerId);
  requireNotMirror(image);
  if (isBackgroundContainer(image)) fail('container-without-file');
  requireUnlocked(canReplaceImage(p, containerId, next));
  if (
    p.containers.some(
      (i) => i.id !== containerId && i.file !== null && sameFile(i.file, next.file),
    )
  )
    fail('duplicate-file');
  const sameAspect = isSameAspect(image, next);
  if (!sameAspect && !options.confirmAspectChange) fail('aspect-change-not-confirmed');

  const to = { next, sameAspect, options };
  let result = resizedSpace(p, containerId, { ...to, file: next.file });
  for (const mirror of mirrorsOf(p, containerId)) {
    result = resizedSpace(result, mirror.id, { ...to, file: null });
  }
  return settleFrom(p, followOriginal(result, containerId), options);
}
