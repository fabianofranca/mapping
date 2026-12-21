import { batch, signal, type Signal } from '@preact/signals';
import type { ActionResult } from './history';
import {
  projectIndex,
  spaceOf,
  type Annotation,
  type AnnotationTypeRef,
  type Arrow,
  type Marking,
  type Project,
  type ProjectContainer,
  type Space,
  type ThreadAnchor,
  type ThreadStatusFilter,
} from '../model';
import { FILTER_START, type CanvasFilter } from './canvasFilter';
import type { PerspectiveActions } from './perspectiveActions';
import { VIEW_DRAWING_START, type ViewDrawingMode } from './viewDrawingMode';

/**
 * **Primary** item of the selection (the last one clicked): what Details, the breadcrumb, the
 * handles and the single-item shortcuts use. `null` = nothing selected. The whole selection (ME2)
 * is `selectedItems(ui)`: the primary plus the others in `selectionGroup`.
 */
export type Selection =
  | { readonly kind: 'image'; readonly id: string }
  | { readonly kind: 'marking'; readonly id: string }
  | { readonly kind: 'arrow'; readonly id: string }
  | null;

/** A selection item: a container (`image`), a marking or an arrow (v13). */
export type SelectionItem = NonNullable<Selection>;

/**
 * The other items of the multiple selection, tied to the primary they were gathered with. Only
 * valid while `primary` is **the same object** as `selection`: any direct write to
 * `ui.selection` (plain click, create, go to an annotation) undoes the group by itself, without
 * every writer needing to know about multiple selection.
 */
/** "Configure tags…": the annotation type whose window opens on the Tags tab, and the tag set to show. */
export interface ConfigureTagsRequest {
  readonly type: AnnotationTypeRef;
  readonly set: string;
}

export interface SelectionGroup {
  readonly primary: SelectionItem;
  /** In the order they joined; never contains the primary. */
  readonly others: readonly SelectionItem[];
}

/** Navigate: touch selects, drag moves or pans. Draw: drag creates markings. */
export type EditorMode = 'navigate' | 'draw';

/**
 * Editor UI state: it does not go into the JSON or the undo.
 * The viewport stays with the `CanvasController`, which is what changes it.
 */
export interface EditorUi {
  readonly selection: Signal<Selection>;
  /** Multiple selection: the other items besides the primary (see `SelectionGroup`). */
  readonly selectionGroup: Signal<SelectionGroup | null>;
  readonly mode: Signal<EditorMode>;
  /**
   * The editing state (stage #3181, decision 11): `true` offers every gesture and Edit-only
   * control; `false` (View) leaves the canvas to select, pan and zoom. UI state like the
   * selection: never saved, not in undo, and **not a store lock** (the store accepts every action;
   * the interface does not offer them). Born `false`: every opening starts in View.
   */
  readonly editing: Signal<boolean>;
  /** What the canvas shows (the eye; `store/canvasFilter.ts`), the same in View and in Edit; kept per project copy. */
  readonly canvasFilter: Signal<CanvasFilter>;
  /**
   * The drawing mode the person sees (`store/viewDrawingMode.ts`, stage #4347): the axes where their
   * view differs from the project's `drawingMode`, in this browser only. Never in the project, undo or
   * the session; kept per project copy.
   */
  readonly viewDrawingMode: Signal<ViewDrawingMode>;
  /** The "Show on canvas" panel is open (opened only by the eye trigger). */
  readonly viewPanel: Signal<boolean>;
  /** List view: also show markings with no annotation. */
  readonly listShowEmpty: Signal<boolean>;
  /**
   * List view: only incomplete annotations (docs/ARCHITECTURE.md, "Specializations in the project
   * and typed annotations").
   */
  readonly listIncompleteOnly: Signal<boolean>;
  /** List view: only the annotations that mention the current person (stage #4149, MN7); not stored. */
  readonly listMentionsMe: Signal<boolean>;
  /** List view: only the annotations that hold the current person in a `person` field (MN7); not stored. */
  readonly listResponsible: Signal<boolean>;
  /** List view: the tags chosen in the Tags menu (ids); the rows hold any of them (stage #5100, C3); not stored. */
  readonly listTags: Signal<ReadonlySet<string>>;
  /**
   * "Configure tags…" of a Tags field: the type whose "Configure <spec>" window opens on the Tags tab, with the set
   * to show (stage #5100, C3; C4 draws the tab and clears the request); `null` when there is none.
   */
  readonly configureTags: Signal<ConfigureTagsRequest | null>;
  /** Annotation to scroll to (and focus) in the panel as soon as it appears. */
  readonly focusAnnotation: Signal<string | null>;
  /**
   * Read-only preview of a reference to an annotation on another page (stage #883, PG3, decision 13):
   * the target, or `null` when no preview is open. It changes neither the page nor the selection.
   */
  readonly refPreview: Signal<RefPreviewTarget | null>;
  /** Collapsed nodes of the Tree window (`treeKey`); empty = all open. */
  readonly collapsedTree: Signal<ReadonlySet<string>>;
  /**
   * Field of the annotation in `focusAnnotation` that receives focus (link from a pending item):
   * the field's `data-focus` (`owner`, the field key or `key:row:column`).
   */
  readonly focusField: Signal<string | null>;
  /**
   * Collapsed sections of Details (B15): the marking's, the annotations', each layer
   * and each annotation (`sectionKey`). Holds for the session: collapsing a layer holds in
   * all markings.
   */
  readonly collapsed: Signal<ReadonlySet<string>>;
  /** Short notice over the canvas ("Reference copied"); disappears by itself (`showToast`). */
  readonly toast: Signal<string | null>;
  /** Canvas context menu (right click): where to open (screen) and the item under the cursor. */
  readonly canvasMenu: Signal<CanvasMenu | null>;
  /** The layer marker's popover (stage #5127, LM6); `null` when closed. Never saved. */
  readonly layerMarkerPopover: Signal<LayerMarkerPopoverState | null>;
  /** The notice whose dismissal waits for confirmation (stage #5127, LM7); `null` when none. Never saved. */
  readonly pendingNotice: Signal<NoticeRequest | null>;
  /** The popover's add button asks Details to add to a layer; Details clears it when it acts (LM6). */
  readonly pendingLayerAdd: Signal<LayerAddRequest | null>;
  /** Proposal review: legend of the canvas marks open (shortcut L). */
  readonly reviewLegend: Signal<boolean>;
  /** "Only changed" of the Details in review (stage #5229, RV4, D5): hides the unchanged fields of a changed item. */
  readonly reviewChangedOnly: Signal<boolean>;
  /** Review: before/after comparison of the replaced image open (image id). */
  readonly compareImage: Signal<string | null>;
  /**
   * The Conversation window's target (stage #1881, decision 6): a chosen conversation or a new
   * one in draft. It does not follow the selection and is never saved; it changes when another
   * conversation opens, on Cancel of a draft and when the conversation is deleted.
   */
  readonly conversation: Signal<ConversationTarget | null>;
  /**
   * The proposal the person just left the review of (stage #1881, decision 20): Details shows the
   * "still open" notice with Review while it is `open`. Set by every exit, cleared when a review
   * opens or the notice is dismissed. UI state, never saved.
   */
  readonly reviewReturn: Signal<string | null>;
  /**
   * The quick review shows how the proposal really looks while the pointer or the focus is in its
   * bar (stage #1932, decision 11). UI state, never saved.
   */
  readonly quickPeek: Signal<boolean>;
  /**
   * Quick reviews rejected on this device (decision 8): proposal id → `revisions.length` at the
   * click. The ghost stays hidden while the proposal has that same number of revisions. In memory
   * only: nothing is written to `proposal.json`.
   */
  readonly quickDismissed: Signal<ReadonlyMap<string, number>>;
  /** Message drafts by key (`threadDraftKey`), in memory: they survive a selection change. */
  readonly threadDrafts: Signal<ReadonlyMap<string, string>>;
  /** Comments window: status, user and search filters (decision 21). */
  readonly commentsStatus: Signal<ThreadStatusFilter>;
  readonly commentsUser: Signal<string>;
  readonly commentsText: Signal<string>;
  /**
   * "Only those citing the selection" filter (decision 34): with an item selected, the window shows
   * the threads anchored to it or that cite it. UI state: born off and not saved.
   */
  readonly commentsCiteSelection: Signal<boolean>;
  /**
   * Comment button armed (decision 25): the next click on the canvas opens the draft. It keeps the
   * previous tool, to return to it after the click or Esc.
   */
  readonly commentArm: Signal<ArmedComment | null>;
}

/** The placement of a Comment button click and the tool that returns after it. */
export interface ArmedComment {
  readonly mode: EditorMode;
}

/** What the Conversation window shows: a conversation, or a new one in draft (not yet saved). */
export type ConversationTarget =
  | { readonly kind: 'thread'; readonly id: string }
  | { readonly kind: 'new'; readonly anchor: ThreadAnchor };

/**
 * The layer marker's popover (stage #5127, LM6, decision 34): which marking's items of which layers it lists, and the
 * marking's box in window px (`clientX`/`clientY` space) it sits beside, never over.
 */
export interface LayerMarkerPopoverState {
  readonly markingId: string;
  /** The layers listed, one section each: the clicked icon's, or the ones past the third for "+N". */
  readonly layerIds: readonly string[];
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** A notice pill's dismissal asked on the canvas: the dialog confirms it and runs `dismiss` (stage #5127, LM7). */
export type NoticeActions = Pick<PerspectiveActions, 'dismissArrival'>;

export interface NoticeRequest {
  readonly key: string;
  readonly dismiss: (actions: NoticeActions) => ActionResult;
}

/** A request to Details to run its add flow with a layer already chosen (the popover's add button). */
export interface LayerAddRequest {
  readonly markingId: string;
  readonly layerId: string;
  /** `performance.now()` of the click: Details ignores a request that nobody acted on in time (it is stale). */
  readonly at: number;
}

/** How long (ms) a `LayerAddRequest` stays valid for Details to act on. */
export const LAYER_ADD_REQUEST_TTL = 2000;

export interface CanvasMenu {
  /** Cursor position in the window (`clientX`/`clientY`). */
  readonly x: number;
  readonly y: number;
  /** `i` = container, `m` = marking, `arrow` = arrow (v13); `null` in an empty place. */
  readonly target: { readonly kind: 'i' | 'm' | 'arrow'; readonly id: string } | null;
  /** Anchor of the item under the cursor, for the menu's Comment (decision 25); `null` in the empty. */
  readonly comment?: ThreadAnchor | null;
  /** The point under the cursor, for Comment here (container or canvas); `null` over a marking/arrow. */
  readonly here?: Extract<ThreadAnchor, { kind: 'point' }> | null;
}

export function createEditorUi(): EditorUi {
  return buildEditorUi();
}

function buildEditorUi(): EditorUi {
  return {
    selection: signal<Selection>(null),
    selectionGroup: signal<SelectionGroup | null>(null),
    mode: signal<EditorMode>('navigate'),
    editing: signal<boolean>(false),
    canvasFilter: signal<CanvasFilter>(FILTER_START),
    viewDrawingMode: signal<ViewDrawingMode>(VIEW_DRAWING_START),
    viewPanel: signal<boolean>(false),
    listShowEmpty: signal<boolean>(false),
    listIncompleteOnly: signal<boolean>(false),
    listMentionsMe: signal<boolean>(false),
    listResponsible: signal<boolean>(false),
    listTags: signal<ReadonlySet<string>>(new Set()),
    configureTags: signal<ConfigureTagsRequest | null>(null),
    focusAnnotation: signal<string | null>(null),
    refPreview: signal<RefPreviewTarget | null>(null),
    collapsedTree: signal<ReadonlySet<string>>(new Set()),
    focusField: signal<string | null>(null),
    // The Marking and Anchor sections of a materialized marking start collapsed (decision 35 of #3180), and so does Design (decision 8 of #3637).
    collapsed: signal<ReadonlySet<string>>(
      new Set(['materializedMarking', 'materializedAnchor', 'design']),
    ),
    toast: signal<string | null>(null),
    canvasMenu: signal<CanvasMenu | null>(null),
    layerMarkerPopover: signal<LayerMarkerPopoverState | null>(null),
    pendingLayerAdd: signal<LayerAddRequest | null>(null),
    pendingNotice: signal<NoticeRequest | null>(null),
    reviewLegend: signal<boolean>(false),
    reviewChangedOnly: signal<boolean>(false),
    compareImage: signal<string | null>(null),
    conversation: signal<ConversationTarget | null>(null),
    reviewReturn: signal<string | null>(null),
    quickPeek: signal<boolean>(false),
    quickDismissed: signal<ReadonlyMap<string, number>>(new Map()),
    threadDrafts: signal<ReadonlyMap<string, string>>(new Map()),
    commentsStatus: signal<ThreadStatusFilter>('open'),
    commentsUser: signal<string>(''),
    commentsText: signal<string>(''),
    commentsCiteSelection: signal<boolean>(false),
    commentArm: signal<ArmedComment | null>(null),
  };
}

// ---------------------------------------------------------------------------
// Multiple selection (ME2): an ordered set of items with a primary, the last one clicked.

/** Same item (same kind and id). */
export function sameItem(a: SelectionItem | null, b: SelectionItem | null): boolean {
  return a !== null && b !== null && a.kind === b.kind && a.id === b.id;
}

/** Key of an item for `Set`/`Map` (`kind:id`). */
const itemKey = (item: SelectionItem): string => `${item.kind}:${item.id}`;

/** The whole selection from the primary and the group: the others first, the primary last. */
export function itemsOf(
  selection: Selection,
  group: SelectionGroup | null,
): readonly SelectionItem[] {
  if (!selection) return [];
  if (group === null || group.primary !== selection) return [selection];
  return [...group.others, selection];
}

/** Selected items, with the primary last. Reads the signals with `.value` (reactive). */
export function selectedItems(ui: EditorUi): readonly SelectionItem[] {
  return itemsOf(ui.selection.value, ui.selectionGroup.value);
}

/** Like `selectedItems`, without subscribing (event handlers). */
export function peekSelectedItems(ui: EditorUi): readonly SelectionItem[] {
  return itemsOf(ui.selection.peek(), ui.selectionGroup.peek());
}

/** Is the item in the selection? */
export function isItemSelected(
  items: readonly SelectionItem[],
  item: SelectionItem,
): boolean {
  return items.some((i) => sameItem(i, item));
}

/**
 * Replaces the whole selection: the **last** item is the primary. Repeats appear only once (at the
 * last position where they appear). Empty list = nothing selected.
 */
export function selectItems(ui: EditorUi, items: readonly SelectionItem[]): void {
  const unique: SelectionItem[] = [];
  const keys = new Set<string>();
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i] as SelectionItem;
    if (keys.has(itemKey(item))) continue;
    keys.add(itemKey(item));
    unique.unshift(item);
  }
  const primary = unique.at(-1);
  batch(() => {
    if (!primary) {
      ui.selection.value = null;
      ui.selectionGroup.value = null;
      return;
    }
    // A new object: the group is tied to it, and a later direct write undoes it.
    const fresh: SelectionItem = { kind: primary.kind, id: primary.id };
    ui.selection.value = fresh;
    ui.selectionGroup.value =
      unique.length > 1 ? { primary: fresh, others: unique.slice(0, -1) } : null;
  });
}

/**
 * Shift+click: removes the item from the selection if it is in it (the primary becomes the last of
 * those that remain) or adds it as the primary.
 */
export function toggleSelectedItem(ui: EditorUi, item: SelectionItem): void {
  const items = peekSelectedItems(ui);
  if (isItemSelected(items, item)) {
    selectItems(
      ui,
      items.filter((i) => !sameItem(i, item)),
    );
  } else {
    selectItems(ui, [...items, item]);
  }
}

/**
 * Rectangle selection (Shift+drag): adds `items` to the selection without removing anything. The
 * current primary stays; with no prior selection, the primary is the first of the new ones. Those
 * already selected are ignored and, with nothing new, nothing is written.
 */
export function addSelectedItems(ui: EditorUi, items: readonly SelectionItem[]): void {
  const current = peekSelectedItems(ui);
  const known = new Set(current.map(itemKey));
  const fresh = items.filter((item) => {
    const key = itemKey(item);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
  const [first, ...rest] = fresh;
  if (!first) return;
  selectItems(ui, current.length > 0 ? [...fresh, ...current] : [...rest, first]);
}

/** Esc with several items: only the primary remains. Returns `true` if there were other items. */
export function collapseToPrimary(ui: EditorUi): boolean {
  if (peekSelectedItems(ui).length < 2) return false;
  ui.selectionGroup.value = null;
  return true;
}

/** The items that still exist in the project (after undo, one may be gone). */
export function existingItems(
  project: Project | null,
  items: readonly SelectionItem[],
): readonly SelectionItem[] {
  if (!project) return [];
  const index = projectIndex(project);
  return items.filter((i) =>
    i.kind === 'image'
      ? index.containers.has(i.id)
      : i.kind === 'arrow'
        ? index.arrows.has(i.id)
        : index.markings.has(i.id),
  );
}

/**
 * Turns the editing state on or off. Turning it off goes back to Navigate: Draw only exists in
 * Edit.
 */
export function setEditing(ui: EditorUi, on: boolean): void {
  if (!on && ui.mode.peek() === 'draw') ui.mode.value = 'navigate';
  ui.editing.value = on;
}

/**
 * The one test for every Edit-only control: the store is locked (read-only project, review) or
 * the person is in View. Reads the signals, so a component or computed that calls it follows them.
 */
export function editBlocked(
  store: { readonly locked: { readonly value: boolean } },
  ui: EditorUi,
): boolean {
  const locked = store.locked.value;
  const editing = ui.editing.value;
  return locked || !editing;
}

/** How long the short notice stays on screen. */
export const TOAST_MS = 2500;

const toastTimers = new WeakMap<EditorUi, ReturnType<typeof setTimeout>>();

/** Shows a short notice over the canvas; a new notice replaces the previous one. */
export function showToast(ui: EditorUi, text: string, duration = TOAST_MS): void {
  clearTimeout(toastTimers.get(ui));
  ui.toast.value = text;
  toastTimers.set(
    ui,
    setTimeout(() => {
      ui.toast.value = null;
      toastTimers.delete(ui);
    }, duration),
  );
}

/**
 * A short notice that must outlive the editor that asked for it (stage #5290, CL1): Discard merge reopens
 * the project, so the editor that asks is gone before the notice can show. The next (or the mounted)
 * `CanvasNotices` shows it on its own UI and clears it.
 */
export const carriedToast: Signal<string | null> = signal<string | null>(null);

/** Queues `text` for the editor that is, or will be, on screen (`carriedToast`). */
export function carryToast(text: string): void {
  carriedToast.value = text;
}

/** Hides the short notice on screen now (a progress line whose work is done). */
export function hideToast(ui: EditorUi): void {
  clearTimeout(toastTimers.get(ui));
  toastTimers.delete(ui);
  ui.toast.value = null;
}

/** Collapsible sections of Details. */
export type DetailsSection =
  | {
      readonly kind:
        | 'marking'
        | 'anchor'
        | 'materializedMarking'
        | 'materializedAnchor'
        | 'childLayout'
        | 'image'
        | 'arrow'
        | 'arrowLinks'
        | 'perspectives'
        | 'variants'
        | 'annotations'
        | 'others'
        | 'images'
        | 'comments'
        | 'design';
    }
  | { readonly kind: 'layer' | 'annotation'; readonly id: string }
  /** A field group of a type: `<specId>/<typeId>/<groupId>` (per type and group, not per annotation). */
  | { readonly kind: 'fieldGroup'; readonly id: string };

/** Key of the section in the `collapsed` set. */
export function sectionKey(section: DetailsSection): string {
  return 'id' in section ? `${section.kind}:${section.id}` : section.kind;
}

export function isSectionCollapsed(ui: EditorUi, section: DetailsSection): boolean {
  return ui.collapsed.value.has(sectionKey(section));
}

/** Collapses or opens the section. */
export function toggleSection(ui: EditorUi, section: DetailsSection): void {
  const next = new Set(ui.collapsed.peek());
  const key = sectionKey(section);
  if (!next.delete(key)) next.add(key);
  ui.collapsed.value = next;
}

/** Opens the sections (e.g. to show an annotation requested by a link). */
export function expandSections(ui: EditorUi, sections: readonly DetailsSection[]): void {
  const current = ui.collapsed.peek();
  const keys = sections.map(sectionKey).filter((key) => current.has(key));
  if (keys.length === 0) return;
  const next = new Set(current);
  for (const key of keys) next.delete(key);
  ui.collapsed.value = next;
}

/** Collapses the sections (e.g. a large group that the review shows only by headers). */
export function collapseSections(
  ui: EditorUi,
  sections: readonly DetailsSection[],
): void {
  const current = ui.collapsed.peek();
  const keys = sections.map(sectionKey).filter((key) => !current.has(key));
  if (keys.length === 0) return;
  const next = new Set(current);
  for (const key of keys) next.add(key);
  ui.collapsed.value = next;
}

/** Enough to go to an annotation. */
export type AnnotationLocation = Pick<Annotation, 'id' | 'markingId' | 'layerId'>;

/**
 * Goes to the annotation (backlinks, "Go to target", linked, pending items): opens the collapsed
 * sections that hide it, selects the marking (or the arrow, if the owner is an arrow of the given
 * `project`) and asks the panel to scroll to it (and focus `field`, if any).
 */
export function goToAnnotation(
  ui: EditorUi,
  annotation: AnnotationLocation,
  field: string | null = null,
  project: Project | null = null,
): void {
  expandSections(ui, [
    { kind: 'annotations' },
    { kind: 'layer', id: annotation.layerId },
    { kind: 'annotation', id: annotation.id },
  ]);
  const onArrow =
    project !== null && projectIndex(project).arrows.has(annotation.markingId);
  ui.selection.value = { kind: onArrow ? 'arrow' : 'marking', id: annotation.markingId };
  ui.focusField.value = field;
  ui.focusAnnotation.value = annotation.id;
}

/** What the reference preview shows (decision 13). */
export interface RefPreviewTarget {
  readonly annotationId: string;
  /** The marking or the arrow that owns the annotation. */
  readonly itemId: string;
  /** Where focus returns when the preview closes. */
  readonly opener: HTMLElement | null;
}

export function openRefPreview(ui: EditorUi, target: RefPreviewTarget): void {
  ui.refPreview.value = target;
}

export function closeRefPreview(ui: EditorUi): void {
  ui.refPreview.value = null;
}

/**
 * Follows a reference or a backlink (decision 13): an annotation on another page than the open one
 * opens the read-only preview (no page switch, no selection); one on the open page goes through
 * `fallback`, as before.
 */
export function followReference(
  ui: EditorUi,
  project: Project,
  openPageId: string,
  annotation: AnnotationLocation,
  fallback: (annotation: AnnotationLocation) => void,
  opener: HTMLElement | null,
): 'previewed' | 'navigated' {
  const page = projectIndex(project).pageOf.get(annotation.markingId);
  if (page === undefined || page === openPageId) {
    fallback(annotation);
    return 'navigated';
  }
  openRefPreview(ui, {
    annotationId: annotation.id,
    itemId: annotation.markingId,
    opener,
  });
  return 'previewed';
}

export type ResolvedSelection =
  | { readonly kind: 'image'; readonly image: ProjectContainer }
  | {
      readonly kind: 'marking';
      readonly marking: Marking;
      /** The marking's container; `null` on the canvas marking (v13). */
      readonly image: ProjectContainer | null;
      /** Space of the `rect`: the container (its pixels) or the canvas (identity `placement`). */
      readonly space: Space;
    }
  | { readonly kind: 'arrow'; readonly arrow: Arrow }
  | null;

/** Selected item in the current project (`null` if it no longer exists, e.g. after undo). */
export function resolveSelection(
  project: Project | null,
  selection: Selection,
): ResolvedSelection {
  if (!project || !selection) return null;
  if (selection.kind === 'image') {
    const image = projectIndex(project).containers.get(selection.id);
    return image ? { kind: 'image', image } : null;
  }
  const index = projectIndex(project);
  if (selection.kind === 'arrow') {
    const arrow = index.arrows.get(selection.id);
    return arrow ? { kind: 'arrow', arrow } : null;
  }
  const marking = index.markings.get(selection.id);
  if (!marking) return null;
  if (marking.containerId === null) {
    return { kind: 'marking', marking, image: null, space: spaceOf(project, marking) };
  }
  const image = index.containers.get(marking.containerId);
  return image
    ? { kind: 'marking', marking, image, space: spaceOf(project, marking) }
    : null;
}

// Marking tree: which nodes are collapsed. UI state, outside the project and the
// undo. The keys carry the node kind because image and marking ids come from
// different generators. The Canvas root (v13) is `treeKey('canvas', '')`.

export function treeKey(
  kind: 'image' | 'marking' | 'arrow' | 'canvas',
  id: string,
): string {
  return `${kind}:${id}`;
}

/** Collapses or opens a tree node. */
export function toggleTreeNode(ui: EditorUi, key: string): void {
  const next = new Set(ui.collapsedTree.peek());
  if (!next.delete(key)) next.add(key);
  ui.collapsedTree.value = next;
}

/**
 * Collapses all the nodes that have children: the Canvas root, the containers with markings and the
 * markings with children or with member containers.
 */
export function collapseTree(ui: EditorUi, project: Project | null): void {
  if (!project) return;
  const next = new Set<string>();
  const parents = new Set<string>();
  const floating = new Set(project.markings.filter((m) => m.floating).map((m) => m.id));
  for (const m of project.markings) {
    next.add(
      m.containerId === null ? treeKey('canvas', '') : treeKey('image', m.containerId),
    );
    if (m.parentId !== null) parents.add(m.parentId);
  }
  // A floating one has no children in the tree: there is nothing to collapse in it.
  for (const c of project.containers) {
    if (c.parentId !== null && !floating.has(c.parentId)) parents.add(c.parentId);
  }
  // Arrows appear under the origin marking.
  for (const a of project.arrows) parents.add(a.from);
  for (const id of parents) next.add(treeKey('marking', id));
  ui.collapsedTree.value = next;
}

/**
 * Opens the item's ancestors so it shows up in the tree: the whole chain (container
 * marking → container → canvas markings that contain it → Canvas). Returns whether anything
 * changed, to avoid rewriting the signal needlessly.
 */
export function revealInTree(
  ui: EditorUi,
  project: Project | null,
  selection: Selection,
): boolean {
  const collapsed = ui.collapsedTree.peek();
  if (collapsed.size === 0 || !project || !selection) return false;
  const index = projectIndex(project);
  const byId = index.markings;
  const next = new Set(collapsed);

  /** Opens marking `startId` and the markings above it (the limit avoids a loop on corrupted data). */
  const openMarkings = (startId: string | null): void => {
    let current = startId === null ? undefined : byId.get(startId);
    for (let guard = byId.size; current && guard > 0; guard--) {
      next.delete(treeKey('marking', current.id));
      current = current.parentId === null ? undefined : byId.get(current.parentId);
    }
  };
  /** Opens the container and, if a canvas marking contains it, its chain up to the Canvas. */
  const openContainer = (container: ProjectContainer): void => {
    next.delete(treeKey('image', container.id));
    if (container.parentId !== null) {
      openMarkings(container.parentId);
      next.delete(treeKey('canvas', ''));
    }
  };

  if (selection.kind === 'image') {
    const container = index.containers.get(selection.id);
    if (!container) return false;
    if (container.parentId !== null) {
      openMarkings(container.parentId);
      next.delete(treeKey('canvas', ''));
    }
  } else {
    // The arrow appears under the origin marking (ME4: the Tree is another agent's): opens the origin.
    const arrow = selection.kind === 'arrow' ? index.arrows.get(selection.id) : undefined;
    if (selection.kind === 'arrow' && !arrow) return false;
    const marking = byId.get(arrow ? arrow.from : selection.id);
    if (!marking) return false;
    if (arrow) next.delete(treeKey('marking', marking.id));
    openMarkings(marking.parentId);
    if (marking.containerId === null) {
      next.delete(treeKey('canvas', ''));
    } else {
      const container = index.containers.get(marking.containerId);
      if (container) openContainer(container);
    }
  }
  if (next.size === collapsed.size) return false;
  ui.collapsedTree.value = next;
  return true;
}
