// The layer marker on the canvas (stage #5127, LM5, decision 31): where the white pill sits, what it holds and which
// part a point hits. Pure, no Konva; the renderer draws it and the pointer reads the hit. Sizes come from the
// `size-cv-marker-*` tokens, in screen px (the pill keeps its size at any zoom).
import {
  projectIndex,
  roleLabelOf,
  type LayerIconRef,
  type LayerMarkerEntry,
  type LayerMarkerMap,
  type Placement,
  type Project,
  type Rect,
} from '../model';
import type { IconSet } from '../model/components/icons';
import { t } from '../i18n';
import { markingCanvasRect, placementOfSpace } from './markingGeometry';
import { levelOfDetail } from './renderers/levelOfDetail';
import type { CanvasTokens } from './theme';
import type { Point } from './viewport';

/** Below this zoom the pill shows icons only, with no counts. */
export const MARKER_COMPACT_ZOOM = 0.5;
/** Layers shown as icons; the rest become "+N". */
export const MARKER_MAX_ICONS = 3;

export type MarkerMetrics = CanvasTokens['marker'];

/** One icon of the pill, with its place in screen px from the pill's left. */
export interface MarkerIcon {
  readonly layerId: string;
  readonly entry: LayerMarkerEntry;
  readonly x: number;
  /** Width of the icon and its count. */
  readonly width: number;
  /** Digits of the count shown after the icon (0 in the compact form). */
  readonly digits: number;
  readonly count: number;
}

/** The "+N" of the layers past the third. */
export interface MarkerMore {
  readonly count: number;
  readonly layerIds: readonly string[];
  readonly x: number;
  readonly width: number;
}

export interface MarkerContent {
  readonly icons: readonly MarkerIcon[];
  readonly more: MarkerMore | null;
  /** The pill's width (screen px). */
  readonly width: number;
}

/** What a point on the pill hits: a layer's icon or the "+N". */
export type MarkerHit =
  | { readonly kind: 'layer'; readonly layerId: string }
  | { readonly kind: 'more'; readonly layerIds: readonly string[] };

const contents = new WeakMap<
  readonly LayerMarkerEntry[],
  { metrics: MarkerMetrics; full?: MarkerContent; compact?: MarkerContent }
>();

/**
 * `layerMarkerContent` kept per entries list and form (full or compact): the same object while the markers and the
 * tokens do not change, so pan never rebuilds a pill's content (and the renderer can tell nothing changed).
 */
export function layerMarkerContentOf(
  entries: readonly LayerMarkerEntry[],
  zoom: number,
  m: MarkerMetrics,
): MarkerContent {
  let slot = contents.get(entries);
  if (slot === undefined || slot.metrics !== m) {
    slot = { metrics: m };
    contents.set(entries, slot);
  }
  const form = zoom < MARKER_COMPACT_ZOOM ? 'compact' : 'full';
  return (slot[form] ??= layerMarkerContent(entries, zoom, m));
}

/** The pill's content: up to three icons with their counts (none in the compact form), then "+N". */
export function layerMarkerContent(
  entries: readonly LayerMarkerEntry[],
  zoom: number,
  m: MarkerMetrics,
): MarkerContent {
  const compact = zoom < MARKER_COMPACT_ZOOM;
  const shown = entries.slice(0, MARKER_MAX_ICONS);
  const rest = entries.slice(MARKER_MAX_ICONS);
  let x = m.pad;
  const icons: MarkerIcon[] = [];
  for (const entry of shown) {
    const digits = compact ? 0 : String(entry.count).length;
    const width = m.glyph + (digits > 0 ? m.gap + digits * m.digit : 0);
    icons.push({ layerId: entry.layerId, entry, x, width, digits, count: entry.count });
    x += width + m.gap;
  }
  let more: MarkerMore | null = null;
  if (rest.length > 0) {
    const width = (1 + String(rest.length).length) * m.digit;
    more = { count: rest.length, layerIds: rest.map((e) => e.layerId), x, width };
    x += width + m.gap;
  }
  return { icons, more, width: x - m.gap + m.pad };
}

/**
 * The pill's box in canvas units: its vertical center on the marking's bottom edge and its right end `size-handle`
 * plus the gap from the right edge (clear of the corner handle). A marking narrower than that offset gets the right
 * end on its own right edge, and the pill grows to the left over the drawing.
 */
export function layerMarkerBox(
  rect: Rect,
  zoom: number,
  contentWidth: number,
  m: MarkerMetrics,
): Rect {
  const width = contentWidth / zoom;
  const height = m.height / zoom;
  const offset = (m.handle + m.gap) / zoom;
  const right = rect.x + rect.width - (rect.width < offset ? 0 : offset);
  return { x: right - width, y: rect.y + rect.height - height / 2, width, height };
}

/**
 * The part under `localX` (screen px from the pill's left); `null` outside the pill. A point between two parts (the
 * padding and the gaps) belongs to the nearest one.
 */
export function layerMarkerHit(content: MarkerContent, localX: number): MarkerHit | null {
  if (localX < 0 || localX > content.width) return null;
  let best: { hit: MarkerHit; distance: number } | null = null;
  const consider = (hit: MarkerHit, from: number, width: number) => {
    const distance = localX < from ? from - localX : Math.max(0, localX - (from + width));
    if (best === null || distance < best.distance) best = { hit, distance };
  };
  for (const icon of content.icons) {
    consider({ kind: 'layer', layerId: icon.layerId }, icon.x, icon.width);
  }
  const { more } = content;
  if (more) consider({ kind: 'more', layerIds: more.layerIds }, more.x, more.width);
  return (best as { hit: MarkerHit } | null)?.hit ?? null;
}

/** What the renderer needs besides the markers: the layers' names and colors, and the icon sets by source. */
export interface LayerMarkerFrame {
  readonly byMarking: LayerMarkerMap;
  readonly layers: ReadonlyMap<string, { readonly name: string; readonly color: string }>;
  /** Icon sets by `iconSetKey` of the icon reference. */
  readonly sets: ReadonlyMap<string, IconSet>;
}

/** The key of the icon set an icon reference reads (`spec:<id>` or `pack:<id>`). */
export function iconSetKey(icon: LayerIconRef): string {
  return 'spec' in icon ? `spec:${icon.spec}` : `pack:${icon.pack}`;
}

/** A pill to draw: its marking, its content and its box in canvas units. */
export interface LayerMarkerPlace {
  readonly markingId: string;
  readonly entries: readonly LayerMarkerEntry[];
  readonly content: MarkerContent;
  readonly box: Rect;
}

export interface LayerMarkerPlacesInput {
  readonly project: Project | null;
  readonly markers: LayerMarkerMap;
  readonly placements: ReadonlyMap<string, Placement>;
  readonly zoom: number;
  /** The visible part of the canvas (canvas units): the pills outside it are not drawn. */
  readonly view: Rect;
  readonly tokens: CanvasTokens;
  /** Markings always drawn complete (selected, under the mouse): the level of detail never hides them. */
  readonly always: ReadonlySet<string>;
}

const NO_PLACES: readonly LayerMarkerPlace[] = [];

const meets = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/**
 * Where each pill sits. A marking that is not drawn at all (the level of detail hides it below
 * `size-lod-hide-marking`, or it is off screen) gets none; at the "border" level it keeps its pill.
 */
export function layerMarkerPlaces(
  input: LayerMarkerPlacesInput,
): readonly LayerMarkerPlace[] {
  const { project, markers, placements, zoom, view, tokens, always } = input;
  if (project === null || markers.size === 0) return NO_PLACES;
  const { markings } = projectIndex(project);
  const places: LayerMarkerPlace[] = [];
  for (const [markingId, entries] of markers) {
    const marking = markings.get(markingId);
    const placement = marking && placementOfSpace(placements, marking.containerId);
    if (!marking || !placement) continue;
    const rect = markingCanvasRect(placement, marking.rect);
    const level = levelOfDetail({
      screenWidth: rect.width * zoom,
      screenHeight: rect.height * zoom,
      always: always.has(markingId),
      minFull: tokens.lodMinMarking,
      hide: tokens.lodHideMarking,
    });
    if (level === 'hidden') continue;
    const content = layerMarkerContentOf(entries, zoom, tokens.marker);
    const box = layerMarkerBox(rect, zoom, content.width, tokens.marker);
    if (meets(box, view)) places.push({ markingId, entries, content, box });
  }
  return places;
}

/** The pill under `c` (canvas) and the part of it, from the last place of the list (the topmost). */
export function layerMarkerAt(
  places: readonly LayerMarkerPlace[],
  c: Point,
  zoom: number,
): { readonly place: LayerMarkerPlace; readonly hit: MarkerHit } | null {
  for (let i = places.length - 1; i >= 0; i--) {
    const place = places[i]!;
    const { box } = place;
    if (c.x < box.x || c.x > box.x + box.width) continue;
    if (c.y < box.y || c.y > box.y + box.height) continue;
    const hit = layerMarkerHit(place.content, (c.x - box.x) * zoom);
    if (hit) return { place, hit };
  }
  return null;
}

/** The most item names the hover lists before the ellipsis. */
const TITLE_ITEMS = 3;

/**
 * The hover text of the part under the pointer (decision 17): "Layer: 2 on this marking (Click, Press)" for a layer's
 * icon (up to three item names, then "…"), the names of the hidden layers for "+N".
 */
export function layerMarkerTitle(
  place: LayerMarkerPlace,
  hit: MarkerHit,
  frame: LayerMarkerFrame,
  project: Project,
): string {
  const nameOf = (id: string) => frame.layers.get(id)?.name ?? id;
  if (hit.kind === 'more') {
    return t('canvas.layerMarker.more', { layers: hit.layerIds.map(nameOf).join(', ') });
  }
  const entry = place.entries.find((e) => e.layerId === hit.layerId);
  if (!entry) return '';
  const { annotations } = projectIndex(project);
  // The same label the popover rows lead with: the name, else the role ("Click") of an Event annotation.
  const names = entry.annotationIds
    .map((id) => {
      const annotation = annotations.get(id);
      if (!annotation) return '';
      return annotation.name ? annotation.name : (roleLabelOf(project, annotation) ?? '');
    })
    .filter((name) => name !== '');
  const layer = nameOf(entry.layerId);
  if (names.length === 0) {
    return t('canvas.layerMarker.hoverPlain', { layer, count: entry.count });
  }
  const shown = names.slice(0, TITLE_ITEMS).join(', ');
  const items =
    names.length > TITLE_ITEMS
      ? t('canvas.layerMarker.itemsMore', { items: shown })
      : shown;
  return t('canvas.layerMarker.hover', { layer, count: entry.count, items });
}
