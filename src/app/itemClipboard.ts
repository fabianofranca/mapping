// "Copy reference" and "Copy crop": what Ctrl+C, Ctrl+Alt+C and the menus do.
// The reference (`mapping://<folder>/<m|i|a>/<code>`, just the URL) is what the dev pastes in the
// chat for the agent (MCP) to find the item; it only exists in projects opened from a folder.
import { messagePath } from '../model/quotedName';
import { signal } from '@preact/signals';
import { t } from '../i18n';
import {
  ITEM_CLIPBOARD_MIME,
  citationUrl,
  formatRef,
  isBackgroundContainer,
  itemClipboardData,
  projectIndex,
  shortCodes,
  type CitationTarget,
  type ItemKind,
  type Marking,
  type Project,
  type ProjectContainer,
  type Thread,
} from '../model';
import { copySnapshot, type CopyRef, type CopySnapshot } from '../model/copySnapshot';
import {
  listenStashChanged,
  postStashChanged,
  tryReadStashHeader,
  writeStash,
  type StashHeader,
  type StashRecord,
} from '../storage/copyStash';
import { cropToPng } from '../storage/imageCrop';
import type { ProjectStorage } from '../storage/types';
import {
  isItemSelected,
  peekSelectedItems,
  resolveSelection,
  showToast,
  type Selection,
} from '../store/ui';
import type { EditorContextValue } from '../ui/EditorContext';
import { imageLabel, markingLabel } from '../ui/labels';
import { writeClipboardPng, writeClipboardText } from '../utils/clipboard';
import { reportError } from '../utils/report';
import { copySourceDescriptorOf } from './copySource';

/**
 * Marking (`m`), container (`i`) or annotation (`a`): the targets with their own data in the copy.
 */
export interface ItemCopyTarget {
  readonly kind: ItemKind;
  readonly id: string;
}

/** Typed field, pair or table row of an annotation (CM5, decision 32). */
export type PropertyCopyTarget = Extract<
  CitationTarget,
  { readonly kind: 'field' | 'entry' | 'row' }
>;

/** Layer (`l/`) or thread (`c/`): just the URL, without the item's data. */
export type NodeCopyTarget = Extract<
  CitationTarget,
  { readonly kind: 'layer' | 'thread' }
>;

export type CopyTarget = ItemCopyTarget | PropertyCopyTarget | NodeCopyTarget;

/** Is the target an item (marking, container or annotation)? */
export function isItemTarget(
  target: CopyTarget | CitationTarget,
): target is ItemCopyTarget {
  return target.kind === 'm' || target.kind === 'i' || target.kind === 'a';
}

const ITEM_CITATION_KIND = {
  m: 'marking',
  i: 'container',
  a: 'annotation',
} as const satisfies Record<ItemKind, 'marking' | 'container' | 'annotation'>;

/** The copy target as a citation target (what `insertCitation` and `citationUrl` understand). */
export function citationTargetOf(target: CopyTarget | CitationTarget): CitationTarget {
  return isItemTarget(target)
    ? { kind: ITEM_CITATION_KIND[target.kind], id: target.id }
    : target;
}

/** Only folder projects have a `<project>` that the MCP finds. */
export function canCopyItems(editor: Pick<EditorContextValue, 'session'>): boolean {
  return editor.session.storage.folderName !== undefined;
}

export function targetOfSelection(selection: Selection): ItemCopyTarget | null {
  if (!selection) return null;
  return { kind: selection.kind === 'image' ? 'i' : 'm', id: selection.id };
}

/** Annotation in focus: the focus is inside its card (outside the fields, handled before). */
export function focusedAnnotationTarget(): ItemCopyTarget | null {
  const card = document.activeElement?.closest('[data-annotation]');
  const id = card?.getAttribute('data-annotation');
  return id ? { kind: 'a', id } : null;
}

/** The value of the attribute on the element or on the nearest ancestor that has it. */
function attributeAbove(el: Element | null, attribute: string): string | null {
  return el?.closest(`[${attribute}]`)?.getAttribute(attribute) ?? null;
}

/**
 * Property in focus, the most specific: a table row (`data-row-id`) outweighs the
 * field (`data-field`) it is in, and the pair (`data-entry`) takes precedence over the field. All
 * inside the annotation card (`data-annotation`); outside it, or with no focus, there is no target.
 */
export function focusedPropertyTarget(): PropertyCopyTarget | null {
  const active = document.activeElement;
  const annotationId = attributeAbove(active, 'data-annotation');
  if (!annotationId) return null;
  const key = attributeAbove(active, 'data-field');
  const rowId = attributeAbove(active, 'data-row-id');
  if (key && rowId) return { kind: 'row', annotationId, key, rowId };
  const entryId = attributeAbove(active, 'data-entry');
  if (entryId) return { kind: 'entry', annotationId, entryId };
  return key ? { kind: 'field', annotationId, key } : null;
}

/**
 * The Ctrl+C of a property with the focus in a text field: only with no text selected in it
 * (with a selection, it belongs to the field) and never in the rich text editor
 * (`contentEditable`).
 */
export function copyKeyBelongsToProperty(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || target.isContentEditable) return false;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    return target.selectionStart === target.selectionEnd;
  }
  return true;
}

/**
 * "Copy crop" only exists for an image marking with a file (not for a container without a file).
 */
export function canCopyCrop(project: Project | null, markingId: string): boolean {
  const marking = project?.markings.find((m) => m.id === markingId);
  // Canvas marking (`containerId` null): there is no image to crop.
  if (!marking || marking.containerId === null) return false;
  const image = project?.containers.find((i) => i.id === marking.containerId);
  return image !== undefined && !isBackgroundContainer(image);
}

/**
 * Text of the reference and the item's data in the app's own format; `null` if the target vanished.
 * The property, the layer and the thread carry only the URL (`data` empty): there is no item to
 * paste.
 */
export function buildReference(
  project: Project,
  folderName: string,
  target: CopyTarget,
  threads: readonly Thread[] = [],
): { readonly text: string; readonly data: string | null } | null {
  if (!isItemTarget(target)) {
    const url = citationUrl(folderName, project, threads, target);
    return url === null ? null : { text: url, data: null };
  }
  const code = shortCodes(project, target.kind).get(target.id);
  if (code === undefined) return null;
  const text = formatRef({ project: folderName, kind: target.kind, code });
  const data = itemClipboardData(project, target.kind, target.id, {
    project: folderName,
    ref: text,
  });
  return { text, data: JSON.stringify(data) };
}

/**
 * Copies the item's reference (and, with it, its data) and notifies. `false` if it did not copy.
 */
export async function copyReference(
  editor: EditorContextValue,
  target: CopyTarget,
): Promise<boolean> {
  const { store, session, ui } = editor;
  const project = store.committed.peek();
  const folderName = session.storage.folderName;
  if (!project || folderName === undefined) return false;
  const reference = buildReference(
    project,
    folderName,
    target,
    session.threads.list.peek(),
  );
  const ok =
    reference !== null &&
    (await writeClipboardText(
      reference.text,
      reference.data === null
        ? undefined
        : { mime: ITEM_CLIPBOARD_MIME, data: reference.data },
    ));
  showToast(ui, t(ok ? 'copy.referenceDone' : 'copy.failed'));
  return ok;
}

/**
 * Copies the marking's crop as a PNG (pixels of the original image, up to 2048 px) and notifies.
 */
export async function copyCrop(
  editor: EditorContextValue,
  markingId: string,
): Promise<boolean> {
  const { store, session, ui } = editor;
  const project = store.committed.peek();
  const marking = project?.markings.find((m) => m.id === markingId);
  const image = marking && project?.containers.find((i) => i.id === marking.containerId);
  // A container without a file has no file to crop.
  if (!marking || !image || image.file === null) return false;
  const file = image.file;
  const png = (async () => {
    const data = await session.readImage(file);
    if (!data) throw new Error(`image file missing: ${messagePath(file)}`);
    return cropToPng(data, marking.rect);
  })();
  // The error is handled below; without this a refusal of `write` would leave the promise dangling.
  png.catch((e: unknown) => reportError('copy.crop', e));
  const ok = await writeClipboardPng(png);
  showToast(ui, t(ok ? 'copy.cropDone' : 'copy.cropFailed'));
  return ok;
}

/**
 * What Ctrl+C would copy now: the property in focus (row, pair or field), the annotation in focus
 * or, otherwise, the selection.
 */
export function copyShortcutTarget(editor: EditorContextValue): CopyTarget | null {
  const property = focusedPropertyTarget();
  if (property) return property;
  const annotation = focusedAnnotationTarget();
  if (annotation) return annotation;
  const selection = editor.ui.selection.peek();
  const exists = resolveSelection(editor.store.committed.peek(), selection) !== null;
  return exists ? targetOfSelection(selection) : null;
}

// ---------------------------------------------------------------------------
// The tab's copy (stage #3249, decisions 1 and 2): what Ctrl+C takes besides the reference.

/**
 * What Ctrl+C copied in this tab: the project, the clipboard text it wrote and the frozen copy. `copyId` and `source`
 * (stage #3869, decisions 1 and 13) tell a paste where the copy came from: another copy of the same project is
 * another project, and `source` reads its image files (only through `readImage`).
 */
export interface TabCopy {
  readonly projectId: string;
  /** The source session's `storage.copyId`; missing when the storage has none. */
  readonly copyId?: string;
  readonly text: string;
  readonly snapshot: CopySnapshot;
  /** The source session's storage, used only through `copySourceOf`. */
  readonly source: ProjectStorage;
  /**
   * The source session's `readImage`: it also finds the file of a container deleted in the source while undo can
   * bring it back (its trash), which the bare storage no longer holds.
   */
  readonly readImage?: (path: string) => Promise<Blob | null>;
  /** `Date.now()` at Ctrl+C: the newest copy pastes. */
  readonly copiedAt: number;
}

/**
 * Is the copy from the open project itself (decision 1)? Same `projectId` and same `copyId`, a missing `copyId` on
 * either side comparing `projectId` only. Anything else is a cross-project paste.
 */
export function isSameProject(
  copy: Pick<TabCopy, 'projectId' | 'copyId'>,
  editor: Pick<EditorContextValue, 'store' | 'session'>,
): boolean {
  const project = editor.store.project.peek();
  if (!project || copy.projectId !== project.project.id) return false;
  const copyId = editor.session.storage.copyId;
  return copy.copyId === undefined || copyId === undefined || copy.copyId === copyId;
}

// Module level: it survives switching projects in the tab (decision 1 of #3869: it pastes in another one).
let currentCopy: TabCopy | null = null;

/** The tab's copy, or `null` before the first Ctrl+C. */
export function tabCopy(): TabCopy | null {
  return currentCopy;
}

/** Forgets the tab's copy (tests). */
export function clearTabCopy(): void {
  currentCopy = null;
  stashedCopy.value = null;
}

/**
 * The header of the last copy in the browser's IndexedDB (stage #3869, decision 3): what another tab, or this one
 * before a reload, copied last. Refreshed by `refreshStashHeader`.
 */
export const stashedCopy = signal<StashHeader | null>(null);

/** Reads the stash header again (at start, on focus, on visibility and on a `mapping-copy` message). */
export async function refreshStashHeader(): Promise<void> {
  // Focus, visibility and a message often fire together: only the latest read applies, and a failed read keeps
  // the header the tab already has.
  const mine = ++refreshes;
  const read = await tryReadStashHeader();
  if (mine === refreshes && read.ok) stashedCopy.value = read.header;
}

let refreshes = 0;

/**
 * Keeps `stashedCopy` fresh (decision 3): read at start, when the window gains focus or becomes visible, and on a
 * `mapping-copy` message from another tab. Returns the stop function.
 */
export function watchStash(): () => void {
  const refresh = () => void refreshStashHeader();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') refresh();
  };
  refresh();
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', onVisibility);
  const stopListening = listenStashChanged(refresh);
  return () => {
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', onVisibility);
    stopListening();
  };
}

/** The copy a paste uses: the newest of the tab's copy and the stash (a tie goes to the tab, which has the snapshot). */
export interface NewestCopy {
  readonly projectId: string;
  readonly copyId?: string;
  readonly text: string;
  readonly copiedAt: number;
  /** The tab's copy, or `null` when the stash's is newer (its snapshot is read at paste time). */
  readonly tab: TabCopy | null;
  /** The stash header's id when `tab` is `null`: the record a paste must find (a newer one is stale). */
  readonly stashId?: string;
}

export function newestCopy(): NewestCopy | null {
  const tab = currentCopy;
  const stash = stashedCopy.value;
  if (tab && (!stash || tab.copiedAt >= stash.copiedAt)) return { ...tab, tab };
  return stash ? { ...stash, tab: null, stashId: stash.id } : null;
}

/**
 * The markings and containers of the selection that exist in the committed project, the primary first (arrows are
 * skipped; in review an item that only exists in the proposal is skipped too).
 */
export function copyableRefs(editor: EditorContextValue): readonly CopyRef[] {
  const { store, ui } = editor;
  const project = store.committed.peek();
  if (!project) return [];
  const index = projectIndex(project);
  const items = peekSelectedItems(ui);
  const refs: CopyRef[] = [];
  for (const item of [...items.slice(-1), ...items.slice(0, -1)]) {
    if (item.kind === 'image' && index.containers.has(item.id)) {
      refs.push({ kind: 'i', id: item.id });
    } else if (item.kind === 'marking' && index.markings.has(item.id)) {
      refs.push({ kind: 'm', id: item.id });
    }
  }
  return refs;
}

/**
 * What an item menu copies or duplicates (decision 16): the selection when the item is in it, otherwise the item alone
 * (like Wrap). Empty for an item the committed project does not have.
 */
export function menuCopyRefs(
  editor: EditorContextValue,
  target: ItemCopyTarget,
): readonly CopyRef[] {
  if (target.kind === 'a') return [];
  const ref: CopyRef = { kind: target.kind, id: target.id };
  const inSelection = isItemSelected(peekSelectedItems(editor.ui), {
    kind: ref.kind === 'i' ? 'image' : 'marking',
    id: ref.id,
  });
  if (inSelection) {
    const refs = copyableRefs(editor);
    if (refs.length > 0) return refs;
  }
  const project = editor.store.committed.peek();
  if (!project) return [];
  const index = projectIndex(project);
  const exists =
    ref.kind === 'i' ? index.containers.has(ref.id) : index.markings.has(ref.id);
  return exists ? [ref] : [];
}

/** The text Ctrl+C writes for the copied roots: references with a folder, the Tree's labels without one. */
function copyText(
  editor: EditorContextValue,
  project: Project,
  roots: readonly CopyRef[],
): { readonly text: string; readonly data: string | null } {
  const folderName = editor.session.storage.folderName;
  const index = projectIndex(project);
  if (folderName === undefined) {
    const labels = roots.map((r) =>
      r.kind === 'i'
        ? imageLabel(index.containers.get(r.id) as ProjectContainer)
        : markingLabel(project, index.markings.get(r.id) as Marking),
    );
    return { text: labels.join('\n'), data: null };
  }
  const references = roots.flatMap((r) => {
    const reference = buildReference(project, folderName, r);
    return reference ? [reference] : [];
  });
  return {
    text: references.map((r) => r.text).join('\n'),
    // One item keeps today's custom format; several carry only the text.
    data: references.length === 1 ? (references[0]?.data ?? null) : null,
  };
}

/**
 * Writes the tab's copy to the stash, for other tabs and a reload (decision 3). Asynchronous: it never delays the
 * toast, and a failure leaves the copy tab-only. A storage that cannot be found again (a folder without a copy id)
 * keeps it tab-only too.
 */
function stashTabCopy(copy: TabCopy): void {
  const source = copySourceDescriptorOf(copy.source);
  if (!source) return;
  const record: StashRecord = {
    id: `${copy.copiedAt}-${Math.random().toString(36).slice(2)}`,
    copiedAt: copy.copiedAt,
    projectId: copy.projectId,
    ...(copy.copyId === undefined ? {} : { copyId: copy.copyId }),
    text: copy.text,
    snapshot: copy.snapshot,
    source,
  };
  // One write at a time, in the order of the copies: an older one never lands over a newer one.
  stashWrites = stashWrites
    .then(() => writeStash(record))
    .then((written) => {
      if (written) postStashChanged();
    });
}

let stashWrites: Promise<void> = Promise.resolve();

/**
 * Ctrl+C on markings and containers: takes the tab's copy from the committed project and writes the text.
 * `false` when there was nothing to copy or the clipboard refused.
 */
export async function copyItemsToTab(
  editor: EditorContextValue,
  /** The roots to copy; the item menus pass the item (or the selection it belongs to). Default: the selection. */
  roots: readonly CopyRef[] = copyableRefs(editor),
): Promise<boolean> {
  const { store, ui } = editor;
  const project = store.committed.peek();
  const refs = roots;
  if (!project || refs.length === 0) return false;
  const snapshot = copySnapshot(project, refs);
  const { text, data } = copyText(editor, project, snapshot.roots);
  const { storage } = editor.session;
  currentCopy = {
    projectId: project.project.id,
    ...(storage.copyId === undefined ? {} : { copyId: storage.copyId }),
    text,
    snapshot,
    source: storage,
    readImage: (path) => editor.session.readImage(path),
    copiedAt: Date.now(),
  };
  const ok = await writeClipboardText(
    text,
    data === null ? undefined : { mime: ITEM_CLIPBOARD_MIME, data },
  );
  // Other tabs only get a copy the person was told succeeded.
  if (ok) stashTabCopy(currentCopy);
  const n = snapshot.roots.length;
  showToast(
    ui,
    t(ok ? (n === 1 ? 'copy.itemDone' : 'copy.itemsDone') : 'copy.failed', { n }),
  );
  return ok;
}

/** What the `copy` shortcut does now: the markings and containers selected, or the reference as before. */
export type CopyAction =
  | { readonly kind: 'items' }
  | { readonly kind: 'reference'; readonly target: CopyTarget };

/** Text selected on the page, or (with no folder, so no reference) a property or annotation in focus. */
function keyLeftToBrowser(editor: EditorContextValue): boolean {
  if (globalThis.getSelection?.()?.toString()) return true;
  if (canCopyItems(editor)) return false;
  return (focusedPropertyTarget() ?? focusedAnnotationTarget()) !== null;
}

/**
 * What Ctrl+C would do now, or `null` when the key goes on to the browser (text selected on the page, nothing to
 * copy). A property or annotation in focus keeps its reference, and without a folder (no reference) leaves the key to
 * the browser; otherwise markings and containers copy with or without a folder.
 */
export function copyActionOf(editor: EditorContextValue): CopyAction | null {
  if (keyLeftToBrowser(editor)) return null;
  const target = canCopyItems(editor) ? copyShortcutTarget(editor) : null;
  if (target && target.kind !== 'm' && target.kind !== 'i') {
    return { kind: 'reference', target };
  }
  if (copyableRefs(editor).length > 0) return { kind: 'items' };
  return target ? { kind: 'reference', target } : null;
}
