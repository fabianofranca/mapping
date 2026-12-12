// Paste and duplicate from the app (stage #3249, decisions 3, 4, 12, 13 and 14): the target, the point, the
// toasts and the selection afterwards. The model places the copy, the session copies the image files and the store
// applies it in one undo entry; this file only decides what the keyboard asks of them.
import { t, type TranslationKey } from '../i18n';
import type { CopyRef, CopySnapshot } from '../model/copySnapshot';
import type { CrossProjectNeed } from '../model/crossProjectPaste';
import type { PasteTarget } from '../model/pasteItems';
import type { PasteError, PasteOutcome, PasteProgress } from '../store/session';
import { hideToast, selectItems, showToast, type SelectionItem } from '../store/ui';
import type { EditorContextValue } from '../ui/EditorContext';
import { readStash } from '../storage/copyStash';
import type { CopySource } from '../store/session';
import { reportError } from '../utils/report';
import { copySourceOf, hasFiles, noFilesSource, openCopySource } from './copySource';
import {
  copyableRefs,
  isSameProject,
  newestCopy,
  refreshStashHeader,
  type NewestCopy,
} from './itemClipboard';

/** The model's and the session's refusals that have a text of their own; the rest is `paste.failed`. */
const REFUSAL_TEXTS: Readonly<Partial<Record<PasteError, TranslationKey>>> = {
  'rect-out-of-image': 'paste.tooBig',
  'image-overlap': 'paste.tooBig',
  'spec-missing': 'paste.specMissing',
  'principal-only': 'paste.principalOnly',
  'image-missing': 'paste.imageMissing',
  'source-missing': 'paste.sourceMissing',
};

/** A cross-project refusal's toast with the names of what the target lacks (decisions 5 and 12). */
function needToast(need: CrossProjectNeed): string {
  switch (need.code) {
    case 'spec-missing':
      return t('paste.applySpec', { spec: need.spec });
    case 'type-missing':
      return t('paste.specLacks', { spec: need.spec, item: need.item });
    case 'icon-pack-missing':
      return t('paste.addIconPack', { pack: need.pack });
    case 'style-missing':
      return t('paste.createStyle', { style: need.style, type: need.type });
  }
}

// One paste or duplicate at a time: a second key press while the files are copied would paste twice.
let running = false;

/** Where the keyboard pastes: the primary selection decides (decision 4), and the view center is the point. */
export function pasteTargetOf(editor: EditorContextValue): PasteTarget | null {
  const { store, ui, session, canvas } = editor;
  const project = store.project.peek();
  if (!project) return null;
  const point = canvas.current?.viewportCenter() ?? { x: 0, y: 0 };
  const selection = ui.selection.peek();
  if (
    selection?.kind === 'image' &&
    project.containers.some((c) => c.id === selection.id)
  ) {
    return { kind: 'container', containerId: selection.id, point };
  }
  if (
    selection?.kind === 'marking' &&
    project.markings.some((m) => m.id === selection.id)
  ) {
    return { kind: 'marking', markingId: selection.id, point };
  }
  return { kind: 'canvas', pageId: session.page.openId(), point };
}

/**
 * Can the key act now? Read-only and review ignore it, a pointer gesture or another paste in progress too; View
 * shows its toast (`viewToast`) and does nothing else.
 */
function canAct(editor: EditorContextValue, viewToast: TranslationKey): boolean {
  const { store, ui, canvas } = editor;
  if (!store.project.peek() || store.locked.peek() || running) return false;
  if (canvas.current?.isInteracting()) return false;
  if (!ui.editing.peek()) {
    showToast(ui, t(viewToast));
    return false;
  }
  return true;
}

/** The pasted roots become the selection (the first one is the primary) and the canvas reveals them. */
function selectPasted(editor: EditorContextValue, roots: readonly CopyRef[]): void {
  const items: SelectionItem[] = roots.map((r) =>
    r.kind === 'i' ? { kind: 'image', id: r.id } : { kind: 'marking', id: r.id },
  );
  // The last item is the primary: the roots come first-primary, so they go in reversed.
  selectItems(editor.ui, items.reverse());
  editor.canvas.current?.revealSelection();
}

/** Shows what a paste or a duplicate did; a refusal also goes to the Diagnostics. */
function finish(editor: EditorContextValue, outcome: PasteOutcome): boolean {
  if (outcome.ok) {
    selectPasted(editor, outcome.value);
    return true;
  }
  if (outcome.need) {
    showToast(editor.ui, needToast(outcome.need));
    return false;
  }
  const key = REFUSAL_TEXTS[outcome.error];
  if (!key) reportError('paste', new Error(`paste refused: ${outcome.error}`));
  showToast(editor.ui, t(key ?? 'paste.failed'));
  return false;
}

async function run(
  editor: EditorContextValue,
  start: (onProgress: (progress: PasteProgress) => void) => Promise<PasteOutcome>,
): Promise<boolean> {
  running = true;
  let reported = false;
  try {
    const outcome = await start((progress) => {
      reported = true;
      showToast(editor.ui, t('paste.progress', { ...progress }));
    });
    // The progress line is done once the copy is placed; a refusal replaces it with its own toast.
    if (outcome.ok && reported) hideToast(editor.ui);
    return finish(editor, outcome);
  } catch (e) {
    reportError('paste', e);
    showToast(editor.ui, t('paste.failed'));
    return false;
  } finally {
    running = false;
  }
}

/** What a paste needs: the snapshot and, for another project, where to read its files (`undefined`: same project). */
type Resolved =
  | { readonly snapshot: CopySnapshot; readonly source: CopySource | undefined }
  | { readonly refusal: PasteOutcome };

const refused = (error: PasteError): { readonly refusal: PasteOutcome } => ({
  refusal: { ok: false, error },
});

/** A copy from the stash: its snapshot is read at paste time and its source opened in this tab (decision 3). */
async function resolveStashed(
  editor: EditorContextValue,
  expected: string | undefined,
): Promise<Resolved> {
  const record = await readStash();
  if (!record) return refused('failed');
  // Another tab copied again since this tab's header (the clipboard text matched the old one): never paste a copy
  // the person did not choose. The header catches up and the next paste uses the newer copy.
  if (record.id !== expected) {
    void refreshStashHeader();
    return refused('failed');
  }
  const { snapshot } = record;
  if (isSameProject(record, editor)) return { snapshot, source: undefined };
  if (!hasFiles(snapshot)) return { snapshot, source: noFilesSource() };
  const source = await openCopySource(record.source);
  return source ? { snapshot, source } : refused('source-missing');
}

/** The snapshot and the source of the newest copy (decisions 1 to 3 of #3869). */
async function resolveCopy(
  editor: EditorContextValue,
  newest: NewestCopy,
): Promise<Resolved> {
  const { tab } = newest;
  if (!tab) return resolveStashed(editor, newest.stashId);
  // Same project and copy: today's path. Anything else reads the files from the source (decisions 1 and 2).
  return {
    snapshot: tab.snapshot,
    source: isSameProject(tab, editor)
      ? undefined
      : copySourceOf(tab.readImage ? { readImage: tab.readImage } : tab.source),
  };
}

/**
 * Pastes the newest copy (decision 3 of #3869): the tab's or the one another tab (or a reload) left in the stash,
 * also into another project. `false` when nothing was pasted.
 */
export async function pasteTabCopy(
  editor: EditorContextValue,
  /** The target of a menu paste; the keyboard leaves it out and the selection decides. */
  menuTarget?: PasteTarget,
): Promise<boolean> {
  const newest = newestCopy();
  const project = editor.store.project.peek();
  if (!newest || !project) return false;
  if (!canAct(editor, 'paste.editToPaste')) return false;
  const target = menuTarget ?? pasteTargetOf(editor);
  if (!target) return false;
  return run(editor, async (onProgress) => {
    const resolved = await resolveCopy(editor, newest);
    if ('refusal' in resolved) return resolved.refusal;
    return editor.session.pasteItems(
      resolved.snapshot,
      target,
      onProgress,
      resolved.source,
    );
  });
}

/** Duplicates the selection beside itself (decision 12), never touching the tab's copy or the clipboard. */
export async function duplicateSelection(
  editor: EditorContextValue,
  /** The roots of a menu duplicate; the keyboard leaves it out and the selection decides. */
  roots?: readonly CopyRef[],
): Promise<boolean> {
  const refs = roots ?? copyableRefs(editor);
  if (refs.length === 0 || !canAct(editor, 'copy.editToDuplicate')) return false;
  return run(editor, (onProgress) => editor.session.duplicateItems(refs, onProgress));
}

/** Why the menu's Paste is disabled, or `null` when a copy is known (decision 16; any project's, #3869). */
export function pasteBlockedKey(
  editor: Pick<EditorContextValue, 'store'>,
): TranslationKey | null {
  return newestCopy() && editor.store.project.value ? null : 'paste.nothing';
}
