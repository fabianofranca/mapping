// Layer marker pills (stage #5127, LM5, decision 31): a white pill at a marking's bottom edge with the layer icons (Konva
// paths of the icon's `d`, all in the layer color) and their counts. In the mold of `CommentPinRenderer`: a pool of nodes
// per marking, the size in screen px (inverse scale of the zoom), the leftover nodes destroyed. Drawn in the overlay pass
// of the usual frame (no `requestAnimationFrame` of its own); it never listens, the pointer reads `places`.
import Konva from 'konva/lib/Core';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import type { Placement } from '../../model';
import type { IconDef, IconSet } from '../../model/components/icons';
import type { Frame } from '../frame';
import {
  iconSetKey,
  layerMarkerPlaces,
  type LayerMarkerPlace,
  type MarkerContent,
  type MarkerIcon,
  type LayerMarkerFrame,
} from '../layerMarkers';
import { visibleRect } from '../minimap';
import type { CanvasTokens } from '../theme';
import { HALO_WIDTH, fontStyle } from './metrics';

export type LayerMarkerDrawFrame = Pick<
  Frame,
  'project' | 'layerMarkers' | 'tokens' | 'viewport' | 'size' | 'items' | 'hoverMarking'
>;

interface SlotNode {
  readonly group: Konva.Group;
  readonly glyph: Konva.Group;
  readonly count: KonvaText;
  /** What `glyph` was last built for; the paths are only rebuilt when it changes. */
  glyphKey: string;
}

interface PillNode {
  /** What the node was last painted for: nothing repaints while it is the same (pan only moves the visible set). */
  painted: PaintKey | null;
  readonly group: Konva.Group;
  readonly box: KonvaRect;
  /** Grown on demand: a pill with one layer holds one slot. */
  readonly slots: SlotNode[];
  /** Created with the first "+N". */
  more: KonvaText | null;
}

interface PaintKey {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly content: MarkerContent;
  readonly frame: LayerMarkerFrame | null | undefined;
  readonly tokens: CanvasTokens;
}

/** Nodes kept for reuse: enough for the pills a pan swaps, few enough to stay cheap. */
const MAX_SPARE = 1024;

const NO_ALWAYS: ReadonlySet<string> = new Set();

function createSlot(): SlotNode {
  const group = new Konva.Group({ visible: false });
  const glyph = new Konva.Group();
  const count = new KonvaText({ wrap: 'none', verticalAlign: 'middle', visible: false });
  group.add(glyph, count);
  return { group, glyph, count, glyphKey: '' };
}

function createNode(): PillNode {
  const group = new Konva.Group({ listening: false });
  const box = new KonvaRect();
  group.add(box);
  return { painted: null, group, box, slots: [], more: null };
}

function sizeOf(def: IconDef, set: IconSet): readonly [number, number] {
  return def.viewBox ?? set.viewBox;
}

/** Rebuilds the glyph's paths from the icon definition, scaled from its `viewBox` to `glyph` screen px. */
function buildGlyph(
  node: SlotNode,
  def: IconDef,
  set: IconSet,
  glyph: number,
  height: number,
): void {
  node.glyph.destroyChildren();
  const [w, h] = sizeOf(def, set);
  const scale = glyph / Math.max(w, h);
  node.glyph.setAttrs({
    scaleX: scale,
    scaleY: scale,
    x: (glyph - w * scale) / 2,
    y: (height - h * scale) / 2,
  });
  for (const p of def.paths) {
    const stroked = p.stroke !== undefined && p.stroke !== false;
    const filled = p.fill === true || typeof p.fill === 'string' || !stroked;
    node.glyph.add(
      new KonvaPath({
        data: p.d,
        fillEnabled: filled,
        strokeEnabled: stroked,
        ...(p.width === undefined ? {} : { strokeWidth: p.width }),
        ...(p.cap === undefined ? {} : { lineCap: p.cap }),
        ...(p.join === undefined ? {} : { lineJoin: p.join }),
        ...(p.fillRule === undefined ? {} : { fillRule: p.fillRule }),
      }),
    );
  }
}

function paintGlyph(node: SlotNode, color: string): void {
  for (const path of node.glyph.getChildren()) {
    path.setAttrs({ fill: color, stroke: color });
  }
}

export class LayerMarkerRenderer {
  private readonly layer: Konva.Container;
  private readonly nodes = new Map<string, PillNode>();
  /** Nodes of pills that left the view, kept to be reused (panning swaps hundreds of pills at a time); the surplus is destroyed. */
  private readonly spare: PillNode[] = [];
  private drawn: readonly LayerMarkerPlace[] = [];

  constructor(layer: Konva.Container) {
    this.layer = layer;
  }

  /** How many pills are drawn (`data-layer-markers`). */
  get size(): number {
    return this.nodes.size;
  }

  /** The drawn pills, in draw order (the pointer's hit test reads them). */
  get places(): readonly LayerMarkerPlace[] {
    return this.drawn;
  }

  node(markingId: string): PillNode | undefined {
    return this.nodes.get(markingId);
  }

  render(frame: LayerMarkerDrawFrame, placements: ReadonlyMap<string, Placement>): void {
    const { layerMarkers, tokens } = frame;
    const zoom = frame.viewport.scale;
    const places = layerMarkers
      ? layerMarkerPlaces({
          project: frame.project,
          markers: layerMarkers.byMarking,
          placements,
          zoom,
          view: visibleRect(frame.viewport, frame.size),
          tokens,
          always: alwaysOf(frame),
        })
      : [];
    const seen = new Set<string>();
    for (const place of places) {
      seen.add(place.markingId);
      this.draw(place, frame, zoom, tokens);
    }
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      this.release(node);
      this.nodes.delete(id);
    }
    this.drawn = places;
  }

  /** Takes the node out of the layer; it waits for reuse unless there are already too many waiting. */
  private release(node: PillNode): void {
    if (this.spare.length < MAX_SPARE) {
      node.group.remove();
      this.spare.push(node);
    } else {
      node.group.destroy();
    }
  }

  private draw(
    place: LayerMarkerPlace,
    frame: LayerMarkerDrawFrame,
    zoom: number,
    tokens: CanvasTokens,
  ): void {
    let node = this.nodes.get(place.markingId);
    if (!node) {
      node = this.spare.pop() ?? createNode();
      node.painted = null;
      this.layer.add(node.group);
      this.nodes.set(place.markingId, node);
    }
    const m = tokens.marker;
    const { box, content } = place;
    const last = node.painted;
    if (
      last !== null &&
      last.x === box.x &&
      last.y === box.y &&
      last.zoom === zoom &&
      last.content === content &&
      last.frame === frame.layerMarkers &&
      last.tokens === tokens
    ) {
      return;
    }
    node.painted = {
      x: box.x,
      y: box.y,
      zoom,
      content,
      frame: frame.layerMarkers,
      tokens,
    };
    node.group.setAttrs({ x: box.x, y: box.y, scaleX: 1 / zoom, scaleY: 1 / zoom });
    node.box.setAttrs({
      width: content.width,
      height: m.height,
      fill: m.fill,
      stroke: m.halo,
      strokeWidth: HALO_WIDTH,
      cornerRadius: m.height / 2,
    });
    const text = {
      fontSize: tokens.type.name.size,
      fontFamily: tokens.fontFamily,
      fontStyle: fontStyle(tokens.type.name.weight),
      fill: m.text,
      height: m.height,
    };
    while (node.slots.length < content.icons.length) {
      const slot = createSlot();
      node.slots.push(slot);
      node.group.add(slot.group);
    }
    node.slots.forEach((slot, i) => {
      const icon = content.icons[i];
      slot.group.visible(icon !== undefined);
      if (icon) this.drawSlot(slot, icon, frame, text, m.glyph, m.gap, m.height);
    });
    const more = content.more;
    if (more && node.more === null) {
      node.more = new KonvaText({ wrap: 'none', verticalAlign: 'middle' });
      node.group.add(node.more);
    }
    node.more?.visible(more !== null);
    if (more) {
      node.more?.setAttrs({ ...text, x: more.x, y: 0, text: `+${more.count}` });
    }
  }

  private drawSlot(
    slot: SlotNode,
    icon: MarkerIcon,
    frame: LayerMarkerDrawFrame,
    text: Record<string, unknown>,
    glyph: number,
    gap: number,
    height: number,
  ): void {
    const info = frame.layerMarkers?.layers.get(icon.layerId);
    const set = frame.layerMarkers?.sets.get(iconSetKey(icon.entry.icon));
    const def =
      set && Object.hasOwn(set.icons, icon.entry.icon.name)
        ? set.icons[icon.entry.icon.name]
        : undefined;
    slot.group.setAttrs({ x: icon.x, y: 0 });
    const key = `${iconSetKey(icon.entry.icon)}:${icon.entry.icon.name}:${glyph}:${height}`;
    if (def && set && slot.glyphKey !== key) {
      buildGlyph(slot, def, set, glyph, height);
      slot.glyphKey = key;
    }
    paintGlyph(slot, info?.color ?? '');
    slot.count.visible(icon.digits > 0);
    if (icon.digits > 0) {
      slot.count.setAttrs({ ...text, x: glyph + gap, y: 0, text: String(icon.count) });
    }
  }
}

function alwaysOf(frame: LayerMarkerDrawFrame): ReadonlySet<string> {
  const { items, hoverMarking } = frame;
  if (items.length === 0 && hoverMarking === null) return NO_ALWAYS;
  const ids = new Set<string>();
  for (const item of items) if (item.kind === 'marking') ids.add(item.id);
  if (hoverMarking !== null) ids.add(hoverMarking);
  return ids;
}
