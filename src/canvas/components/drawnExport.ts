/**
 * The drawn image of "Export image…" (stage #4056, decisions 5 and 9 to 10): the region of one space (a container or
 * the canvas) as the canvas composes it, without the mapping overlays: the background (a color, or the container's
 * file) and every component drawing of the space, on an off-screen Konva `Stage` at `pixelRatio` 1, delivered as a PNG
 * `Blob`. Konva stays here, not in the app.
 *
 * Audit of the pixel read (docs/ARCHITECTURE.md, "Remote images: policy, consent and loader"): the `stage.toBlob`
 * below is a read over a layer that may have a component with an image. The `ComponentLayerRenderer` always gets
 * `pixelSafe: true` (an `opaque` image, loaded without CORS, never gets in: the placeholder applies) and the images
 * with CORS do not taint the canvas. The file's background is decoded here from the project's own `Blob`
 * (`createImageBitmap`), never a remote one.
 */
import Konva from 'konva/lib/Core';
import { Image as KonvaImage } from 'konva/lib/shapes/Image';
import { Rect as KonvaRect } from 'konva/lib/shapes/Rect';
import { IDENTITY_PLACEMENT, type Placement, type Rect } from '../../model';
import { type LayerDrawing, ComponentLayerRenderer } from './componentLayer';
import { personPhotoKey, type PersonPhotoResolver } from './mentionAvatar';
import type {
  PackageImageResult,
  PersonPhotoResult,
  RemoteImageResult,
  RenderPalette,
} from './renderScene';

/** How long the export waits for the remote and package images the region cites (decision 10). */
export const IMAGE_WAIT_MS = 10_000;

/** What is behind the drawings: a color, the container's file (its original `Blob`), or nothing (transparent). */
export type DrawnBackground =
  | { readonly kind: 'color'; readonly color: string }
  | { readonly kind: 'file'; readonly data: Blob }
  | null;

export interface DrawnExportRequest {
  /** The exported rectangle, in pixels of the space (the container's image or the canvas). */
  readonly region: Rect;
  readonly background: DrawnBackground;
  /** The project's drawings (`derived.drawingsOf(committed)`); only those of `spaceId` are drawn. */
  readonly drawings: ReadonlyMap<string, LayerDrawing>;
  /** The exported space: a container id, or `null` for the canvas. */
  readonly spaceId: string | null;
  /** The original of an exported mirror (stage #5513): its drawings are painted below the mirror's own. */
  readonly mirrorOf?: string;
  /** Floating markings (`derived.floatingMarkings`): never part of the drawn image. */
  readonly floating?: ReadonlySet<string>;
  /** The app's two gates and loader for the `image` node's URL (`remoteImages.ts`). */
  readonly remoteImage?: (url: string) => RemoteImageResult;
  /** The package image resolver (`session.components.images`). */
  readonly packageImage?: (specId: string, asset: string) => PackageImageResult;
  /** The mention chips' photo resolver (`personPhotosOf(session.people)`); absent = the initials. */
  readonly personPhoto?: PersonPhotoResolver;
  /** Notifies (with the profile id) when a person's photo changes state: `PersonPhotos.subscribe`. */
  readonly subscribePersonPhoto?: (listener: (id: string) => void) => () => void;
  /** The placeholder palette, from the canvas theme tokens. */
  readonly palette?: Partial<RenderPalette>;
  /** Notifies (with the URL) when a remote image changes state: `RemoteImageSource.subscribe`. */
  readonly subscribeRemote?: (listener: (url: string) => void) => () => void;
  /** Notifies (with `packageImageKey`) when a package image changes state: `PackageImages.subscribe`. */
  readonly subscribePackage?: (listener: (key: string) => void) => () => void;
  /** The wait for the images, in milliseconds (default `IMAGE_WAIT_MS`). */
  readonly waitMs?: number;
  /** Decodes the file's `Blob`; default `createImageBitmap` honoring the EXIF orientation. Injectable for tests. */
  readonly decode?: (data: Blob) => Promise<ImageBitmap>;
}

export interface DrawnExportResult {
  readonly blob: Blob;
  /** An image was still loading after the wait, or was `opaque`: it is in the PNG as the placeholder. */
  readonly leftOut: boolean;
}

const defaultDecode = (data: Blob): Promise<ImageBitmap> =>
  createImageBitmap(data, { imageOrientation: 'from-image' });

/** Draws the region and returns the PNG; the stage is destroyed on success and on failure alike. */
export async function renderDrawnExport(
  request: DrawnExportRequest,
): Promise<DrawnExportResult> {
  const { region } = request;
  const stage = new Konva.Stage({
    container: document.createElement('div'),
    width: Math.max(1, Math.ceil(region.width)),
    height: Math.max(1, Math.ceil(region.height)),
  });
  let layer: ComponentLayerRenderer | null = null;
  let bitmap: ImageBitmap | null = null;
  try {
    // The region's corner is the image's: both layers move by `(-x, -y)` and everything stays in space pixels.
    const offset = { x: -region.x, y: -region.y };
    const below = new Konva.Layer({ listening: false, ...offset });
    stage.add(below);
    bitmap = await addBackground(below, request);
    const above = new Konva.Layer({ listening: false, ...offset });
    stage.add(above);
    const tracker = trackImages(request);
    layer = new ComponentLayerRenderer(above, {
      pixelSafe: true,
      ...(request.palette === undefined ? {} : { placeholder: request.palette }),
      // Without a resolver `renderScene` has its own answer (`invalid`, a final placeholder): only wrap the given ones.
      ...(request.remoteImage ? { remoteImage: tracker.remote } : {}),
      ...(request.packageImage ? { packageImage: tracker.package } : {}),
      ...(request.personPhoto ? { personPhoto: tracker.person } : {}),
      // An embedded `data:` image finished decoding: its node is already updated, the wait can look again.
      onImageLoaded: () => tracker.wake(),
      embeddedLoad: tracker.embedded,
    });
    const { placements, visible } = exportedSpace(layer, request);
    layer.render(request.drawings, visible, placements, 1, region);
    layer.reveal(region, 1);
    await waitForImages(request, layer, tracker);
    const blob = await stage.toBlob({ mimeType: 'image/png', pixelRatio: 1 });
    if (!(blob instanceof Blob)) throw new Error('The drawn image could not be encoded.');
    return { blob, leftOut: tracker.leftOut() };
  } finally {
    layer?.destroy();
    stage.destroy();
    bitmap?.close();
  }
}

/**
 * The exported space at the origin and what is drawn in it: its drawings and, for a mirror, its original's,
 * repainted by the layer. Floating markings are left out.
 */
function exportedSpace(
  layer: ComponentLayerRenderer,
  { floating, spaceId, mirrorOf }: DrawnExportRequest,
) {
  const placements: ReadonlyMap<string, Placement> =
    spaceId === null ? new Map() : new Map([[spaceId, IDENTITY_PLACEMENT]]);
  if (spaceId !== null && mirrorOf !== undefined) {
    layer.setMirrors(new Map([[spaceId, mirrorOf]]));
  }
  const spaces = [spaceId, mirrorOf];
  const visible = (d: LayerDrawing): boolean =>
    spaces.includes(d.containerId) && !(floating?.has(d.markingId) ?? false);
  return { placements, visible };
}

/** The background in its own layer: a color `Rect` over the region, or the file's bitmap (returned, to be closed). */
async function addBackground(
  below: Konva.Layer,
  { background, region, decode }: DrawnExportRequest,
): Promise<ImageBitmap | null> {
  if (background?.kind === 'color') {
    below.add(
      new KonvaRect({
        x: region.x,
        y: region.y,
        width: region.width,
        height: region.height,
        fill: background.color,
      }),
    );
    return null;
  }
  if (background?.kind !== 'file') return null;
  const bitmap = await (decode ?? defaultDecode)(background.data);
  below.add(
    new KonvaImage({
      image: bitmap,
      x: 0,
      y: 0,
      width: bitmap.width,
      height: bitmap.height,
    }),
  );
  return bitmap;
}

/** The state of each remote and package image the mounted drawings asked for, as of its last resolution. */
interface ImageTracker {
  readonly remote: (url: string) => RemoteImageResult;
  readonly package: (specId: string, asset: string) => PackageImageResult;
  readonly person: (id: string) => PersonPhotoResult;
  /** Some image is still `loading` (remote or package) or an embedded one is still decoding. */
  pending(): boolean;
  /** An image is still pending or is `opaque`: it is drawn as the placeholder (or not yet drawn). */
  leftOut(): boolean;
  /** Counts the embedded `data:` images in flight (`renderScene` calls it around each load, loaded or failed). */
  readonly embedded: { readonly begin: () => void; readonly end: () => void };
  /** Set by the wait: called when an embedded image finishes decoding or fails. */
  wake: () => void;
}

/**
 * Wraps the resolvers the caller gave: the drawing calls them for every image of the drawings it mounts (the ones in
 * the region, no others), so the last state seen per image is exactly what the wait and `leftOut` need.
 * Embedded `data:` images are counted by `embedded` (`renderScene` decodes them on its own): one that fails to
 * decode stops being pending and is not "left out" (it is not a remote image; the warning is its notice).
 */
function trackImages(request: DrawnExportRequest): ImageTracker {
  const states = new Map<string, string>();
  let inFlight = 0;
  const remote = (url: string): RemoteImageResult => {
    const result = request.remoteImage!(url);
    states.set(`remote\u0000${url}`, typeof result === 'string' ? result : result.state);
    return result;
  };
  const packaged = (specId: string, asset: string): PackageImageResult => {
    const result = request.packageImage!(specId, asset);
    states.set(`package\u0000${specId}\u0000${asset}`, result.state);
    return result;
  };
  const person = (id: string): PersonPhotoResult => {
    const result = request.personPhoto!(id);
    states.set(`person\u0000${id}`, result.state);
    return result;
  };
  const pending = (): boolean => inFlight > 0 || [...states.values()].includes('loading');
  const tracker: ImageTracker = {
    remote,
    package: packaged,
    person,
    pending,
    leftOut: () => pending() || [...states.values()].includes('opaque'),
    embedded: {
      begin: () => {
        inFlight += 1;
      },
      end: () => {
        inFlight -= 1;
        tracker.wake();
      },
    },
    wake: () => undefined,
  };
  return tracker;
}

/**
 * Waits until no image of the region is `loading`, for at most `waitMs`. Each notification redoes only the
 * drawings that use the image that changed, which resolves it again (and gets the new state).
 */
function waitForImages(
  request: DrawnExportRequest,
  layer: ComponentLayerRenderer,
  tracker: ImageTracker,
): Promise<void> {
  if (!tracker.pending()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const stops: Array<() => void> = [];
    const timer = setTimeout(finish, request.waitMs ?? IMAGE_WAIT_MS);
    function finish(): void {
      clearTimeout(timer);
      for (const stop of stops) stop();
      resolve();
    }
    const check = (): void => {
      if (!tracker.pending()) finish();
    };
    tracker.wake = check;
    const remote = request.subscribeRemote?.((url) => {
      layer.refreshImages(new Set([url]));
      check();
    });
    if (remote) stops.push(remote);
    const packaged = request.subscribePackage?.((key) => {
      layer.refreshPackageImages(new Set([key]));
      check();
    });
    if (packaged) stops.push(packaged);
    const photos = request.subscribePersonPhoto?.((id) => {
      layer.refreshPackageImages(new Set([personPhotoKey(id)]));
      check();
    });
    if (photos) stops.push(photos);
  });
}
