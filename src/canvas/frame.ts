// Inputs of a canvas frame and the interaction state that the pointer input writes
// and the renderers read. No Konva: only types and pure functions.
import { signal, type Signal } from '@preact/signals';
import type {
  ComponentDrawings,
  MarkingVisibility,
  Placement,
  PersonColor,
  Project,
  Rect,
  ResizeAxes,
} from '../model';
import type { DisplayImage } from '../store/displayImages';
import type { Locale } from '../store/settings';
import type { EditorMode, Selection, SelectionItem } from '../store/ui';
import type { ArrowShape } from './arrowGeometry';
import type { ArrivalMarks } from './arrivals';
import type { PinPlace } from './commentPins';
import type { LayerMarkerFrame } from './layerMarkers';
import type { QuickGhost } from './quickGhost';
import type { DropLine, StructuralTarget } from './structuralDrop';
import type { ReviewCanvas } from './reviewMarks';
import type { CanvasTokens } from './theme';
import type { Point, Size, Viewport } from './viewport';

/** Position shown during an image gesture (follows the finger, even if invalid). */
export interface ImagePreview {
  readonly containerId: string;
  readonly placement: Placement;
  readonly valid: boolean;
}

/** Target of a file drag-and-drop: empty area or an image (it will be replaced). */
export type DropTarget = {
  readonly containerId: string | null;
  /** Marking (component with a slot) that would receive the item: its rectangle lights up. */
  readonly markingId?: string;
  /**
   * The slot of `markingId` that would receive the item (stage #3087, decision 12): `box` (canvas units) lights
   * up instead of the marking's rectangle, and `insertAt` is the position among the slot's other children.
   */
  readonly slot?: string;
  readonly insertAt?: number;
  readonly box?: Rect;
  /** The insertion line at `insertAt`, in canvas units; `null` in a slot with no order. */
  readonly line?: DropLine | null;
} | null;

/** Locked item under the mouse: gets the padlock badge while the cursor is on it. */
export interface HoverLock {
  readonly kind: 'image' | 'marking';
  readonly id: string;
}

/**
 * Rectangle being drawn (Draw mode): in container pixels, or in canvas units
 * (`containerId` null) when the drawing started in the empty space.
 */
export interface Draft {
  readonly containerId: string | null;
  readonly rect: Rect;
}

/**
 * Arrow gesture in progress (ME4): the provisional line (create from the link handle, or drag an
 * end that is not yet over a marking, in canvas units) and the marking that would receive the
 * end if the pointer were released now (lights up like the drop target).
 */
export interface ArrowDraft {
  readonly line: { readonly from: Point; readonly to: Point } | null;
  readonly target: string | null;
}

/** Transient gesture state: written by the input, drawn in the overlays. */
export interface InteractionState {
  readonly preview: Signal<ImagePreview | null>;
  readonly draft: Signal<Draft | null>;
  /** Marking (or image) with locked geometry under the mouse; `null` if there is none or it is free. */
  readonly hoverLock: Signal<HoverLock | null>;
  /**
   * Drawn marking (with a visible component) under the mouse, so the border shows; `null` if the
   * mouse is outside them. Only written when it changes and only while there are drawn markings.
   */
  readonly hoverMarking: Signal<string | null>;
  /**
   * Container that would keep the dragged marking if it were dropped now (it contains it or receives
   * it by snapping), when it is a different one than the origin: lights up like the file drop target.
   */
  readonly moveTarget: Signal<string | null>;
  /**
   * Where a dragged **materialized** marking would be put if released now (stage #3087, decision 12): the slot
   * with the insertion line, or the observation marking that would hold it; `null` when over nothing (it would
   * be loose). Lights up in place of the container snap.
   */
  readonly moveStructure: Signal<StructuralTarget>;
  /**
   * Items that would be absorbed if the drawing or the resize ended now (they light up),
   * in canvas units. Written only when it changes.
   */
  readonly absorb: Signal<readonly Rect[]>;
  /** Arrow gesture in progress (creating or swapping an end); `null` outside it. */
  readonly arrowDraft: Signal<ArrowDraft | null>;
  /** Rectangle of the Shift+drag selection (canvas); `null` outside the gesture. */
  readonly marquee: Signal<Rect | null>;
  /** Where a finger's long press was recognized (canvas); `null` outside the held press. */
  readonly pressRing: Signal<Point | null>;
}

/** Empty interaction signals (the canvas and the tests build the state from here). */
export function createInteractionState(): InteractionState {
  return {
    preview: signal<ImagePreview | null>(null),
    draft: signal<Draft | null>(null),
    hoverLock: signal<HoverLock | null>(null),
    hoverMarking: signal<string | null>(null),
    moveTarget: signal<string | null>(null),
    moveStructure: signal<StructuralTarget>(null),
    absorb: signal<readonly Rect[]>([]),
    arrowDraft: signal<ArrowDraft | null>(null),
    marquee: signal<Rect | null>(null),
    pressRing: signal<Point | null>(null),
  };
}

/**
 * What the canvas filter shows (`CanvasFilter` without the specializations whose drawings are
 * unchecked, which already arrive filtered in `drawn`). The same in View and in Edit.
 */
export interface CanvasFilterFrame {
  readonly containers: boolean;
  readonly markings: boolean;
  readonly arrows: boolean;
  readonly notices: boolean;
}

/** Everything checked: the start of the filter, and what the reference preview shows. */
export const FILTER_ALL: CanvasFilterFrame = {
  containers: true,
  markings: true,
  arrows: true,
  notices: true,
};

/** The quick review on the canvas (stage #1932): the ghost, the project as it would be and how it shows. */
export interface QuickFrame {
  readonly ghost: QuickGhost;
  /** The project as it would be (`QuickReviewView.preview`): where the review marks read their markings. */
  readonly preview: Project;
  /** `ghost`: translucent grey over the live canvas; `peek`: the canvas itself draws the proposed result. */
  readonly mode: 'ghost' | 'peek';
}

/**
 * What leaves, drawn faded in Both (stage #3206, decision 4): the live removed containers (a
 * project that only holds them) and the drawings of the live removed markings, read from the
 * committed project. Derived only from the review and the committed project: pan and zoom do not change it.
 */
export interface RemovedGhost {
  readonly project: Project;
  readonly drawings: ComponentDrawings;
  /** The removed mirrors (mirror id → original id), absent without any. */
  readonly mirrors?: ReadonlyMap<string, string>;
  /** The committed project, where the removed mirrors' originals are read from. */
  readonly originals?: Project;
}

/** The markings that get a mention ring and the current person's color name (stage #4149, MN7). */
export interface MentionRingFrame {
  readonly markings: readonly string[];
  readonly color: PersonColor;
}

/** Everything a frame draws. Changing any item schedules a new frame. */
export interface Frame {
  readonly project: Project | null;
  /**
   * `project` with the drawing mode the person sees over the project's (stage #4347, decision 15): what the
   * container backgrounds are painted from. Absent (or `null`) means the project itself; picking, placement
   * and every other reader keep `project`. The same object as `project` while the person has no view of
   * their own, so the frame compares equal.
   */
  readonly viewProject?: Project | null;
  /**
   * The mirror containers of `project` (mirror id → original id, stage #5513), and the project their
   * originals are read from (the drawn one plus the originals outside it), as the person sees it. Absent without mirrors.
   */
  readonly mirrors?: ReadonlyMap<string, string> | undefined;
  readonly originals?: Project | undefined;
  readonly readOnly: boolean;
  readonly bitmaps: ReadonlyMap<string, DisplayImage<ImageBitmap>>;
  readonly preview: ImagePreview | null;
  readonly draft: Draft | null;
  readonly dropTarget: DropTarget;
  /** Items that the drawing or resize in progress would absorb (canvas). */
  readonly absorb: readonly Rect[];
  readonly hoverLock: HoverLock | null;
  /** Drawn marking under the mouse (its border shows); `null` if none. */
  readonly hoverMarking: string | null;
  readonly tokens: CanvasTokens;
  readonly size: Size;
  readonly viewport: Viewport;
  readonly selection: Selection;
  /**
   * All the selected items (multiple selection), the primary (`selection`) last. The handles, the padlock and the name label belong only to the primary;
   * the others get the secondary selection outline (`overlay.ts`). Same object while the
   * selection does not change: the frame compares by reference.
   */
  readonly items: readonly SelectionItem[];
  readonly mode: EditorMode;
  readonly locale: Locale;
  readonly incomplete: ReadonlySet<string>;
  readonly visibility: ReadonlyMap<string, MarkingVisibility>;
  /**
   * The axes of each materialized marking that a number field resizes (decision 19 of #3136): the handles of the
   * selected marking are those edges. A marking without an entry is an observation marking: four corners. Without the
   * field, every marking is. The same map while no axis changes.
   */
  readonly resizeAxes?: ReadonlyMap<string, ResizeAxes>;
  /**
   * Drawings of the components of the drawn project (with the gesture preview), per marking. The
   * canvas compares the objects by identity: only what changed is redone.
   */
  readonly drawings: ComponentDrawings;
  /** Markings whose drawing is visible (they have a border only on hover and selection, and no text card). */
  readonly drawn: ReadonlySet<string>;
  /** Floating markings of the project in view: their drawing stays above everything. */
  readonly floating: ReadonlySet<string>;
  /** Review marks of a proposal (stage 4); `null` outside the review. */
  readonly review: ReviewCanvas | null;
  /**
   * Drawn arrows (v13): those of the drawn project with both ends visible; empty with the
   * filter's Arrows item off. The same array while they do not change.
   */
  readonly arrows: readonly ArrowShape[];
  /** Arrow gesture in progress (provisional line and target marking). */
  readonly arrowDraft: ArrowDraft | null;
  /** Rectangle of the Shift+drag selection (canvas); `null` outside the gesture. */
  readonly marquee: Rect | null;
  /** The ring of a recognized long press (canvas); `null` with none. */
  readonly pressRing: Point | null;
  /**
   * What the canvas filter shows (`CanvasFilterFrame`), never `null`. The selection, hover, indicators,
   * draft and review marks show whatever it says. The same object while the five items do not change.
   */
  readonly filter: CanvasFilterFrame;
  /**
   * Thread pins (decision 24): empty with the pins off (except the selected thread's),
   * in review. The same array while the project, the threads and the
   * visibility do not change: pan and zoom do not recompute it.
   */
  readonly pins: readonly PinPlace[];
  /** The selected thread: its pin gets the selected ring. */
  readonly pinSelected: string | null;
  /** Where the dashed pin of a new-thread draft at a point sits (canvas); `null` outside it. */
  readonly draftPin: Point | null;
  /**
   * Arrival marks (PE3, decision 8): the "Came from <name>" stamp and the "Arrival area" band, only on the
   * Main one; `null` with a perspective or an open proposal or without a mark.
   * The same object while the project does not change: pan and zoom do not recompute it.
   */
  readonly arrivals?: ArrivalMarks | null;
  /**
   * The rings of the markings with a new mention or assignment (stage #4149, MN7); `null` or absent when there is none.
   * Derived only from the project, the inbox and the view, so pan and zoom do not change it.
   */
  readonly mentionRings?: MentionRingFrame | null;
  /** The layer marker pills' data (stage #5127, LM5); `null` without a marker. */
  readonly layerMarkers?: LayerMarkerFrame | null;
  /**
   * Quick review (stage #1932, QR2); `null` or absent without one. Derived only from the quick
   * review and the committed project, so pan and zoom do not change it.
   */
  readonly quickGhost?: QuickFrame | null;
  /** What leaves, faded, in the review's Both view; `null` or absent otherwise. */
  readonly removedGhost?: RemovedGhost | null;
  /**
   * The canvas rectangle of the selected item when it is one that leaves, in the review's Both view
   * (stage #3206, RV4): it is not in the drawn project, so the overlay outlines it from here.
   */
  readonly removedSelection?: Rect | null;
  /**
   * Where the selected item was, in the review's After view (stage #4338, HC3, decision 14): the
   * canvas rectangle, read from the committed project, of a marking or container the proposal
   * removes; the overlay draws its dashed outline. `null` or absent otherwise.
   */
  readonly wasHere?: Rect | null;
}

/** `true` if `a` and `b` have the same values (by reference) on the given keys. */
export function sameFrame(
  a: Frame | null,
  b: Frame,
  keys: readonly (keyof Frame)[],
): boolean {
  return a !== null && keys.every((key) => a[key] === b[key]);
}

/** What changes the drawing of the images (the viewport offset does not change it). */
export const IMAGE_KEYS = [
  'project',
  'viewProject',
  'bitmaps',
  'preview',
  'tokens',
  'locale',
  'filter',
  'mirrors',
  'originals',
] as const;
/** What changes the components layer (the images' positions too, compared separately). */
export const COMPONENT_KEYS = [
  'drawings',
  'drawn',
  'floating',
  'tokens',
  'mirrors',
  'originals',
] as const;
/** What changes the arrows layer (the zoom, which changes the thickness, is compared separately). */
export const ARROW_KEYS = [
  'arrows',
  'tokens',
  'project',
  'selection',
  'items',
  'hoverMarking',
  'review',
] as const;
/** What changes the faded layer of what leaves (besides the zoom scale and the image positions, compared separately). */
export const REMOVED_KEYS = [
  'removedGhost',
  'bitmaps',
  'tokens',
  'locale',
  'filter',
] as const;
/** What changes the quick-review ghost (besides the zoom scale, compared separately). */
export const QUICK_KEYS = ['quickGhost', 'mirrors', 'tokens', 'locale'] as const;
/** What changes the overlays (selection, handles, draft, drop target). */
export const OVERLAY_KEYS = [
  'project',
  'readOnly',
  'preview',
  'draft',
  'dropTarget',
  'absorb',
  'hoverLock',
  // The anchor's link shows on the anchored one under the mouse (`overlay.ts`).
  'hoverMarking',
  'tokens',
  'selection',
  'removedSelection',
  'wasHere',
  'items',
  'resizeAxes',
  'mode',
  'arrows',
  'arrowDraft',
  'marquee',
  'pressRing',
  // The selected one's name label carries the strike-through of the proposed removal (`overlay.ts`).
  'review',
] as const;

/** Part of the canvas visible on screen, in canvas coordinates. */
export function visibleArea(size: Size, vp: Viewport): Rect {
  return {
    x: -vp.x / vp.scale,
    y: -vp.y / vp.scale,
    width: size.width / vp.scale,
    height: size.height / vp.scale,
  };
}

export const requestFrame: (callback: () => void) => number =
  typeof requestAnimationFrame === 'function'
    ? (callback) => requestAnimationFrame(callback)
    : (callback) => window.setTimeout(callback, 16);
export const cancelFrame: (id: number) => void =
  typeof cancelAnimationFrame === 'function'
    ? (id) => cancelAnimationFrame(id)
    : (id) => window.clearTimeout(id);
