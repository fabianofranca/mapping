// The faded layer of what leaves in the review's Both view (stage #3206, RV2): the image or
// background of the removed containers and the component drawings of the removed markings, at
// `opacity.ancestor`. The images go in a group at the bottom of the images layer (under the images
// of what stays and what comes) and the drawings in a group at the bottom of the components layer
// (under the drawings of what stays and what comes), so a removed container never covers the
// container that takes its place. The outline, the struck name and the `−` badge are the review
// renderer's. Konva details live here; the data comes from `removedGhost.ts`.
import Konva from 'konva/lib/Core';
import type { Placement, Rect } from '../../model';
import type { ComponentLayerRenderer } from '../components/componentLayer';
import { visibleArea, type Frame } from '../frame';
import type { CanvasTokens } from '../theme';
import { ImageRenderer } from './images';
import type { MakeDrawings } from './quickGhost';

export type RemovedFrame = Pick<
  Frame,
  'removedGhost' | 'bitmaps' | 'tokens' | 'viewport' | 'size' | 'filter' | 'locale'
>;

const NO_DRAWINGS: Frame['drawings'] = new Map();

export class RemovedGhostRenderer {
  private readonly imagesGroup = new Konva.Group({
    listening: false,
    name: 'review-removed-images',
  });
  private readonly images: ImageRenderer;
  private readonly drawingsGroup = new Konva.Group({
    listening: false,
    name: 'review-removed',
  });
  /** Born with the first ghost, so the palette it is built with is already the controller's. */
  private drawings: ComponentLayerRenderer | null = null;
  private palette: CanvasTokens['component'] | null = null;
  private active = false;
  /** An embedded image of a faded drawing finished loading: the next frame redoes the layer. */
  private stale = false;

  constructor(
    private readonly imageLayer: Konva.Layer,
    private readonly layer: Konva.Layer,
    private readonly makeDrawings: MakeDrawings,
  ) {
    this.images = new ImageRenderer(this.imagesGroup);
  }

  private newDrawings(): ComponentLayerRenderer {
    return this.makeDrawings(this.drawingsGroup, () => {
      this.stale = true;
    });
  }

  /** An image of a faded drawing finished loading: `render` must run even if the frame did not change. */
  get isStale(): boolean {
    return this.stale;
  }

  /**
   * Updates the layer for `frame`. `placements` are the drawn project's (a removed container brings its
   * own). Returns `true` if it touched any node (the image and component layers need a draw).
   */
  render(frame: RemovedFrame, placements: ReadonlyMap<string, Placement>): boolean {
    const ghost = frame.removedGhost ?? null;
    if (ghost === null) return this.clear(frame, placements);
    const { tokens } = frame;
    if (this.drawings !== null && tokens.component !== this.palette) {
      // The placeholder colors are fixed when a drawing is mounted: a new theme, new drawings.
      this.drawings.destroy();
      this.drawings = null;
    }
    const drawings = (this.drawings ??= this.newDrawings());
    this.palette = tokens.component;
    this.stale = false;
    this.active = true;
    // Born on the first review that removes something, so nothing else changes the layer's children.
    if (this.imagesGroup.getParent() === null) this.imageLayer.add(this.imagesGroup);
    if (this.drawingsGroup.getParent() === null) this.layer.add(this.drawingsGroup);
    for (const group of [this.imagesGroup, this.drawingsGroup]) {
      group.moveToBottom();
      group.visible(true);
      group.opacity(tokens.opacity.ancestor);
    }
    const own = this.images.render({
      project: ghost.project,
      mirrors: ghost.mirrors,
      originals: ghost.originals,
      preview: null,
      bitmaps: frame.bitmaps,
      tokens,
      viewport: frame.viewport,
      filter: frame.filter,
      locale: frame.locale,
    });
    const scale = frame.viewport.scale;
    // A removed container brings its own position; otherwise the drawn project's are handed over as they are.
    drawings.render(
      ghost.drawings,
      () => true,
      own.size === 0 ? placements : new Map([...own, ...placements]),
      scale,
      visibleArea(frame.size, frame.viewport),
    );
    return true;
  }

  /** Pan: the drawings are born on demand (only on screen). Returns `true` if any node changed. */
  reveal(area: Rect, scale: number): boolean {
    return this.active && (this.drawings?.reveal(area, scale) ?? false);
  }

  /** The drawings of the markings whose remote images changed (`null`: all of them). */
  refreshImages(urls: ReadonlySet<string> | null): boolean {
    return this.drawings?.refreshImages(urls) ?? false;
  }

  /** The drawings of the markings whose package images finished decoding. */
  refreshPackageImages(keys: ReadonlySet<string>): boolean {
    return this.drawings?.refreshPackageImages(keys) ?? false;
  }

  /** Number of faded component drawings mounted. */
  get size(): number {
    return this.drawings?.size ?? 0;
  }

  private clear(
    frame: RemovedFrame,
    placements: ReadonlyMap<string, Placement>,
  ): boolean {
    if (!this.active) return false;
    this.active = false;
    this.stale = false;
    this.imagesGroup.visible(false);
    this.drawingsGroup.visible(false);
    this.images.render({
      project: null,
      preview: null,
      bitmaps: frame.bitmaps,
      tokens: frame.tokens,
      viewport: frame.viewport,
      filter: frame.filter,
      locale: frame.locale,
    });
    this.drawings?.render(
      NO_DRAWINGS,
      () => true,
      placements,
      frame.viewport.scale,
      null,
    );
    return true;
  }

  destroy(): void {
    this.drawings?.destroy();
    this.imagesGroup.destroy();
    this.drawingsGroup.destroy();
  }
}
