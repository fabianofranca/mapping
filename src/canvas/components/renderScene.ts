/**
 * Draws a `Scene` (the instance of a component) with Konva.
 *
 * Each scene node becomes a `Konva.Group` (the node's "container", with the transform,
 * opacity and visibility) that holds the node's own shapes (one shape per
 * fill, plus one for the stroke) and, after them, the children's containers. Every
 * shape and every container carries the `sceneId` attribute, so the viewer can find the scene node
 * from the target of a Konva event.
 */
import {
  sideStrokes,
  spreadRadius,
  strokeAlignInset,
  strokeRadius,
} from '../../model/components/strokeSides';
import { splitOverlay } from '../../model/components/overlay';
import { gapOutlines } from '../../model/components/strokeGaps';
import {
  CUT_REACH,
  WRAP_SLACK,
  cutLineLeft,
  cutsText,
} from '../../model/components/textWrap';
import { canvasFontFamily } from '../../model/components/fontFamily';
import { parseFormatColor } from '../../model/components/tokens';
import { konvaDash, type DecorationStyle } from '../../model/components/decoration';
import Konva from 'konva/lib/Core';
import { Ellipse as KonvaEllipse } from 'konva/lib/shapes/Ellipse';
import { Image as KonvaImage } from 'konva/lib/shapes/Image';
import { Line as KonvaLine } from 'konva/lib/shapes/Line';
import { Path as KonvaPath } from 'konva/lib/shapes/Path';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { PixelRect } from './pixelRect';
import { avatarShapes, type PersonPhotoResolver } from './mentionAvatar';
import type { Context, SceneContext } from 'konva/lib/Context';
import { Shape as KonvaShape } from 'konva/lib/Shape';
import { Text as KonvaText, type TextConfig } from 'konva/lib/shapes/Text';
import {
  type ClipPath,
  type CornerRadius,
  type FrameNode,
  type Matrix,
  type Paint,
  type Point,
  type RectNode,
  type Scene,
  type SceneNode,
  type SceneTextRun,
  type Shadow,
  type Stroke,
  type TextNode,
  type TextStyle,
  hasChildren,
  nodeMatrix,
} from '../../model/components/scene';
import type { BlendMode } from '../../model/components/componentFormat';
import { imageFit } from '../../model/components/imageFit';
import { packageImageKey } from '../../model/components/imagePath';
import type { RunLayout, RunPiece } from '../../model/components/richText';
import { textBoxLimits } from './textLimits';
import { wordSafeText } from './wordWidth';
import { capMiddleShift, lineBaseline } from '../../model/components/baseline';
import { capMetricsOf } from './capMiddle';
import { grayscalePixels } from '../../model/components/grayscale';
import { cachedEmbeddedImage, loadEmbeddedImage } from './imageLoader';
import { DEFAULT_PALETTE, type RenderPalette } from './palette';
import type { PackageImageFailure } from '../../storage/packageImages';
import type { RenderWarning, RenderWarningCode } from './renderWarnings';
import type { RemoteImageView, RemoteImageViewState } from './remoteImageTypes';

/** The only image origin the renderer loads by itself (a legacy of the lab). */
const DATA_URL = /^data:/i;

export { DEFAULT_PALETTE, type RenderPalette };
export type { PersonPhotoResult } from './mentionAvatar';
export type { RenderWarning, RenderWarningCode };

/** What the remote image function returns: the full view or just the state (placeholder). */
export type RemoteImageResult = RemoteImageView | RemoteImageViewState;

export interface RenderOptions {
  /**
   * Resolves the URL of the component's `image` node (RI3): already passed through the URL policy
   * and consent, with the loader behind it. Without it, every remote image is the placeholder.
   * `renderScene` never creates an `Image` for a remote URL.
   */
  readonly remoteImage?: (url: string) => RemoteImageResult;
  /**
   * The specialization the scene's component belongs to: with a package image's path it names the
   * file, `(specId, asset)`. Without it a package image is the placeholder.
   */
  readonly specId?: string;
  /**
   * Resolves a package image (stage #1903, decision 18): the app decodes the bytes of the file in
   * the library package and answers with the state (and the ready bitmap). Package images skip the
   * consent and the URL policy: the bytes are local. Without it, the placeholder.
   */
  readonly packageImage?: (specId: string, asset: string) => PackageImageResult;
  /**
   * Resolves the photo of a mention chip's person by profile id (stage #4537, C3): the host answers with
   * the state and the decoded bitmap. Without it, or while it decodes, the chip draws the initials.
   */
  readonly personPhoto?: PersonPhotoResolver;
  /**
   * `true` when the result will be read back (`toDataURL`, `toBlob`, `getImageData`):
   * an `opaque` image (loaded without CORS) is not drawn, the placeholder takes its place.
   */
  readonly pixelSafe?: boolean;
  /** An embedded image (`data:`) finished loading: time to redraw. */
  readonly onImageLoaded?: () => void;
  /** Called around each embedded image load (`begin` when it starts, `end` when it loaded or failed): the export waits on it. */
  readonly embeddedLoad?: { readonly begin: () => void; readonly end: () => void };
  /** Colors of the placeholder and of the unknown node (default: `DEFAULT_PALETTE`). */
  readonly palette?: Partial<RenderPalette>;
  /**
   * Draws the placeholder outline of a `slot` (default `true`; the product layer uses `false`).
   */
  readonly showSlots?: boolean;
  /**
   * `overlay` nodes (format 4): by default a lone root draws its base and then its overlay in one group (the
   * `root` of the result). `'apart'` returns the overlay in its own group (`RenderResult.overlay`) for the layer
   * that draws it after the child markings.
   */
  readonly overlay?: 'apart';
}

export interface RenderResult {
  readonly root: Konva.Group;
  /** With `overlay: 'apart'` and flagged nodes: their group (it keeps the root's transform; `root` is only the base). */
  readonly overlay?: Konva.Group;
  /** Konva container of each scene node, by id. */
  readonly byId: ReadonlyMap<string, Konva.Group>;
  /** Approximations made while drawing (besides the converter's), with code and parameters. */
  readonly warnings: readonly RenderWarning[];
  /** Remote URLs (`url` of the `image` fill) that the scene uses, without repeats. */
  readonly imageUrls: readonly string[];
  /** Keys (`packageImageKey`) of the package images the scene cites, without repeats. */
  readonly packageImages: readonly string[];
  /** Profile ids whose photo a mention chip of the scene shows or waits for, without repeats. */
  readonly people: readonly string[];
}

/** What the host knows about a package image: still decoding, failed, or the decoded bitmap. */
export type PackageImageResult =
  | { readonly state: 'loading' }
  | { readonly state: 'failed'; readonly reason: PackageImageFailure }
  | {
      readonly state: 'ready';
      readonly image: CanvasImageSource;
      readonly width: number;
      readonly height: number;
    };

/** The `fit` arithmetic lives in the model (the MCP raster uses it too); the canvas keeps the name. */
export { imageFit };

export const SCENE_ID_ATTR = 'sceneId';

/** Shape that exists only to receive the pointer: it neither paints nor receives a shadow. */
const HIT_ONLY_ATTR = 'hitOnly';
/** Marks the shadow-only shape of an inner shadow: it never owns an outer shadow. */
const INNER_SHADOW_ATTR = 'innerShadow';
/** The canvas operation of a `blendMode` (the names equal the CSS ones); none for `normal` or an absent mode. */
function blendOperation(mode: BlendMode | undefined): {
  globalCompositeOperation?: GlobalCompositeOperation;
} {
  return mode === undefined || mode === 'normal'
    ? {}
    : { globalCompositeOperation: mode as GlobalCompositeOperation };
}

/** The shape that blurs what is under a node (`backdropBlur`): it paints no fill, so it never owns the shadow. */
const BACKDROP_ATTR = 'backdropBlur';

interface Box {
  readonly width: number;
  readonly height: number;
}

type ShapeWithFill = Konva.Shape;

class Renderer {
  readonly byId = new Map<string, Konva.Group>();
  private readonly warned = new Map<string, RenderWarning>();
  readonly imageUrls = new Set<string>();
  readonly packageKeys = new Set<string>();
  readonly peopleCited = new Set<string>();

  private readonly palette: RenderPalette;

  constructor(private readonly options: RenderOptions) {
    this.palette = { ...DEFAULT_PALETTE, ...options.palette };
  }

  get warnings(): readonly RenderWarning[] {
    return [...this.warned.values()];
  }

  private contextFilter: boolean | undefined;

  /** Does the 2D context support `filter`? Probed once per render. */
  private hasContextFilter(): boolean {
    this.contextFilter ??= probeContextFilter();
    return this.contextFilter;
  }

  private warn(code: RenderWarningCode, params?: RenderWarning['params']): void {
    const key = params ? `${code}|${JSON.stringify(params)}` : code;
    if (!this.warned.has(key)) this.warned.set(key, params ? { code, params } : { code });
  }

  /**
   * The overlay's root: a copy of the base root's chain of ancestors, so its ids repeat the base's; the
   * base keeps them in `byId` (only the flagged nodes, which exist nowhere else, are new).
   */
  renderOverlay(node: SceneNode): Konva.Group {
    const known = new Map(this.byId);
    const group = this.render(node);
    for (const [id, base] of known) this.byId.set(id, base);
    return group;
  }

  render(node: SceneNode, pendingShadows: readonly Shadow[] = []): Konva.Group {
    const container = new Konva.Group({
      // `scale` 0 draws nothing (the matrix would not decompose).
      ...decompose(node.scale === 0 ? node.transform : nodeMatrix(node)),
      opacity: node.opacity,
      visible: node.visible && node.scale !== 0,
      name: node.name,
      // `blendMode`: the canvas operations are named like the CSS values. Unset for `normal`, so a group with no
      // mode of its own leaves the nearest outer one on the context (pass-through); with no cache, no bitmap.
      ...blendOperation(node.blendMode),
    });
    container.setAttr(SCENE_ID_ATTR, node.id);
    this.byId.set(node.id, container);

    // The shadow goes on the first shape that accepts it. A group with an effect
    // (e.g. `filter` on a group that wraps the shape) passes the shadow to the first descendant
    // shape.
    const shadows = this.outerShadows([...pendingShadows, ...node.effects]);
    const innerShadows = drawsInnerShadow(node)
      ? node.effects.filter((s) => s.inner)
      : [];
    // An inner shadow that no frame, rect, ellipse, path or icon can draw (a scene from another
    // source, or one handed down by a group): ignored, with a warning.
    if (
      pendingShadows.some((s) => s.inner) ||
      (!drawsInnerShadow(node) && node.effects.some((s) => s.inner))
    )
      this.warn('inner-shadow');

    if (node.type === 'frame' && node.clip) {
      const { width, height, cornerRadius, clipBox } = node;
      container.clipFunc((ctx) => {
        if (clipBox) {
          // Enlarged clip (stroke outside the box, shadow): straight rectangle, without the
          // corners.
          ctx.beginPath();
          ctx.rect(clipBox.x, clipBox.y, clipBox.width, clipBox.height);
          ctx.closePath();
        } else roundedRectPath(ctx, width, height, cornerRadius);
      });
    }

    if (node.type === 'group' && node.clipPath)
      container.clipFunc(pathClipFunc(node.clipPath));

    if (node.type === 'text' && cutsText(node)) {
      const { width } = node;
      // Clip only horizontally (the text box); vertically, what the text draws stays.
      container.clipFunc((ctx) => {
        ctx.beginPath();
        ctx.rect(0, -CUT_REACH, width, 2 * CUT_REACH);
        ctx.closePath();
      });
    }

    // An icon's inner shadow lies over its glyphs: its shapes come after the children.
    const overChildren = node.type === 'group';
    const shapes = this.shapesOf(node, overChildren ? [] : innerShadows);
    // The invisible clickable area of a transparent frame does not paint, and the inner shadow's
    // shapes only carry their own shadow: neither owns the outer shadow.
    const shadowOwner =
      shadows.length > 0
        ? shapes.find(
            (s) =>
              !s.getAttr(HIT_ONLY_ATTR) &&
              !s.getAttr(INNER_SHADOW_ATTR) &&
              !s.getAttr(BACKDROP_ATTR),
          )
        : undefined;
    // Several shadows (or `spread`) on a rectangle or ellipse: one shadow-only shape per shadow,
    // below the node's shapes, the last of the list first (the first stays on top).
    const casters = shadowOwner !== undefined && castsShadows(node, shadows);
    if (casters) {
      for (const shadow of [...shadows].reverse()) {
        const caster = shadowCaster(node, shadow);
        caster.setAttr(SCENE_ID_ATTR, node.id);
        container.add(caster);
      }
    }
    for (const shape of shapes) {
      shape.setAttr(SCENE_ID_ATTR, node.id);
      container.add(shape);
    }
    // The inline icons of a rich text: groups of paths, after the text's own shapes.
    this.addRunIcons(node, container);

    if (hasChildren(node)) {
      let forward = shadows.length > 0 && !shadowOwner ? shadows : [];
      // Frame with an enlarged clip (shadow, stroke) and radius: the enlarged one applies to the
      // frame; the children go in a group clipped by the shape (the radius), and their corner does
      // not come out straight.
      let holder: Konva.Group = container;
      if (
        node.type === 'frame' &&
        node.clip &&
        node.clipBox &&
        !isSquare(node.cornerRadius)
      ) {
        const { width, height, cornerRadius } = node;
        holder = new Konva.Group({
          clipFunc: (ctx) => roundedRectPath(ctx, width, height, cornerRadius),
        });
        container.add(holder);
      }
      // A frame's `clipPath`: the children go in one more holder that replays the path (the box clip, on the
      // container or on the rounded holder, still applies: the children see both). Its own shapes stay outside.
      if (node.type === 'frame' && node.clipPath) {
        const pathHolder = new Konva.Group({ clipFunc: pathClipFunc(node.clipPath) });
        holder.add(pathHolder);
        holder = pathHolder;
      }
      for (const child of node.children) {
        holder.add(this.render(child, forward));
        // Only the first child inherits the group's shadows.
        forward = [];
      }
      if (shadows.length > 0 && !shadowOwner && node.children.length === 0) {
        this.warn('empty-group-shadow');
      }
    }
    if (overChildren) {
      for (const shape of innerShadowShapes(node, innerShadows)) {
        shape.setAttr(SCENE_ID_ATTR, node.id);
        container.add(shape);
      }
    }

    const [first] = shadows;
    if (first && shadowOwner && !casters) {
      applyShadow(shadowOwner, first);
      if (shadows.length > 1 || (first.spread ?? 0) !== 0) this.warn('extra-shadows');
    }
    return container;
  }

  /**
   * The blur of what is under the node (`backdropBlur`): one shape below the fills. Without `filter` on the
   * 2D context it draws nothing and warns (the fills still draw).
   */
  private backdropShapes(node: FrameNode | RectNode): Konva.Shape[] {
    const blur = node.backdropBlur ?? 0;
    if (!(blur > 0)) return [];
    if (!this.hasContextFilter()) {
      this.warn('backdrop-blur-unsupported');
      return [];
    }
    const shape = new KonvaShape({
      width: node.width,
      height: node.height,
      listening: false,
      sceneFunc: (ctx) =>
        blurBackdrop(ctx._context, node.width, node.height, node.cornerRadius, blur),
    });
    shape.setAttr(BACKDROP_ATTR, true);
    return [shape];
  }

  private hitOnly(shape: Konva.Shape): Konva.Shape {
    shape.setAttr(HIT_ONLY_ATTR, true);
    return shape;
  }

  /** The outer shadows, in order; the inner ones have their own shapes (`innerShadowShapes`). */
  private outerShadows(shadows: readonly Shadow[]): Shadow[] {
    return shadows.filter((s) => !s.inner);
  }

  /** The node's own shapes (without the children): fills, inner shadows, stroke. */
  private shapesOf(node: SceneNode, innerShadows: readonly Shadow[] = []): Konva.Shape[] {
    const box: Box = { width: node.width, height: node.height };
    const shapes: Konva.Shape[] = [];
    switch (node.type) {
      case 'frame':
      case 'rect': {
        shapes.push(...this.backdropShapes(node));
        for (const paint of node.fills) {
          const config = {
            width: node.width,
            height: node.height,
            cornerRadius: konvaRadius(node.cornerRadius),
            listening: true,
          };
          // Solid color without a rounded corner: borders in whole pixels (no seam line).
          const shape =
            paint.type === 'solid' && isSquare(node.cornerRadius)
              ? new PixelRect(config)
              : new KonvaRect(config);
          shapes.push(...this.fillShape(shape, paint, box));
        }
        shapes.push(...innerShadowShapes(node, innerShadows));
        if (node.stroke) {
          if (node.stroke.sides)
            shapes.push(...this.sideStrokes(node.stroke, box, node.cornerRadius));
          else {
            const gapped = this.gapStrokes(node.stroke, box, node.cornerRadius);
            shapes.push(
              ...(gapped.length > 0
                ? gapped
                : [this.rectStroke(node.stroke, box, node.cornerRadius)]),
            );
          }
        }
        if (node.fills.length === 0 && !node.stroke && node.type === 'frame') {
          // Transparent frame: an invisible clickable area, so hover finds the frame.
          shapes.push(
            this.hitOnly(
              new KonvaRect({
                width: node.width,
                height: node.height,
                fill: 'transparent',
              }),
            ),
          );
        }
        return shapes;
      }
      case 'ellipse': {
        const geometry = {
          x: node.width / 2,
          y: node.height / 2,
          radiusX: node.width / 2,
          radiusY: node.height / 2,
        };
        for (const paint of node.fills) {
          shapes.push(...this.fillShape(new KonvaEllipse(geometry), paint, box));
        }
        shapes.push(...innerShadowShapes(node, innerShadows));
        if (node.stroke) {
          const inset = strokeAlignInset(node.stroke) - (node.stroke.offset ?? 0);
          const shape = new KonvaEllipse({
            ...geometry,
            radiusX: Math.max(0, geometry.radiusX - inset),
            radiusY: Math.max(0, geometry.radiusY - inset),
          });
          this.applyStroke(shape, node.stroke, 'box', false, toShapeLocal(shape, box));
          shapes.push(shape);
        }
        return shapes;
      }
      case 'line': {
        const points = node.points.flatMap((p) => [p.x, p.y]);
        for (const paint of node.fills) {
          const shape = new KonvaLine({ points, closed: node.closed });
          shapes.push(...this.fillShape(shape, paint, box));
        }
        if (node.stroke) {
          const shape = new KonvaLine({ points, closed: node.closed });
          this.applyStroke(shape, node.stroke, 'line');
          shapes.push(shape);
        }
        return shapes;
      }
      case 'path': {
        for (const paint of node.fills) {
          const shape = new KonvaPath({ data: node.d, fillRule: node.fillRule });
          shapes.push(...this.fillShape(shape, paint, box));
        }
        shapes.push(...innerShadowShapes(node, innerShadows));
        if (node.stroke) {
          const shape = new KonvaPath({ data: node.d });
          this.applyStroke(shape, node.stroke, 'path');
          shapes.push(shape);
        }
        return shapes;
      }
      case 'text': {
        if (node.runs && node.runLayout) return this.richTextShapes(node, node.runs);
        const { style } = node;
        const attrs: TextConfig = {
          text: node.text,
          fontFamily: canvasFontFamily(style.fontFamily),
          fontSize: style.fontSize,
          fontStyle: fontStyle(style.fontWeight, style.italic),
          align: style.align,
          // `cap-middle` belongs to `capMiddleY`: Konva draws at `top` and the node moves down by
          // the offset.
          verticalAlign:
            style.verticalAlign === 'cap-middle' ? 'top' : style.verticalAlign,
          lineHeight: style.lineHeight ? style.lineHeight / style.fontSize : 1.2,
          letterSpacing: style.letterSpacing ?? 0,
          textDecoration: style.decoration ?? '',
          wrap: style.wrap === 'none' ? 'none' : 'word',
          ellipsis: style.ellipsis === true,
          ...(style.direction === 'rtl' ? { direction: 'rtl' as const } : {}),
          ...decorationDash(style.decoration, style.decorationStyle, style.fontSize),
        };
        // `wrap: none` without `ellipsis` in a fixed box: the Text gets no `width` (Konva would
        // drop the whole letter) and the group clips by pixel in the box; the `align` belongs to
        // the `x` (decision 19).
        const cut = cutsText(node);
        if (node.width > 0 && !cut) {
          // The wrap slack (0.5 px), the same as the measurer's; the `x` undoes the `align` shift.
          // A word wider than the box stays whole on the line and the others wrap where the
          // model and the measurer wrap.
          const breaks = style.wrap !== 'none' && style.ellipsis !== true;
          const safe = breaks
            ? wordSafeText(node.text, attrs, node.width)
            : { text: node.text, width: node.width };
          attrs.text = safe.text;
          attrs.width = safe.width + WRAP_SLACK;
          attrs.x = slackShift(style.align);
        }
        if (node.height > 0) attrs.height = node.height;
        const clipped = maxLinesBox(attrs, node, style);
        if (clipped) {
          attrs.height = clipped.height;
          attrs.y = clipped.offsetY;
        }
        if (style.verticalAlign === 'cap-middle')
          attrs.y = capMiddleY(attrs, node, style);
        if (style.baselineTop !== undefined)
          attrs.y = baselineY(attrs, style.baselineTop);
        // SVG text without width: the x is the anchor (`text-anchor`), so centered text
        // or right-aligned text grows to the left from it.
        const anchor = (shape: KonvaText): KonvaText => {
          if (cut) {
            // The block (the widest line) aligns in the box; Konva aligns the lines inside it.
            shape.x(cutLineLeft(style.align, node.width, shape.width(), shape.width()));
            return shape;
          }
          if (node.width > 0 || style.align === 'left' || style.align === 'justify')
            return shape;
          shape.offsetX(style.align === 'center' ? shape.width() / 2 : shape.width());
          return shape;
        };
        for (const paint of node.fills) {
          shapes.push(...this.fillShape(anchor(new KonvaText(attrs)), paint, box));
        }
        if (node.stroke) {
          const shape = anchor(new KonvaText(outlineAttrs(attrs, node.fills.length > 0)));
          this.applyStroke(shape, node.stroke, 'path');
          shapes.push(shape);
        }
        return shapes;
      }
      case 'group':
        return shapes;
      case 'unknown': {
        // A `slot` (component lab) is a reserved space, not a failure:
        // discreet outline and no warning.
        const slot = node.sourceType === 'slot';
        if (slot && this.options.showSlots === false) return shapes;
        // The unknown icon already got the engine's warning (`unknown icon: <name>`).
        if (!slot && node.sourceType !== 'icon') {
          this.warn('unknown-node', { type: node.sourceType });
        }
        shapes.push(
          new KonvaRect({
            width: node.width,
            height: node.height,
            stroke: slot ? this.palette.placeholderLine : this.palette.unknownLine,
            strokeWidth: 1,
            dash: slot ? [3, 5] : [4, 4],
            opacity: slot ? this.palette.slotOpacity : 1,
            strokeScaleEnabled: false,
          }),
        );
        return shapes;
      }
    }
  }

  /**
   * Rich text (`runs`): one background (`KonvaRect`) per inline box and one `KonvaText` per piece
   * of text, at the `runLayout` positions of the scene, shifted by the node's `verticalAlign`. The
   * background comes before the chip's text; the node's stroke applies to each piece of text.
   */
  private richTextShapes(node: TextNode, runs: readonly SceneTextRun[]): Konva.Shape[] {
    const shapes: Konva.Shape[] = [];
    const layout = node.runLayout;
    if (!layout) return shapes;
    const shift = richShift(node, layout);
    for (const line of layout.lines) {
      for (const piece of line.pieces) {
        const run = runs[piece.run];
        // An inline icon has no text: `addRunIcons` draws its paths.
        if (!run || piece.inline) continue;
        const top = pieceTop(line, piece, run, shift);
        if (piece.chip) shapes.push(chipShape(piece, run, top));
        if (run.avatar) {
          shapes.push(
            ...avatarShapes(piece, run, top, this.options.personPhoto, this.peopleCited),
          );
        }
        shapes.push(runTextShape(node, run, piece, top));
        if (node.stroke) {
          // As in plain text: the fill and the outline are separate shapes.
          const outline = runTextShape(node, run, piece, top);
          // The fill copy draws a dotted or dashed decoration; the outline copy keeps neither the dash nor the line.
          if (outline.attrs.sceneFunc !== undefined) {
            outline.setAttrs({ sceneFunc: undefined, textDecoration: '' });
          }
          this.applyStroke(outline, node.stroke, 'path');
          shapes.push(outline);
        }
      }
    }
    return shapes;
  }

  /**
   * The inline icons of a rich text (`runs[i].icon`): the icon group of the scene, drawn with the same
   * code as any group and moved to its piece's box, with the node's `verticalAlign` shift and the
   * run's `baselineShift`. Every shape answers for the text node (hit test and selection).
   */
  private addRunIcons(node: SceneNode, container: Konva.Group): void {
    if (node.type !== 'text' || !node.runs || !node.runLayout) return;
    const { runs } = node;
    const shift = richShift(node, node.runLayout);
    for (const line of node.runLayout.lines) {
      for (const piece of line.pieces) {
        const run = runs[piece.run];
        if (!piece.inline || !run?.icon) continue;
        const holder = new Konva.Group({
          x: piece.x,
          y: pieceTop(line, piece, run, shift),
        });
        holder.add(this.render(run.icon));
        holder.find(() => true).forEach((n) => n.setAttr(SCENE_ID_ATTR, node.id));
        container.add(holder);
      }
    }
  }

  /** Applies a fill to a shape; an image becomes the shape itself (`KonvaImage`). */
  private fillShape(shape: ShapeWithFill, paint: Paint, box: Box): Konva.Shape[] {
    shape.opacity(paint.opacity ?? 1);
    // The gradient points are in the node's box (top-left origin); an ellipse's Konva origin is its center.
    const local = toShapeLocal(shape, box);
    switch (paint.type) {
      case 'solid':
        shape.fill(paint.color);
        return [shape];
      case 'linear':
        shape.fillPriority('linear-gradient');
        shape.fillLinearGradientStartPoint(local(paint.start));
        shape.fillLinearGradientEndPoint(local(paint.end));
        shape.fillLinearGradientColorStops(flattenStops(paint.stops));
        return [shape];
      case 'radial':
        shape.fillPriority('radial-gradient');
        shape.fillRadialGradientStartPoint(local(paint.center));
        shape.fillRadialGradientEndPoint(local(paint.center));
        shape.fillRadialGradientStartRadius(0);
        shape.fillRadialGradientEndRadius(paint.radius);
        shape.fillRadialGradientColorStops(flattenStops(paint.stops));
        return [shape];
      case 'angular':
        return this.angularFill(shape, paint, local(paint.center));
      case 'image':
        return this.imageFill(shape, paint, box);
    }
  }

  /**
   * The angular gradient has no Konva fill: it is a `createConicGradient` of the 2D context set as
   * the shape's `fill` (its coordinates are the node's local ones, like the other gradients').
   * Without that method it takes the first stop's color and warns.
   */
  private angularFill(
    shape: ShapeWithFill,
    paint: Paint & { type: 'angular' },
    center: Point,
  ): Konva.Shape[] {
    const gradient = conicGradient(paint, center);
    if (gradient) shape.fill(gradient);
    else {
      this.warn('angular-gradient-unsupported');
      shape.fill(paint.stops[0]?.color ?? this.palette.placeholderLine);
    }
    return [shape];
  }

  /**
   * A package image (`asset`): the placeholder while the host decodes it (a known state, no warning)
   * and when it cannot be drawn (`image-decode-failed`, or `package-image-refused` for an image over
   * the limits, none for a missing file); the bitmap on a rect once it is ready.
   * `undefined` for any other paint.
   */
  private packageImageFill(
    shape: ShapeWithFill,
    paint: Paint & { type: 'image' },
    box: Box,
  ): Konva.Shape[] | undefined {
    const { asset } = paint;
    if (paint.src || asset === undefined) return undefined;
    const specId = this.options.specId;
    if (specId === undefined) return placeholder(shape, box, this.palette);
    this.packageKeys.add(packageImageKey(specId, asset));
    return this.packageViewFill(
      shape,
      paint,
      box,
      this.resolvePackageImage(specId, asset),
    );
  }

  /** The drawing of one package image for the state the host reported. */
  private packageViewFill(
    shape: ShapeWithFill,
    paint: Paint & { type: 'image' },
    box: Box,
    view: PackageImageResult,
  ): Konva.Shape[] {
    if (
      view.state === 'ready' &&
      view.width > 0 &&
      view.height > 0 &&
      shape instanceof KonvaRect
    ) {
      const image = new KonvaImage({
        image: view.image,
        ...imageFit(paint.fit ?? 'cover', box, {
          width: view.width,
          height: view.height,
        }),
        cornerRadius: shape.cornerRadius(),
        opacity: paint.opacity ?? 1,
        listening: true,
      });
      grayscaleImage(image, paint.grayscale, 'loaded');
      return [image];
    }
    if (view.state === 'failed') {
      const code = packageFailureWarning(view.reason);
      if (code) this.warn(code);
    }
    return placeholder(shape, box, this.palette);
  }

  /** The resolver may be absent or throw: neither breaks the drawing. */
  private resolvePackageImage(specId: string, asset: string): PackageImageResult {
    const resolve = this.options.packageImage;
    if (!resolve) return { state: 'loading' };
    try {
      return resolve(specId, asset);
    } catch {
      return { state: 'loading' };
    }
  }

  private imageFill(shape: ShapeWithFill, paint: Paint & { type: 'image' }, box: Box) {
    // `paint.url` is the remote image of the component's `image` node: the renderer does not
    // download it; the options function returns the state (and the ready image, already passed
    // through the policy and consent). Everything but `loaded`/`opaque` is the placeholder, with no
    // warning (normal state).
    if (!paint.src && paint.url !== undefined) {
      this.imageUrls.add(paint.url);
      return this.remoteImageFill(shape, paint, paint.url, box);
    }
    const packaged = this.packageImageFill(shape, paint, box);
    if (packaged) return packaged;
    // Only the embedded image (`data:`) is loaded here; any other scheme becomes a placeholder.
    if (!paint.src || !DATA_URL.test(paint.src)) {
      this.warn('image-without-pixels');
      return placeholder(shape, box, this.palette);
    }
    if (shape instanceof KonvaRect) {
      const fit = paint.fit ?? 'cover';
      const image = new KonvaImage({
        image: undefined,
        width: box.width,
        height: box.height,
        cornerRadius: shape.cornerRadius(),
        opacity: paint.opacity ?? 1,
      });
      const apply = (element: HTMLImageElement): void => {
        const size = { width: element.naturalWidth, height: element.naturalHeight };
        image.setAttrs({
          image: element,
          ...(size.width > 0 && size.height > 0 ? imageFit(fit, box, size) : {}),
        });
        grayscaleImage(image, paint.grayscale, 'loaded');
      };
      const ready = cachedEmbeddedImage(paint.src);
      if (ready) {
        // Already decoded: use it at once (without requesting a frame, or the drawing would
        // repeat).
        apply(ready);
        return [image];
      }
      this.loadEmbedded(paint.src, (element) => apply(element));
      return [image];
    }
    // Image as a fill of an ellipse/path: Konva uses `fillPatternImage`.
    this.loadEmbedded(paint.src, (element) => {
      shape.fillPriority('pattern');
      shape.fillPatternImage(grayscaleSource(element, paint.grayscale));
      shape.fillPatternScale({
        x: box.width / Math.max(1, element.naturalWidth),
        y: box.height / Math.max(1, element.naturalHeight),
      });
    });
    shape.fill(this.palette.placeholderFill);
    return [shape];
  }

  /**
   * Loads an embedded image and tells `embeddedLoad` (when given) that one more is in flight until it settles, loaded
   * or failed, so the export can wait for it; `onImageLoaded` follows a successful load.
   */
  private loadEmbedded(src: string, onLoad: (element: HTMLImageElement) => void): void {
    const track = this.options.embeddedLoad;
    track?.begin();
    loadEmbeddedImage(src, {
      onLoad: (element) => {
        onLoad(element);
        this.options.onImageLoaded?.();
        track?.end();
      },
      onError: () => {
        this.warn('image-decode-failed');
        track?.end();
      },
    });
  }

  private remoteImageFill(
    shape: ShapeWithFill,
    paint: Paint & { type: 'image' },
    url: string,
    box: Box,
  ): Konva.Shape[] {
    const view = this.resolveRemote(url);
    const failed = this.failureLook(view.state, url, shape, box);
    if (failed) return failed;
    if (
      !this.isDrawable(view) ||
      view.image === undefined ||
      !(shape instanceof KonvaRect)
    ) {
      return placeholder(shape, box, this.palette);
    }
    const size = sourceSize(view);
    if (size === null) return placeholder(shape, box, this.palette);
    const image = new KonvaImage({
      image: view.image,
      ...imageFit(paint.fit ?? 'cover', box, size),
      cornerRadius: shape.cornerRadius(),
      opacity: paint.opacity ?? 1,
      listening: true,
    });
    // An `opaque` image (loaded without CORS) cannot be read back: it stays in color, uncached.
    grayscaleImage(image, paint.grayscale, view.state);
    return [image];
  }

  /** A loaded image, or an opaque one on the main canvas (not pixel-safe), is drawn as an image. */
  private isDrawable(view: RemoteImageView): boolean {
    return (
      view.image !== undefined &&
      (view.state === 'loaded' || (view.state === 'opaque' && !this.options.pixelSafe))
    );
  }

  /** The failure look (and its warning) for the states that draw it, or `undefined`. */
  private failureLook(
    state: RemoteImageViewState,
    url: string,
    shape: ShapeWithFill,
    box: Box,
  ): Konva.Shape[] | undefined {
    if (!isFailureLook(state, this.options.pixelSafe === true)) return undefined;
    this.warn(state === 'opaque' ? 'remote-image-opaque' : 'remote-image-failed', {
      origin: urlOrigin(url),
    });
    return failurePlaceholder(shape, box, this.palette);
  }

  /**
   * The options function may throw or return only the state: neither of the two breaks the drawing.
   */
  private resolveRemote(url: string): RemoteImageView {
    const resolve = this.options.remoteImage;
    if (!resolve) return { state: 'invalid' };
    try {
      const result = resolve(url);
      return typeof result === 'string' ? { state: result } : result;
    } catch {
      return { state: 'failed' };
    }
  }

  /**
   * `stroke.sides`: a straight line per requested side where no rounded corner is involved (and
   * with `dash`); otherwise the model's band polygons, filled, which follow the corner arcs and
   * taper next to a side that is not requested.
   */
  private sideStrokes(stroke: Stroke, box: Box, radius: CornerRadius): Konva.Shape[] {
    const { lines, bands } = sideStrokes(stroke, box.width, box.height, radius);
    const shapes: Konva.Shape[] = lines.map((seg) => {
      const line = new KonvaLine({ points: [seg.x1, seg.y1, seg.x2, seg.y2] });
      this.applyStroke(line, stroke, 'line', true);
      return line;
    });
    const [paint, ...rest] = stroke.paints;
    if (bands.length > 0 && rest.length > 0) this.warn('stroke-extra-paints');
    if (paint)
      for (const band of bands) {
        const shape = new KonvaLine({
          points: band.flatMap((p) => [p.x, p.y]),
          closed: true,
          strokeEnabled: false,
        });
        shapes.push(...this.fillShape(shape, paint, box));
      }
    return shapes;
  }

  /** `stroke.gap`: the outline with each corner's radius, in open lines that skip the gaps. */
  private gapStrokes(stroke: Stroke, box: Box, radius: CornerRadius): Konva.Shape[] {
    return gapOutlines(stroke, box.width, box.height, radius).map((points) => {
      const line = new KonvaLine({ points: points.flatMap((p) => [p.x, p.y]) });
      this.applyStroke(line, stroke, 'line', true);
      return line;
    });
  }

  private rectStroke(stroke: Stroke, box: Box, radius: CornerRadius): Konva.Shape {
    // `offset`: the outline moved away from the shape (the ring grows on each side, by the radius +
    // offset).
    const offset = stroke.offset ?? 0;
    const align = strokeAlignInset(stroke);
    const inset = align - offset;
    const shape = new KonvaRect({
      x: inset,
      y: inset,
      width: Math.max(0, box.width - inset * 2),
      height: Math.max(0, box.height - inset * 2),
      cornerRadius: konvaRadius(shrinkRadius(strokeRadius(stroke, radius), align)),
    });
    // Konva reads gradient points from the shape origin (x = y = inset): move them back by the inset.
    this.applyStroke(shape, stroke, 'box', false, (p) => ({
      x: p.x - inset,
      y: p.y - inset,
    }));
    return shape;
  }

  private applyStroke(
    shape: Konva.Shape,
    stroke: Stroke,
    kind: 'box' | 'line' | 'path' = 'box',
    sideLine = false,
    local: (p: Point) => Point = (p) => p,
  ): void {
    const [paint, ...rest] = stroke.paints;
    if (rest.length > 0) this.warn('stroke-extra-paints');
    if (kind !== 'box' && !sideLine && stroke.align !== 'center') {
      this.warn('stroke-align-centered');
    }
    shape.strokeWidth(stroke.width);
    // `scale: false`: the width is in screen pixels, at any zoom.
    if (stroke.scale === false) shape.strokeScaleEnabled(false);
    shape.lineCap(stroke.cap ?? 'butt');
    shape.lineJoin(stroke.join ?? 'miter');
    if (stroke.dash && stroke.dash.length > 0) shape.dash([...stroke.dash]);
    shape.fillEnabled(false);
    if (!paint) return;
    shape.opacity(paint.opacity ?? 1);
    switch (paint.type) {
      case 'solid':
        shape.stroke(paint.color);
        return;
      case 'linear':
        shape.strokeLinearGradientStartPoint(local(paint.start));
        shape.strokeLinearGradientEndPoint(local(paint.end));
        shape.strokeLinearGradientColorStops(flattenStops(paint.stops));
        return;
      case 'radial':
      case 'angular': {
        this.warn('stroke-radial-first-color');
        shape.stroke(paint.stops[0]?.color ?? this.palette.placeholderLine);
        return;
      }
      case 'image':
        this.warn('stroke-image-gray');
        shape.stroke(this.palette.placeholderLine);
        return;
    }
  }
}

/** Gradient points are in the node's box (top-left origin); an ellipse's Konva origin is its center. */
function toShapeLocal(shape: Konva.Shape, box: Box): (p: Point) => Point {
  return (p) =>
    shape instanceof KonvaEllipse
      ? { x: p.x - box.width / 2, y: p.y - box.height / 2 }
      : p;
}

/** The drawing warning of a package image failure: a missing file has none (the validator reports it). */
function packageFailureWarning(
  reason: PackageImageFailure,
): RenderWarningCode | undefined {
  switch (reason) {
    case 'decode':
      return 'image-decode-failed';
    case 'refused':
      return 'package-image-refused';
    case 'missing':
      return undefined;
  }
}

/** Vertical shift of rich text in the node's box: slack × 0, ½ or 1 (`verticalAlign`). */
function verticalShift(node: TextNode, contentHeight: number): number {
  if (node.height <= 0) return 0;
  const free = node.height - contentHeight;
  switch (node.style.verticalAlign) {
    case 'middle':
      return free / 2;
    case 'bottom':
      return free;
    default:
      return 0;
  }
}

/**
 * `cap-middle` in plain text: the node's `y` so the block (top of the first line's capital to the
 * base of the last) sits at the center of the box. `attrs` already carries the width, the height
 * (the `maxLines` one, if it cut) and `verticalAlign: top`; the lines are the ones Konva draws with
 * them.
 */
function capMiddleY(attrs: TextConfig, node: TextNode, style: TextStyle): number {
  if (node.height <= 0) return 0;
  const probe = new KonvaText(attrs);
  const metrics = capMetricsOf(probe, style.fontSize);
  const lines = Math.max(1, probe.textArr.length);
  probe.destroy();
  const lineHeight = (attrs.lineHeight ?? 1.2) * style.fontSize;
  const first = lineBaseline(0, lineHeight, metrics);
  return capMiddleShift({
    boxHeight: node.height,
    capHeight: metrics.capHeight,
    firstBaseline: first,
    lastBaseline: first + (lines - 1) * lineHeight,
  });
}

/**
 * `baselinePadding.top`: the node's `y` so the first baseline sits `top` below its top. The
 * baseline is the node's font one, by the same measures as `cap-middle` and `konvaMeasurer`.
 */
function baselineY(attrs: TextConfig, top: number): number {
  const probe = new KonvaText(attrs);
  const fontSize = attrs.fontSize ?? 12;
  const metrics = capMetricsOf(probe, fontSize);
  probe.destroy();
  const lineHeight = (attrs.lineHeight ?? 1.2) * fontSize;
  return top - lineBaseline(0, lineHeight, metrics);
}

/** Vertical shift of rich text: `baselinePadding.top`, `cap-middle` or the `verticalAlign`. */
function richShift(node: TextNode, layout: RunLayout): number {
  const top = node.style.baselineTop;
  if (top !== undefined) {
    const first = layout.lines[0];
    return first ? top - baseOfLine(node, first) : 0;
  }
  return node.style.verticalAlign === 'cap-middle'
    ? capMiddleRunsShift(node, layout)
    : verticalShift(node, layout.height);
}

/** The baseline of a `runLayout` line, with the node's base font. */
function baseOfLine(node: TextNode, line: { y: number; height: number }): number {
  const { style } = node;
  const sample = new KonvaText({
    text: 'M',
    fontFamily: canvasFontFamily(style.fontFamily),
    fontSize: style.fontSize,
    fontStyle: fontStyle(style.fontWeight, style.italic),
  });
  const metrics = capMetricsOf(sample, style.fontSize);
  sample.destroy();
  return lineBaseline(line.y, line.height, metrics);
}

/**
 * `cap-middle` in the runs: the same rule with the node's base font `capHeight` and the baselines
 * of the first and last `runLayout` line (the piece is centered on the line height,
 * so the baseline is the piece's one with the base font).
 */
function capMiddleRunsShift(node: TextNode, layout: RunLayout): number {
  const first = layout.lines[0];
  const last = layout.lines[layout.lines.length - 1];
  if (node.height <= 0 || !first || !last) return 0;
  const { style } = node;
  const sample = new KonvaText({
    text: 'M',
    fontFamily: canvasFontFamily(style.fontFamily),
    fontSize: style.fontSize,
    fontStyle: fontStyle(style.fontWeight, style.italic),
  });
  const metrics = capMetricsOf(sample, style.fontSize);
  sample.destroy();
  const baseline = (line: { y: number; height: number }): number =>
    lineBaseline(line.y, line.height, metrics);
  return capMiddleShift({
    boxHeight: node.height,
    capHeight: metrics.capHeight,
    firstBaseline: baseline(first),
    lastBaseline: baseline(last),
  });
}

/** The run's color as a Konva fill (`none` = no fill). */
function runFill(color: string): string | undefined {
  return /^(none|transparent)$/i.test(color.trim()) ? undefined : color;
}

/** The top of a piece: centered on its line, with the node's shift and the run's `baselineShift`. */
function pieceTop(
  line: { readonly y: number; readonly height: number },
  piece: RunPiece,
  run: SceneTextRun,
  shift: number,
): number {
  return line.y + (line.height - piece.height) / 2 + shift - (run.baselineShift ?? 0);
}

/** The background of an inline box: the whole box of the piece, with the run's radius. */
function chipShape(piece: RunPiece, run: SceneTextRun, top: number): KonvaRect {
  return new KonvaRect({
    x: piece.x,
    y: top,
    width: piece.width,
    height: piece.height,
    cornerRadius: run.radius ?? 0,
    fill: run.background,
  });
}

/**
 * The text of a piece: a single line, without width (the chip's leading space stays) and in the
 * run's font. In the chip the text sits `padding` inside the box; the line height comes from the
 * piece's height (the run's, without the chip's vertical breathing room).
 */
function runTextShape(
  node: TextNode,
  run: SceneTextRun,
  piece: RunPiece,
  top: number,
): KonvaText {
  const [padV, padH] = piece.chip ? (run.padding ?? [0, 0]) : [0, 0];
  const lineHeight = piece.height - 2 * (padV ?? 0);
  return new KonvaText({
    x: piece.x + (padH ?? 0),
    y: top + (padV ?? 0),
    text: piece.text,
    fontFamily: canvasFontFamily(run.fontFamily),
    fontSize: run.fontSize,
    fontStyle: fontStyle(run.fontWeight, run.italic),
    lineHeight: run.fontSize > 0 ? lineHeight / run.fontSize : 1.2,
    letterSpacing: node.style.letterSpacing ?? 0,
    textDecoration: run.decoration ?? '',
    wrap: 'none',
    fill: runFill(run.color),
    ...(node.style.direction === 'rtl' ? { direction: 'rtl' as const } : {}),
    ...decorationDash(run.decoration, run.decorationStyle, run.fontSize),
  });
}

/**
 * The scene function of a dotted or dashed decoration (stage #3287): Konva strokes the line itself, inside
 * its own `save()`/`restore()`, so a dash set on the context before Konva's drawing is inherited by that stroke (and
 * the glyphs, a fill, take none). Konva's `textDecoration` stays: it still decides where the line goes.
 */
function decorationSceneFunc(
  style: DecorationStyle,
  fontSize: number,
): (this: KonvaText, context: Context) => void {
  const { dash, offset, cap } = konvaDash(style, fontSize);
  return function (this: KonvaText, context: Context): void {
    context.save();
    context.setLineDash([...dash]);
    context.lineDashOffset = offset;
    context.lineCap = cap;
    // A scene function always receives the scene context (the hit one has its own function).
    KonvaText.prototype._sceneFunc.call(this, context as SceneContext);
    context.restore();
  };
}

/**
 * The attributes of the outline copy of a text with a stroke. Its glyphs are stroked, so a dotted or dashed decoration's
 * dash would break the outline: it gets no scene function. When the fills already draw the decoration, the outline
 * copy leaves it out, so a solid line does not cover the pattern.
 */
function outlineAttrs(attrs: TextConfig, filled: boolean): TextConfig {
  if (attrs.sceneFunc === undefined) return attrs;
  return { ...attrs, sceneFunc: undefined, ...(filled ? { textDecoration: '' } : {}) };
}

/**
 * The `Text` attributes of a dotted or dashed decoration: the custom scene function, or nothing for a solid line
 * (no style, no decoration), which Konva draws as always.
 */
function decorationDash(
  decoration: 'underline' | 'line-through' | undefined,
  style: DecorationStyle | undefined,
  fontSize: number,
): Pick<TextConfig, 'sceneFunc'> {
  if (decoration === undefined || style === undefined) return {};
  return { sceneFunc: decorationSceneFunc(style, fontSize) };
}

/**
 * The `filter.grayscale` that reached an image: the CSS matrix as a Konva filter on that image only,
 * cached at its size. Without an amount, nothing is added (no filter, no cache). An image that
 * cannot be read back stays in color: the `opaque` one (loaded without CORS, a filter would throw
 * a `SecurityError`) is never filtered nor cached.
 */
function grayscaleImage(
  image: KonvaImage,
  amount: number | undefined,
  state: RemoteImageViewState,
): void {
  if (amount === undefined || amount <= 0 || state !== 'loaded') return;
  try {
    image.filters([(data: ImageData) => grayscalePixels(data.data, amount)]);
    image.cache();
  } catch {
    image.clearCache();
    image.filters([]);
  }
}

/**
 * The source of an embedded image used as a pattern fill (ellipse, path) with `filter.grayscale`: the
 * pixels drawn into a canvas of the same size and turned gray there, since a pattern has no Konva
 * filter. Without an amount, or when the pixels cannot be read, the source itself (in color).
 */
function grayscaleSource(
  element: HTMLImageElement,
  amount: number | undefined,
): HTMLImageElement | HTMLCanvasElement {
  if (amount === undefined || amount <= 0) return element;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = element.naturalWidth;
    canvas.height = element.naturalHeight;
    const context = canvas.getContext('2d');
    if (context === null || canvas.width <= 0 || canvas.height <= 0) return element;
    context.drawImage(element, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    grayscalePixels(pixels.data, amount);
    context.putImageData(pixels, 0, 0);
    return canvas;
  } catch {
    return element;
  }
}

/** Width and height of the source of a ready image; `null` if there is no way to know. */
function sourceSize(view: RemoteImageView): { width: number; height: number } | null {
  let width = view.width;
  let height = view.height;
  const image = view.image;
  if ((width === undefined || height === undefined) && image) {
    if ('naturalWidth' in image) {
      width = image.naturalWidth;
      height = image.naturalHeight;
    } else if ('width' in image && typeof image.width === 'number') {
      width = image.width;
      height = (image as { height: number }).height;
    }
  }
  if (!width || !height || width <= 0 || height <= 0) return null;
  return { width, height };
}

/** Image placeholder: the shape in gray, with an X. */
function placeholder(
  shape: Konva.Shape,
  box: Box,
  palette: RenderPalette,
): Konva.Shape[] {
  shape.fill(palette.placeholderFill);
  const cross = new KonvaLine({
    points: [0, 0, box.width, box.height, box.width, 0, 0, box.height],
    stroke: palette.placeholderLine,
    strokeWidth: 1,
    strokeScaleEnabled: false,
    listening: false,
  });
  // A polygon with two crossed segments: draws 0→end, end→(w,0), (w,0)→(0,h).
  return [shape, cross];
}

/** `failed`, `too-large` and, in a pixel-safe drawing, `opaque` draw the failure look. */
function isFailureLook(state: RemoteImageViewState, pixelSafe: boolean): boolean {
  return state === 'failed' || state === 'too-large' || (state === 'opaque' && pixelSafe);
}

/** The origin of a URL for a warning (never the whole URL); `''` when it does not parse. */
function urlOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/**
 * The failure look of a remote image: the placeholder's gray fill, and the X and a dashed outline
 * of the box in `failedLine` (screen pixels, at any zoom).
 */
function failurePlaceholder(
  shape: Konva.Shape,
  box: Box,
  palette: RenderPalette,
): Konva.Shape[] {
  const [fill, cross] = placeholder(shape, box, palette) as [Konva.Shape, KonvaLine];
  cross.stroke(palette.failedLine);
  const radius = shape instanceof KonvaRect ? shape.cornerRadius() : 0;
  const outline = new KonvaRect({
    width: box.width,
    height: box.height,
    cornerRadius: radius,
    stroke: palette.failedLine,
    strokeWidth: 1,
    dash: [4, 3],
    strokeScaleEnabled: false,
    listening: false,
  });
  return [fill, cross, outline];
}

/**
 * A fully transparent shadow, or one without blur, offset or `spread` that grows the shape:
 * costs nothing to draw.
 */
export function isInvisibleShadow(shadow: Shadow): boolean {
  if (
    shadow.blur <= 0 &&
    shadow.offset.x === 0 &&
    shadow.offset.y === 0 &&
    (shadow.spread ?? 0) <= 0
  )
    return true;
  const color = shadow.color.trim().toLowerCase();
  if (color === 'transparent' || color === 'none') return true;
  // The model's reader: hex, `rgb()`/`rgba()` and `hsl()`/`hsla()`, comma or space/slash syntax.
  const rgba = parseFormatColor(color);
  return rgba !== undefined && rgba.a <= 0;
}

/**
 * `maxLines`: if the text has more lines than the limit, the Konva box shrinks to `maxLines`
 * lines (it cuts, and puts the … with `ellipsis`) and moves down `offsetY` to keep the vertical
 * alignment of the node's box. `null` = the node's box will do.
 */
function maxLinesBox(
  attrs: TextConfig,
  node: TextNode,
  style: TextStyle,
): { height: number; offsetY: number } | null {
  if (style.maxLines === undefined || node.height <= 0) return null;
  const lineHeight = (attrs.lineHeight ?? 1.2) * style.fontSize;
  const probe = new KonvaText({ ...attrs, height: undefined });
  const natural = probe.height();
  probe.destroy();
  const { height, cut } = textBoxLimits(natural, style.maxLines, lineHeight);
  if (!cut || height >= node.height) return null;
  const free = node.height - height;
  const offsetY =
    style.verticalAlign === 'middle'
      ? free / 2
      : style.verticalAlign === 'bottom'
        ? free
        : 0;
  return { height, offsetY };
}

/**
 * Does this list's shadow call for separate shapes (several shadows or `spread`) and does the node
 * accept them?
 */
function castsShadows(node: SceneNode, shadows: readonly Shadow[]): boolean {
  const boxed = node.type === 'frame' || node.type === 'rect' || node.type === 'ellipse';
  return boxed && (shadows.length > 1 || shadows.some((s) => (s.spread ?? 0) !== 0));
}

/**
 * The shape that carries only one shadow: draws the node's silhouette (grown by `spread`) far away
 * from the screen and brings the shadow back through the shadow offset, which canvas 2D applies in
 * screen pixels (it neither rotates nor scales with the matrix). So the shape never shows and the
 * node's color does not change, with a translucent fill or not.
 */
function shadowCaster(node: SceneNode, shadow: Shadow): Konva.Shape {
  return new KonvaShape({
    width: node.width,
    height: node.height,
    listening: false,
    sceneFunc: (ctx) => castShadow(ctx._context, node, shadow),
  });
}

function castShadow(
  native: CanvasRenderingContext2D,
  node: SceneNode,
  shadow: Shadow,
): void {
  if (isInvisibleShadow(shadow)) return;
  const spread = shadow.spread ?? 0;
  const width = node.width + 2 * spread;
  const height = node.height + 2 * spread;
  if (width <= 0 || height <= 0) return;
  const m = native.getTransform();
  const sx = Math.hypot(m.a, m.b) || 1;
  const sy = Math.hypot(m.c, m.d) || 1;
  // How far the shape goes sideways: more than the screen, the shape and the blur together.
  const reach =
    native.canvas.width +
    native.canvas.height +
    Math.hypot(width * sx, height * sy) +
    2 * shadow.blur * Math.max(sx, sy) +
    1000;
  const away = reach / sx;
  native.save();
  native.shadowColor = shadow.color;
  native.shadowBlur = shadow.blur * Math.min(sx, sy);
  native.shadowOffsetX = shadow.offset.x * sx + away * m.a;
  native.shadowOffsetY = shadow.offset.y * sy + away * m.b;
  native.translate(-away - spread, -spread);
  if (node.type === 'ellipse') {
    native.beginPath();
    native.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else if (node.type === 'frame' || node.type === 'rect')
    roundedRectPath(native, width, height, spreadRadius(node.cornerRadius, spread));
  native.fillStyle = '#000000';
  native.fill();
  native.restore();
}

/** Does this browser's 2D context have `filter` (blur on a drawing)? */
function probeContextFilter(): boolean {
  const context = document.createElement('canvas').getContext('2d');
  return context !== null && 'filter' in context;
}

/** The device-space box of the node's rect, grown by `margin` and clamped to the canvas; null when empty. */
function backdropBox(
  m: DOMMatrix,
  width: number,
  height: number,
  margin: number,
  canvas: { readonly width: number; readonly height: number },
): { x: number; y: number; w: number; h: number } | null {
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ] as const;
  const xs = corners.map(([x, y]) => m.a * x + m.c * y + m.e);
  const ys = corners.map(([x, y]) => m.b * x + m.d * y + m.f);
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - margin));
  const y0 = Math.max(0, Math.floor(Math.min(...ys) - margin));
  const x1 = Math.min(canvas.width, Math.ceil(Math.max(...xs) + margin));
  const y1 = Math.min(canvas.height, Math.ceil(Math.max(...ys) + margin));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/**
 * CSS `backdrop-filter: blur(<blur>px)`: clips to the node's outline and redraws what the layer's canvas
 * already holds, blurred, over itself. The blur is in the node's space; the current matrix (node scale,
 * zoom and device pixel ratio) turns it into device pixels, as for the shadow's. The copy is drawn with
 * the identity matrix because the canvas is in device pixels, only over the node's box grown by 3 sigma.
 * At full alpha the copy replaces the backdrop (`copy`, so sharp content under a translucent area does not
 * show through); below 1 it mixes in at that alpha, like CSS element opacity.
 */
function blurBackdrop(
  native: CanvasRenderingContext2D,
  width: number,
  height: number,
  radius: CornerRadius,
  blur: number,
): void {
  if (width <= 0 || height <= 0) return;
  const m = native.getTransform();
  const sx = Math.hypot(m.a, m.b) || 1;
  const sy = Math.hypot(m.c, m.d) || 1;
  const sigma = blur * Math.min(sx, sy);
  const box = backdropBox(m, width, height, Math.ceil(3 * sigma), native.canvas);
  if (box === null) return;
  native.save();
  roundedRectPath(native, width, height, radius);
  native.clip();
  native.setTransform(1, 0, 0, 1, 0, 0);
  native.filter = `blur(${sigma}px)`;
  // The copy is drawn normally even under a `blendMode` group: the node's fills blend over it afterwards.
  native.globalCompositeOperation = native.globalAlpha >= 1 ? 'copy' : 'source-over';
  native.drawImage(native.canvas, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
  native.restore();
}

/**
 * One shadow-only shape per inner shadow (CSS `inset`), the last of the list first so the first one
 * stays on top; they go above the fills and below the stroke and the children.
 */
function innerShadowShapes(node: SceneNode, shadows: readonly Shadow[]): Konva.Shape[] {
  const visible = shadows.filter((shadow) => !isInvisibleShadow(shadow));
  if (visible.length === 0) return [];
  // The glyphs of a `path` or an icon are read once; each draw only replays them.
  const glyphs = glyphOutline(node);
  return [...visible].reverse().map((shadow) => {
    const shape = new KonvaShape({
      width: node.width,
      height: node.height,
      listening: false,
      sceneFunc: (ctx) =>
        glyphs
          ? castGlyphInnerShadow(ctx._context, node, shadow, glyphs)
          : castInnerShadow(ctx._context, node, shadow),
    });
    shape.setAttr(INNER_SHADOW_ATTR, true);
    return shape;
  });
}

/** Does this node draw an inner shadow: frame, rect, ellipse, path, or an icon (a group of paths)? */
function drawsInnerShadow(node: SceneNode): boolean {
  switch (node.type) {
    case 'frame':
    case 'rect':
    case 'ellipse':
    case 'path':
      return true;
    case 'group':
      return node.children.some((c) => c.type === 'path');
    default:
      return false;
  }
}

/** One glyph of a `path` or an icon: its segments, the matrix to the node's space and its fill rule. */
interface Glyph {
  readonly segments: ReturnType<typeof KonvaPath.parsePathData>;
  readonly transform: Matrix;
  readonly fillRule: 'nonzero' | 'evenodd';
}

/** The glyphs a `path` (itself) or an icon group (its path children) draws; none for other nodes. */
function glyphOutline(node: SceneNode): Glyph[] | undefined {
  const glyph = (p: SceneNode & { type: 'path' }, transform: Matrix): Glyph => ({
    segments: KonvaPath.parsePathData(p.d),
    transform,
    fillRule: p.fillRule,
  });
  if (node.type === 'path') return [glyph(node, [1, 0, 0, 1, 0, 0])];
  if (node.type !== 'group') return undefined;
  const glyphs: Glyph[] = [];
  for (const child of node.children)
    if (child.type === 'path') glyphs.push(glyph(child, nodeMatrix(child)));
  return glyphs;
}

function traceGlyph(native: CanvasRenderingContext2D, glyph: Glyph): void {
  iconClipPath(native, glyph.segments, glyph.transform);
}

/**
 * The inner shadow of a `path` or an icon: for each glyph, clips to it (with its own fill rule) and
 * draws, far from the screen, a ring (a big rectangle with every glyph as the hole) whose blurred
 * shadow comes back by the offset. The union of the glyphs is the hole; `spread` does not apply.
 */
function castGlyphInnerShadow(
  native: CanvasRenderingContext2D,
  node: SceneNode,
  shadow: Shadow,
  glyphs: readonly Glyph[],
): void {
  const reachBox = Math.max(node.width, node.height);
  for (const glyph of glyphs) {
    native.save();
    native.beginPath();
    traceGlyph(native, glyph);
    native.clip(glyph.fillRule);
    const margin = aimRing(native, node, shadow);
    native.beginPath();
    for (const hole of glyphs) traceGlyph(native, hole);
    const grow = margin + reachBox;
    native.rect(-grow, -grow, node.width + 2 * grow, node.height + 2 * grow);
    native.fillStyle = '#000000';
    native.fill('evenodd');
    native.restore();
  }
}

/**
 * Points the context's shadow at the ring: the shadow's own settings, and the ring moved far to the
 * left so only its shadow (brought back by the offset) shows. Returns the margin the ring needs.
 */
function aimRing(
  native: CanvasRenderingContext2D,
  node: SceneNode,
  shadow: Shadow,
): number {
  const m = native.getTransform();
  const sx = Math.hypot(m.a, m.b) || 1;
  const sy = Math.hypot(m.c, m.d) || 1;
  const margin =
    2 * shadow.blur + Math.abs(shadow.offset.x) + Math.abs(shadow.offset.y) + 4;
  const reach =
    native.canvas.width +
    native.canvas.height +
    Math.hypot(node.width * sx, node.height * sy) +
    2 * shadow.blur * Math.max(sx, sy) +
    1000;
  const away = reach / sx;
  native.shadowColor = shadow.color;
  native.shadowBlur = shadow.blur * Math.min(sx, sy);
  native.shadowOffsetX = shadow.offset.x * sx + away * m.a;
  native.shadowOffsetY = shadow.offset.y * sy + away * m.b;
  native.translate(-away, 0);
  return margin;
}

/** The outline of a frame, rect or ellipse (`grow` > 0 enlarges it on every side), at the origin. */
function outlinePath(
  native: CanvasRenderingContext2D,
  node: SceneNode,
  grow: number,
): void {
  const width = node.width + 2 * grow;
  const height = node.height + 2 * grow;
  if (node.type === 'ellipse') {
    native.beginPath();
    native.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
  } else if (node.type === 'frame' || node.type === 'rect')
    roundedRectPath(native, width, height, spreadRadius(node.cornerRadius, grow));
}

/**
 * Draws only an inner shadow: clips to the outline, and then a ring (a big rectangle with the
 * outline, shrunk by `spread`, as the hole) far from the screen, bringing its blurred shadow back
 * by the shadow offset, as `castShadow` does. The ring never shows, only the shadow inside.
 */
function castInnerShadow(
  native: CanvasRenderingContext2D,
  node: SceneNode,
  shadow: Shadow,
): void {
  const spread = shadow.spread ?? 0;
  native.save();
  outlinePath(native, node, 0);
  native.clip();
  const margin = aimRing(native, node, shadow);
  const holeW = node.width - 2 * spread;
  const holeH = node.height - 2 * spread;
  if (holeW > 0 && holeH > 0) {
    native.translate(spread, spread);
    outlinePath(native, node, -spread);
    native.translate(-spread, -spread);
  } else native.beginPath();
  const grow = margin + Math.max(0, spread);
  native.rect(-grow, -grow, node.width + 2 * grow, node.height + 2 * grow);
  native.fillStyle = '#000000';
  native.fill('evenodd');
  native.restore();
}

function applyShadow(shape: Konva.Shape, shadow: Shadow): void {
  // An invisible shadow still costs a canvas `shadowBlur` per draw: left out.
  if (isInvisibleShadow(shadow)) return;
  shape.shadowColor(shadow.color);
  shape.shadowBlur(shadow.blur);
  shape.shadowOffset(shadow.offset);
  shape.shadowOpacity(1);
  shape.shadowEnabled(true);
}

/**
 * The Text width carries the wrap slack; the `x` gives back what the `align` shifts because of it.
 */
function slackShift(align: TextStyle['align']): number {
  if (align === 'center') return -WRAP_SLACK / 2;
  return align === 'right' ? -WRAP_SLACK : 0;
}

function shrinkRadius(radius: CornerRadius, by: number): CornerRadius {
  if (typeof radius === 'number') return Math.max(0, radius - by);
  return [
    Math.max(0, radius[0] - by),
    Math.max(0, radius[1] - by),
    Math.max(0, radius[2] - by),
    Math.max(0, radius[3] - by),
  ];
}

function isSquare(radius: CornerRadius): boolean {
  return typeof radius === 'number' ? radius === 0 : radius.every((r) => r === 0);
}

function konvaRadius(radius: CornerRadius): number | number[] {
  return typeof radius === 'number' ? radius : [...radius];
}

function flattenStops(
  stops: readonly { offset: number; color: string }[],
): Array<number | string> {
  return stops.flatMap((s) => [s.offset, s.color]);
}

/**
 * The conic gradient of an angular paint (angle in degrees, 0 pointing right and growing
 * clockwise, as the canvas does), or `undefined` where the 2D context has no `createConicGradient`.
 */
function conicGradient(
  paint: Paint & { type: 'angular' },
  center: Point,
): CanvasGradient | undefined {
  const context = document.createElement('canvas').getContext('2d');
  if (!context || typeof context.createConicGradient !== 'function') return undefined;
  const gradient = context.createConicGradient(
    (paint.angle * Math.PI) / 180,
    center.x,
    center.y,
  );
  for (const stop of paint.stops) {
    try {
      gradient.addColorStop(stop.offset, stop.color);
    } catch {
      // A color the canvas rejects (an empty field becomes `none`): the stop is left out, as the MCP raster does.
    }
  }
  return gradient;
}

/** Konva `fontStyle`: "italic 600", "bold", "normal"… (it builds the canvas font from this). */
export function fontStyle(weight: number, italic: boolean): string {
  const parts: string[] = [];
  if (italic) parts.push('italic');
  if (weight !== 400) parts.push(weight === 700 ? 'bold' : String(weight));
  return parts.length > 0 ? parts.join(' ') : 'normal';
}

/**
 * Decomposes the node's matrix into x, y, rotation, scale and skew, as Konva expects. With
 * a negative determinant (the `mirror` flip in rtl) Konva would return a 180° rotation and a
 * negative `scaleY`; here the flip stays in `scaleX` (the same geometry, without a spurious
 * rotation).
 */
export function decompose(m: Matrix): {
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  skewX: number;
  skewY: number;
} {
  if (m[0] * m[3] - m[1] * m[2] >= 0) return new Konva.Transform([...m]).decompose();
  const flipped = new Konva.Transform([-m[0], -m[1], m[2], m[3], m[4], m[5]]).decompose();
  return { ...flipped, scaleX: -flipped.scaleX };
}

/** What `roundedRectPath` uses of the context: it serves Konva's and the native canvas 2D one. */
type PathContext = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'
>;

type ClipContext = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'transform'
  | 'moveTo'
  | 'lineTo'
  | 'bezierCurveTo'
  | 'quadraticCurveTo'
  | 'ellipse'
  | 'closePath'
>;

/**
 * The clipFunc of a `clipPath` (an icon's `clip` or a frame's): its path in the node's local space, with the `viewBox`
 * matrix. The path is read once here; each draw only replays it. The fill rule goes back to Konva, which hands it to
 * `ctx.clip`.
 */
function pathClipFunc(
  clipPath: ClipPath,
): (ctx: Konva.Context) => [ClipPath['fillRule']] {
  const segments = KonvaPath.parsePathData(clipPath.d);
  return (ctx) => {
    iconClipPath(ctx, segments, clipPath.transform);
    return [clipPath.fillRule];
  };
}

/**
 * Draws the clip path of an icon (`d` in `viewBox` units) under its matrix. The matrix applies only
 * while the points are added: restoring it leaves the path in the group's space, where Konva clips.
 */
function iconClipPath(
  ctx: ClipContext,
  segments: ReturnType<typeof KonvaPath.parsePathData>,
  transform: Matrix,
): void {
  const [a, b, c, d, e, f] = transform;
  ctx.save();
  ctx.transform(a, b, c, d, e, f);
  for (const { command, points: p } of segments) {
    switch (command) {
      case 'M':
        ctx.moveTo(p[0]!, p[1]!);
        break;
      case 'L':
        ctx.lineTo(p[0]!, p[1]!);
        break;
      case 'C':
        ctx.bezierCurveTo(p[0]!, p[1]!, p[2]!, p[3]!, p[4]!, p[5]!);
        break;
      case 'Q':
        ctx.quadraticCurveTo(p[0]!, p[1]!, p[2]!, p[3]!);
        break;
      case 'A':
        // Konva's arc: [cx, cy, rx, ry, start, sweep, rotation, sweep flag].
        ctx.ellipse(p[0]!, p[1]!, p[2]!, p[3]!, p[6]!, p[4]!, p[4]! + p[5]!, !p[7]);
        break;
      case 'z':
        ctx.closePath();
        break;
    }
  }
  ctx.restore();
}

/** Rounded rectangle path on the context (for the frames' clip). */
function roundedRectPath(
  ctx: PathContext,
  width: number,
  height: number,
  radius: CornerRadius,
): void {
  const [tl, tr, br, bl] =
    typeof radius === 'number' ? [radius, radius, radius, radius] : radius;
  const clamp = (r: number) => Math.max(0, Math.min(r, width / 2, height / 2));
  const [a, b, c, d] = [clamp(tl), clamp(tr), clamp(br), clamp(bl)];
  ctx.beginPath();
  ctx.moveTo(a, 0);
  ctx.lineTo(width - b, 0);
  ctx.arcTo(width, 0, width, b, b);
  ctx.lineTo(width, height - c);
  ctx.arcTo(width, height, width - c, height, c);
  ctx.lineTo(d, height);
  ctx.arcTo(0, height, 0, height - d, d);
  ctx.lineTo(0, a);
  ctx.arcTo(0, 0, a, 0, a);
  ctx.closePath();
}

export function renderScene(scene: Scene, options: RenderOptions = {}): RenderResult {
  const renderer = new Renderer(options);
  // Only a `frame` root carries overlay nodes; a `group` root draws as it is.
  const { base, overlay }: { base: SceneNode; overlay?: SceneNode } =
    scene.root.type === 'frame' ? splitOverlay(scene.root) : { base: scene.root };
  const root = renderer.render(base);
  const over = overlay === undefined ? undefined : renderer.renderOverlay(overlay);
  const together = over !== undefined && options.overlay !== 'apart';
  return {
    root: together ? stacked(root, over) : root,
    ...(over !== undefined && !together ? { overlay: over } : {}),
    byId: renderer.byId,
    warnings: renderer.warnings,
    imageUrls: [...renderer.imageUrls],
    packageImages: [...renderer.packageKeys],
    people: [...renderer.peopleCited],
  };
}

/** The base and its overlay in one group (a lone drawing): the overlay is painted last. */
function stacked(base: Konva.Group, overlay: Konva.Group): Konva.Group {
  const group = new Konva.Group({ name: base.name() });
  group.add(base, overlay);
  return group;
}

/** The id of the scene node that owns a Konva event target (shape or container), if any. */
export function sceneIdOf(target: Konva.Node | null | undefined): string | undefined {
  let node: Konva.Node | null | undefined = target;
  while (node) {
    const id: unknown = node.getAttr(SCENE_ID_ATTR);
    if (typeof id === 'string') return id;
    node = node.getParent();
  }
  return undefined;
}
