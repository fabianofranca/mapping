import { useEffect, useRef } from 'preact/hooks';
import { modalOpen } from '../ui/focus';
import { t } from '../i18n';
import type { ProjectContainer } from '../model';
import type { AspectChange } from '../store/session';
import { useEditor } from '../ui/EditorContext';
import { peekSelectedItems, showToast } from '../store/ui';
import { readClipboardImage } from '../utils/clipboard';
import {
  dragHasFiles,
  imagesFromPaste,
  nameForPasted,
  pasteTarget,
  splitImageFiles,
} from './imageIntake';
import { tabCopy, type TabCopy } from './itemClipboard';
import { pasteTabCopy } from './itemPaste';
import { isTextInput } from './shortcuts';
import type { EditorDialogs } from './useEditorDialogs';
import type { EditorNotices } from './useEditorNotices';

interface ImageIntakeOptions {
  readonly dialogs: EditorDialogs;
  readonly notices: EditorNotices;
  /** `false` while the editor is hidden behind the History view: it takes no pasted image. */
  readonly active?: boolean;
}

export interface ImageIntake {
  readonly imageInput: { current: HTMLInputElement | null };
  readonly replaceInput: { current: HTMLInputElement | null };
  onImagesChosen(input: HTMLInputElement): Promise<void>;
  onReplaceChosen(input: HTMLInputElement): Promise<void>;
  /** Add button: opens the file picker. */
  onAddClick(): void;
  requestReplace(image: ProjectContainer): void;
  /** Canvas menu: replaces the container's file with the clipboard image (read on the click). */
  replaceFromClipboard(containerId: string): Promise<void>;
  readonly dropHandlers: {
    readonly onDragOver: (e: DragEvent) => void;
    readonly onDragLeave: (e: DragEvent) => void;
    readonly onDrop: (e: DragEvent) => void;
  };
}

/** The same text, whatever the line ends: on Windows the clipboard may give back CRLF where the copy wrote LF. */
const sameLines = (a: string, b: string): boolean =>
  a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

/** The tab's copy when the pasted `text/plain` is its text, else `null`. */
function pastedTabCopy(e: ClipboardEvent): TabCopy | null {
  const copy = tabCopy();
  if (!copy) return null;
  const text = e.clipboardData?.getData('text/plain');
  return text !== undefined && sameLines(text, copy.text) ? copy : null;
}

/** Image intake: pick, paste, drag and drop, and replace an image's file. */
export function useImageIntake({
  dialogs,
  notices,
  active = true,
}: ImageIntakeOptions): ImageIntake {
  const editor = useEditor();
  const { session, store, ui, canvas } = editor;
  const { busy, setProgress, setMessage } = notices;
  const readOnly = store.locked.value;
  const imageInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);

  /** Importa as imagens; `center` (canvas) as posiciona perto de um ponto. */
  const addFiles = async (files: readonly File[], center?: { x: number; y: number }) => {
    if (files.length === 0 || readOnly) return;
    setMessage(null);
    const failed: string[] = [];
    const added: string[] = [];
    // One call per file to show the progress.
    for (const [index, file] of files.entries()) {
      setProgress(t('editor.importing', { current: index + 1, total: files.length }));
      const result = await session.addImages([file], { center });
      failed.push(...result.failed);
      added.push(...result.added);
    }
    setProgress(null);
    const last = store.project.peek()?.containers.find((i) => i.file === added.at(-1));
    if (last) {
      ui.selection.value = { kind: 'image', id: last.id };
      if (!center) canvas.current?.fitAll();
    }
    if (failed.length > 0)
      setMessage(t('editor.importFailed', { names: failed.join(', ') }));
  };

  const addAtViewCenter = (files: readonly File[]) =>
    addFiles(files, canvas.current?.viewportCenter());

  const askAspectChange = (change: AspectChange) =>
    new Promise<boolean>((resolve) => dialogs.show({ kind: 'aspect', change, resolve }));

  const busyRef = useRef(busy);
  busyRef.current = busy;

  const replaceWith = async (containerId: string, file: File) => {
    setMessage(null);
    setProgress(t('image.replacing'));
    const result = await session.replaceImage(containerId, file, askAspectChange);
    setProgress(null);
    if (result === 'failed') setMessage(t('image.replaceFailed'));
    else if (result === 'locked') setMessage(t('image.replaceLocked'));
  };

  /** The clipboard image replaces the container's file; the toast says what went wrong. */
  const replaceFromClipboard = async (containerId: string) => {
    // Like paste and drop: an import in progress owns the notice, and no prompt opens for a click ignored.
    if (busyRef.current) return;
    const result = await readClipboardImage();
    if (result.kind === 'image')
      return replaceWith(containerId, nameForPasted(result.blob));
    const key =
      result.kind === 'empty'
        ? 'image.clipboardEmpty'
        : result.kind === 'denied'
          ? 'image.clipboardDenied'
          : result.kind === 'unfocused'
            ? 'image.clipboardUnfocused'
            : 'image.replaceFailed';
    showToast(ui, t(key));
  };

  // Ctrl/Cmd+V with focus outside text fields adds the copied image, or, with one image container
  // selected, asks whether to replace it. The listener is subscribed once; `pasteFiles` points to
  // the current version of this function.
  const pasteFiles = useRef<(files: readonly File[]) => void>(() => {});
  pasteFiles.current = (files) => {
    const project = store.project.peek();
    const containerId = project
      ? pasteTarget(peekSelectedItems(ui), project, files.length)
      : null;
    const [file] = files;
    if (containerId === null || !file) return void addAtViewCenter(files);
    dialogs.show({
      kind: 'pasteImage',
      containerId,
      file,
      resolve: (answer) => {
        if (answer === 'replace') void replaceWith(containerId, file);
        else if (answer === 'add') void addAtViewCenter(files);
      },
    });
  };
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    /** `text/plain` equal to the tab's copy pastes it; any other text is the browser's. */
    const pasteItems = (e: ClipboardEvent) => {
      const copy = pastedTabCopy(e);
      if (!copy) return;
      if (!store.project.peek() || store.locked.peek() || busyRef.current) return;
      // View and another project's copy only get their toast, which `pasteTabCopy` shows.
      if (ui.editing.peek() && copy.projectId === store.project.peek()?.project.id) {
        e.preventDefault();
      }
      void pasteTabCopy(editor);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!activeRef.current || isTextInput(e.target) || modalOpen.peek() > 0) return;
      const files = imagesFromPaste(e.clipboardData);
      // No image: the tab's copy of markings and containers (stage #3249, decision 3).
      if (files.length === 0) return pasteItems(e);
      if (!store.project.peek() || store.locked.peek()) return;
      // View (stage #3181, decision 14): the image is not taken; the toast says how to add it.
      if (!ui.editing.peek()) return void showToast(ui, t('editor.editToAddImages'));
      e.preventDefault();
      // Import in progress: ignore, like the drop (two imports would reset each other's progress).
      if (busyRef.current) return;
      pasteFiles.current(files);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [store, ui, editor]);

  // ---- Arrastar e soltar arquivos ----

  /** Image under the point that a dropped file would replace; a container without a file has no file to replace. */
  const replaceableImageAt = (e: DragEvent): string | null => {
    const containerId = canvas.current?.imageIdAt(e.clientX, e.clientY) ?? null;
    const image =
      containerId && store.project.peek()?.containers.find((i) => i.id === containerId);
    return image && image.file !== null ? image.id : null;
  };

  const dropTargetAt = (e: DragEvent) => {
    const single = (e.dataTransfer?.items.length ?? 0) === 1;
    return { containerId: single ? replaceableImageAt(e) : null };
  };

  /** A drag the canvas will not take: the cursor says so and, in View, the toast says how to add images. */
  const rejectDrag = (e: DragEvent) => {
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
    // The browser fires no `drop` after `none`, so the hint comes now, once per drag.
    const hint = t('editor.editToAddImages');
    const inView = !readOnly && !busy && !ui.editing.peek();
    if (inView && ui.toast.peek() !== hint) showToast(ui, hint);
  };

  const onDragOver = (e: DragEvent) => {
    if (!dragHasFiles(e.dataTransfer)) return;
    // Always cancels the default action with a file: otherwise the browser opens the file in the tab (#972).
    e.preventDefault();
    if (readOnly || busy || !ui.editing.peek()) return rejectDrag(e);
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    canvas.current?.setDropTarget(dropTargetAt(e));
  };

  const onDragLeave = (e: DragEvent) => {
    // Only clears when leaving the area (dragleave also fires between children).
    if (e.relatedTarget instanceof Node && e.currentTarget instanceof Node) {
      if (e.currentTarget.contains(e.relatedTarget)) return;
    }
    canvas.current?.setDropTarget(null);
  };

  const onDrop = (e: DragEvent) => {
    if (!dragHasFiles(e.dataTransfer)) return;
    e.preventDefault();
    canvas.current?.setDropTarget(null);
    if (readOnly || busy) return;
    if (!ui.editing.peek()) return void showToast(ui, t('editor.editToAddImages'));
    importDropped(e);
  };

  /** Replaces the image under the pointer with a single dropped file; otherwise adds the dropped files. */
  const importDropped = (e: DragEvent) => {
    const { images, ignored } = splitImageFiles([...(e.dataTransfer?.files ?? [])]);
    const [only] = images;
    const overImage = replaceableImageAt(e);
    const warn = () => {
      if (ignored.length > 0)
        setMessage(t('editor.dropIgnored', { names: ignored.join(', ') }));
    };
    if (!only) return warn();
    // Replaces only with exactly one dropped file, the same rule as the `dragover` highlight.
    if ((e.dataTransfer?.files.length ?? 0) === 1 && images.length === 1 && overImage) {
      void replaceWith(overImage, only).then(warn);
      return;
    }
    const point = canvas.current?.canvasPointAt(e.clientX, e.clientY);
    void addFiles(images, point).then(warn);
  };

  return {
    imageInput,
    replaceInput,
    onImagesChosen: async (input) => {
      const files = [...(input.files ?? [])];
      input.value = '';
      await addFiles(files);
    },
    onReplaceChosen: async (input) => {
      const file = input.files?.[0];
      input.value = '';
      const containerId = replaceTarget.current;
      replaceTarget.current = null;
      if (!file || !containerId) return;
      await replaceWith(containerId, file);
    },
    onAddClick: () => imageInput.current?.click(),
    requestReplace: (image) => {
      replaceTarget.current = image.id;
      replaceInput.current?.click();
    },
    replaceFromClipboard,
    dropHandlers: { onDragOver, onDragLeave, onDrop },
  };
}

/** The hidden `<input type="file">`s that the add button and "Replace image" trigger. */
export function ImageInputs({ intake }: { readonly intake: ImageIntake }) {
  return (
    <>
      <input
        ref={intake.imageInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => void intake.onImagesChosen(e.currentTarget)}
      />
      <input
        ref={intake.replaceInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => void intake.onReplaceChosen(e.currentTarget)}
      />
    </>
  );
}
