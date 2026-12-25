// Images on the canvas: bitmap (or a placeholder with a notice) and the name above.
import Konva from 'konva/lib/Core';
import { Image as KonvaImage } from 'konva/lib/shapes/Image';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { Text as KonvaText } from 'konva/lib/shapes/Text';
import { t } from '../../i18n';
import {
  containerBackgroundColor,
  imageCanvasRect,
  isBackgroundContainer,
  type Placement,
  type Project,
  projectIndex,
  type ProjectContainer,
  type Rect,
} from '../../model';
import type { Mirrors } from '../components/mirrorDrawing';
import type { DisplayImage } from '../../store/displayImages';
import type { CanvasFilterFrame, Frame } from '../frame';
import type { CanvasTokens } from '../theme';
import { HALO_WIDTH, fontStyle, sameInputs } from './metrics';
import { createMirrorMark, mirrorMarkOffset, updateMirrorMark } from './mirrorMark';

/**
 * The bitmap node. `isClosed` only acts when a node receives a bitmap; the display closes a bitmap on a
 * frame, after the node got it, so the node also checks at draw time and draws nothing with a closed
 * one (decision 6 of #5670; the hit area stays, it draws no image). The next render puts the reserved space, the map no longer having it.
 */
class GuardedImage extends KonvaImage {
  override _sceneFunc(context: Parameters<KonvaImage['_sceneFunc']>[0]): void {
    const image = this.image() as ImageBitmap | undefined;
    if (image && isClosed(image)) return;
    super._sceneFunc(context);
  }
}

/** Image label (screen px): distance from the edge and minimum width (the font is `t-cv-image`). */
const IMAGE_TITLE_GAP = 4;
const IMAGE_TITLE_MIN_WIDTH = 48;

/** The file whose bitmap the container shows: its own, or a mirror's original's. */
export function shownFileOf(image: ProjectContainer, frame: ImageFrame): string | null {
  return sourceOf(image, frame).file;
}

export interface ImageNode {
  readonly group: Konva.Group;
  readonly bitmap: KonvaImage;
  readonly placeholder: KonvaRect;
  readonly label: KonvaText;
  /** Image name, as a label above it. */
  readonly title: KonvaText;
  /** The `mirror` icon before the title; only a named mirror gets it. */
  mark?: Konva.Group;
  /** Inputs of the last `updateNode`: equal, the node is already right. */
  drawn: readonly unknown[] | null;
}

export type ImageFrame = Pick<
  Frame,
  | 'project'
  | 'viewProject'
  | 'preview'
  | 'bitmaps'
  | 'tokens'
  | 'viewport'
  | 'filter'
  | 'locale'
> & {
  /** Mirror containers (mirror id → original id): each shows its original's image or background. */
  readonly mirrors?: Mirrors;
  /**
   * The project the originals are read from (it holds those off the open page too), as the person
   * sees it; absent: the frame's own project.
   */
  readonly originals?: Project | null;
};

/** Image nodes, reused between frames (one group per image). */
export class ImageRenderer {
  private readonly layer: Konva.Container;
  private readonly nodes = new Map<string, ImageNode>();
  private titles: ReadonlyMap<string, Rect> = new Map();

  constructor(layer: Konva.Container) {
    this.layer = layer;
  }

  /** Node drawn for the image (or `undefined` if it is not on the canvas). */
  node(id: string): ImageNode | undefined {
    return this.nodes.get(id);
  }

  /**
   * Rectangle of each container's name text with the label visible, in canvas coordinates
   * (from the last `render`). A container whose label is hidden by zoom is not included.
   */
  titleRects(): ReadonlyMap<string, Rect> {
    return this.titles;
  }

  /** `true` if the last `render` touched any node (created, rebuilt, reordered or removed). */
  changed = false;

  /** `true` if the last `render` touched any node taken to the drag group. */
  draggedChanged = false;

  /** The images that move in a gesture and the group they stay in until release (decisions 5 and 6). */
  private dragIds: ReadonlySet<string> | null = null;
  private dragTarget: Konva.Container | null = null;

  /**
   * Takes the images in `ids` to the drag group on the next `render` (the nodes are the same,
   * moved with `moveTo`), or returns them to the layer with `null`.
   */
  setDragged(ids: ReadonlySet<string> | null, target: Konva.Container): void {
    this.dragIds = ids && ids.size > 0 ? ids : null;
    this.dragTarget = target;
  }

  /**
   * Draws the images in the project order and returns the position of each
   * (with the preview of the gesture in progress applied). `changed` says whether any node changed.
   */
  render(frame: ImageFrame): ReadonlyMap<string, Placement> {
    let changed = false;
    let draggedChanged = false;
    // Position in the layer stack: images that move in a gesture do not count (they left it).
    let position = 0;
    const images = frame.project?.containers ?? [];
    const placements = new Map<string, Placement>();
    const titles = new Map<string, Rect>();
    const seen = new Set<string>();
    images.forEach((image) => {
      seen.add(image.id);
      const one = this.renderOne(image, frame, position);
      placements.set(image.id, one.placement);
      if (one.title) titles.set(image.id, one.title);
      if (!one.dragged) position++;
      if (one.layer) changed = true;
      if (one.drag) draggedChanged = true;
    });
    this.titles = titles;
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      node.group.destroy();
      this.nodes.delete(id);
      changed = true;
    }
    this.changed = changed;
    this.draggedChanged = draggedChanged;
    return placements;
  }

  /** Where the image node sits: the drag group if it moves in a gesture, otherwise the layer. */
  private homeOf(id: string): Konva.Container {
    return this.dragTarget && this.dragIds?.has(id) ? this.dragTarget : this.layer;
  }

  /**
   * Draws an image: puts the node in the right group (the layer, or the drag group if it moves),
   * rebuilds it if the inputs changed and fixes the position in the layer stack. Returns its position
   * (with the gesture preview), the name rectangle and what moved.
   */
  private renderOne(
    image: ProjectContainer,
    frame: ImageFrame,
    position: number,
  ): OneImage {
    const placement = placementOfImage(image, frame.preview);
    const fresh = !this.nodes.has(image.id);
    const node = this.nodes.get(image.id) ?? this.createNode(image.id);
    const home = this.homeOf(image.id);
    const dragged = home !== this.layer;
    // Leaves one and enters the other: both are redrawn.
    const moved = node.group.getParent() !== home;
    if (moved) node.group.moveTo(home);
    const redrawn = refreshNode(node, image, placement, frame);
    const reordered = !dragged && node.group.zIndex() !== position;
    if (reordered) node.group.zIndex(position);
    const title = titleRect(node, image, placement);
    return {
      placement,
      title,
      dragged,
      ...touchedBy(dragged, fresh, moved, redrawn, reordered),
    };
  }

  private createNode(id: string): ImageNode {
    const node: ImageNode = {
      group: new Konva.Group(),
      bitmap: new GuardedImage({ image: undefined }),
      placeholder: new KonvaRect(),
      label: new KonvaText({ align: 'center', verticalAlign: 'middle', wrap: 'char' }),
      title: new KonvaText({ wrap: 'none', ellipsis: true }),
      drawn: null,
    };
    node.group.add(node.placeholder, node.bitmap, node.label, node.title);
    this.layer.add(node.group);
    this.nodes.set(id, node);
    return node;
  }
}

/** What `renderOne` returns for an image. */
interface OneImage {
  readonly placement: Placement;
  readonly title: Rect | null;
  readonly dragged: boolean;
  /** The images layer moved. */
  readonly layer: boolean;
  /** The drag group moved. */
  readonly drag: boolean;
}

/** Image position: the gesture preview's, if it is its own, or the project's. */
function placementOfImage(
  image: ProjectContainer,
  preview: ImageFrame['preview'],
): Placement {
  return preview?.containerId === image.id ? preview.placement : image.placement;
}

/** Rebuilds the node if the inputs changed; `true` if it rebuilt. */
function refreshNode(
  node: ImageNode,
  image: ProjectContainer,
  placement: Placement,
  frame: ImageFrame,
): boolean {
  const zoom = frame.viewport.scale;
  const source = sourceOf(image, frame);
  const state = source.file === null ? undefined : frame.bitmaps.get(source.file);
  // The resolved background is an input: a token follows the drawing mode and the specializations, which
  // change without the container object changing.
  // It reads the person's view of the mode (`viewProject`), not the project the geometry comes from.
  // A mirrored original may be off the open page: its background comes from `originals`.
  const painted =
    (source === image ? null : frame.originals) ?? frame.viewProject ?? frame.project;
  const background =
    painted === null || source.file !== null
      ? null
      : containerBackgroundColor(painted, source.id);
  const inputs = [
    image,
    source,
    placement,
    state,
    frame.tokens,
    zoom,
    frame.filter,
    frame.locale,
    background,
  ];
  if (sameInputs(node.drawn, inputs)) return false;
  node.drawn = inputs;
  updateNode(
    node,
    image,
    source,
    placement,
    state,
    frame.tokens,
    zoom,
    frame.filter,
    background,
  );
  return true;
}

/** The container whose image or background the node shows: the original, for a mirror. */
function sourceOf(image: ProjectContainer, frame: ImageFrame): ProjectContainer {
  const originalId = frame.mirrors?.get(image.id);
  const from = frame.originals ?? frame.project;
  if (originalId === undefined || from === null) return image;
  return projectIndex(from).containers.get(originalId) ?? image;
}

/** Which group moved: the layer (new, swapped, rebuilt or reordered node) and/or the drag one. */
function touchedBy(
  dragged: boolean,
  fresh: boolean,
  moved: boolean,
  redrawn: boolean,
  reordered: boolean,
): { layer: boolean; drag: boolean } {
  return {
    layer: fresh || reordered || moved || (redrawn && !dragged),
    drag: moved || (redrawn && dragged),
  };
}

/** Name text rectangle (canvas), or `null` with the label hidden by zoom. */
function titleRect(
  node: ImageNode,
  image: ProjectContainer,
  placement: Placement,
): Rect | null {
  if (!node.title.visible()) return null;
  const rect = imageCanvasRect(image, placement);
  return {
    x: rect.x,
    y: rect.y + node.title.y(),
    // The mirror icon, before the text, is part of the name.
    width: Math.min(node.title.x() + node.title.getTextWidth(), rect.width),
    height: node.title.height(),
  };
}

/**
 * A closed `ImageBitmap` (`close()`) ends up with zero width and height; drawing it throws
 * `InvalidStateError`. The node never receives one, even if the display map brings it.
 */
function isClosed(bitmap: ImageBitmap): boolean {
  return bitmap.width === 0 && bitmap.height === 0;
}

/** `image` gives the box and the name; `source`, what is inside (they differ on a mirror). */
function updateNode(
  node: ImageNode,
  image: ProjectContainer,
  source: ProjectContainer,
  placement: Placement,
  state: DisplayImage<ImageBitmap> | undefined,
  tokens: CanvasTokens,
  zoom: number,
  filter: CanvasFilterFrame,
  background: string | null,
): void {
  const rect = imageCanvasRect(image, placement);
  node.group.position({ x: rect.x, y: rect.y });
  const box = { width: rect.width, height: rect.height };
  // Canvas filter: Containers turns on the whole container (bitmap or background, name and outline).
  const { containers } = filter;
  if (isBackgroundContainer(source)) {
    updateBackground(node, background, box, tokens, zoom, containers);
  } else {
    updatePhoto(node, source, box, state, tokens, zoom, containers);
  }
  const title = titleText(image, source);
  updateTitle(node, image, title, rect.width, tokens, zoom, containers);
  updateMark(node, image.name !== null && source !== image, tokens, zoom);
}

/** The name; without one, the file's, and for a mirror "Mirror of <its original>". */
function titleText(image: ProjectContainer, source: ProjectContainer): string {
  if (image.name !== null) return image.name;
  if (source !== image) return t('canvas.mirrorTitle', { name: labelOf(source) });
  return labelOf(image);
}

function labelOf(image: ProjectContainer): string {
  return image.name ?? image.file ?? t('image.containerUntitled');
}

/**
 * Container without a file: a filled rectangle with the background color, always ready. Never the
 * "loading" placeholder: there is no bitmap to wait for. Without Containers nothing of it is drawn
 * (decision 26 of #5127: the whole container).
 */
function updateBackground(
  node: ImageNode,
  background: string | null,
  box: { readonly width: number; readonly height: number },
  tokens: CanvasTokens,
  zoom: number,
  outline: boolean,
): void {
  node.bitmap.setAttrs({ ...box, visible: false, image: undefined });
  node.placeholder.setAttrs({
    ...box,
    visible: outline,
    fill: background ?? tokens.surface,
    stroke: tokens.border,
    strokeEnabled: outline,
    strokeWidth: 1 / zoom,
    dash: [],
  });
  node.label.visible(false);
}

/**
 * Photo: the bitmap, or the placeholder with the "loading" notice or the missing-file one. Without
 * Images the photo does not appear, nor the placeholder.
 */
function updatePhoto(
  node: ImageNode,
  image: ProjectContainer,
  box: { readonly width: number; readonly height: number },
  state: DisplayImage<ImageBitmap> | undefined,
  tokens: CanvasTokens,
  zoom: number,
  shown: boolean,
): void {
  const ready = shown && state?.status === 'ready' && !isClosed(state.bitmap);
  node.bitmap.setAttrs({
    ...box,
    visible: ready,
    image: ready ? state.bitmap : undefined,
  });

  const broken = state?.status === 'missing' || state?.status === 'error';
  node.placeholder.setAttrs({
    ...box,
    visible: shown && !ready,
    fill: tokens.surface,
    stroke: broken ? tokens.warningText : tokens.border,
    strokeEnabled: true,
    strokeWidth: (broken ? 2 : 1) / zoom,
    dash: broken ? [8 / zoom, 6 / zoom] : [],
  });

  const message =
    state?.status === 'missing'
      ? t('canvas.imageMissing')
      : state?.status === 'error'
        ? t('canvas.imageError')
        : null;
  const padding = Math.min(box.width, box.height) * 0.05;
  if (!shown || message === null) {
    node.label.visible(false);
    return;
  }
  node.label.setAttrs({
    visible: true,
    text: `⚠ ${message}\n${image.file ?? ''}`,
    x: padding,
    y: padding,
    width: Math.max(0, box.width - 2 * padding),
    height: Math.max(0, box.height - 2 * padding),
    fontSize: Math.max(
      Math.min(box.width, box.height) * 0.06,
      tokens.type.image.size / zoom,
    ),
    fontFamily: tokens.fontFamily,
    fill: broken ? tokens.warningText : tokens.textMuted,
  });
}

/** Label with `titleText` right above the image. */
function updateTitle(
  node: ImageNode,
  image: ProjectContainer,
  text: string,
  width: number,
  tokens: CanvasTokens,
  zoom: number,
  shown: boolean,
): void {
  // Screen too small to fit a legible label (or without Containers): hides.
  if (!shown || width * zoom < IMAGE_TITLE_MIN_WIDTH) {
    node.title.visible(false);
    return;
  }
  const { size, line, weight } = tokens.type.image;
  node.title.setAttrs({
    visible: true,
    text,
    x: 0,
    y: -(line + IMAGE_TITLE_GAP) / zoom,
    width,
    height: line / zoom,
    fontSize: size / zoom,
    fontFamily: tokens.fontFamily,
    fontStyle: fontStyle(weight),
    fill: image.name === null ? tokens.textMuted : tokens.text,
    // Outline in the surface color (like the marking-name halo): the title reads over
    // an image from another root in both themes. Thickness in screen px.
    stroke: tokens.surface,
    strokeWidth: (2 * HALO_WIDTH) / zoom,
    fillAfterStrokeEnabled: true,
  });
}

/** Shows the mirror icon on a named mirror and moves the text after it; hidden with the title. */
function updateMark(
  node: ImageNode,
  namedMirror: boolean,
  tokens: CanvasTokens,
  zoom: number,
): void {
  if (!namedMirror || !node.title.visible()) {
    node.mark?.visible(false);
    return;
  }
  if (!node.mark) {
    node.mark = createMirrorMark();
    node.group.add(node.mark);
  }
  const side = tokens.type.image.line / zoom;
  updateMirrorMark(node.mark, node.title.y(), side, zoom, tokens);
  const offset = mirrorMarkOffset(tokens, zoom);
  node.title.setAttrs({ x: offset, width: Math.max(0, node.title.width() - offset) });
}
