// Proposal review marks on the canvas (HANDOFF-PROPOSALS 4, stage #3206): kind badges (over
// `cv-badge`; the `−` of a removed one at the bottom-end corner, every other at the top-end
// corner), the old rectangle of a moved one and the removed ones as a dashed `cv-review-out`
// outline (the removed with a struck-through name; no hatch), the dotted ghosts of the rejected ones, and
// the solid `cv-review-in` frame, with a tint, of the created image. The markings' line (solid in,
// double, dotted, invalid) stays in `MarkingRenderer`. All in screen px, at the inverse of the
// zoom scale; colors and fonts only from the tokens.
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
import { importantBadge, type ReviewBadge, type ReviewShape } from '../reviewMarks';
import type { CanvasTokens } from '../theme';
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
const OUT_DASH = [6, 4];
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

/**
 * Places the badges: the alert and the kind at the top-end corner, inside, and the `−` of a removed
 * one at the bottom-end corner. The small-size rules apply to each corner (`visibleBadges`); a
 * marking under two badges tall on screen can still put the two corners' badges on top of each other
 * (the label and badge collision guarantee is the review labels' business, decision 6). `nodes` are the three of `createBadges`.
 */
function placeBadges(
  nodes: readonly BadgeNode[],
  badges: readonly ReviewBadge[],
  rect: Rect,
  zoom: number,
  tokens: CanvasTokens,
): void {
  const step = (REVIEW_KIND_BADGE + BADGE_GAP) / zoom;
  const right = rect.x + rect.width - BADGE_INSET / zoom;
  const corners: readonly [Corner, readonly BadgeNode[], number][] = [
    ['top', nodes.slice(0, 2), rect.y + BADGE_INSET / zoom],
    [
      'bottom',
      nodes.slice(2),
      rect.y + rect.height - (BADGE_INSET + REVIEW_KIND_BADGE) / zoom,
    ],
  ];
  for (const [corner, cornerNodes, y] of corners) {
    const shown = visibleBadges(
      badges.filter((b) => cornerOf(b) === corner),
      rect,
      zoom,
    );
    cornerNodes.forEach((node, i) => {
      const kind = shown[shown.length - 1 - i];
      if (kind === undefined) {
        node.group.visible(false);
        return;
      }
      drawBadge(node, kind, right - (i + 1) * step + BADGE_GAP / zoom, y, zoom, tokens);
    });
  }
}

/** The frame of a created image: the tint under the solid line. */
interface FrameNode {
  readonly group: Konva.Group;
  readonly tint: KonvaRect;
  readonly line: KonvaRect;
}

export class ReviewRenderer {
  private readonly layer: Konva.Container;
  private readonly style: ReviewStyle;
  private readonly shapes = new Map<string, ShapeNode>();
  private readonly badges = new Map<string, readonly BadgeNode[]>();
  private readonly frames = new Map<string, FrameNode>();
  /** Removed shapes drawn in view in the last render, only in Both (where they are the faded ghosts). */
  removedShown = 0;

  constructor(layer: Konva.Container, style: ReviewStyle = 'review') {
    this.layer = layer;
    this.style = style;
  }

  /** Draws the review marks; without a review, hides everything. */
  render(frame: ReviewFrame, placements: ReadonlyMap<string, Placement>): void {
    const { review, project, tokens } = frame;
    const zoom = frame.viewport.scale;
    const view = visibleArea(frame.size, frame.viewport);
    const seenShapes = new Set<string>();
    const seenBadges = new Set<string>();
    const seenFrames = new Set<string>();
    this.removedShown = 0;

    if (review && project) {
      const index = projectIndex(project);
      // The removed ones underneath the ghosts.
      for (const shapes of [review.removed, review.ghosts]) {
        for (const shape of shapes) {
          const rect = markingCanvasRect(shape.placement, shape.rect);
          if (!intersectRects(rect, view)) continue;
          seenShapes.add(shape.key);
          if (shape.kind === 'removed' && review.view === 'both') this.removedShown++;
          this.drawShape(shape, rect, zoom, tokens);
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
        placeBadges(this.badgeNodes(key), mark.badges, rect, zoom, tokens);
      }
      for (const [id, mark] of review.images) {
        const image = index.containers.get(id);
        const placement = placements.get(id);
        if (!image || !placement) continue;
        const rect = imageCanvasRect(image, placement);
        if (!intersectRects(rect, view)) continue;
        const key = `i:${id}`;
        seenBadges.add(key);
        placeBadges(this.badgeNodes(key), mark.badges, rect, zoom, tokens);
        if (mark.line === 'created') {
          seenFrames.add(id);
          this.drawFrame(id, rect, zoom, tokens);
        }
      }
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
  }

  private badgeNodes(key: string): readonly BadgeNode[] {
    const existing = this.badges.get(key);
    if (existing) return existing;
    const nodes = createBadges();
    for (const node of nodes) this.layer.add(node.group);
    this.badges.set(key, nodes);
    return nodes;
  }

  /** Frame of the image created by the proposal: a solid `cv-review-in` line over a tint. */
  private drawFrame(id: string, rect: Rect, zoom: number, tokens: CanvasTokens): void {
    let node = this.frames.get(id);
    if (!node) {
      node = {
        group: new Konva.Group({ listening: false }),
        tint: new KonvaRect({ listening: false }),
        line: new KonvaRect({ listening: false }),
      };
      node.group.add(node.tint, node.line);
      this.layer.add(node.group);
      this.frames.set(id, node);
    }
    node.tint.setAttrs({
      ...rect,
      fill: tokens.reviewIn,
      opacity: tokens.opacity.dimmed,
    });
    node.line.setAttrs({
      ...rect,
      stroke: tokens.reviewIn,
      strokeWidth: REVIEW_IN_STROKE / zoom,
      shadowColor: tokens.halo,
      shadowBlur: 2 / zoom,
      shadowOpacity: 1,
    });
  }

  private drawShape(
    shape: ReviewShape,
    rect: Rect,
    zoom: number,
    tokens: CanvasTokens,
  ): void {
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
    this.drawName(node, shape, rect, zoom, tokens);
    placeBadges(node.badges, shape.badges, rect, zoom, tokens);
  }

  /** Struck-through name (removed) or of the rejected item, above the box. */
  private drawName(
    node: ShapeNode,
    shape: ReviewShape,
    rect: Rect,
    zoom: number,
    tokens: CanvasTokens,
  ): void {
    const removed = shape.kind === 'removed';
    const name = removed || shape.kind === 'rejected' ? shape.name : null;
    if (!name) {
      node.name.visible(false);
      node.strikeHalo.visible(false);
      node.strike.visible(false);
      return;
    }
    node.name.setAttrs({
      visible: true,
      text: name,
      x: rect.x,
      y: rect.y - (tokens.type.name.line + 2) / zoom,
      fontSize: tokens.type.name.size / zoom,
      fontFamily: tokens.fontFamily,
      fontStyle: fontStyle(tokens.type.name.weight),
      fill: tokens.line,
      stroke: tokens.halo,
      strokeWidth: 3 / zoom,
      fillAfterStrokeEnabled: true,
      textDecoration: '',
    });
    this.drawStrike(node, removed, zoom, tokens);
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
