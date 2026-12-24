// Imperative canvas with Konva. Orchestrates: builds the frame from the project, UI and
// derived-state signals, schedules one render per frame and delegates the drawing to the
// renderers, the input to `input/` and the viewport to the `ViewportController`. The only
// place (with `CanvasHost`) that knows Konva.
import { computed, effect, signal, untracked } from '@preact/signals';
import Konva from 'konva/lib/Core';
import {
  canEditImagePlacement,
  imageCanvasRect,
  isMarkingGeometryLocked,
  humanUserKey,
  layerIconSources,
  peopleDirectory,
  type Person,
  type PersonColor,
  type Placement,
  type Project,
  type ProjectContainer,
  type Rect,
  type Thread,
} from '../model';
import type { IconSet } from '../model/components/icons';
import { reviewSide, type EditorDerived } from '../store/derived';
import type { DisplayImages } from '../store/displayImages';
import type { ProjectStore } from '../store/history';
import { type PageState } from '../store/pages';
import type { ProjectActions } from '../store/project';
import type { QuickReviewState, QuickReviewView } from '../store/quickReview';
import type { ReviewState } from '../store/review';
import { locale } from '../store/settings';
import { tokenValue } from '../theme/tokens';
import type { PerspectiveState } from '../store/perspectives';
import { projectInPerspective } from '../store/perspectiveShown';
import { textMeasurer } from '../store/textMeasure';
import { selectionCanvasBounds } from './selectionBounds';
import {
  formatSelectionBox,
  formatViewport,
  rectScreenBox,
  removedItemRect,
  selectionScreenBox,
} from './selectionBox';
import {
  formatArrowHandles,
  formatContainerBoxes,
  formatLayerMarkerBoxes,
  formatNotices,
  formatQuickReview,
  formatSelection,
} from './hostAttributes';
import { linkUnder, selectedLinkCount } from './input/links';
import { quickBoxCss, quickGhost } from './quickGhost';
import { removedGhostOf } from './removedGhost';
import { composingAnchor, selectedThreadId } from '../store/threadUi';
import { withViewDrawingMode } from '../store/viewDrawingMode';
import {
  editBlocked,
  itemsOf,
  peekSelectedItems,
  resolveSelection,
  type EditorUi,
} from '../store/ui';
import {
  ARROW_KEYS,
  COMPONENT_KEYS,
  IMAGE_KEYS,
  OVERLAY_KEYS,
  QUICK_KEYS,
  REMOVED_KEYS,
  cancelFrame,
  createInteractionState,
  FILTER_ALL,
  requestFrame,
  sameFrame,
  visibleArea,
  type CanvasFilterFrame,
  type DropTarget,
  type Frame,
  type HoverLock,
  type InteractionState,
  type MentionRingFrame,
  type QuickFrame,
  type RemovedGhost,
} from './frame';
import {
  arrowShape,
  visibleArrowShapes,
  withViewLooks,
  type ArrowShape,
} from './arrowGeometry';
import { EMPTY_DRAG, dragSetOf, mergeDrag, type DragSet } from './dragSet';
import { ComponentLayerRenderer } from './components/componentLayer';
import { mirrorPaintOf } from './mirrorPaint';
import { konvaMeasurer } from './components/konvaMeasurer';
import {
  type RemoteImageSource,
  sharedRemoteImageSource,
} from './components/remoteImages';
import type { PackageImages } from '../storage/packageImages';
import type { ReadonlySignal } from '@preact/signals';
import { AvatarBitmaps } from './avatarBitmaps';
import { personPhotoKey } from './components/mentionAvatar';
import { personPhotosOf, type PersonPhotos } from '../storage/personPhotos';
import { imageAt, imagesBounds } from './imageGeometry';
import { watchSpaceKey } from './input/keyboard';
import { PointerInput } from './input/pointer';
import { hitChain, type RemovedHit } from './input/intents';
import type { LayerMarkerTarget } from './input/layerMarkerPointer';
import { canvasToImagePixel, markingCanvasRect } from './markingGeometry';
import { ArrowRenderer, type ArrowChanges } from './renderers/arrows';
import { ImageRenderer, shownFileOf } from './renderers/images';
import { MarkingRenderer } from './renderers/markings';
import { OverlayRenderer } from './renderers/overlay';
import { CommentPinRenderer } from './renderers/commentPins';
import { LayerMarkerRenderer } from './renderers/layerMarkers';
import {
  iconSetKey,
  layerMarkerAt,
  layerMarkerTitle,
  type LayerMarkerFrame,
} from './layerMarkers';
import { MentionRingRenderer } from './renderers/mentionRings';
import { mentionRingMarkings } from './mentionRings';
import { ArrivalRenderer } from './renderers/arrivals';
import { NoticeRenderer } from './renderers/notices';
import { canvasNotices } from './notices';
import type { NoticeTarget } from './input/noticePointer';
import { arrivalMarks } from './arrivals';
import { QuickGhostRenderer } from './renderers/quickGhost';
import { RemovedGhostRenderer } from './renderers/removedGhost';
import { ReviewRenderer } from './renderers/review';
import { pinHit, pinPlaces, pointCanvas, type PinPlace } from './commentPins';
import {
  partnerOutline,
  proposedDisplay,
  removedOnPage,
  reviewMarks,
  type ReviewCanvas,
  type ReplacementSelection,
} from './reviewMarks';
import { readCanvasTokens, watchTheme, type CanvasTokens } from './theme';
import { clampZoom, type Point, type Viewport } from './viewport';
import { ViewportController } from './viewportController';
import { sameCursor, sameRect, type CanvasViewState } from './viewState';

/**
 * Pixels kept free at the foot when a selection is framed: the minimap (its token height) plus its two margins, so the
 * selection's corner handles are not under it.
 */
const MINIMAP_RESERVE =
  Number.parseInt(tokenValue('size-minimap-height', 'light'), 10) +
  2 * Number.parseInt(tokenValue('space-2', 'light'), 10);

export type { DropTarget } from './frame';

/** Same images with the same positions (by reference): zoom and pan do not change this. */
/** Writes or deletes (null value) a `data-*` on the host. */
function setDataAttr(host: HTMLElement, key: string, value: string | null): void {
  if (value === null) delete host.dataset[key];
  else host.dataset[key] = value;
}

function samePlacements(
  a: ReadonlyMap<string, Placement>,
  b: ReadonlyMap<string, Placement>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [id, placement] of a) if (b.get(id) !== placement) return false;
  return true;
}

export interface CanvasControllerOptions {
  readonly container: HTMLDivElement;
  readonly store: ProjectStore;
  readonly actions: ProjectActions;
  readonly display: DisplayImages<ImageBitmap>;
  readonly ui: EditorUi;
  readonly derived: EditorDerived;
  /** Signals that the interface reads (zoom, cursor, minimap). */
  readonly view: CanvasViewState;
  /**
   * Proposal review (stage 4): with an open proposal, the canvas draws the "how it would look"
   * project (or the current one, in the Current view) with the review marks.
   */
  readonly review?: ReviewState;
  /**
   * Quick review (stage #1932, QR2): the canvas draws the translucent ghost of the markings the
   * proposal creates or changes (or, in peek, the proposed result) and publishes its box. Without it,
   * none.
   */
  readonly quick?: QuickReviewState;
  /**
   * Open perspective (stage #659, PE2): the canvas draws its project in view (the roots it
   * shows, where it places them) and does not start what is only for the Main one. Without it, the Main one.
   */
  readonly perspective?: PerspectiveState;
  /**
   * Open page (stage #883, PG2): the canvas draws the project cut by it (each page is a canvas of its
   * own), fits the page's content when it changes and publishes it on the host (`data-page`). Without
   * it, the whole project (a project with a single page is that page).
   */
  readonly page?: PageState;
  /**
   * Remote images of the components (RI3): the app's two gates and the loader. Default: the production
   * source; tests pass a fake one.
   */
  readonly remoteImages?: RemoteImageSource;
  /**
   * The package images of the applied libraries (stage #1903, decision 18): the canvas asks for
   * `(specId, asset)` and redraws the markings that cite an image when it finishes decoding.
   * Without it, a package image is the placeholder.
   */
  readonly packageImages?: PackageImages;
  /**
   * The project's people (stage #4146, PE7): the canvas decodes the photos of the profiles to show the
   * opener's face on a pin. Without it (or without a photo), the pin shows the initials.
   */
  readonly people?: PinPeople | null;
  /**
   * The mention rings (stage #4149, MN7): the markings with a new mention or assignment of the current person and
   * the person's color. Without it, no ring.
   */
  readonly mentions?: MentionRingSource | null;
  /**
   * Opens the address of a drawing's link (stage #4150, RN4, decision 12) when the person clicks it on the selected
   * marking: a new tab for an external address, the item a `mapping://` reference points to (the toast otherwise).
   * Without it a link box is still drawn and the cursor still changes, but nothing opens.
   */
  readonly onLink?: (href: string) => void;
}

/** What the canvas reads of the mention inbox: the markings with a new item and the current person's color. */
export interface MentionRingSource {
  readonly ringMarkings: ReadonlySignal<ReadonlySet<string>>;
  readonly colorName: ReadonlySignal<PersonColor>;
}

/** What the canvas reads of the session's people store: the profiles and their photo bytes. */
export interface PinPeople {
  readonly list: ReadonlySignal<readonly Person[]>;
  /** The `blob:` URL of the photo (changes when the bytes do); reads a signal. */
  photoUrl(id: string): string | null;
  /** The photo bytes; reads a signal. */
  photoBlob(id: string): Blob | null;
}

/** The optional sources of the controller, `null` when absent (keeps the constructor simple). */
function optionalSources(options: CanvasControllerOptions) {
  return {
    review: options.review ?? null,
    quick: options.quick ?? null,
    perspective: options.perspective ?? null,
    page: options.page ?? null,
    packageImages: options.packageImages ?? null,
    people: options.people ?? null,
    mentions: options.mentions ?? null,
  };
}

const NO_FACES: ReadonlyMap<string, ImageBitmap> = new Map();
/** The directory is only read for its `byEmail`: the same empty list keeps it memoized by the profiles. */
const NO_THREADS: readonly Thread[] = [];

/** No arrows (the filter's Arrows item off): always the same array. */
const NO_ARROWS: readonly ArrowShape[] = [];

/**
 * Interaction state on top of the image (draft, lock, hover, selection, review marks,
 * arrow and selection rectangle). The same in View and in Edit.
 */
interface Overlays {
  readonly draft: Frame['draft'];
  readonly hoverLock: Frame['hoverLock'];
  readonly hoverMarking: Frame['hoverMarking'];
  readonly selection: Frame['selection'];
  readonly review: Frame['review'];
  readonly arrowDraft: Frame['arrowDraft'];
  readonly marquee: Frame['marquee'];
  readonly pressRing: Frame['pressRing'];
  readonly pins: Frame['pins'];
  readonly pinSelected: Frame['pinSelected'];
  readonly draftPin: Frame['draftPin'];
  readonly arrivals: Frame['arrivals'];
  readonly mentionRings: Frame['mentionRings'];
}
const NO_PINS: readonly PinPlace[] = [];
const NO_HITS: readonly RemovedHit[] = [];

/** What moves the markings' name label (the selected one's label shifts away from the parent's). */
const LABEL_KEYS = ['visibility', 'incomplete', 'filter'] as const;
/** What changes the review marks, the pins and the arrival marks (besides the viewport and the screen). */
const REVIEW_KEYS = ['review', 'project', 'tokens', 'locale'] as const;
const PIN_KEYS = ['pins', 'pinSelected', 'draftPin', 'tokens', 'locale'] as const;
const ARRIVAL_KEYS = ['arrivals', 'tokens', 'locale'] as const;
const MENTION_KEYS = ['mentionRings', 'project', 'tokens'] as const;
const MARKER_KEYS = [
  'layerMarkers',
  'project',
  'tokens',
  'viewport',
  'size',
  'items',
  'hoverMarking',
] as const;

const NO_MIRRORS: ReadonlyMap<string, string> = new Map();

/** Puts in `into` the containers' files (the background one, without a file, has no bitmap). */
function addFiles(
  into: Set<string>,
  containers: readonly { readonly file: string | null }[] | undefined,
): void {
  for (const image of containers ?? []) {
    if (image.file !== null) into.add(image.file);
  }
}

/** `data-quick-review`: the quick review on the canvas; `null` (absent) without one. */
function quickReviewText(frame: Frame): string | null {
  const quick = frame.quickGhost;
  return quick
    ? formatQuickReview(quick.ghost.proposalId, quick.mode, quick.ghost.items)
    : null;
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

export class CanvasController {
  private readonly store: ProjectStore;
  private readonly display: DisplayImages<ImageBitmap>;
  private readonly ui: EditorUi;
  private readonly derived: EditorDerived;
  private readonly viewState: CanvasViewState;
  private readonly review: ReviewState | null;
  private readonly quick: QuickReviewState | null;
  private readonly perspective: PerspectiveState | null;
  private readonly page: PageState | null;
  private readonly remoteImages: RemoteImageSource;
  private readonly packageImages: PackageImages | null;
  private readonly people: PinPeople | null;
  private readonly mentions: MentionRingSource | null;
  private readonly onLink: ((href: string) => void) | null;
  /** Bumped when a face bitmap becomes ready or goes away: the pins are placed again. */
  private readonly avatarRevision = signal(0);
  /** The decoded photos of the pin faces: one per photo, closed on change and on `destroy`. */
  private readonly avatars = new AvatarBitmaps({
    onChange: () => {
      if (!this.destroyed) this.avatarRevision.value++;
    },
  });
  /** Keys of the package images that finished since the last frame (the frame redoes only their markings). */
  private readonly changedPackageKeys = new Set<string>();
  /** The decoded photos of the mention chips (stage #4537, C3); `null` without a people store. */
  private readonly personPhotos: PersonPhotos | null;
  /** URLs whose images changed since the last frame (the frame redoes only their markings). */
  private readonly changedImageUrls = new Set<string>();
  /** The consent or a switch changed: the frame redoes all markings with an image. */
  private allImagesChanged = false;
  /** Last mouse screen point, read in the frame (not on every `pointermove`). */
  private cursorPoint: Point | null = null;
  private cursorRequest: number | null = null;

  private readonly state: InteractionState = createInteractionState();
  private readonly dropTarget = signal<DropTarget>(null);
  private readonly tokens = signal<CanvasTokens>(readCanvasTokens());

  private readonly stage: Konva.Stage;
  private readonly view: ViewportController;
  private readonly pointer: PointerInput;
  private readonly images: ImageRenderer;
  /** Layer of the component drawings, between the images and the markings. */
  private readonly componentGroup: Konva.Layer;
  /** Stage layers by name: the frame redraws only the ones that changed (`dirty`). */
  private readonly layers: {
    readonly images: Konva.Layer;
    readonly components: Konva.Layer;
    readonly markings: Konva.Layer;
    readonly floating: Konva.Layer;
    readonly overlay: Konva.Layer;
  };
  /** Layers that some renderer touched in the current frame (reset when drawing). */
  private readonly dirty = new Set<Konva.Layer>();
  /**
   * Drag group (decisions 5 to 7): at the bottom of the overlays layer, carries the nodes of what
   * moves in a gesture, each stack in its own subgroup and in the usual drawing order. The stage
   * still has 5 layers.
   */
  private readonly dragRoot: Konva.Group;
  private readonly dragGroups: {
    readonly images: Konva.Group;
    readonly components: Konva.Group;
    readonly arrows: Konva.Group;
    readonly markings: Konva.Group;
    readonly floatingComponents: Konva.Group;
    readonly floating: Konva.Group;
  };
  /** What moves in the gesture in progress (only grows until release) and the drawn project from before it. */
  private drag: DragSet = EMPTY_DRAG;
  private dragBase: Project | null = null;
  private componentLayer: ComponentLayerRenderer;
  /**
   * Drawings of the floating markings (v13): layer above the markings, so they sit over
   * containers, components and borders. Their borders stay in the next group of the same layer.
   */
  private readonly floatingDrawings: Konva.Group;
  private floatingLayer: ComponentLayerRenderer;
  /** Colors `componentLayer` was created with: if the theme changed, it is redone. */
  private componentPalette: CanvasTokens['component'];
  private readonly markings: MarkingRenderer;
  /** Arrows group (in the markings layer), between the component drawings and the markings. */
  private readonly arrows: ArrowRenderer;
  private readonly overlay: OverlayRenderer;
  private readonly reviewLayer: ReviewRenderer;
  /** `MarkingRenderer.headersRevision` the review labels were last placed against. */
  private labelsRevision = -1;
  private readonly quickRenderer: QuickGhostRenderer;
  /** What leaves, faded, in the review's Both view (stage #3206): a group at the bottom of the components layer. */
  private readonly removedRenderer: RemovedGhostRenderer;
  private readonly pinLayer: CommentPinRenderer;
  private readonly mentionLayer: MentionRingRenderer;
  private readonly markerLayer: LayerMarkerRenderer;
  /** The viewport the layer marker popover was last checked against: it closes on a real pan or zoom. */
  private popoverViewport: Viewport | null = null;
  private readonly arrivalLayer: ArrivalRenderer;
  /** The notice pills (stage #5127, LM7): the arrival badge became the first kind. */
  private readonly noticeLayer: NoticeRenderer;
  /** The minimap changed size: the arrival stamp is redone in the next frame. */
  private arrivalsStale = false;

  /**
   * Drawn project, derived from the project in view (`review.derived.shownProject`, phase
   * 8.2): when it is the confirmed one (outside the review or in the Current view), the store's, with the
   * gesture preview; when it is the "how it would look" (Proposed view), the preview with the new
   * or replaced images read from `proposals/<id>/` (`proposedDisplay`). The canvas does not decide
   * Current/Proposed: it only translates the images' file. It is also what touch, the cursor and
   * fit consult.
   */
  private readonly drawnProject = computed(() => {
    const review = this.review;
    // Outside the review: the store's project (with the gesture preview), cut by the open page and
    // then by the open perspective. The preview changes `perspectives[].items`, so the cut comes from
    // the store's project, not from the confirmed one. In the review the perspective is the Completa
    // (switching is locked) but the page is free.
    if (!review || review.proposalId.value === null) {
      // Quick review in peek (decision 11): the canvas draws the proposed result, cut by the open page.
      const peek = this.peekView();
      if (peek) {
        return projectInPerspective(
          proposedDisplay(peek.preview, peek.proposal),
          null,
          this.page?.id.value,
        );
      }
      return this.liveProject.value;
    }
    const shown = review.derived.shownProject.value;
    const proposal = review.derived.proposal.value;
    // The Current view (or a proposal with nothing to preview) draws the store's project, with the
    // gesture preview; the Proposed view draws the "how it would look".
    if (shown === null || !proposal || !this.previewShown(review)) {
      return projectInPerspective(this.store.project.value, null, this.page?.id.value);
    }
    return proposedDisplay(shown, proposal);
  });

  /**
   * `drawnProject` before the page and perspective cut: where a mirror's original is read from (it may
   * sit on another page or outside the perspective).
   */
  private readonly uncutProject = computed((): Project | null => {
    const review = this.review;
    if (!review || review.proposalId.value === null) {
      const peek = this.peekView();
      return peek
        ? proposedDisplay(peek.preview, peek.proposal)
        : this.store.project.value;
    }
    const shown = review.derived.shownAcrossPages.value;
    const proposal = review.derived.proposal.value;
    if (shown === null || !proposal || !this.previewShown(review)) {
      return this.store.project.value;
    }
    return proposedDisplay(shown, proposal);
  });

  /** The mirrors of the drawn project, with what they are painted from; `null` without mirrors. */
  private readonly mirrorView = computed(() => {
    const drawn = this.drawnProject.value;
    const mirrors = this.derived.mirrorsOf(drawn);
    if (!drawn || mirrors.size === 0) return null;
    const uncut = this.uncutProject.value ?? drawn;
    return { mirrors, ...mirrorPaintOf(drawn, uncut, mirrors) };
  });

  /** The store's project (with the gesture preview), cut by the open perspective and page. */
  private readonly liveProject = computed(() =>
    projectInPerspective(
      this.store.project.value,
      this.perspective?.id.value ?? null,
      this.page?.id.value,
    ),
  );

  /** The quick review while the real look is on (`ui.quickPeek`); `null` otherwise. */
  private peekView(): QuickReviewView | null {
    const view = this.quick?.current.value ?? null;
    return view !== null && this.ui.quickPeek.value ? view : null;
  }

  /**
   * The project that picking reads (click, hover, drop): the live one in every quick-review mode,
   * so nothing that exists only in the proposal is ever picked; the drawn one otherwise (the
   * review's Proposed view keeps picking what it draws).
   */
  private readonly hitProject = computed(() =>
    this.peekView() !== null ? this.liveProject.value : this.drawnProject.value,
  );

  /**
   * The quick review's ghost data: only from the quick review, the committed project and the
   * drawings of the preview, so pan and zoom (the viewport and the size) never recompute it.
   */
  private readonly quickFrame = computed((): QuickFrame | null => {
    const view = this.quick?.current.value ?? null;
    const committed = this.store.committed.value;
    if (!view || !committed) return null;
    const ghost = quickGhost(view, committed, this.derived.viewDrawingsOf(view.preview));
    return {
      ghost,
      preview: view.preview,
      mode: this.ui.quickPeek.value ? 'peek' : 'ghost',
    };
  });

  /**
   * What leaves, faded, in the Both view (decision 4 of stage #3206): the removed containers and the
   * drawings of the removed markings, read from the committed project. Only from the review and the
   * committed project, so pan and zoom never recompute it.
   */
  private readonly removedGhost = computed((): RemovedGhost | null => {
    // The marks without the partner outline: selecting the other side of a pair redraws nothing here.
    const review = this.reviewBase.value;
    const committed = this.store.committed.value;
    if (!review || review.view !== 'both' || review.removed.length === 0) return null;
    if (!committed) return null;
    return removedGhostOf(review, committed, this.derived.viewDrawingsOf(committed));
  });

  /**
   * What leaves in Both that a click reaches (stage #3206, RV4, decision 7): the live removed
   * markings and containers. The markings of a removed container are not drawn, so they are not
   * reached. Only from the review marks, so pan and zoom never recompute it.
   */
  private readonly removedHits = computed((): readonly RemovedHit[] => {
    const review = this.reviewBase.value;
    if (!review || review.view !== 'both' || review.removed.length === 0) return NO_HITS;
    const containers = new Set(
      review.removed.filter((s) => s.entity === 'image').map((s) => s.id),
    );
    return review.removed.filter(
      (s) => s.entity === 'image' || !containers.has(s.containerId ?? ''),
    );
  });

  /**
   * The canvas rectangle of the selected item when it is one that leaves (stage #3206, RV4): the
   * drawn project does not have it, so the selection outline and the centering read it from here.
   */
  private readonly removedSelection = computed((): Rect | null => {
    const selection = this.ui.selection.value;
    if (!selection || (selection.kind !== 'marking' && selection.kind !== 'image')) {
      return null;
    }
    const hits = this.removedHits.value;
    if (hits.length === 0) return null;
    if (resolveSelection(this.drawnProject.value, selection)) return null;
    const hit = hits.find(
      (h) =>
        h.id === selection.id &&
        h.entity === (selection.kind === 'image' ? 'image' : 'marking'),
    );
    return hit ? markingCanvasRect(hit.placement, hit.rect) : null;
  });

  /**
   * Where the selected item was (stage #4338, HC3, decisions 14 and 15): in the review's After view,
   * the canvas rectangle, from the committed project, of the selected marking or container that is
   * not drawn and that the proposal removes (a live `remove` change), on the open page. Only from
   * the review, the selection, the page and the committed project: pan and zoom never recompute it.
   */
  private readonly wasHere = computed((): Rect | null => {
    const review = this.review;
    if (review?.proposalId.value == null || review.view.value !== 'after') return null;
    const proposal = review.derived.proposal.value;
    const committed = this.store.committed.value;
    const selection = this.ui.selection.value;
    if (!proposal || !committed || !selection) return null;
    const drawn = this.drawnProject.value;
    return removedItemRect(proposal, committed, drawn, selection, this.page?.id.value);
  });

  /**
   * Markings whose drawing shows. In peek, the markings that exist only in the proposal are not in
   * the derived set (it reads the committed project): the created ones that have a drawing join it.
   */
  private readonly drawnSet = computed((): ReadonlySet<string> => {
    const base = this.derived.drawnMarkings.value;
    const peek = this.peekView();
    if (!peek) return base;
    const drawings = this.drawings.value;
    const extra = peek.created.filter((id) => drawings.has(id) && !base.has(id));
    return extra.length === 0 ? base : new Set([...base, ...extra]);
  });

  /** The review is in the Proposed view and the proposal has a "how it would look" to draw. */
  private previewShown(review: ReviewState): boolean {
    return (
      reviewSide(review.view.value) === 'proposed' &&
      review.derived.preview.value !== null
    );
  }

  /** The replacement pair of the selected marking, for the partner outline (stage #3206, RV7). */
  private selectedPair(review: ReviewState): ReplacementSelection | null {
    const selection = this.ui.selection.value;
    if (selection?.kind !== 'marking') return null;
    const pair = review.derived.replacements.value.of.get(selection.id);
    return pair
      ? { selected: selection.id, removed: pair.removed, created: pair.created }
      : null;
  }

  /** Review marks (type, conflict, invalid, ghosts, removed); `null` outside it. */
  private readonly reviewBase = computed((): ReviewCanvas | null => {
    const review = this.review;
    if (!review || review.proposalId.value === null) return null;
    const d = review.derived;
    const proposal = d.proposal.value;
    const tree = d.tree.value;
    const current = this.store.committed.value;
    const drawn = this.drawnProject.value;
    if (!proposal || !tree || !current || !drawn) return null;
    const marks = reviewMarks({
      proposal,
      tree,
      types: d.changeTypes.value,
      conflicts: d.conflictIds.value,
      invalid: d.invalid.value.changeIds,
      view: review.view.value,
      current,
      drawn,
    });
    // What leaves is cut to the open page, as the Tree does.
    const removed = removedOnPage(marks.removed, current, this.page?.id.value);
    return removed === marks.removed ? marks : { ...marks, removed };
  });

  /** The review marks plus the partner outline of the selected replacement side (a lookup; the marks do not recompute). */
  private readonly reviewCanvas = computed((): ReviewCanvas | null => {
    const base = this.reviewBase.value;
    const review = this.review;
    if (!base || !review) return base;
    const pair = this.selectedPair(review);
    const drawn = this.drawnProject.value;
    if (!pair || !drawn) return base;
    const partner = partnerOutline({ pair, drawn }, base.removed);
    return partner ? { ...base, partner } : base;
  });

  /**
   * The drawn project with the drawing mode the person sees (stage #4347, decision 15): the project
   * itself while they have no view of their own. Only what is PAINTED reads it (the drawings, the container
   * backgrounds, the arrows' colors, both ghosts); picking, placement and the layout keep `drawnProject` and `hitProject`.
   */
  private readonly viewProject = computed(() =>
    withViewDrawingMode(this.drawnProject.value, this.ui.viewDrawingMode.value),
  );

  /**
   * Drawings of the drawn project's components as the person sees them: in a gesture preview only the
   * dragged marking is reinstantiated, and in the Proposed view they are the proposed values. With no
   * view of their own the cache is the derived one's (the other markings keep the same object); with
   * one it is its second cache.
   */
  private readonly drawings = computed(() =>
    this.derived.paintDrawingsOf(
      this.mirrorView.value?.project ?? this.drawnProject.value,
    ),
  );

  /** `drawnSet` plus the drawings of the mirrored originals the drawn project does not hold. */
  private readonly paintedSet = computed((): ReadonlySet<string> => {
    const base = this.drawnSet.value;
    const view = this.mirrorView.value;
    if (!view || view.added.size === 0) return base;
    const drawings = this.drawings.value;
    const added = new Map(
      [...view.added].flatMap((id) => {
        const drawing = drawings.get(id);
        return drawing ? [[id, drawing] as const] : [];
      }),
    );
    const extra = this.derived.drawnAmong(added, view.project);
    return extra.size === 0 ? base : new Set([...base, ...extra]);
  });

  /** The floating markings, with those of the mirrored originals the drawn project does not hold. */
  private readonly paintedFloating = computed((): ReadonlySet<string> => {
    const base = this.derived.floatingMarkings.value;
    const view = this.mirrorView.value;
    if (!view || view.added.size === 0) return base;
    const extra = view.project.markings.filter((m) => m.floating && view.added.has(m.id));
    return extra.length === 0 ? base : new Set([...base, ...extra.map((m) => m.id)]);
  });

  /**
   * Selected items (the primary last). A `computed` keeps the array until the selection changes:
   * redoing the frame because of pan or zoom must not redraw the overlay needlessly.
   */
  private readonly selectedItems = computed(() =>
    itemsOf(this.ui.selection.value, this.ui.selectionGroup.value),
  );

  /**
   * What would receive the dragged marking, as a drop target: the slot with its insertion line or the observation
   * marking of a materialized marking's drop (stage #3087), else the container.
   */
  private readonly moveTargetFrame = computed((): DropTarget => {
    const structure = this.state.moveStructure.value;
    if (structure?.kind === 'slot') {
      const { parentId, slot, insertAt, box, line } = structure;
      return { containerId: null, markingId: parentId, slot, insertAt, box, line };
    }
    if (structure?.kind === 'observation') {
      return { containerId: null, markingId: structure.parentId };
    }
    const id = this.state.moveTarget.value;
    return id === null ? null : { containerId: id };
  });

  /** Marking that would receive the arrow's end (creating or swapping the end) as a drop target. */
  private readonly arrowTargetFrame = computed((): DropTarget => {
    const id = this.state.arrowDraft.value?.target ?? null;
    return id === null ? null : { containerId: null, markingId: id };
  });

  /**
   * What the canvas filter shows. The same object while the four items do not change: unchecking a
   * specialization's drawings does not redo images, markings or arrows.
   */
  private lastFilter: CanvasFilterFrame = FILTER_ALL;
  private readonly filterFrame = computed((): CanvasFilterFrame => {
    const { containers, markings, arrows, notices } = this.ui.canvasFilter.value;
    const last = this.lastFilter;
    if (
      last.containers === containers &&
      last.markings === markings &&
      last.arrows === arrows &&
      last.notices === notices
    ) {
      return last;
    }
    this.lastFilter = { containers, markings, arrows, notices };
    return this.lastFilter;
  });

  /**
   * Drawn arrows: those of the drawn project (with the gesture preview) whose two ends appear, only
   * with the filter's Arrows item on. The routes are kept per arrow and per project/visibility
   * (`visibleArrowShapes`): pan and zoom do not recompute them.
   */
  private readonly arrowShapes = computed((): readonly ArrowShape[] => {
    if (!this.filterFrame.value.arrows) return NO_ARROWS;
    const shapes = visibleArrowShapes(
      this.drawnProject.value,
      this.derived.markingVisibility.value,
    );
    return withViewLooks(shapes, this.viewProject.value);
  });

  /**
   * The faces of the pins (stage #4146, PE7): author key (`userKey`) → the decoded photo of the profile
   * that answers that email. Only profiles with a decoded photo; the same map while neither the people
   * nor a bitmap changes, so pan and zoom do not touch it.
   */
  private readonly pinFaces = computed((): ReadonlyMap<string, ImageBitmap> => {
    void this.avatarRevision.value;
    if (!this.people) return NO_FACES;
    const faces = new Map<string, ImageBitmap>();
    for (const [email, person] of peopleDirectory(this.people.list.value, NO_THREADS)
      .byEmail) {
      const bitmap = person.photo === null ? null : this.avatars.get(person.id);
      if (bitmap) faces.set(humanUserKey(email), bitmap);
    }
    return faces.size === 0 ? NO_FACES : faces;
  });

  /**
   * The thread pins (decision 24): the derived state's groups placed on the drawn project.
   * None in the review (the thread is read-only, decision 26); the viewport does not enter here.
   */
  private readonly pinPlaces = computed((): readonly PinPlace[] => {
    if (this.review?.proposalId.value != null) return NO_PINS;
    const project = this.drawnProject.value;
    const groups = this.derived.threads.pins.value;
    if (!project || groups.length === 0) return NO_PINS;
    // A thread on a canvas point only appears in the Completa (decision 15); the derived pins
    // already hold only the points of the open page (stage #883, PG4).
    const principal = (this.perspective?.id.value ?? null) === null;
    return pinPlaces(
      project,
      groups,
      this.derived.markingVisibility.value,
      principal,
      this.pinFaces.value,
    );
  });

  /**
   * The mention rings (stage #4149, MN7, decision 24): the drawn markings with a new item, only in the Current view.
   * The same object while the list and the color do not change: pan and zoom do not enter here.
   */
  private lastRings: MentionRingFrame | null = null;
  private readonly mentionRings = computed((): MentionRingFrame | null => {
    const source = this.mentions;
    if (!source || !this.filterFrame.value.markings) return null;
    const markings = mentionRingMarkings(
      this.drawnProject.value,
      source.ringMarkings.value,
      this.derived.markingVisibility.value,
      this.review?.proposalId.value != null,
    );
    const color = source.colorName.value;
    const last = this.lastRings;
    if (markings.length === 0) return (this.lastRings = null);
    if (last && last.color === color && last.markings === markings) return last;
    return (this.lastRings = { markings, color });
  });

  /**
   * The arrival marks (PE3, decision 8): the "Came from <name>" stamp and the band, only on the Main one.
   * None with a perspective or an open proposal; memoized by the project (pan and zoom do not
   * enter here).
   */
  private readonly arrivalMarks = computed(() => {
    if (!this.filterFrame.value.notices) return null;
    if (this.review?.proposalId.value != null) return null;
    if ((this.perspective?.id.value ?? null) !== null) return null;
    return arrivalMarks(this.drawnProject.value);
  });

  /**
   * The pill under the canvas point `c` and what its click lists (stage #5127, LM6): the marking, the layers (the
   * clicked icon's, or those past the third for "+N") and the marking's box in window px, for the popover to sit
   * beside it.
   */
  private layerMarkerTargetAt(c: Point): LayerMarkerTarget | null {
    const found = layerMarkerAt(this.markerLayer.places, c, this.view.scale);
    const { project } = this.frame.peek();
    if (!found || !project) return null;
    const { markingId } = found.place;
    const box = selectionScreenBox(
      project,
      { kind: 'marking', id: markingId },
      this.placements,
      this.view.viewport.peek(),
    );
    if (!box) return null;
    const host = this.stage.container().getBoundingClientRect();
    return {
      markingId,
      layerIds: found.hit.kind === 'layer' ? [found.hit.layerId] : found.hit.layerIds,
      box: { ...box, x: box.x + host.left, y: box.y + host.top },
    };
  }

  /** The notice pill under the canvas point `c` (stage #5127, LM7): what its hover says and its click asks. */
  private noticeTargetAt(c: Point): NoticeTarget | null {
    const hit = this.noticeLayer.places.find(
      ({ box }) =>
        c.x >= box.x &&
        c.x <= box.x + box.width &&
        c.y >= box.y &&
        c.y <= box.y + box.height,
    );
    if (!hit) return null;
    const { key, message, dismiss } = hit.notice;
    return { key, message, dismiss };
  }

  /**
   * The layer marker pills' data (stage #5127, LM5): the derived markers with the layers' names and colors and the icon sets
   * they read. Redone with the project or the checks, never with pan and zoom.
   */
  private readonly layerMarkerFrame = computed((): LayerMarkerFrame | null => {
    const byMarking = this.derived.layerMarkers.value;
    const project = this.store.project.value;
    if (byMarking.size === 0 || !project) return null;
    const sets = new Map<string, IconSet>();
    for (const source of layerIconSources(project, this.derived.catalog.value)) {
      sets.set(iconSetKey(source), source.set);
    }
    const layers = new Map(project.layers.map((l) => [l.id, l]));
    return { byMarking, layers, sets };
  });

  /** The dashed pin of the draft of a new thread at a point. */
  private readonly draftPin = computed((): Point | null => {
    const anchor = composingAnchor(this.ui);
    const project = this.drawnProject.value;
    if (anchor?.kind !== 'point' || !project || this.review?.proposalId.value != null) {
      return null;
    }
    return pointCanvas(project, anchor.containerId, anchor.x, anchor.y);
  });

  /** The frame's interaction state. */
  private readonly overlays = computed((): Overlays => ({
    draft: this.state.draft.value,
    hoverLock: this.state.hoverLock.value,
    hoverMarking: this.state.hoverMarking.value,
    selection: this.ui.selection.value,
    review: this.reviewCanvas.value,
    arrowDraft: this.state.arrowDraft.value,
    marquee: this.state.marquee.value,
    pressRing: this.state.pressRing.value,
    pins: this.pinPlaces.value,
    pinSelected: selectedThreadId(this.ui),
    draftPin: this.draftPin.value,
    arrivals: this.arrivalMarks.value,
    mentionRings: this.mentionRings.value,
  }));

  /** Frame inputs: project, UI, derived data and viewport. */
  private readonly frame = computed((): Frame => {
    const over = this.overlays.value;
    const mirrored = this.mirrorView.value;
    return {
      project: this.drawnProject.value,
      viewProject: this.viewProject.value,
      mirrors: mirrored?.mirrors,
      // The painted project, not the uncut one: in a gesture preview it is the drawn one, so no second index.
      originals: mirrored
        ? withViewDrawingMode(mirrored.project, this.ui.viewDrawingMode.value)
        : undefined,
      // The store is locked, or the person is in View (stage #3181, decision 12): no handle, no gesture.
      readOnly: editBlocked(this.store, this.ui),
      bitmaps: this.display.images.value,
      preview: this.state.preview.value,
      draft: over.draft,
      // The file drop target or, when dragging a marking, the container that would receive it.
      dropTarget:
        this.dropTarget.value ??
        this.moveTargetFrame.value ??
        this.arrowTargetFrame.value,
      absorb: this.state.absorb.value,
      hoverLock: over.hoverLock,
      hoverMarking: over.hoverMarking,
      tokens: this.tokens.value,
      size: this.view.size.value,
      viewport: this.view.viewport.value,
      selection: over.selection,
      items: this.selectedItems.value,
      // View never draws, even if `ui.mode` is still Draw.
      mode: this.ui.editing.value ? this.ui.mode.value : 'navigate',
      locale: locale.value,
      incomplete: this.derived.incompleteMarkings.value,
      visibility: this.derived.markingVisibility.value,
      resizeAxes: this.derived.resizableAxes.value,
      drawings: this.drawings.value,
      drawn: this.paintedSet.value,
      floating: this.paintedFloating.value,
      review: over.review,
      arrows: this.arrowShapes.value,
      arrowDraft: over.arrowDraft,
      marquee: over.marquee,
      pressRing: over.pressRing,
      filter: this.filterFrame.value,
      pins: over.pins,
      pinSelected: over.pinSelected,
      draftPin: over.draftPin,
      arrivals: over.arrivals,
      mentionRings: over.mentionRings,
      layerMarkers: this.layerMarkerFrame.value,
      quickGhost: this.quickFrame.value,
      removedGhost: this.removedGhost.value,
      removedSelection: this.removedSelection.value,
      wasHere: this.wasHere.value,
    };
  });
  /** Last drawn frame: what has not changed since it is not redrawn. */
  private drawn: Frame | null = null;
  /** Placements of the last frame (with the gesture preview applied). */
  private placements: ReadonlyMap<string, Placement> = new Map();
  private frameRequest: number | null = null;
  private destroyed = false;
  /** Images with a ready bitmap in the last frame and what has already been published on the container. */
  private readyImages = 0;
  private drawnComponents = 0;
  private drawnArrows = 0;
  private drawnDashed = 0;
  private drawnMarkers = '';
  private drawnColored = 0;
  private countedProject: Project | null = null;
  private canvasMarkingCount = 0;
  /** What `publishHostAttributes` last wrote on the host, by attribute (`null`: absent); the DOM is never read back. */
  private readonly published = new Map<string, string | null>();
  /** `data-container-boxes`: stored text and the `containers` array it came from. */
  private boxesText: string | null = null;
  private boxesContainers: readonly ProjectContainer[] | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor(options: CanvasControllerOptions) {
    const { container } = options;
    this.store = options.store;
    this.display = options.display;
    this.ui = options.ui;
    this.derived = options.derived;
    this.viewState = options.view;
    const optional = optionalSources(options);
    this.review = optional.review;
    this.quick = optional.quick;
    this.perspective = optional.perspective;
    this.page = optional.page;
    this.remoteImages = options.remoteImages ?? sharedRemoteImageSource();
    this.packageImages = optional.packageImages;
    this.people = optional.people;
    this.personPhotos = optional.people ? personPhotosOf(optional.people) : null;
    this.mentions = optional.mentions;
    this.onLink = options.onLink ?? null;

    // The drawings measure text with Konva (the layout matches what is painted) and redraw themselves
    // when the measurer changes; the model and the store never import Konva.
    if (textMeasurer.peek() !== konvaMeasurer) textMeasurer.value = konvaMeasurer;

    this.stage = new Konva.Stage({ container, width: 1, height: 1 });
    // The layers' `name` only serves to identify them (test and perf:canvas meters).
    const imageLayer = new Konva.Layer({ listening: false, name: 'images' });
    this.componentGroup = new Konva.Layer({ listening: false, name: 'components' });
    // Arrows and markings share a layer (Konva warns in the console from six): they are
    // redrawn together on every edit, and a `Group` for each keeps the order (arrows underneath).
    const arrowMarkingLayer = new Konva.Layer({ listening: false, name: 'markings' });
    const arrowLayer = new Konva.Group({ listening: false });
    const markingLayer = new Konva.Group({ listening: false });
    arrowMarkingLayer.add(arrowLayer, markingLayer);
    const overlayLayer = new Konva.Layer({ listening: false, name: 'overlay' });
    const floatingTop = new Konva.Layer({ listening: false, name: 'floating' });
    this.stage.add(
      imageLayer,
      this.componentGroup,
      arrowMarkingLayer,
      floatingTop,
      overlayLayer,
    );
    this.layers = {
      images: imageLayer,
      components: this.componentGroup,
      markings: arrowMarkingLayer,
      floating: floatingTop,
      overlay: overlayLayer,
    };
    this.images = new ImageRenderer(imageLayer);
    this.removedRenderer = new RemovedGhostRenderer(
      imageLayer,
      this.componentGroup,
      (parent, onLoaded) => this.newComponentLayer(parent, onLoaded),
    );
    this.componentPalette = this.tokens.peek().component;
    this.componentLayer = this.newComponentLayer(this.componentGroup);
    this.floatingDrawings = new Konva.Group({ listening: false });
    const floatingMarkings = new Konva.Group({ listening: false });
    floatingTop.add(this.floatingDrawings, floatingMarkings);
    this.floatingLayer = this.newComponentLayer(this.floatingDrawings);
    this.markings = new MarkingRenderer(markingLayer, floatingMarkings);
    this.arrows = new ArrowRenderer(arrowLayer);
    this.overlay = new OverlayRenderer(overlayLayer, container);
    // The review marks sit below the overlays (selection, handles).
    const reviewGroup = new Konva.Group({ listening: false });
    overlayLayer.add(reviewGroup);
    reviewGroup.moveToBottom();
    this.reviewLayer = new ReviewRenderer(reviewGroup);
    const pinGroup = new Konva.Group({ listening: false });
    overlayLayer.add(pinGroup);
    this.pinLayer = new CommentPinRenderer(pinGroup);
    // The layer markers sit above the markings and their drawings, below the handles and the pins.
    const markerGroup = new Konva.Group({ listening: false });
    overlayLayer.add(markerGroup);
    markerGroup.moveToBottom();
    this.markerLayer = new LayerMarkerRenderer(markerGroup);
    const mentionGroup = new Konva.Group({ listening: false });
    overlayLayer.add(mentionGroup);
    this.mentionLayer = new MentionRingRenderer(mentionGroup);
    // The arrival band and stamps sit below the overlays, above the review marks.
    const arrivalGroup = new Konva.Group({ listening: false });
    overlayLayer.add(arrivalGroup);
    arrivalGroup.moveToBottom();
    this.arrivalLayer = new ArrivalRenderer(arrivalGroup, () => {
      this.arrivalsStale = true;
      this.requestRender();
    });
    this.noticeLayer = new NoticeRenderer(arrivalGroup);
    // The drag group sits below everything in the layer (arrival band, review marks,
    // pins and handles); on release, the nodes go back to the layers they came from.
    this.dragRoot = new Konva.Group({ listening: false, name: 'drag' });
    const dragGroup = () => {
      const group = new Konva.Group({ listening: false });
      this.dragRoot.add(group);
      return group;
    };
    this.dragGroups = {
      images: dragGroup(),
      components: dragGroup(),
      arrows: dragGroup(),
      markings: dragGroup(),
      floatingComponents: dragGroup(),
      floating: dragGroup(),
    };
    overlayLayer.add(this.dragRoot);
    this.dragRoot.moveToBottom();
    // The quick-review ghost is the lowest group of the layer (stage #1932, decision 9).
    const quickGroup = new Konva.Group({ listening: false, name: 'quick-ghost' });
    overlayLayer.add(quickGroup);
    quickGroup.moveToBottom();
    this.quickRenderer = new QuickGhostRenderer(quickGroup, (parent, onLoaded) =>
      this.newComponentLayer(parent, onLoaded),
    );

    this.view = new ViewportController(
      container,
      () => this.drawnProject.peek(),
      options.view.start,
    );
    const space = watchSpaceKey(() => this.pointer.updateCursor(null));
    this.pointer = new PointerInput({
      container,
      store: this.store,
      actions: options.actions,
      ui: this.ui,
      derived: this.derived,
      viewport: this.view,
      state: this.state,
      spaceDown: space.down,
      project: () => this.hitProject.peek(),
      reviewing: () => this.review?.proposalId.peek() != null,
      perspectiveOpen: () => this.perspective?.openId() != null,
      layerMarkerTitleAt: (c) => {
        const { layerMarkers, project } = this.frame.peek();
        const found = layerMarkerAt(this.markerLayer.places, c, this.view.scale);
        return found && layerMarkers && project
          ? layerMarkerTitle(found.place, found.hit, layerMarkers, project)
          : null;
      },
      layerMarkerAt: (c) => this.layerMarkerTargetAt(c),
      noticeAt: (c) => this.noticeTargetAt(c),
      pinAt: (c) => {
        const { pins, tokens } = this.frame.peek();
        return pinHit(pins, c, this.view.scale, tokens.pin);
      },
      containerTitles: () => this.images.titleRects(),
      removedHits: () => this.removedHits.peek(),
      openPageId: () => this.page?.id.value,
      linkAt: (c) =>
        linkUnder(
          this.hitProject.peek(),
          this.drawings.peek(),
          this.selectedItems.peek(),
          c,
        ),
      openLink: (href) => this.onLink?.(href),
    });

    this.cleanups.push(
      this.pointer.bind(),
      space.dispose,
      this.view.observe(),
      watchTheme(() => (this.tokens.value = readCanvasTokens())),
      effect(() => this.loadBitmaps()),
      // The profile photos that pins may show: decoded once each, closed when they change or leave.
      effect(() => this.syncAvatars()),
      // A remote image that finishes (or fails, or leaves the cache): redoes only its markings, in a
      // single frame (`requestRender` coalesces several in the same frame).
      this.remoteImages.subscribe((url) => {
        if (this.destroyed) return;
        this.changedImageUrls.add(url);
        this.requestRender();
      }),
      // A package image that finishes decoding (or fails): redoes only the markings that cite it.
      this.packageImages?.subscribe((key) => {
        if (this.destroyed) return;
        this.changedPackageKeys.add(key);
        this.requestRender();
      }) ?? (() => undefined),
      // A person's photo arrives, changes or goes away: redoes only the markings whose chips cite them.
      this.personPhotos?.subscribe((id) => {
        if (this.destroyed) return;
        this.changedPackageKeys.add(personPhotoKey(id));
        this.requestRender();
      }) ?? (() => undefined),
      // Consent or a switch changed: all markings with a remote image are redone.
      effect(() => {
        void this.remoteImages.gate.value;
        this.allImagesChanged = true;
        this.requestRender();
      }),
      // The effect only schedules: several changes in the same frame produce a single drawing.
      effect(() => {
        void this.frame.value;
        this.requestRender();
      }),
      // Releasing without changing anything does not change the frame, but the drag group's nodes need to go back.
      effect(() => {
        void this.store.gestureActive.value;
        this.requestRender();
      }),
      // A pan or a zoom closes the layer marker's popover (stage #5127, LM6, decision 34); a write that leaves the
      // viewport as it was does not.
      effect(() => {
        const v = this.view.viewport.value;
        const last = this.popoverViewport;
        this.popoverViewport = v;
        const same = last && last.x === v.x && last.y === v.y && last.scale === v.scale;
        if (!same && this.ui.layerMarkerPopover.peek() !== null) {
          this.ui.layerMarkerPopover.value = null;
        }
      }),
      // Mirrors the viewport to the interface (status bar, minimap, zoom field).
      effect(() => {
        this.viewState.viewport.value = this.view.viewport.value;
        this.viewState.size.value = this.view.size.value;
      }),
      effect(() => {
        // Project in view, without the gesture preview: a gesture in progress does not redo the
        // minimap on every frame; in the Proposed view, the preview's images.
        const shown =
          this.review?.derived.shownProject.value ??
          projectInPerspective(
            this.store.committed.value,
            this.perspective?.id.value ?? null,
            this.page?.id.value,
          );
        this.viewState.bounds.value = imagesBounds(
          shown?.containers ?? [],
          shown?.markings,
        );
      }),
      this.watchPage(container),
      this.watchReviewView(container),
      this.watchCursor(),
      () => {
        if (this.frameRequest !== null) cancelFrame(this.frameRequest);
        this.frameRequest = null;
        if (this.cursorRequest !== null) cancelFrame(this.cursorRequest);
        this.cursorRequest = null;
      },
    );
  }

  /** Publishes the review's canvas view on the host (`data-review-view`; absent outside the review). */
  private watchReviewView(host: HTMLElement): () => void {
    const review = this.review;
    if (review === null) return () => undefined;
    return effect(() => {
      setDataAttr(
        host,
        'reviewView',
        review.proposalId.value === null ? null : review.view.value,
      );
    });
  }

  /**
   * Publishes the open page on the host (`data-page`) and, when it changes, fits the new page's
   * content (the project only depends on the page: pan and zoom never come through here).
   */
  private watchPage(host: HTMLElement): () => void {
    const page = this.page;
    if (page === null) return () => undefined;
    let first = true;
    return effect(() => {
      host.dataset.page = page.id.value;
      if (first) {
        first = false;
        return;
      }
      untracked(() => this.view.fitAll());
    });
  }

  /** Fits all the images (or a default area, with the empty canvas). */
  fitAll(): void {
    this.view.fitAll();
  }

  /**
   * Fits all the selected items (zoom and center), with `fitAll`'s margin. It only touches the
   * view: with no selection, it does nothing.
   */
  fitSelection(): void {
    const bounds = selectionCanvasBounds(
      this.drawnProject.peek(),
      peekSelectedItems(this.ui),
    );
    if (bounds) {
      this.view.fitTo(bounds, MINIMAP_RESERVE);
      return;
    }
    // A removed item seen in the review's After view: frame where it was.
    const gone = this.wasHere.peek();
    if (gone) this.view.fitTo(gone);
  }

  /** Applies zoom `factor` at the center of the visible area (zoom field and shortcuts). */
  zoomBy(factor: number): void {
    const size = this.view.size.peek();
    this.view.zoomAt({ x: size.width / 2, y: size.height / 2 }, factor);
  }

  /** Goes to an exact zoom (1 = 100%), keeping the center of the visible area. */
  zoomTo(scale: number): void {
    const current = this.view.scale;
    if (current > 0) this.zoomBy(clampZoom(scale) / current);
  }

  /** Centers the view on a canvas point (minimap click). */
  centerOnPoint(point: Point): void {
    this.view.centerOnPoint(point);
  }

  /** Centers the canvas on the selected item (adjusting the zoom if it is too large or too small). */
  centerSelection(): void {
    this.view.measure(); // The canvas may have just reappeared (the Canvas tab is chosen again).
    const project = this.drawnProject.peek();
    const selected = resolveSelection(project, this.ui.selection.peek());
    if (!selected) {
      const gone = this.removedSelection.peek() ?? this.wasHere.peek();
      if (gone) this.view.centerOn(gone);
      return;
    }
    if (!project) return;
    if (selected.kind === 'arrow') {
      // The arrow is fitted by its stroke box (the curve included).
      const shape = arrowShape(project, selected.arrow);
      if (shape) this.view.centerOn(shape.bounds);
      return;
    }
    this.view.centerOn(
      selected.kind === 'marking'
        ? markingCanvasRect(selected.space.placement, selected.marking.rect)
        : imageCanvasRect(selected.image, selected.image.placement),
    );
  }

  /** If the selection is outside the visible area, does the minimal pan to it (without changing the zoom). */
  revealSelection(): void {
    this.view.measure();
    const project = this.drawnProject.peek();
    const selected = resolveSelection(project, this.ui.selection.peek());
    if (project && selected?.kind === 'arrow') {
      const shape = arrowShape(project, selected.arrow);
      if (shape) this.view.reveal(shape.bounds);
      return;
    }
    if (!selected) {
      const gone = this.removedSelection.peek() ?? this.wasHere.peek();
      if (gone) this.view.reveal(gone);
      return;
    }
    if (selected.kind === 'image') {
      this.view.reveal(imageCanvasRect(selected.image, selected.image.placement));
      return;
    }
    if (selected.kind !== 'marking') return;
    this.view.reveal(markingCanvasRect(selected.space.placement, selected.marking.rect));
  }

  /** Canvas point (canvas units) under a page screen coordinate. */
  canvasPointAt(clientX: number, clientY: number): Point {
    return this.view.toCanvas(this.view.screenPoint({ clientX, clientY }));
  }

  /** Center of the visible area, in canvas units. */
  viewportCenter(): Point {
    return this.view.center();
  }

  /** Id of the image under a page screen coordinate, or `null` in an empty area. */
  imageIdAt(clientX: number, clientY: number): string | null {
    const images = this.hitProject.peek()?.containers ?? [];
    return imageAt(images, this.canvasPointAt(clientX, clientY))?.id ?? null;
  }

  /** Highlights the target of a drag-and-drop (`null` removes the highlight). */
  setDropTarget(target: DropTarget): void {
    this.dropTarget.value = target;
  }

  /** A pointer gesture is in progress (the keyboard arrows wait). */
  isInteracting(): boolean {
    return this.pointer.isInteracting();
  }

  /** Cancels the move/resize/draw gesture in progress. `true` if there was one. */
  cancelInteraction(): boolean {
    return this.pointer.cancelInteraction();
  }

  destroy(): void {
    this.destroyed = true;
    this.pointer.destroy();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.componentLayer.destroy();
    this.floatingLayer.destroy();
    this.quickRenderer.destroy();
    this.removedRenderer.destroy();
    this.viewState.quickReviewBox.value = null;
    this.arrivalLayer.destroy();
    this.arrows.destroy();
    this.markings.destroy();
    this.stage.destroy();
    // After the stage: no node can draw a closed bitmap.
    this.avatars.close();
  }

  private newComponentLayer(
    parent: Konva.Group | Konva.Layer,
    onLoaded?: () => void,
  ): ComponentLayerRenderer {
    return new ComponentLayerRenderer(parent, {
      placeholder: this.componentPalette,
      // An embedded image finished loading: asks for a frame (the node is already updated).
      onImageLoaded: () => {
        onLoaded?.();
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

  /**
   * Mouse cursor in image pixels (B8): the event only stores the point and schedules a
   * frame, so moving the mouse does not write signals more than once per frame.
   */
  private watchCursor(): () => void {
    const container = this.stage.container();
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      this.cursorPoint = { x: e.clientX, y: e.clientY };
      this.requestCursor();
    };
    const onLeave = () => {
      this.cursorPoint = null;
      this.requestCursor();
    };
    // A finger has no hover: its press shows the same feedback (padlock, border) while it is down.
    const onPress = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      this.updateHover(this.hitProject.peek(), this.canvasPointAt(e.clientX, e.clientY));
    };
    const onRelease = (e: PointerEvent) => {
      if (e.pointerType === 'touch') this.updateHover(this.hitProject.peek(), null);
    };
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerleave', onLeave);
    container.addEventListener('pointerdown', onPress);
    container.addEventListener('pointerup', onRelease);
    container.addEventListener('pointercancel', onRelease);
    return () => {
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerleave', onLeave);
      container.removeEventListener('pointerdown', onPress);
      container.removeEventListener('pointerup', onRelease);
      container.removeEventListener('pointercancel', onRelease);
    };
  }

  private requestCursor(): void {
    if (this.cursorRequest !== null) return;
    this.cursorRequest = requestFrame(() => {
      this.cursorRequest = null;
      const point = this.cursorPoint;
      // The drawn project: in the Proposed view, the image that only exists in the proposal also
      // gives coordinates (phase 8.2, P1).
      const project = this.drawnProject.peek();
      const canvas = point && this.canvasPointAt(point.x, point.y);
      const image = canvas && imageAt(project?.containers ?? [], canvas);
      const pixel = image && canvasToImagePixel(image.placement, canvas);
      const next =
        image && pixel
          ? { containerId: image.id, x: Math.floor(pixel.x), y: Math.floor(pixel.y) }
          : null;
      if (!sameCursor(this.viewState.cursor.peek(), next)) {
        this.viewState.cursor.value = next;
      }
      this.updateHover(this.hitProject.peek(), canvas);
    });
  }

  /**
   * Item under the mouse for the padlock and for the border of drawn markings: the first of the touch
   * chain (the floating one, the innermost marking, the container, the canvas markings). It only
   * writes the signals when the result changes, and nothing is computed without locked items or
   * drawn markings.
   */
  private updateHover(project: Project | null, canvas: Point | null): void {
    const locks = this.derived.hasLocks.peek();
    const drawn = this.derived.drawnMarkings.peek();
    let lock: HoverLock | null = null;
    let marking: string | null = null;
    if (project && canvas && (locks || drawn.size > 0)) {
      const top = hitChain(
        project,
        this.derived.markingVisibility.peek(),
        canvas,
        undefined,
        this.images.titleRects(),
      )[0];
      if (top?.kind === 'marking') {
        if (locks && isMarkingGeometryLocked(project, top.id)) {
          lock = { kind: 'marking', id: top.id };
        }
        if (drawn.has(top.id)) marking = top.id;
      } else if (top && locks && !canEditImagePlacement(project, top.id)) {
        lock = { kind: 'image', id: top.id };
      }
    }
    const current = this.state.hoverLock.peek();
    if (current?.id !== lock?.id || current?.kind !== lock?.kind) {
      this.state.hoverLock.value = lock;
    }
    if (this.state.hoverMarking.peek() !== marking)
      this.state.hoverMarking.value = marking;
  }

  /**
   * The files of the project's images and, in the review, of the new or replaced ones waiting in
   * `proposals/`. A container without a file (background) has no bitmap. Returns the same list while the
   * content is equal: a gesture step does not change the files and does not retrigger `loadBitmaps`.
   */
  private readonly bitmapFiles = computed((): ReadonlySet<string> => {
    const files = new Set<string>();
    addFiles(files, this.store.project.value?.containers);
    addFiles(files, this.drawnProject.value?.containers);
    // A mirror's original off the drawn page may have its file only in the proposal.
    addFiles(files, this.mirrorView.value?.project.containers);
    if (this.lastBitmapFiles && sameSet(this.lastBitmapFiles, files)) {
      return this.lastBitmapFiles;
    }
    this.lastBitmapFiles = files;
    return files;
  });
  private lastBitmapFiles: ReadonlySet<string> | null = null;

  private loadBitmaps(): void {
    const files = this.bitmapFiles.value;
    untracked(() => {
      for (const file of files) this.display.ensure(file);
      // Files that left the project (deleted or replaced image) do not stay in memory.
      this.display.retain(files);
    });
  }

  /** Brings the face bitmaps to the people's photos (the store's URL is the key: it changes with the bytes). */
  private syncAvatars(): void {
    const people = this.people;
    const photos = people
      ? people.list.value.flatMap((person) => {
          const key = person.photo === null ? null : people.photoUrl(person.id);
          const blob = key === null ? null : people.photoBlob(person.id);
          return key !== null && blob !== null ? [{ id: person.id, key, blob }] : [];
        })
      : [];
    untracked(() => this.avatars.sync(photos));
  }

  private requestRender(): void {
    if (this.frameRequest !== null) return;
    this.frameRequest = requestFrame(() => {
      this.frameRequest = null;
      // Preact removes the editor's DOM before it runs the effect that destroys the controller, and a
      // frame already requested falls in between: a host that left the document has nothing to show, and
      // its images may be the ones a display just closed (#5670). The app never moves a host: it unmounts it.
      if (!this.stage.container().isConnected) return;
      this.render(this.frame.peek());
    });
  }

  /**
   * Draws the frame. Pan and zoom only change the viewport: the images are redone only
   * when the scale changes (thicknesses and texts), and the markings reuse the derived
   * data and the cards; only the cut of the visible part is redone.
   *
   * Dirty layers: each renderer says whether it touched any node (or only runs when its frame
   * changed) and the frame redraws only the layers so marked (`dirty`), with `layer.batchDraw()`.
   * Pan, zoom and size changes dirty all of them (the transform belongs to the stage). Konva also
   * schedules the drawing of the layer of a node whose attribute changed; the explicit mark covers what it
   * does not see (the arrows' path, which comes from data and not from attributes).
   */
  private render(frame: Frame): void {
    const last = this.drawn;
    this.drawn = frame;
    const { size, viewport: v } = frame;
    const scaleChanged = last?.viewport.scale !== v.scale;
    // Taking nodes to or returning them from the drag group: all renderers go through the frame.
    const dragChanged = this.syncDrag(frame, last);

    this.stage.size({ width: Math.max(1, size.width), height: Math.max(1, size.height) });
    // Position and scale in a single call: Konva groups the transform attributes in one
    // cascade. Each separate attribute (`scale()` alone is two) clears the transform cache of
    // every node on the stage and fires `absoluteTransformChange` on them.
    this.stage.setAttrs({ x: v.x, y: v.y, scaleX: v.scale, scaleY: v.scale });

    // Pan, zoom and size touch the stage's transform: all layers redraw.
    const moved = last === null || last.viewport !== v || last.size !== size;
    this.refreshRemoteImages();
    this.refreshPackageImages();

    let placementsChanged = last === null;
    if (scaleChanged || dragChanged || !sameFrame(last, frame, IMAGE_KEYS)) {
      const next = this.images.render(frame);
      this.mark(this.layers.images, this.images.changed);
      this.mark(this.layers.overlay, this.images.draggedChanged);
      placementsChanged ||= !samePlacements(this.placements, next);
      this.placements = next;
      this.readyImages =
        frame.project?.containers.filter((i) => {
          const file = shownFileOf(i, frame);
          return file === null || frame.bitmaps.get(file)?.status === 'ready';
        }).length ?? 0;
    }
    // The component drawings are only redone when they, the visible set, the image positions
    // or the theme change.
    if (placementsChanged || dragChanged || !sameFrame(last, frame, COMPONENT_KEYS)) {
      this.renderComponents(frame);
    } else if (moved) {
      // Pan and zoom: the drawing is born on demand (only on screen) and hides outside it.
      const area = visibleArea(size, v);
      this.mark(this.layers.components, this.componentLayer.reveal(area, v.scale));
      this.mark(this.layers.floating, this.floatingLayer.reveal(area, v.scale));
    }
    // The screen-pixel drawings (`screen`) only readjust scale and position with the zoom.
    if (scaleChanged) {
      this.mark(this.layers.components, this.componentLayer.setZoom(v.scale));
      this.mark(this.layers.floating, this.floatingLayer.setZoom(v.scale));
    }
    // The arrows are only redone with them, the theme or the zoom (thickness and tip are screen-based), and with
    // what decides each one's level of detail: the selection and the mouse. On pan, only the visible
    // area is checked (`reveal`), as in the component drawings.
    if (scaleChanged || dragChanged || !sameFrame(last, frame, ARROW_KEYS)) {
      this.updateArrows(this.arrows.render(frame, this.placements));
    } else if (moved || placementsChanged) {
      this.updateArrows(this.arrows.reveal(frame, this.placements));
    }
    const marked = this.markings.render(frame, this.placements);
    this.mark(this.layers.markings, marked.main);
    this.mark(this.layers.floating, marked.floating);
    this.mark(this.layers.overlay, marked.drag);
    // The component drawings that move also stay in the drag group.
    this.mark(this.layers.overlay, this.componentLayer.takeDragChanged());
    this.mark(this.layers.overlay, this.floatingLayer.takeDragChanged());
    // The ghost group stays the lowest (index 0), the drag group right above it.
    if (this.drag !== EMPTY_DRAG && this.dragRoot.zIndex() !== 1) this.dragRoot.zIndex(1);
    this.renderOverlayMarks(frame, last, moved || placementsChanged);
    this.renderQuickGhost(frame, last, placementsChanged, scaleChanged);
    this.renderRemovedGhost(frame, last, placementsChanged || scaleChanged, moved);
    // The name label anchors to the visible part: follows pan and screen size;
    // and shifts away from the parent's label, which changes with the semantic zoom and the visible layers.
    const viewMoved =
      last?.viewport !== v || last?.size !== size || !sameFrame(last, frame, LABEL_KEYS);
    if (
      scaleChanged ||
      !sameFrame(last, frame, OVERLAY_KEYS) ||
      (viewMoved && this.overlay.followsView)
    ) {
      this.dirty.add(this.layers.overlay);
      this.overlay.render(frame, this.placements, this.markings.headers);
    }
    this.drawDirtyLayers(moved);
    this.refreshContainerBoxes(frame, placementsChanged);
    this.publishHostAttributes(frame, v);
    this.publishQuickBox(frame);
  }

  /**
   * The text of `data-container-boxes` (drawn placements): only redone with another placement or
   * another `containers` array in the drawn project (a resized container changes the width without
   * changing the placement); pan and zoom do not go through here.
   */
  private refreshContainerBoxes(frame: Frame, placementsChanged: boolean): void {
    const containers = frame.project?.containers ?? null;
    if (!placementsChanged && containers === this.boxesContainers) return;
    this.boxesContainers = containers;
    const text = containers ? formatContainerBoxes(containers, this.placements) : null;
    if (text === this.boxesText) return;
    this.boxesText = text;
  }

  /** The text of `data-arrow-handles`: only with a drawn arrow as the primary selection. */
  private arrowHandlesText(frame: Frame): string | null {
    const selection = frame.selection;
    if (selection?.kind !== 'arrow') return null;
    const shape = frame.arrows.find((s) => s.arrow.id === selection.id);
    return shape ? formatArrowHandles(shape, frame.viewport) : null;
  }

  /**
   * The host's `data-*` attributes (read-only, so e2e tests wait for the frame instead of a fixed
   * time): framing, images with a bitmap, drawn counts, view, selection box,
   * `data-selection`, `data-arrow-handles` and `data-container-boxes`. The DOM is only touched
   * for the attributes whose text changed since the last write (a pan or zoom frame only rewrites
   * `data-viewport` and `data-selection-box`); a `null` text removes the attribute.
   */
  private publishHostAttributes(frame: Frame, v: Viewport): void {
    const canvasMarkings = this.countCanvasMarkings(frame.project);
    const componentImages =
      this.componentLayer.imageCount + this.floatingLayer.imageCount;
    const pins = this.pinLayer.size;
    const pinStates = this.pinLayer.states.join(',');
    const pinFaces = this.pinLayer.faces;
    const host = this.stage.container();
    const selectionBox = formatSelectionBox(
      selectionScreenBox(frame.project, frame.selection, this.placements, v),
    );
    const texts: [string, string | null][] = [
      ['viewport', formatViewport(v)],
      ['selectionBox', selectionBox],
      ['selection', formatSelection(frame.project, frame.selection)],
      ['arrowHandles', this.arrowHandlesText(frame)],
      ['containerBoxes', this.boxesText],
      ['editing', String(this.ui.editing.peek())],
      ['fits', String(this.view.fits)],
      ['images', String(this.readyImages)],
      ['components', String(this.drawnComponents)],
      ['canvasMarkings', String(canvasMarkings)],
      // The mention chips of the component drawings, and how many show a photo (stage #4537, C3).
      [
        'mentionChips',
        String(
          this.componentLayer.mentionChipCount + this.floatingLayer.mentionChipCount,
        ),
      ],
      [
        'mentionPhotos',
        String(
          this.componentLayer.mentionPhotoCount + this.floatingLayer.mentionPhotoCount,
        ),
      ],
      ['arrows', String(this.drawnArrows)],
      ['arrowsDashed', String(this.drawnDashed)],
      ['arrowsMarkers', this.drawnMarkers],
      ['arrowsColored', String(this.drawnColored)],
      // The link boxes of the selected marking's drawing (stage #4150, RN4); 0 without a single selected marking.
      [
        'drawingLinks',
        String(
          selectedLinkCount(frame.project, frame.drawings, this.selectedItems.peek()),
        ),
      ],
      ['drawnMarkings', String(this.markings.shown)],
      ['componentImages', String(componentImages)],
      ['pins', String(pins)],
      ['pinStates', pinStates],
      ['pinFaces', String(pinFaces)],
      ['mentionRings', String(this.mentionLayer.size)],
      ['notices', formatNotices(this.noticeLayer.places, v)],
      ['layerMarkers', String(this.markerLayer.size)],
      ['layerMarkerBoxes', formatLayerMarkerBoxes(this.markerLayer.places, v)],
      ['quickReview', quickReviewText(frame)],
      // The removed ones drawn faded in view (Both); absent outside the review.
      ['reviewRemoved', frame.review ? String(this.reviewLayer.removedShown) : null],
      // Where a removed selected item was (After view): its screen box; absent with no outline.
      ['wasHere', formatSelectionBox(rectScreenBox(frame.wasHere ?? null, v))],
    ];
    for (const [key, text] of texts) {
      if (this.published.get(key) === text) continue;
      this.published.set(key, text);
      setDataAttr(host, key, text);
    }
  }

  /**
   * Gesture in progress: what the preview moves (compared with the drawn project from before the gesture) goes
   * to the drag group; on release or cancel, everything goes back. Returns `true` when the set
   * changed (took new nodes or returned all of them), so the frame goes through all the renderers.
   * Membership and the final position remain the model's: here we only decide where the node sits.
   */
  private syncDrag(frame: Frame, last: Frame | null): boolean {
    if (!this.store.gestureActive.peek()) {
      this.dragBase = null;
      if (this.drag === EMPTY_DRAG) return false;
      this.drag = EMPTY_DRAG;
      this.applyDrag(EMPTY_DRAG);
      return true;
    }
    this.dragBase ??= last?.project ?? frame.project;
    const found = dragSetOf(
      this.dragBase,
      frame.project,
      frame.preview?.containerId ?? null,
    );
    const next = mergeDrag(this.drag, found);
    if (next === this.drag) return false;
    this.drag = next;
    this.applyDrag(next);
    return true;
  }

  /** Tells each renderer which nodes stay in the drag group (the empty set returns everything). */
  private applyDrag(set: DragSet): void {
    const on = set !== EMPTY_DRAG;
    const groups = this.dragGroups;
    this.images.setDragged(on ? set.containers : null, groups.images);
    const containers = on ? set.containers : null;
    const markings = on ? set.markings : null;
    this.componentLayer.setDragged(markings, groups.components, containers);
    this.floatingLayer.setDragged(markings, groups.floatingComponents, containers);
    this.markings.setDragged(on ? set.markings : null, {
      main: groups.markings,
      floating: groups.floating,
    });
    this.arrows.setDragged(on ? set.arrows : null, groups.arrows);
  }

  /** Marks the layers the arrows touched and stores how many are painted and how many are dashed (`data-arrows`, `data-arrows-dashed`). */
  private updateArrows(changes: ArrowChanges): void {
    this.mark(this.layers.markings, changes.main);
    this.mark(this.layers.overlay, changes.drag);
    this.drawnArrows = this.arrows.painted;
    this.drawnDashed = this.arrows.dashed;
    this.drawnMarkers = this.arrows.markers;
    this.drawnColored = this.arrows.colored;
  }

  /** Dirties the layer if the renderer touched any of its nodes. */
  private mark(layer: Konva.Layer, changed: boolean): void {
    if (changed) this.dirty.add(layer);
  }

  /**
   * The review marks, the pins and the arrival marks (overlays layer): only redone
   * when their data, the screen or the image positions changed.
   */
  private renderOverlayMarks(frame: Frame, last: Frame | null, stale: boolean): void {
    const redo = (keys: readonly (keyof Frame)[]) =>
      stale || !sameFrame(last, frame, keys);
    // The review labels sit around the name headers: they are placed again when a header moved.
    const headers = this.markings.headersRevision;
    if (redo(REVIEW_KEYS) || headers !== this.labelsRevision) {
      this.labelsRevision = headers;
      this.reviewLayer.render(frame, this.placements, this.markings);
      this.dirty.add(this.layers.overlay);
    }
    if (redo(MENTION_KEYS)) {
      this.mentionLayer.render(frame, this.placements);
      this.dirty.add(this.layers.overlay);
    }
    if (redo(MARKER_KEYS)) {
      this.markerLayer.render(frame, this.placements);
      this.dirty.add(this.layers.overlay);
    }
    if (redo(PIN_KEYS)) {
      this.pinLayer.render(frame);
      this.dirty.add(this.layers.overlay);
    }
    // The pin nodes now hold the current bitmaps: the replaced ones can be closed.
    this.avatars.flushRetired();
    this.personPhotos?.flushRetired();
    if (redo(ARRIVAL_KEYS) || this.arrivalsStale) {
      this.arrivalsStale = false;
      const context = this.arrivalLayer.render(frame);
      this.noticeLayer.render(frame, canvasNotices(frame.arrivals ?? null), context);
      this.dirty.add(this.layers.overlay);
    }
  }

  /**
   * The quick-review ghost (overlays layer): only redone when its data, the theme, the image
   * positions or the zoom scale change; pan and unrelated edits never reach the cache.
   */
  private renderQuickGhost(
    frame: Frame,
    last: Frame | null,
    placementsChanged: boolean,
    scaleChanged: boolean,
  ): void {
    const redo =
      placementsChanged ||
      scaleChanged ||
      this.quickRenderer.isStale ||
      !sameFrame(last, frame, QUICK_KEYS);
    if (!redo) return;
    if (this.quickRenderer.render(frame, this.placements, placementsChanged)) {
      this.dirty.add(this.layers.overlay);
    }
  }

  /**
   * The faded layer of what leaves (Both): redone when its data, the theme, the images, the image
   * positions or the zoom scale change; a pan only reveals the drawings that come on screen.
   */
  private renderRemovedGhost(
    frame: Frame,
    last: Frame | null,
    placementsOrScaleChanged: boolean,
    moved: boolean,
  ): void {
    const redo =
      placementsOrScaleChanged ||
      this.removedRenderer.isStale ||
      !sameFrame(last, frame, REMOVED_KEYS);
    if (redo) {
      const touched = this.removedRenderer.render(frame, this.placements);
      this.mark(this.layers.components, touched);
      this.mark(this.layers.images, touched);
    } else if (moved) {
      const area = visibleArea(frame.size, frame.viewport);
      this.mark(
        this.layers.components,
        this.removedRenderer.reveal(area, frame.viewport.scale),
      );
    }
  }

  /** The ghost's box in CSS px for the bar; written only when it changes, `null` without a quick review. */
  private publishQuickBox(frame: Frame): void {
    const box = quickBoxCss(frame.quickGhost?.ghost.box ?? null, frame.viewport);
    if (!sameRect(this.viewState.quickReviewBox.peek(), box)) {
      this.viewState.quickReviewBox.value = box;
    }
  }

  /** Draws the frame: the whole stage if it moved, otherwise only the dirty layers. */
  private drawDirtyLayers(all: boolean): void {
    if (all) this.stage.batchDraw();
    else for (const layer of this.dirty) layer.batchDraw();
    this.dirty.clear();
  }

  /** Redoes the markings whose package images finished since the last frame. */
  private refreshPackageImages(): void {
    if (this.changedPackageKeys.size === 0) return;
    const keys = new Set(this.changedPackageKeys);
    this.changedPackageKeys.clear();
    this.mark(this.layers.components, this.componentLayer.refreshPackageImages(keys));
    this.mark(this.layers.floating, this.floatingLayer.refreshPackageImages(keys));
    this.mark(this.layers.components, this.removedRenderer.refreshPackageImages(keys));
    this.quickRenderer.refreshPackageImages(keys);
  }

  /** Redoes the markings whose remote images changed since the last frame. */
  private refreshRemoteImages(): void {
    if (!this.allImagesChanged && this.changedImageUrls.size === 0) return;
    const urls = this.allImagesChanged ? null : new Set(this.changedImageUrls);
    this.allImagesChanged = false;
    this.changedImageUrls.clear();
    this.mark(this.layers.components, this.componentLayer.refreshImages(urls));
    this.mark(this.layers.floating, this.floatingLayer.refreshImages(urls));
    this.mark(this.layers.components, this.removedRenderer.refreshImages(urls));
    this.quickRenderer.refreshImages(urls);
  }

  /** How many canvas markings (without a container) the frame has; recounted only when the project changes. */
  private countCanvasMarkings(project: Project | null): number {
    if (this.countedProject !== project) {
      this.countedProject = project;
      this.canvasMarkingCount =
        project?.markings.filter((m) => m.containerId === null).length ?? 0;
    }
    return this.canvasMarkingCount;
  }

  /**
   * Draws the components of the markings in view (one node per marking; only the changed one is redone).
   * The floating ones go to the top layer, above the borders of the other markings.
   */
  private renderComponents(frame: Frame): void {
    if (frame.tokens.component !== this.componentPalette) {
      // The placeholder colors are fixed when the drawing is mounted: new theme, new drawings.
      this.componentLayer.destroy();
      this.floatingLayer.destroy();
      this.dirty.add(this.layers.components);
      this.dirty.add(this.layers.floating);
      this.componentPalette = frame.tokens.component;
      this.componentLayer = this.newComponentLayer(this.componentGroup);
      this.floatingLayer = this.newComponentLayer(this.floatingDrawings);
      this.applyDrag(this.drag);
    }
    const { drawn, floating, mirrors = NO_MIRRORS } = frame;
    this.componentLayer.setMirrors(mirrors);
    this.floatingLayer.setMirrors(mirrors);
    const zoom = frame.viewport.scale;
    const area = visibleArea(frame.size, frame.viewport);
    this.mark(
      this.layers.components,
      this.componentLayer.render(
        frame.drawings,
        (drawing) => drawn.has(drawing.markingId) && !floating.has(drawing.markingId),
        this.placements,
        zoom,
        area,
      ),
    );
    this.mark(
      this.layers.floating,
      this.floatingLayer.render(
        frame.drawings,
        (drawing) => drawn.has(drawing.markingId) && floating.has(drawing.markingId),
        this.placements,
        zoom,
        area,
      ),
    );
    this.drawnComponents = this.componentLayer.size + this.floatingLayer.size;
  }
}
