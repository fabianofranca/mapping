// Proposal review marks on the canvas (HANDOFF-PROPOSALS 4, stage #3206): kind badges (over
// `cv-badge`; the `−` of a removed one at the bottom-end corner, every other at the top-end
// corner), the old rectangle of a moved one and the removed ones as a dashed `cv-review-out`
// outline (the removed with a struck-through name; no hatch), the dotted ghosts of the rejected creations, and
// the solid `cv-review-in` frame, with no fill, of the created image. All of it only in Both (stage #4076:
// Before and After get no review mark). The markings' line (solid in, double, invalid) stays in
// `MarkingRenderer`. The names of the created markings (outside
// their top-start edge) and the struck names of the removed ones are placed by `reviewLabels`, so
// they never overlap a name header or a badge (stage #3206, RV3). All in screen px, at the inverse
// of the zoom scale; colors and fonts only from the tokens.
import Konva from 'konva/lib/Core';
import { Line as KonvaLine } from 'konva/lib/shapes/Line';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import { imageCanvasRect, projectIndex, type Placement, type Rect } from '../../model';
import { REVIEW_IN_STROKE } from './markings';
import {
  CHANGED_PATHS,
  CLOSE_PATHS,
  MINUS_PATHS,
  MOVED_PATHS,
  PLUS_PATHS,
  REPLACED_PATHS,
  WARNING_PATHS,
} from '../../utils/reviewGlyphs';
import { visibleArea, type Frame } from '../frame';
import { markingCanvasRect, placementOfSpace } from '../markingGeometry';
import {
  importantBadge,
  type PartnerOutline,
  type ReviewBadge,
  type ReviewShape,
} from '../reviewMarks';
import {
  LABEL_PLACES,
  placeReviewLabels,
  type LabelRequest,
  type ReviewLabelSource,
} from '../reviewLabels';
import type { CanvasTokens } from '../theme';
import { mirrorMarkOffset } from './mirrorMark';
import {
  HALO_WIDTH,
  STRIKE_HEIGHT,
  STRIKE_WIDTH,
  fontStyle,
  intersectRects,
} from './metrics';

/** Badge (screen px): side, gap between badges and distance from the edge. */
export const REVIEW_KIND_BADGE = 16;
const BADGE_GAP = 3;
const BADGE_INSET = 3;
/** The stroke takes up this fraction of the badge (16-unit grid). */
const GLYPH_RATIO = 0.72;
const GLYPH_GRID = 16;
const GLYPH_STROKE = 1.75;
/** Below this side on screen, only the important badges; below the badge size, none. */
const SMALL_SIDE = 3 * REVIEW_KIND_BADGE;
/** The dashed `cv-review-out` outline of what leaves (screen px): stroke, dash and gap. */
const OUT_STROKE = 2;
export const OUT_DASH = [6, 4];
/** Old rectangle of the quick-review ghost (dotted, faded) and of the rejected creation, a little tighter. */
const GHOST_DASH = [1.5, 3];
const REJECTED_GHOST_DASH = [1.5, 2.5];

const GLYPHS: Readonly<Record<ReviewBadge, readonly string[]>> = {
  created: PLUS_PATHS,
  removed: MINUS_PATHS,
  moved: MOVED_PATHS,
  changed: CHANGED_PATHS,
  replaced: REPLACED_PATHS,
  conflict: WARNING_PATHS,
  invalid: WARNING_PATHS,
  rejected: CLOSE_PATHS,
};

/** `quick`: the quick-review ghost, which keeps its look (the old rectangle dotted and faded). */
export type ReviewStyle = 'review' | 'quick';

type Corner = 'top' | 'bottom';

export type ReviewFrame = Pick<
  Frame,
  'project' | 'review' | 'tokens' | 'size' | 'viewport'
>;

interface BadgeNode {
  readonly group: Konva.Group;
  readonly box: KonvaRect;
  readonly glyph: Konva.Group;
  kind: ReviewBadge | null;
}

interface ShapeNode {
  readonly group: Konva.Group;
  readonly halo: KonvaRect;
  readonly line: KonvaRect;
  readonly name: KonvaText;
  /** Strike of the removed one's name: halo underneath and line on top (Konva's disappears on the text). */
  readonly strikeHalo: KonvaLine;
  readonly strike: KonvaLine;
  readonly badges: readonly BadgeNode[];
}

/** The `−` of what leaves is at the bottom-end corner, the others at the top-end one (decision 5). */
function cornerOf(kind: ReviewBadge): Corner {
  return kind === 'removed' ? 'bottom' : 'top';
}

/** A badge node per place: two at the top-end corner (alert and kind) and one at the bottom-end. */
function createBadges(): readonly BadgeNode[] {
  return [createBadge(), createBadge(), createBadge()];
}

function createBadge(): BadgeNode {
  const node: BadgeNode = {
    group: new Konva.Group(),
    box: new KonvaRect(),
    glyph: new Konva.Group(),
    kind: null,
  };
  node.group.add(node.box, node.glyph);
  return node;
}

function badgeColor(kind: ReviewBadge, tokens: CanvasTokens): string {
  if (kind === 'conflict') return tokens.warning;
  if (kind === 'invalid') return tokens.invalid;
  return tokens.line;
}

/** Draws the `kind` badge with the upper left corner at `x`,`y` (canvas). */
function drawBadge(
  node: BadgeNode,
  kind: ReviewBadge,
  x: number,
  y: number,
  zoom: number,
  tokens: CanvasTokens,
): void {
  const size = REVIEW_KIND_BADGE;
  const color = badgeColor(kind, tokens);
  node.group.setAttrs({ visible: true, x, y, scaleX: 1 / zoom, scaleY: 1 / zoom });
  node.box.setAttrs({
    width: size,
    height: size,
    fill: tokens.badge,
    stroke: color,
    strokeWidth: 1,
    cornerRadius: tokens.radius.sm / 2,
    dash: kind === 'rejected' ? [1.5, 1.5] : [],
  });
  if (node.kind !== kind) {
    node.glyph.destroyChildren();
    node.glyph.add(
      ...GLYPHS[kind].map(
        (data) => new KonvaPath({ data, lineCap: 'round', lineJoin: 'round' }),
      ),
    );
    node.kind = kind;
  }
  const scale = (size * GLYPH_RATIO) / GLYPH_GRID;
  const offset = (size * (1 - GLYPH_RATIO)) / 2;
  node.glyph.setAttrs({ x: offset, y: offset, scaleX: scale, scaleY: scale });
  for (const path of node.glyph.getChildren()) {
    path.setAttrs({ stroke: color, strokeWidth: GLYPH_STROKE });
  }
}

/**
 * Badges in the upper right corner of `rect` (canvas), on the inside. With the marking small
 * on screen only the important ones (changed, removed, conflict); smaller than a badge, none.
 */
export function visibleBadges(
  badges: readonly ReviewBadge[],
  rect: Rect,
  zoom: number,
): ReviewBadge[] {
  const side = Math.min(rect.width, rect.height) * zoom;
  if (side < REVIEW_KIND_BADGE + 2 * BADGE_INSET) return [];
  const shown = side < SMALL_SIDE ? badges.filter(importantBadge) : [...badges];
  return shown.slice(0, 2);
}

/** Where a badge node goes: its kind and upper-left corner (canvas). */
interface BadgeSlot {
  readonly kind: ReviewBadge;
  readonly x: number;
  readonly y: number;
}

/**
 * The place of each of the three badge nodes (`null`: hidden): the alert and the kind at the
 * top-end corner, inside, and the `−` of a removed one at the bottom-end corner. The small-size
 * rules apply to each corner (`visibleBadges`). One source for drawing and for the review labels'
 * obstacles.
 */
function badgeSlots(
  badges: readonly ReviewBadge[],
  rect: Rect,
  zoom: number,
): (BadgeSlot | null)[] {
  const step = (REVIEW_KIND_BADGE + BADGE_GAP) / zoom;
  const right = rect.x + rect.width - BADGE_INSET / zoom;
  const corners: readonly [Corner, number, number][] = [
    ['top', 2, rect.y + BADGE_INSET / zoom],
    ['bottom', 1, rect.y + rect.height - (BADGE_INSET + REVIEW_KIND_BADGE) / zoom],
  ];
  const slots: (BadgeSlot | null)[] = [];
  for (const [corner, count, y] of corners) {
    const shown = visibleBadges(
      badges.filter((b) => cornerOf(b) === corner),
      rect,
      zoom,
    );
    for (let i = 0; i < count; i++) {
      const kind = shown[shown.length - 1 - i];
      slots.push(
        kind === undefined
          ? null
          : { kind, x: right - (i + 1) * step + BADGE_GAP / zoom, y },
      );
    }
  }
  return slots;
}

/**
 * Places the badges (`nodes` are the three of `createBadges`) and returns the rectangles they
 * take on screen (screen px), the review labels' obstacles.
 */
function placeBadges(
  nodes: readonly BadgeNode[],
  badges: readonly ReviewBadge[],
  rect: Rect,
  zoom: number,
  tokens: CanvasTokens,
): Rect[] {
  const taken: Rect[] = [];
  badgeSlots(badges, rect, zoom).forEach((slot, i) => {
    const node = nodes[i];
    if (!node) return;
    if (slot === null) {
      node.group.visible(false);
      return;
    }
    drawBadge(node, slot.kind, slot.x, slot.y, zoom, tokens);
    taken.push({
      x: slot.x * zoom,
      y: slot.y * zoom,
      width: REVIEW_KIND_BADGE,
      height: REVIEW_KIND_BADGE,
    });
  });
  return taken;
}

/** The frame of a created image: the solid line, with no fill. */
interface FrameNode {
  readonly group: Konva.Group;
  readonly line: KonvaRect;
}

/** `rect` (canvas) in screen px: scaled by the zoom, which is all the placement needs. */
function scaled(rect: Rect, zoom: number): Rect {
  return {
    x: rect.x * zoom,
    y: rect.y * zoom,
    width: rect.width * zoom,
    height: rect.height * zoom,
  };
}

/** The review label's text style, at the screen size: the name's font, `cv-line` over a halo. */
function styleName(
  text: KonvaText,
  name: string,
  zoom: number,
  tokens: CanvasTokens,
): void {
  text.setAttrs({
    visible: true,
    text: name,
    fontSize: tokens.type.name.size / zoom,
    fontFamily: tokens.fontFamily,
    fontStyle: fontStyle(tokens.type.name.weight),
    fill: tokens.line,
    stroke: tokens.halo,
    strokeWidth: 3 / zoom,
    fillAfterStrokeEnabled: true,
    textDecoration: '',
    // Measured at the natural width: a label truncated in an earlier frame starts over.
    width: undefined,
    height: undefined,
    ellipsis: false,
  });
}

/**
 * Styles the name of `shape` (removed or rejected) and returns `true`; a shape with no name
 * hides its text and strike and returns `false`.
 */
function nameStyle(
  node: ShapeNode,
  shape: ReviewShape,
  zoom: number,
  tokens: CanvasTokens,
): boolean {
  const name = shape.kind === 'removed' || shape.kind === 'rejected' ? shape.name : null;
  if (!name) {
    node.name.visible(false);
    node.strikeHalo.visible(false);
    node.strike.visible(false);
    return false;
  }
  styleName(node.name, name, zoom, tokens);
  return true;
}

/** The removed marking's container on the canvas (for the label margin), if it is drawn. */
function containerRect(
  shape: ReviewShape,
  index: ReturnType<typeof projectIndex> | null,
  placements: ReadonlyMap<string, Placement>,
): Rect | null {
  if (shape.entity !== 'marking' || !shape.containerId || !index) return null;
  const container = index.containers.get(shape.containerId);
  const placement = placements.get(shape.containerId);
  return container && placement ? imageCanvasRect(container, placement) : null;
}

/**
 * Styles the names and splits them: `floating` are the ones `placeReviewLabels` positions (the
 * removed ones, when `floats`), `fixed` the ones that stay above their box.
 */
function splitNames(
  shown: readonly ShownShape[],
  frame: ReviewFrame,
  floats: boolean,
): { fixed: ShownShape[]; floating: ShownShape[] } {
  const fixed: ShownShape[] = [];
  const floating: ShownShape[] = [];
  const zoom = frame.viewport.scale;
  for (const item of shown) {
    if (!nameStyle(item.node, item.shape, zoom, frame.tokens)) continue;
    (floats && item.shape.kind === 'removed' ? floating : fixed).push(item);
  }
  return { fixed, floating };
}

/** Where the removed one's name is anchored: after the `mirror` icon of a named mirror's title. */
function labelAnchor(
  { shape, rect }: ShownShape,
  tokens: CanvasTokens,
  zoom: number,
): Rect {
  if (!shape.mirrorMark) return rect;
  const offset = mirrorMarkOffset(tokens, zoom);
  return { ...rect, x: rect.x + offset, width: Math.max(0, rect.width - offset) };
}

/** The labels of a frame that `placeReviewLabels` positions: their requests and their texts. */
class LabelBatch {
  private readonly texts = new Map<string, KonvaText>();
  private readonly requests: LabelRequest[] = [];

  constructor(
    private readonly zoom: number,
    private readonly line: number,
  ) {}

  add(
    key: string,
    text: KonvaText,
    anchor: Rect,
    places: LabelRequest['places'],
    container: Rect | null,
  ): void {
    this.texts.set(key, text);
    this.requests.push({
      key,
      anchor: scaled(anchor, this.zoom),
      size: { width: text.getTextWidth() * this.zoom, height: this.line },
      places,
      container: container ? scaled(container, this.zoom) : null,
    });
  }

  /** Places every label against `obstacles` and moves its text (truncated ones get an ellipsis). */
  place(obstacles: readonly Rect[]): void {
    for (const spot of placeReviewLabels(obstacles, this.requests)) {
      this.texts.get(spot.key)?.setAttrs({
        x: spot.x / this.zoom,
        y: spot.y / this.zoom,
        width: spot.truncated ? spot.width / this.zoom : undefined,
        height: spot.truncated ? this.line / this.zoom : undefined,
        ellipsis: spot.truncated,
      });
    }
  }
}

/** A shape drawn in this frame, with its node and rectangle (canvas), waiting for its name. */
interface ShownShape {
  readonly shape: ReviewShape;
  readonly rect: Rect;
  readonly node: ShapeNode;
}

/** The secondary selection stroke of the replacement partner (screen px). */
const PARTNER_STROKE = 2;

export class ReviewRenderer {
  private readonly layer: Konva.Container;
  private readonly style: ReviewStyle;
  private readonly shapes = new Map<string, ShapeNode>();
  private readonly badges = new Map<string, readonly BadgeNode[]>();
  private readonly frames = new Map<string, FrameNode>();
  /** The created markings' names (outside their top-start edge), by marking id. */
  private readonly createdNames = new Map<string, KonvaText>();
  /** Removed shapes drawn in view in the last render, only in Both (where they are the faded ghosts). */
  removedShown = 0;
  /** The partner outline of the selected replacement side (RV7), created on first use. */
  private partnerNode: KonvaRect | null = null;

  constructor(layer: Konva.Container, style: ReviewStyle = 'review') {
    this.layer = layer;
    this.style = style;
  }

  /** The partner of the selected side of a replacement pair, with the secondary selection outline. */
  private drawPartner(
    partner: PartnerOutline | null,
    zoom: number,
    tokens: CanvasTokens,
  ): void {
    if (!partner) {
      this.partnerNode?.visible(false);
      return;
    }
    if (!this.partnerNode) {
      this.partnerNode = new KonvaRect({ visible: false, listening: false });
      this.layer.add(this.partnerNode);
    }
    this.partnerNode.setAttrs({
      ...markingCanvasRect(partner.placement, partner.rect),
      visible: true,
      stroke: tokens.selectSecondary,
      strokeWidth: PARTNER_STROKE / zoom,
    });
    // Above the ghosts and badges drawn after it was created.
    this.partnerNode.moveToTop();
  }

  /**
   * Draws the review marks; without a review, hides everything. `labels` (the markings'
   * renderer, already drawn in this frame) gives the name headers and the created names, the
   * review labels' obstacles and requests.
   */
  render(
    frame: ReviewFrame,
    placements: ReadonlyMap<string, Placement>,
    labels?: ReviewLabelSource,
  ): void {
    const { review, project, tokens } = frame;
    const zoom = frame.viewport.scale;
    const view = visibleArea(frame.size, frame.viewport);
    const seenShapes = new Set<string>();
    const seenBadges = new Set<string>();
    const seenFrames = new Set<string>();
    const seenNames = new Set<string>();
    this.removedShown = 0;

    if (review && project) {
      const index = projectIndex(project);
      // The review badges (screen px): obstacles of the labels.
      const obstacles: Rect[] = [];
      const shown: ShownShape[] = [];
      // The removed ones underneath the ghosts.
      for (const shapes of [review.removed, review.ghosts]) {
        for (const shape of shapes) {
          const rect = markingCanvasRect(shape.placement, shape.rect);
          if (!intersectRects(rect, view)) continue;
          seenShapes.add(shape.key);
          if (shape.kind === 'removed' && review.view === 'both') this.removedShown++;
          const node = this.drawShape(shape, rect, zoom, tokens, obstacles);
          shown.push({ shape, rect, node });
        }
      }
      for (const [id, mark] of review.markings) {
        const marking = index.markings.get(id);
        const placement = marking
          ? placementOfSpace(placements, marking.containerId)
          : undefined;
        if (!marking || !placement || mark.badges.length === 0) continue;
        const rect = markingCanvasRect(placement, marking.rect);
        if (!intersectRects(rect, view)) continue;
        const key = `m:${id}`;
        seenBadges.add(key);
        obstacles.push(
          ...placeBadges(this.badgeNodes(key), mark.badges, rect, zoom, tokens),
        );
      }
      for (const [id, mark] of review.images) {
        const image = index.containers.get(id);
        const placement = placements.get(id);
        if (!image || !placement) continue;
        const rect = imageCanvasRect(image, placement);
        if (!intersectRects(rect, view)) continue;
        const key = `i:${id}`;
        seenBadges.add(key);
        obstacles.push(
          ...placeBadges(this.badgeNodes(key), mark.badges, rect, zoom, tokens),
        );
        if (mark.line === 'created') {
          seenFrames.add(id);
          this.drawFrame(id, rect, zoom, tokens);
        }
      }
      this.drawNames(shown, frame, placements, labels, obstacles, seenNames);
    }

    for (const [key, node] of this.shapes) {
      if (seenShapes.has(key)) continue;
      node.group.destroy();
      this.shapes.delete(key);
    }
    for (const [key, nodes] of this.badges) {
      if (seenBadges.has(key)) continue;
      for (const node of nodes) node.group.destroy();
      this.badges.delete(key);
    }
    for (const [key, node] of this.frames) {
      if (seenFrames.has(key)) continue;
      node.group.destroy();
      this.frames.delete(key);
    }
    for (const [key, node] of this.createdNames) {
      if (seenNames.has(key)) continue;
      node.destroy();
      this.createdNames.delete(key);
    }
    // Last, so the outline sits above every ghost, badge and name drawn in this frame.
    this.drawPartner(review?.partner ?? null, zoom, tokens);
  }

  private badgeNodes(key: string): readonly BadgeNode[] {
    const existing = this.badges.get(key);
    if (existing) return existing;
    const nodes = createBadges();
    for (const node of nodes) this.layer.add(node.group);
    this.badges.set(key, nodes);
    return nodes;
  }

  /** Frame of the image created by the proposal: a solid `cv-review-in` line, with no fill. */
  private drawFrame(id: string, rect: Rect, zoom: number, tokens: CanvasTokens): void {
    let node = this.frames.get(id);
    if (!node) {
      node = {
        group: new Konva.Group({ listening: false }),
        line: new KonvaRect({ listening: false }),
      };
      node.group.add(node.line);
      this.layer.add(node.group);
      this.frames.set(id, node);
    }
    node.line.setAttrs({
      ...rect,
      stroke: tokens.reviewIn,
      strokeWidth: REVIEW_IN_STROKE / zoom,
      shadowColor: tokens.halo,
      shadowBlur: 2 / zoom,
      shadowOpacity: 1,
    });
  }

  /** Draws the outline and the badges of `shape`; its badges' rectangles go to `obstacles`. */
  private drawShape(
    shape: ReviewShape,
    rect: Rect,
    zoom: number,
    tokens: CanvasTokens,
    obstacles: Rect[],
  ): ShapeNode {
    let node = this.shapes.get(shape.key);
    if (!node) {
      node = {
        group: new Konva.Group(),
        halo: new KonvaRect(),
        line: new KonvaRect(),
        name: new KonvaText({ wrap: 'none' }),
        strikeHalo: new KonvaLine({ name: 'review-strike-halo', lineCap: 'butt' }),
        strike: new KonvaLine({ name: 'review-strike', lineCap: 'butt' }),
        badges: createBadges(),
      };
      node.group.add(node.halo, node.line, node.name, node.strikeHalo, node.strike);
      for (const badge of node.badges) node.group.add(badge.group);
      this.layer.add(node.group);
      this.shapes.set(shape.key, node);
    }
    const rejected = shape.kind === 'rejected';
    // What leaves is a dashed `cv-review-out` outline at full opacity (the old rectangle of a moved
    // one too); the rejected one and the quick-review ghost's old rectangle stay dotted and faded.
    const out = this.style === 'review' && shape.kind !== 'rejected';
    node.group.opacity(out ? 1 : tokens.opacity.ancestor);
    const color = out ? tokens.reviewOut : tokens.line;
    const width = out ? OUT_STROKE : 1;
    const dash = (out ? OUT_DASH : rejected ? REJECTED_GHOST_DASH : GHOST_DASH).map(
      (d) => d / zoom,
    );
    node.halo.setAttrs({
      ...rect,
      stroke: tokens.halo,
      strokeWidth: (width + 2 * HALO_WIDTH) / zoom,
      dash,
    });
    node.line.setAttrs({ ...rect, stroke: color, strokeWidth: width / zoom, dash });
    obstacles.push(...placeBadges(node.badges, shape.badges, rect, zoom, tokens));
    return node;
  }

  /**
   * The names of this frame (stage #3206, RV3). Fixed ones stay where they always were (above the
   * box): the rejected one's; the quick review keeps all of them. In the review, the created markings' names go outside their top-start edge and the
   * removed ones' (Both) to the first free place; `placeReviewLabels` keeps them off the name
   * headers, the badges and each other.
   */
  private drawNames(
    shown: readonly ShownShape[],
    frame: ReviewFrame,
    placements: ReadonlyMap<string, Placement>,
    labels: ReviewLabelSource | undefined,
    obstacles: Rect[],
    seenNames: Set<string>,
  ): void {
    const { review, tokens } = frame;
    const zoom = frame.viewport.scale;
    const placed = this.style === 'review' && review !== null;
    const { fixed, floating } = splitNames(
      shown,
      frame,
      placed && review.view === 'both',
    );
    for (const item of fixed) {
      this.drawFixedName(item, zoom, tokens, placed ? obstacles : null);
    }
    const batch = new LabelBatch(zoom, tokens.type.name.line);
    if (placed && labels) this.addCreated(batch, labels, frame, obstacles, seenNames);
    const index = frame.project ? projectIndex(frame.project) : null;
    for (const item of floating) {
      const container = containerRect(item.shape, index, placements);
      const anchor = labelAnchor(item, tokens, zoom);
      batch.add(item.shape.key, item.node.name, anchor, LABEL_PLACES, container);
    }
    batch.place(obstacles);
    for (const item of floating) this.drawStrike(item.node, true, zoom, tokens);
  }

  /** The created names go to the batch (top-start only); the headers become obstacles. */
  private addCreated(
    batch: LabelBatch,
    labels: ReviewLabelSource,
    frame: ReviewFrame,
    obstacles: Rect[],
    seenNames: Set<string>,
  ): void {
    const zoom = frame.viewport.scale;
    for (const name of labels.createdNames) {
      seenNames.add(name.id);
      const text = this.createdName(name.id);
      styleName(text, name.name, zoom, frame.tokens);
      batch.add(`created:${name.id}`, text, name.rect, ['top-start'], null);
    }
    obstacles.push(...labels.headerRects().map((r) => scaled(r, zoom)));
  }

  /** A name that stays above its box; in the review it is also an obstacle (screen px). */
  private drawFixedName(
    item: ShownShape,
    zoom: number,
    tokens: CanvasTokens,
    obstacles: Rect[] | null,
  ): void {
    const line = tokens.type.name.line;
    const text = item.node.name;
    text.setAttrs({
      x: item.rect.x,
      y: item.rect.y - (line + 2) / zoom,
      width: undefined,
      height: undefined,
      ellipsis: false,
    });
    obstacles?.push(
      scaled(
        { x: text.x(), y: text.y(), width: text.getTextWidth(), height: line / zoom },
        zoom,
      ),
    );
    this.drawStrike(item.node, item.shape.kind === 'removed', zoom, tokens);
  }

  /** The node of the created marking's name (one text per marking, on the review layer). */
  private createdName(id: string): KonvaText {
    let node = this.createdNames.get(id);
    if (!node) {
      node = new KonvaText({ wrap: 'none', listening: false });
      this.layer.add(node);
      this.createdNames.set(id, node);
    }
    return node;
  }

  /**
   * Strike of the removed one's name. Konva's `line-through` uses the text fill, with
   * ~0.8 px: white over white text, it disappears. Here it is its own stroke (canvas line
   * with a halo underneath), the size of the text.
   */
  private drawStrike(
    node: ShapeNode,
    removed: boolean,
    zoom: number,
    tokens: CanvasTokens,
  ): void {
    node.strikeHalo.visible(removed);
    node.strike.visible(removed);
    if (!removed) return;
    const y = node.name.y() + node.name.fontSize() * STRIKE_HEIGHT;
    const x = node.name.x();
    const points = [x, y, x + node.name.width(), y];
    node.strikeHalo.setAttrs({
      points,
      stroke: tokens.halo,
      strokeWidth: (STRIKE_WIDTH + 2 * HALO_WIDTH) / zoom,
    });
    node.strike.setAttrs({
      points,
      stroke: tokens.line,
      strokeWidth: STRIKE_WIDTH / zoom,
    });
  }
}
