// Read-only preview of a cross-page reference (stage #883, PG3, decision 13): a Konva stage of its
// own, with no gestures, that draws one root group of the project (already cut by the model) framed
// on one item. It reuses the drawers of the main canvas and owns nothing global: the bitmaps come
// from the shared `display` (it only calls `ensure`, never `retain`) and the drawings from the host.
import { effect } from '@preact/signals';
import Konva from 'konva/lib/Core';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import {
  projectIndex,
  structuralMarkingIds,
  type ComponentDrawings,
  type Project,
  type Rect,
} from '../model';
import { drawnIds, fullVisibility } from '../store/derived';
import type { DisplayImages } from '../store/displayImages';
import { locale, showComponentsOnPhotos } from '../store/settings';
import type { SelectionItem } from '../store/ui';
import { visibleArrowShapes } from './arrowGeometry';
import { ComponentLayerRenderer } from './components/componentLayer';
import {
  sharedRemoteImageSource,
  type RemoteImageSource,
} from './components/remoteImages';
import type { PackageImages } from '../storage/packageImages';
import { personPhotoKey } from './components/mentionAvatar';
import type { PersonPhotos } from '../storage/personPhotos';
import type { Mirrors } from './components/mirrorDrawing';
import type { PreviewMirrors } from './previewMirrors';
import { cancelFrame, FILTER_ALL, requestFrame, visibleArea, type Frame } from './frame';
import { frameViewport, previewSelection, previewViewport } from './previewFrame';
import { ArrowRenderer } from './renderers/arrows';
import { HALO_WIDTH } from './renderers/metrics';
import { ImageRenderer } from './renderers/images';
import { MarkingRenderer } from './renderers/markings';
import { readCanvasTokens, watchTheme, type CanvasTokens } from './theme';
import {
  WHEEL_ZOOM_STEP,
  panBy,
  wheelAction,
  zoomAt,
  type Size,
  type Viewport,
} from './viewport';

/** A rectangle outlined over the preview (canvas units): what comes is solid, what leaves is dashed. */
export interface PreviewOutline {
  readonly rect: Rect;
  readonly kind: 'in' | 'out';
}

/** Stroke of an outline, in screen pixels (the review canvas' own widths). */
const OUTLINE_STROKE = 2;
const OUTLINE_DASH = [6, 4];

export interface PreviewControllerOptions {
  readonly container: HTMLElement;
  /** Already cut to the root group (`refPreviewProject(p, itemId)`). */
  readonly project: Project;
  /** What the mirrors of `project` are painted from (`previewMirrors`); absent without mirrors. */
  readonly mirrored?: PreviewMirrors | null;
  /** Marking, container or arrow to frame and highlight. */
  readonly itemId: string;
  /** Shared bitmaps: the preview only asks for the cut project's files (`ensure`), never `retain`. */
  readonly display: DisplayImages<ImageBitmap>;
  /** Drawings of the cut project (the host computes them with its own cache). */
  readonly drawings: ComponentDrawings;
  readonly remoteImages?: RemoteImageSource;
  /** The package images of the applied libraries (decision 18 of stage #1903); absent = placeholder. */
  readonly packageImages?: PackageImages;
  /** The decoded photos of the mention chips (stage #4537, C3); absent = the initials. */
  readonly personPhotos?: PersonPhotos;
  /**
   * Canvas rectangle to fit in the box instead of framing the item (the Before/After thumbnails of
   * the review share one, so they share the scale; stage #3206, RV6).
   */
  readonly frame?: Rect;
  /** Rectangles outlined over the drawing; with any, the item is not highlighted as selected. */
  readonly outlines?: readonly PreviewOutline[];
  /**
   * Zoom (wheel, `zoomIn`/`zoomOut`) and pan (drag) like the main canvas, and a double click refits
   * (stage #5229, RV5, D26). Off by default: the cross-page reference preview stays static.
   */
  readonly interactive?: boolean;
}

const NO_ITEMS: readonly SelectionItem[] = [];
const NO_INCOMPLETE: ReadonlySet<string> = new Set();
const NO_PLACEMENTS_FRAME: readonly never[] = [];
const NO_OUTLINES: readonly PreviewOutline[] = [];
const NO_MIRRORS: Mirrors = new Map();

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export class PreviewController {
  private readonly container: HTMLElement;
  private readonly display: DisplayImages<ImageBitmap>;
  private readonly remoteImages: RemoteImageSource;
  private readonly packageImages: PackageImages | null;
  private readonly personPhotos: PersonPhotos | null;
  /** Keys of the package images that finished since the last frame. */
  private readonly changedPackageKeys = new Set<string>();
  private project: Project;
  private mirrored: PreviewMirrors | null | undefined;
  private itemId: string;
  private drawings: ComponentDrawings;
  private frameRect: Rect | null;
  private outlines: readonly PreviewOutline[];
  private tokens: CanvasTokens = readCanvasTokens();
  private size: Size = { width: 1, height: 1 };
  private viewportValue: Viewport = { x: 0, y: 0, scale: 1 };
  private readonly interactive: boolean;
  /** The person moved the viewport: an update of the same item and frame keeps it. */
  private touched = false;
  private dragFrom: { readonly x: number; readonly y: number } | null = null;

  private readonly stage: Konva.Stage;
  private readonly layers: {
    readonly images: Konva.Layer;
    readonly components: Konva.Layer;
    readonly markings: Konva.Layer;
    readonly floating: Konva.Layer;
    readonly outlines: Konva.Layer;
  };
  private readonly floatingDrawings: Konva.Group;
  private readonly images: ImageRenderer;
  private readonly markings: MarkingRenderer;
  private readonly arrows: ArrowRenderer;
  private componentLayer: ComponentLayerRenderer;
  private floatingLayer: ComponentLayerRenderer;
  private componentPalette: CanvasTokens['component'];

  /** What depends only on the project, the item and the drawings: the same objects between frames. */
  private derived: Pick<
    Frame,
    'visibility' | 'drawn' | 'floating' | 'arrows' | 'selection' | 'items'
  > | null = null;
  private frame: Frame | null = null;
  private changedImageUrls = new Set<string>();
  private allImagesChanged = false;
  private frameRequest: number | null = null;
  private destroyed = false;
  private readonly cleanups: (() => void)[] = [];

  constructor(options: PreviewControllerOptions) {
    this.container = options.container;
    this.display = options.display;
    this.remoteImages = options.remoteImages ?? sharedRemoteImageSource();
    this.packageImages = options.packageImages ?? null;
    this.personPhotos = options.personPhotos ?? null;
    this.project = options.project;
    this.mirrored = options.mirrored;
    this.itemId = options.itemId;
    this.drawings = options.drawings;
    this.frameRect = options.frame ?? null;
    this.outlines = options.outlines ?? NO_OUTLINES;
    this.interactive = Boolean(options.interactive);

    this.stage = new Konva.Stage({
      container: this.container as HTMLDivElement,
      width: 1,
      height: 1,
      listening: false,
    });
    const imageLayer = new Konva.Layer({ listening: false, name: 'images' });
    const componentGroup = new Konva.Layer({ listening: false, name: 'components' });
    const arrowMarkingLayer = new Konva.Layer({ listening: false, name: 'markings' });
    const arrowGroup = new Konva.Group({ listening: false });
    const markingGroup = new Konva.Group({ listening: false });
    arrowMarkingLayer.add(arrowGroup, markingGroup);
    const floatingTop = new Konva.Layer({ listening: false, name: 'floating' });
    const outlineLayer = new Konva.Layer({ listening: false, name: 'outlines' });
    this.stage.add(
      imageLayer,
      componentGroup,
      arrowMarkingLayer,
      floatingTop,
      outlineLayer,
    );
    this.layers = {
      outlines: outlineLayer,
      images: imageLayer,
      components: componentGroup,
      markings: arrowMarkingLayer,
      floating: floatingTop,
    };
    this.images = new ImageRenderer(imageLayer);
    this.componentPalette = this.tokens.component;
    this.componentLayer = this.newComponentLayer(componentGroup);
    this.floatingDrawings = new Konva.Group({ listening: false });
    const floatingMarkings = new Konva.Group({ listening: false });
    floatingTop.add(this.floatingDrawings, floatingMarkings);
    this.floatingLayer = this.newComponentLayer(this.floatingDrawings);
    this.markings = new MarkingRenderer(markingGroup, floatingMarkings);
    this.arrows = new ArrowRenderer(arrowGroup);

    this.cleanups.push(
      watchTheme(() => {
        this.tokens = readCanvasTokens();
        this.requestRender();
      }),
      // Bitmaps arriving, the option of drawings on photos and the remote-image gates redraw.
      effect(() => {
        void this.display.images.value;
        this.requestRender();
      }),
      effect(() => {
        void locale.value;
        this.requestRender();
      }),
      effect(() => {
        void showComponentsOnPhotos.value;
        this.derived = null;
        this.requestRender();
      }),
      effect(() => {
        void this.remoteImages.gate.value;
        this.allImagesChanged = true;
        this.requestRender();
      }),
      this.remoteImages.subscribe((url) => {
        if (this.destroyed) return;
        this.changedImageUrls.add(url);
        this.requestRender();
      }),
      this.packageImages?.subscribe((key) => {
        if (this.destroyed) return;
        this.changedPackageKeys.add(key);
        this.requestRender();
      }) ?? (() => undefined),
      this.personPhotos?.subscribe((id) => {
        if (this.destroyed) return;
        this.changedPackageKeys.add(personPhotoKey(id));
        this.requestRender();
      }) ?? (() => undefined),
      this.observeSize(),
      this.observeGestures(),
    );
    this.ensureBitmaps();
    this.measure();
    this.requestRender();
  }

  /** Current viewport (for tests). */
  get viewport(): Viewport {
    return this.viewportValue;
  }

  update(
    next: Partial<
      Pick<PreviewControllerOptions, 'project' | 'itemId' | 'drawings' | 'mirrored'>
    > & {
      /** `null` goes back to framing the item. */
      readonly frame?: Rect | null;
      readonly outlines?: readonly PreviewOutline[];
    },
  ): void {
    if (this.destroyed) return;
    const keep = this.keepsViewport(next);
    if (next.project !== undefined) this.project = next.project;
    if (next.itemId !== undefined) this.itemId = next.itemId;
    if (next.mirrored !== undefined) this.mirrored = next.mirrored;
    if (next.drawings !== undefined) this.drawings = next.drawings;
    if (next.frame !== undefined) this.frameRect = next.frame;
    if (next.outlines !== undefined) this.outlines = next.outlines;
    this.derived = null;
    this.ensureBitmaps();
    if (!keep) this.fit();
    this.requestRender();
  }

  /** Zooms in about the center of the box (the + button). */
  zoomIn(): void {
    this.zoomAbout(WHEEL_ZOOM_STEP);
  }

  /** Zooms out about the center of the box (the − button). */
  zoomOut(): void {
    this.zoomAbout(1 / WHEEL_ZOOM_STEP);
  }

  /** Goes back to the fitted frame (the fit button and the double click). */
  fit(): void {
    this.touched = false;
    this.viewportValue = this.fitViewport();
    this.requestRender();
  }

  /** An interactive preview keeps the person's zoom and pan while only the drawn project changes (the side switch). */
  private keepsViewport(next: {
    readonly itemId?: string;
    readonly frame?: Rect | null;
  }): boolean {
    if (!this.interactive || !this.touched) return false;
    if (next.itemId !== undefined && next.itemId !== this.itemId) return false;
    return sameRect(
      next.frame === undefined ? this.frameRect : next.frame,
      this.frameRect,
    );
  }

  private moveViewport(next: Viewport): void {
    this.touched = true;
    this.viewportValue = next;
    this.requestRender();
  }

  private zoomAbout(factor: number): void {
    const center = { x: this.size.width / 2, y: this.size.height / 2 };
    this.moveViewport(zoomAt(this.viewportValue, center, factor));
  }

  /** Wheel, drag and double click on the box (the stage itself listens to nothing). */
  private observeGestures(): () => void {
    if (!this.interactive) return () => undefined;
    const box = this.container;
    const local = (e: MouseEvent) => {
      const at = box.getBoundingClientRect();
      return { x: e.clientX - at.left, y: e.clientY - at.top };
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const action = wheelAction(e, true);
      this.moveViewport(
        action.kind === 'zoom'
          ? zoomAt(this.viewportValue, local(e), action.factor)
          : panBy(this.viewportValue, action.dx, action.dy),
      );
    };
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      this.dragFrom = { x: e.clientX, y: e.clientY };
      // The drag goes on outside the box and ends on release wherever it happens.
      const id = (e as PointerEvent).pointerId;
      try {
        if (typeof id === 'number') box.setPointerCapture?.(id);
      } catch {
        // A pointer that is already gone: the drag just ends with the next release.
      }
    };
    const onMove = (e: MouseEvent) => {
      const from = this.dragFrom;
      if (!from) return;
      this.dragFrom = { x: e.clientX, y: e.clientY };
      this.moveViewport(
        panBy(this.viewportValue, e.clientX - from.x, e.clientY - from.y),
      );
    };
    const onUp = () => {
      this.dragFrom = null;
    };
    const onDouble = () => this.fit();
    box.addEventListener('wheel', onWheel, { passive: false });
    box.addEventListener('pointerdown', onDown);
    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp);
    box.addEventListener('pointercancel', onUp);
    box.addEventListener('dblclick', onDouble);
    return () => {
      box.removeEventListener('wheel', onWheel);
      box.removeEventListener('pointerdown', onDown);
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp);
      box.removeEventListener('pointercancel', onUp);
      box.removeEventListener('dblclick', onDouble);
    };
  }

  /** Re-reads the container size (also done by the `ResizeObserver`). */
  resize(): void {
    this.measure();
  }

  destroy(): void {
    this.destroyed = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    if (this.frameRequest !== null) cancelFrame(this.frameRequest);
    this.frameRequest = null;
    this.componentLayer.destroy();
    this.floatingLayer.destroy();
    this.arrows.destroy();
    this.markings.destroy();
    this.stage.destroy();
  }

  private newComponentLayer(parent: Konva.Group | Konva.Layer): ComponentLayerRenderer {
    return new ComponentLayerRenderer(parent, {
      placeholder: this.componentPalette,
      onImageLoaded: () => {
        if (!this.destroyed) this.requestRender();
      },
      remoteImage: (url) => this.remoteImages.resolve(url),
      ...(this.packageImages
        ? {
            packageImage: (specId: string, asset: string) =>
              this.packageImages?.resolve(specId, asset) ?? { state: 'loading' as const },
          }
        : {}),
      ...(this.personPhotos
        ? {
            personPhoto: (id: string) =>
              this.personPhotos?.resolve(id) ?? { state: 'none' as const },
          }
        : {}),
    });
  }

  /** The cut project's bitmaps start loading (the shared display keeps them; nothing is retained here). */
  private ensureBitmaps(): void {
    for (const image of this.paintedProject().containers) {
      if (image.file !== null) this.display.ensure(image.file);
    }
  }

  /** The cut project, plus the mirrored originals it does not hold: what is painted. */
  private paintedProject(): Project {
    return this.mirrored?.project ?? this.project;
  }

  private observeSize(): () => void {
    if (typeof ResizeObserver === 'undefined') return () => undefined;
    const observer = new ResizeObserver(() => this.measure());
    observer.observe(this.container);
    return () => observer.disconnect();
  }

  private measure(): void {
    if (this.destroyed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    if (width === this.size.width && height === this.size.height) return;
    this.size = { width, height };
    this.touched = false;
    this.viewportValue = this.fitViewport();
    this.requestRender();
  }

  /** The given frame fitted whole, or the item framed with its context. */
  private fitViewport(): Viewport {
    return this.frameRect
      ? frameViewport(this.frameRect, this.size)
      : previewViewport(this.project, this.itemId, this.size);
  }

  private derive(): NonNullable<PreviewController['derived']> {
    if (this.derived) return this.derived;
    const project = this.project;
    const selection =
      this.outlines.length > 0 ? null : previewSelection(project, this.itemId);
    const painted = this.paintedProject();
    const containers = projectIndex(painted).containers;
    const visibility = fullVisibility(project);
    const drawn = new Set(
      drawnIds(this.drawings, containers, showComponentsOnPhotos.peek(), new Set()),
    );
    for (const id of structuralMarkingIds(painted)) drawn.add(id);
    const floating = new Set(painted.markings.filter((m) => m.floating).map((m) => m.id));
    this.derived = {
      visibility,
      drawn,
      floating,
      arrows: visibleArrowShapes(project, visibility),
      selection,
      items: selection ? [selection] : NO_ITEMS,
    };
    return this.derived;
  }

  private buildFrame(): Frame {
    const derived = this.derive();
    return {
      project: this.project,
      mirrors: this.mirrored?.mirrors,
      originals: this.mirrored?.project,
      readOnly: true,
      bitmaps: this.display.images.peek(),
      preview: null,
      draft: null,
      dropTarget: null,
      absorb: NO_PLACEMENTS_FRAME,
      hoverLock: null,
      hoverMarking: null,
      tokens: this.tokens,
      size: this.size,
      viewport: this.viewportValue,
      mode: 'navigate',
      locale: locale.peek(),
      incomplete: NO_INCOMPLETE,
      drawings: this.drawings,
      review: null,
      arrowDraft: null,
      marquee: null,
      pressRing: null,
      filter: FILTER_ALL,
      pins: NO_PLACEMENTS_FRAME,
      pinSelected: null,
      draftPin: null,
      arrivals: null,
      ...derived,
    };
  }

  private requestRender(): void {
    if (this.destroyed || this.frameRequest !== null) return;
    this.frameRequest = requestFrame(() => {
      this.frameRequest = null;
      if (!this.destroyed) this.render();
    });
  }

  /** Draws everything: the preview is small and static, so each frame goes through the renderers. */
  private render(): void {
    const last = this.frame;
    if (last === null) this.viewportValue = this.fitViewport();
    const frame = this.buildFrame();
    this.frame = frame;
    const { size, viewport: v } = frame;
    this.stage.size({ width: size.width, height: size.height });
    this.stage.setAttrs({ x: v.x, y: v.y, scaleX: v.scale, scaleY: v.scale });
    this.refreshRemoteImages();
    this.refreshPackageImages();

    const placements = this.images.render(frame);
    this.rebuildOnThemeChange(frame);
    const area = visibleArea(size, v);
    const { drawn, floating, mirrors = NO_MIRRORS } = frame;
    this.componentLayer.setMirrors(mirrors);
    this.floatingLayer.setMirrors(mirrors);
    this.componentLayer.render(
      frame.drawings,
      (d) => drawn.has(d.markingId) && !floating.has(d.markingId),
      placements,
      v.scale,
      area,
    );
    this.floatingLayer.render(
      frame.drawings,
      (d) => drawn.has(d.markingId) && floating.has(d.markingId),
      placements,
      v.scale,
      area,
    );
    if (last?.viewport.scale !== v.scale) {
      this.componentLayer.setZoom(v.scale);
      this.floatingLayer.setZoom(v.scale);
    }
    this.arrows.render(frame, placements);
    this.markings.render(frame, placements);
    this.drawOutlines(frame);
    this.stage.batchDraw();
  }

  /** The outlined rectangles: in solid `cv-review-in`, out dashed `cv-review-out`, over a halo. */
  private drawOutlines(frame: Frame): void {
    const layer = this.layers.outlines;
    layer.destroyChildren();
    const zoom = frame.viewport.scale;
    for (const { rect, kind } of this.outlines) {
      const out = kind === 'out';
      const dash = out ? OUTLINE_DASH.map((d) => d / zoom) : [];
      layer.add(
        new KonvaRect({
          ...rect,
          name: 'preview-outline',
          stroke: frame.tokens.halo,
          strokeWidth: (OUTLINE_STROKE + 2 * HALO_WIDTH) / zoom,
          dash,
          listening: false,
        }),
        new KonvaRect({
          ...rect,
          name: 'preview-outline',
          stroke: out ? frame.tokens.reviewOut : frame.tokens.reviewIn,
          strokeWidth: OUTLINE_STROKE / zoom,
          dash,
          listening: false,
        }),
      );
    }
  }

  /** The placeholder colors are fixed when a drawing is mounted: a new theme remounts them. */
  private rebuildOnThemeChange(frame: Frame): void {
    if (frame.tokens.component === this.componentPalette) return;
    this.componentLayer.destroy();
    this.floatingLayer.destroy();
    this.componentPalette = frame.tokens.component;
    this.componentLayer = this.newComponentLayer(this.layers.components);
    this.floatingLayer = this.newComponentLayer(this.floatingDrawings);
  }

  private refreshPackageImages(): void {
    if (this.changedPackageKeys.size === 0) return;
    const keys = new Set(this.changedPackageKeys);
    this.changedPackageKeys.clear();
    this.componentLayer.refreshPackageImages(keys);
    this.floatingLayer.refreshPackageImages(keys);
  }

  private refreshRemoteImages(): void {
    if (!this.allImagesChanged && this.changedImageUrls.size === 0) return;
    const urls = this.allImagesChanged ? null : new Set(this.changedImageUrls);
    this.allImagesChanged = false;
    this.changedImageUrls.clear();
    this.componentLayer.refreshImages(urls);
    this.floatingLayer.refreshImages(urls);
  }
}
