// Notice pills (stage #5127, LM7, decision 36): the white pill (the layer marker's tokens) with the notice's glyph and
// its label, over the item it is about. In the mold of the pins: a pool of nodes per notice, size in screen px (inverse
// scale of the zoom), leftover nodes destroyed. The place is the arrival badge's (`arrivalBadgeSpot`), computed from the
// visible area, the minimap and the strip's label that `ArrivalRenderer.render` hands back. It never listens: the
// pointer reads `places`.
import Konva from 'konva/lib/Core';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import type { Rect } from '../../model';
import { arrivalBadgeSpot } from '../arrivals';
import type { Frame } from '../frame';
import { type CanvasNotice } from '../notices';
import { HALO_WIDTH, fontStyle } from './metrics';
import type { ArrivalContext } from './arrivals';

export type NoticeFrame = Pick<Frame, 'arrivals' | 'tokens' | 'viewport'>;

/** The glyph's grid and stroke (the interface icon's, `ui/icons.tsx`). */
const GLYPH_GRID = 16;
const GLYPH_STROKE = 1.25;

export interface NoticeNode {
  readonly group: Konva.Group;
  readonly box: KonvaRect;
  readonly glyph: Konva.Group;
  readonly label: KonvaText;
}

/** A drawn pill: its notice and its box (canvas units). */
export interface NoticePlace {
  readonly notice: CanvasNotice;
  readonly box: Rect;
}

export class NoticeRenderer {
  private readonly layer: Konva.Container;
  private readonly nodes = new Map<string, NoticeNode>();
  private drawn: readonly NoticePlace[] = [];

  constructor(layer: Konva.Container) {
    this.layer = layer;
  }

  /** How many pills are drawn (`data-notices`' count; the tests wait on it). */
  get count(): number {
    return this.nodes.size;
  }

  /** The drawn pills (the pointer's hit test reads them). */
  get places(): readonly NoticePlace[] {
    return this.drawn;
  }

  node(key: string): NoticeNode | undefined {
    return this.nodes.get(key);
  }

  render(
    frame: NoticeFrame,
    notices: readonly CanvasNotice[],
    context: ArrivalContext,
  ): void {
    const zoom = frame.viewport.scale;
    const rects = new Map(frame.arrivals?.badges.map((b) => [b.root, b.rect]));
    const places: NoticePlace[] = [];
    const seen = new Set<string>();
    for (const notice of notices) {
      const rect = rects.get(notice.targetId);
      if (!rect) continue;
      seen.add(notice.key);
      places.push({
        notice,
        box: this.draw(notice, rect, frame, zoom, context),
      });
    }
    for (const [key, node] of this.nodes) {
      if (seen.has(key)) continue;
      node.group.destroy();
      this.nodes.delete(key);
    }
    this.drawn = places;
  }

  private nodeFor(notice: CanvasNotice): NoticeNode {
    let node = this.nodes.get(notice.key);
    if (!node) {
      const group = new Konva.Group({ listening: false });
      const box = new KonvaRect({ listening: false });
      const glyph = new Konva.Group({ listening: false });
      for (const d of notice.glyph)
        glyph.add(new KonvaPath({ data: d, listening: false }));
      const label = new KonvaText({
        listening: false,
        verticalAlign: 'middle',
        wrap: 'none',
      });
      group.add(box, glyph, label);
      this.layer.add(group);
      node = { group, box, glyph, label };
      this.nodes.set(notice.key, node);
    }
    return node;
  }

  private draw(
    notice: CanvasNotice,
    rect: Rect,
    frame: NoticeFrame,
    zoom: number,
    context: ArrivalContext,
  ): Rect {
    const { tokens } = frame;
    const m = tokens.marker;
    const height = tokens.arrival.height;
    const node = this.nodeFor(notice);
    // The token's font is loaded before measuring: the first drawing would measure with the default font.
    node.label.setAttrs({
      text: notice.label,
      fontSize: tokens.type.name.size,
      fontFamily: tokens.fontFamily,
      fontStyle: fontStyle(tokens.type.name.weight),
      fill: m.text,
    });
    const width = m.pad + m.glyph + m.gap + node.label.getTextWidth() + m.pad;
    const at = arrivalBadgeSpot(
      rect,
      zoom,
      width,
      tokens.arrival,
      context.view,
      context.avoid,
      frame.arrivals?.roots,
      notice.targetId,
      context.label ? [context.label] : [],
    );
    node.group.setAttrs({ x: at.x, y: at.y, scaleX: 1 / zoom, scaleY: 1 / zoom });
    node.box.setAttrs({
      width,
      height,
      cornerRadius: height / 2,
      fill: m.fill,
      stroke: m.halo,
      strokeWidth: HALO_WIDTH,
    });
    const scale = m.glyph / GLYPH_GRID;
    node.glyph.setAttrs({
      x: m.pad,
      y: (height - m.glyph) / 2,
      scaleX: scale,
      scaleY: scale,
    });
    for (const path of node.glyph.getChildren()) {
      path.setAttrs({
        stroke: m.text,
        strokeWidth: GLYPH_STROKE,
        fillEnabled: false,
        lineCap: 'round',
        lineJoin: 'round',
      });
    }
    node.label.setAttrs({
      x: m.pad + m.glyph + m.gap,
      y: 0,
      height,
    });
    return { x: at.x, y: at.y, width: width / zoom, height: height / zoom };
  }
}
