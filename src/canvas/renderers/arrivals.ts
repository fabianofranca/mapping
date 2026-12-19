// Arrival strip (stage #659, PE3, decision 8): the dashed "Arrival area" band with its title and subtitle. The
// "Came from <name>" pill is a notice now (stage #5127, LM7): `renderers/notices.ts` draws it, in the place this
// renderer's `render` hands back (visible area, minimap and the strip's label). Size in screen px (inverse of the zoom
// scale). Colors and font only from the tokens; the drawing belongs to the usual frame.
import Konva from 'konva/lib/Core';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import { t } from '../../i18n';
import type { Rect } from '../../model';
import { arrivalBandLabelFit, arrivalBandLabelSpot } from '../arrivals';
import { visibleArea, type Frame } from '../frame';
import type { CanvasTokens } from '../theme';
import { fontStyle } from './metrics';

/** Band dashing and gap between the band and the title (screen px). */
const BAND_DASH = [6, 4];
const BAND_STROKE = 1.5;
const TITLE_GAP = 4;

export type ArrivalFrame = Pick<
  Frame,
  'arrivals' | 'tokens' | 'viewport' | 'locale' | 'size'
>;

export interface ArrivalBandNode {
  readonly group: Konva.Group;
  readonly box: KonvaRect;
  readonly title: KonvaText;
  readonly hint: KonvaText;
}

function textAttrs(tokens: CanvasTokens, fill: string, weight: number) {
  return {
    wrap: 'none',
    fontSize: tokens.type.name.size,
    fontFamily: tokens.fontFamily,
    fontStyle: fontStyle(weight),
    fill,
  };
}

/** `box` (px de tela, relativo ao canto do canvas) em unidades do canvas; `undefined` se vazio. */
function screenToCanvasRect(
  box: Rect,
  { x, y, scale }: Frame['viewport'],
): Rect | undefined {
  if (box.width === 0 || box.height === 0) return undefined;
  return {
    x: (box.x - x) / scale,
    y: (box.y - y) / scale,
    width: box.width / scale,
    height: box.height / scale,
  };
}

/** What the notice pills need to find their place: the visible area, the minimap and the strip's label. */
export interface ArrivalContext {
  readonly view: Rect;
  readonly avoid: Rect | undefined;
  readonly label: Rect | null;
}

export class ArrivalRenderer {
  private readonly layer: Konva.Container;
  readonly band: ArrivalBandNode;
  /**
   * Minimap rectangle (HTML over the canvas) in screen px, relative to the canvas: kept and
   * redone only when the canvas or the minimap itself changes size (no `querySelector`
   * nor `getBoundingClientRect` per frame, which force layout).
   */
  private minimapBox: Rect | undefined;
  private minimapStale = true;
  private measuredSize: Frame['size'] | null = null;
  private watched: Element | null = null;
  private watcher: ResizeObserver | null = null;
  /** Tells the drawer the minimap changed size: the badge needs a new frame. */
  private readonly onMinimapResize: (() => void) | undefined;

  constructor(layer: Konva.Container, onMinimapResize?: () => void) {
    this.layer = layer;
    this.onMinimapResize = onMinimapResize;
    this.band = {
      group: new Konva.Group({ listening: false, visible: false }),
      box: new KonvaRect({ listening: false }),
      title: new KonvaText({ listening: false }),
      hint: new KonvaText({ listening: false }),
    };
    this.band.group.add(this.band.box, this.band.title, this.band.hint);
    layer.add(this.band.group);
  }

  get bandVisible(): boolean {
    return this.band.group.visible();
  }

  /** Draws the frame's band and returns where the notice pills may go. */
  render(frame: ArrivalFrame): ArrivalContext {
    const { arrivals } = frame;
    const zoom = frame.viewport.scale;
    const view = visibleArea(frame.size, frame.viewport);
    const avoid = this.minimapArea(frame);
    // The band first: its title (which changes side with the view) is a place to avoid.
    const label = this.drawBand(arrivals?.band ?? null, zoom, frame.tokens, view);
    return { view, avoid, label };
  }

  /** The minimap (HTML over the canvas) in canvas units, or `undefined` without it. */
  private minimapArea(frame: ArrivalFrame): Rect | undefined {
    if (!frame.arrivals?.badges.length) return undefined;
    if (this.measuredSize !== frame.size) {
      this.measuredSize = frame.size;
      this.minimapStale = true;
    }
    if (this.minimapStale || (this.watched === null && this.minimapBox === undefined)) {
      this.measureMinimap();
    }
    return this.minimapBox && screenToCanvasRect(this.minimapBox, frame.viewport);
  }

  private measureMinimap(): void {
    this.minimapStale = false;
    const host = this.layer.getStage()?.container();
    const map = host?.parentElement?.querySelector('.minimap') ?? null;
    this.watch(map);
    if (!host || !map) {
      this.minimapBox = undefined;
      return;
    }
    const origin = host.getBoundingClientRect();
    const box = map.getBoundingClientRect();
    this.minimapBox = {
      x: box.left - origin.left,
      y: box.top - origin.top,
      width: box.width,
      height: box.height,
    };
  }

  /** Follows the size of the minimap element: it grows and shrinks with the view. */
  private watch(map: Element | null): void {
    if (map === this.watched) return;
    this.watcher?.disconnect();
    this.watched = map;
    if (!map || typeof ResizeObserver === 'undefined') return;
    this.watcher ??= new ResizeObserver(() => {
      this.minimapStale = true;
      this.onMinimapResize?.();
    });
    this.watcher.observe(map);
  }

  /** Solta o acompanhamento do minimapa. */
  destroy(): void {
    this.watcher?.disconnect();
    this.watcher = null;
    this.watched = null;
  }

  /** Draws the band and returns the rectangle of its title (canvas), or `null` without a band. */
  private drawBand(
    band: Rect | null,
    zoom: number,
    tokens: CanvasTokens,
    view: Rect,
  ): Rect | null {
    const node = this.band;
    node.group.visible(band !== null);
    if (!band) return null;
    const line = tokens.type.name.line;
    node.group.setAttrs({ x: band.x, y: band.y });
    node.box.setAttrs({
      width: band.width,
      height: band.height,
      fill: tokens.selectFill,
      stroke: tokens.selectSecondary,
      strokeWidth: BAND_STROKE / zoom,
      dash: BAND_DASH.map((d) => d / zoom),
    });
    // Title and subtitle (screen px) stay above the band and the containers' name row; without
    // room, below it; always inside the visible area.
    node.title.setAttrs({
      ...textAttrs(tokens, tokens.text, tokens.type.name.weight),
      text: t('perspective.canvas.arrivalArea'),
      x: 0,
      y: 0,
    });
    node.hint.setAttrs({
      ...textAttrs(tokens, tokens.textMuted, 400),
      text: t('perspective.canvas.arrivalAreaHint'),
      x: 0,
      y: line,
    });
    // Natural width of the text (not depending on `width`, which the ellipsis shortens).
    const natural = Math.max(
      node.title.measureSize(node.title.text()).width,
      node.hint.measureSize(node.hint.text()).width,
    );
    const size = { width: natural, height: 2 * line };
    const fit = arrivalBandLabelFit(natural, zoom, view, tokens.arrival);
    // Without `width` Konva measures the whole text; with it, a single line, cut with an ellipsis.
    const clip = { width: fit ?? undefined, ellipsis: fit !== null };
    const at = arrivalBandLabelSpot(
      band,
      zoom,
      size,
      view,
      line + TITLE_GAP,
      tokens.arrival,
    );
    node.title.setAttrs({ scaleX: 1 / zoom, scaleY: 1 / zoom, ...clip });
    node.hint.setAttrs({ scaleX: 1 / zoom, scaleY: 1 / zoom, ...clip });
    node.title.x(at.x - band.x);
    node.title.y(at.y - band.y);
    node.hint.x(at.x - band.x);
    node.hint.y(at.y - band.y + line / zoom);
    return {
      x: at.x,
      y: at.y,
      width: (fit ?? natural) / zoom,
      height: size.height / zoom,
    };
  }
}
