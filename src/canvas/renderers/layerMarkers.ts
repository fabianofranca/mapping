// Layer marker pills (stage #5127, LM5, decision 31): a white pill at a marking's bottom edge with the layer icons (Konva
// paths of the icon's `d`, all in the layer color) and their counts. In the mold of `CommentPinRenderer`: one Konva
// `Shape` whose `sceneFunc` paints every visible pill (hundreds fit in a frame, so a node tree per pill was the cost), the
// size in screen px (inverse scale of the zoom). Drawn in the overlay pass of the usual frame (no `requestAnimationFrame`
// of its own); it never listens, the pointer reads `places`.
import Konva from 'konva/lib/Core';
import type { Context } from 'konva/lib/Context';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import type { Placement } from '../../model';
import type { IconDef, IconSet } from '../../model/components/icons';
import type { Frame } from '../frame';
import {
  iconSetKey,
  layerMarkerPlaces,
  type LayerMarkerPlace,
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

/** An icon's paths, built once per icon and size (and color); `place` scales its `viewBox` to the glyph square. */
interface Glyph {
  readonly paths: readonly KonvaPath[];
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

const NO_ALWAYS: ReadonlySet<string> = new Set();

function sizeOf(def: IconDef, set: IconSet): readonly [number, number] {
  return def.viewBox ?? set.viewBox;
}

function buildGlyph(
  def: IconDef,
  set: IconSet,
  glyph: number,
  height: number,
  color: string,
): Glyph {
  const [w, h] = sizeOf(def, set);
  const scale = glyph / Math.max(w, h);
  const paths = def.paths.map((p) => {
    const stroked = p.stroke !== undefined && p.stroke !== false;
    const filled = p.fill === true || typeof p.fill === 'string' || !stroked;
    return new KonvaPath({
      data: p.d,
      fill: color,
      stroke: color,
      fillEnabled: filled,
      strokeEnabled: stroked,
      perfectDrawEnabled: false,
      ...(p.width === undefined ? {} : { strokeWidth: p.width }),
      ...(p.cap === undefined ? {} : { lineCap: p.cap }),
      ...(p.join === undefined ? {} : { lineJoin: p.join }),
      ...(p.fillRule === undefined ? {} : { fillRule: p.fillRule }),
    });
  });
  return { paths, scale, x: (glyph - w * scale) / 2, y: (height - h * scale) / 2 };
}

function roundedRect(ctx: Context, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.arcTo(w, 0, w, r, r);
  ctx.lineTo(w, h - r);
  ctx.arcTo(w, h, w - r, h, r);
  ctx.lineTo(r, h);
  ctx.arcTo(0, h, 0, h - r, r);
  ctx.lineTo(0, r);
  ctx.arcTo(0, 0, r, 0, r);
  ctx.closePath();
}

export class LayerMarkerRenderer {
  private readonly shape: Konva.Shape;
  private drawn: readonly LayerMarkerPlace[] = [];
  private current: LayerMarkerDrawFrame | null = null;
  private zoom = 1;
  private readonly glyphs = new Map<string, Glyph>();
  private glyphsOf: LayerMarkerFrame | null | undefined = undefined;
  private glyphTokens: CanvasTokens | null = null;

  constructor(layer: Konva.Container) {
    this.shape = new Konva.Shape({
      listening: false,
      sceneFunc: (ctx) => this.paint(ctx),
    });
    layer.add(this.shape);
  }

  /** The Konva node that holds the drawing (its z-order is the pills' level). */
  get node(): Konva.Shape {
    return this.shape;
  }

  /** How many pills are drawn (`data-layer-markers`). */
  get size(): number {
    return this.drawn.length;
  }

  /** The drawn pills, in draw order (the pointer's hit test reads them). */
  get places(): readonly LayerMarkerPlace[] {
    return this.drawn;
  }

  render(frame: LayerMarkerDrawFrame, placements: ReadonlyMap<string, Placement>): void {
    const { layerMarkers, tokens } = frame;
    const zoom = frame.viewport.scale;
    this.drawn = layerMarkers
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
    this.current = frame;
    this.zoom = zoom;
    if (this.glyphsOf !== layerMarkers || this.glyphTokens !== tokens) {
      this.glyphs.clear();
      this.glyphsOf = layerMarkers;
      this.glyphTokens = tokens;
    }
  }

  /** Paints every pill (the shape's `sceneFunc`; a test calls it with a recording context). */
  paint(ctx: Context): void {
    const frame = this.current;
    if (!frame || this.drawn.length === 0) return;
    const m = frame.tokens.marker;
    const font = `${fontStyle(frame.tokens.type.name.weight)} ${frame.tokens.type.name.size}px ${frame.tokens.fontFamily}`;
    const inv = 1 / this.zoom;
    ctx.setAttr('font', font);
    ctx.setAttr('textBaseline', 'middle');
    ctx.setAttr('lineWidth', HALO_WIDTH);
    for (const { box, content } of this.drawn) {
      ctx.save();
      ctx.translate(box.x, box.y);
      ctx.scale(inv, inv);
      roundedRect(ctx, content.width, m.height, m.height / 2);
      ctx.setAttr('fillStyle', m.fill);
      ctx.fill();
      ctx.setAttr('strokeStyle', m.halo);
      ctx.stroke();
      ctx.setAttr('fillStyle', m.text);
      for (const icon of content.icons)
        this.paintIcon(ctx, icon, frame, m.glyph, m.gap, m.height);
      if (content.more)
        ctx.fillText(`+${content.more.count}`, content.more.x, m.height / 2);
      ctx.restore();
    }
  }

  private paintIcon(
    ctx: Context,
    icon: MarkerIcon,
    frame: LayerMarkerDrawFrame,
    glyph: number,
    gap: number,
    height: number,
  ): void {
    const g = this.glyphOf(icon, frame, glyph, height);
    if (g) {
      ctx.save();
      ctx.translate(icon.x + g.x, g.y);
      ctx.scale(g.scale, g.scale);
      for (const path of g.paths) path.sceneFunc().call(path, ctx, path);
      ctx.restore();
    }
    if (icon.digits > 0) {
      ctx.setAttr('fillStyle', frame.tokens.marker.text);
      ctx.fillText(String(icon.count), icon.x + glyph + gap, height / 2);
    }
  }

  private glyphOf(
    icon: MarkerIcon,
    frame: LayerMarkerDrawFrame,
    glyph: number,
    height: number,
  ): Glyph | null {
    const markers = frame.layerMarkers;
    const color = markers?.layers.get(icon.layerId)?.color ?? '';
    const setKey = iconSetKey(icon.entry.icon);
    const key = `${setKey}:${icon.entry.icon.name}:${color}`;
    const cached = this.glyphs.get(key);
    if (cached) return cached;
    const set = markers?.sets.get(setKey);
    if (!set || !Object.hasOwn(set.icons, icon.entry.icon.name)) return null;
    const def = set.icons[icon.entry.icon.name];
    if (!def) return null;
    const built = buildGlyph(def, set, glyph, height, color);
    this.glyphs.set(key, built);
    return built;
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
