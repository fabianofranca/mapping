// The rings of the markings that mention or assign the current person (stage #4149, MN7, decision 24): a rectangle
// stroked in the person's `color-avatar-*` color, `size-cv-mention-ring` wide on the screen (inverse of the zoom),
// laid just outside the marking's box. A pool of nodes per marking; the leftover ones are destroyed. It is drawn in
// the overlay pass of the usual frame (no `requestAnimationFrame` of its own) and never listens, so hit testing
// does not change.
import Konva from 'konva/lib/Core';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { projectIndex, type Placement } from '../../model';
import type { Frame } from '../frame';
import { markingCanvasRect, placementOfSpace } from '../markingGeometry';

export type MentionRingDrawFrame = Pick<
  Frame,
  'project' | 'mentionRings' | 'tokens' | 'viewport'
>;

export class MentionRingRenderer {
  private readonly layer: Konva.Container;
  private readonly nodes = new Map<string, KonvaRect>();

  constructor(layer: Konva.Container) {
    this.layer = layer;
  }

  /** How many rings are drawn (`data-mention-rings`). */
  get size(): number {
    return this.nodes.size;
  }

  node(markingId: string): KonvaRect | undefined {
    return this.nodes.get(markingId);
  }

  render(frame: MentionRingDrawFrame, placements: ReadonlyMap<string, Placement>): void {
    const { project, mentionRings, tokens } = frame;
    const seen = new Set<string>();
    if (project && mentionRings) {
      const { markings } = projectIndex(project);
      const width = tokens.mentionRing.width / frame.viewport.scale;
      const stroke = tokens.mentionRing.colors[mentionRings.color];
      for (const id of mentionRings.markings) {
        const marking = markings.get(id);
        const placement = marking && placementOfSpace(placements, marking.containerId);
        if (!marking || !placement) continue;
        const box = markingCanvasRect(placement, marking.rect);
        seen.add(id);
        this.nodeFor(id).setAttrs({
          x: box.x - width / 2,
          y: box.y - width / 2,
          width: box.width + width,
          height: box.height + width,
          stroke,
          strokeWidth: width,
        });
      }
    }
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      node.destroy();
      this.nodes.delete(id);
    }
  }

  private nodeFor(id: string): KonvaRect {
    let node = this.nodes.get(id);
    if (!node) {
      node = new KonvaRect({ listening: false, fillEnabled: false });
      this.layer.add(node);
      this.nodes.set(id, node);
    }
    return node;
  }
}
