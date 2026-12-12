import { cleanup, render } from '@testing-library/preact';
import { clearTabCopy, copyItemsToTab, tabCopy } from '../../src/app/itemClipboard';
import { modalOpen } from '../../src/ui/focus';
import { selectItems } from '../../src/store/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useImageIntake, type ImageIntake } from '../../src/app/useImageIntake';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import type { EditorNotices } from '../../src/app/useEditorNotices';
import type { CanvasController } from '../../src/canvas/CanvasController';
import { t } from '../../src/i18n';
import { EditorContext } from '../../src/ui/EditorContext';
import { createHarness } from '../components/harness';
import { sampleProject } from '../model/fixtures';

// Dropping and pasting images: what each gesture really does (#971, phase 1).

const png = (name: string) =>
  new File([new Uint8Array([1])], name, { type: 'image/png' });
const text = (name: string) => new File(['x'], name, { type: 'text/plain' });

function setup(busy = false, active = true, readOnly = false, projectId?: string) {
  const base = sampleProject();
  const harness = createHarness(
    projectId ? { ...base, project: { ...base.project, id: projectId } } : base,
    readOnly,
  );
  const addImages = vi.spyOn(harness.context.session, 'addImages').mockResolvedValue({
    added: [],
    failed: [],
  } as unknown as Awaited<ReturnType<typeof harness.context.session.addImages>>);
  const replaceImage = vi
    .spyOn(harness.context.session, 'replaceImage')
    .mockResolvedValue('replaced' as never);
  const canvas = {
    imageIdAt: vi.fn(() => 'I1'),
    canvasPointAt: vi.fn(() => ({ x: 1, y: 2 })),
    viewportCenter: vi.fn(() => ({ x: 3, y: 4 })),
    setDropTarget: vi.fn(),
    fitAll: vi.fn(),
    isInteracting: vi.fn(() => false),
    revealSelection: vi.fn(),
  };
  harness.context.canvas.current = canvas as unknown as CanvasController;
  const setMessage = vi.fn();
  const show = vi.fn();
  const dialogs = { show } as unknown as EditorDialogs;
  const notices: EditorNotices = {
    progress: busy ? 'importando' : null,
    message: null,
    busy,
    setProgress: vi.fn(),
    setMessage,
  };
  let intake!: ImageIntake;
  const Probe = () => {
    intake = useImageIntake({ dialogs, notices, active });
    return null;
  };
  render(
    <EditorContext.Provider value={harness.context}>
      <Probe />
    </EditorContext.Provider>,
  );
  return {
    intake: () => intake,
    addImages,
    replaceImage,
    setMessage,
    show,
    harness,
    canvas,
  };
}

function dropEvent(files: File[]): DragEvent {
  const event = new Event('drop', { cancelable: true, bubbles: true }) as DragEvent;
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: ['Files'], files, items: { length: files.length } },
  });
  return event;
}

function pasteEvent(files: File[]): ClipboardEvent {
  const event = new Event('paste', { cancelable: true, bubbles: true }) as ClipboardEvent;
  Object.defineProperty(event, 'clipboardData', { value: { files } });
  return event;
}

afterEach(() => {
  cleanup();
  clearTabCopy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useImageIntake: drop (#971, item 2)', () => {
  it('an image over an existing image replaces it', async () => {
    const s = setup();
    s.intake().dropHandlers.onDrop(dropEvent([png('a.png')]));
    await vi.waitFor(() => expect(s.replaceImage).toHaveBeenCalledOnce());
    expect(s.addImages).not.toHaveBeenCalled();
  });

  it('an image + a non-image file does not replace: it enters as a new container and warns', async () => {
    const s = setup();
    s.intake().dropHandlers.onDrop(dropEvent([png('a.png'), text('note.txt')]));
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalledOnce());
    expect(s.replaceImage).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(s.setMessage).toHaveBeenCalledWith(
        t('editor.dropIgnored', { names: 'note.txt' }),
      ),
    );
  });
});

describe('useImageIntake: paste (#971, item 3)', () => {
  it('pasting an image imports it', async () => {
    const s = setup();
    window.dispatchEvent(pasteEvent([png('a.png')]));
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalledOnce());
  });

  it('an editor hidden behind the History view takes no pasted image', () => {
    const s = setup(false, false);
    const event = pasteEvent([png('a.png')]);
    window.dispatchEvent(event);
    expect(s.addImages).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('with an import in progress (busy) the paste is ignored, like the drop', () => {
    const s = setup(true);
    const event = pasteEvent([png('a.png')]);
    window.dispatchEvent(event);
    expect(s.addImages).not.toHaveBeenCalled();
  });
});

describe('useImageIntake: paste with an image container selected (#2721, CE3)', () => {
  const selectI1 = (s: ReturnType<typeof setup>) => {
    s.harness.ui.selection.value = { kind: 'image', id: 'I1' };
  };
  type PasteDialog = {
    kind: string;
    containerId: string;
    file: File;
    resolve: (answer: 'replace' | 'add' | null) => void;
  };

  it('asks: opens the paste dialog and does not add yet', () => {
    const s = setup();
    selectI1(s);
    window.dispatchEvent(pasteEvent([png('a.png')]));
    expect(s.show).toHaveBeenCalledOnce();
    const dialog = s.show.mock.calls[0]?.[0] as PasteDialog;
    expect(dialog.kind).toBe('pasteImage');
    expect(dialog.containerId).toBe('I1');
    expect(s.addImages).not.toHaveBeenCalled();
    expect(s.replaceImage).not.toHaveBeenCalled();
  });

  it('"replace" replaces the selected image', async () => {
    const s = setup();
    selectI1(s);
    window.dispatchEvent(pasteEvent([png('a.png')]));
    (s.show.mock.calls[0]?.[0] as PasteDialog).resolve('replace');
    await vi.waitFor(() => expect(s.replaceImage).toHaveBeenCalledOnce());
    expect(s.replaceImage.mock.calls[0]?.[0]).toBe('I1');
    expect(s.addImages).not.toHaveBeenCalled();
  });

  it('"add" adds as a new container at the view center', async () => {
    const s = setup();
    selectI1(s);
    window.dispatchEvent(pasteEvent([png('a.png')]));
    (s.show.mock.calls[0]?.[0] as PasteDialog).resolve('add');
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalledOnce());
    expect(s.addImages.mock.calls[0]?.[1]).toEqual({ center: { x: 3, y: 4 } });
    expect(s.replaceImage).not.toHaveBeenCalled();
  });

  it('cancel (null) pastes nothing', async () => {
    const s = setup();
    selectI1(s);
    window.dispatchEvent(pasteEvent([png('a.png')]));
    (s.show.mock.calls[0]?.[0] as PasteDialog).resolve(null);
    await Promise.resolve();
    expect(s.addImages).not.toHaveBeenCalled();
    expect(s.replaceImage).not.toHaveBeenCalled();
  });

  it('with a marking selected it adds directly, with no dialog', async () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    window.dispatchEvent(pasteEvent([png('a.png')]));
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalledOnce());
    expect(s.show).not.toHaveBeenCalled();
  });

  it('without a selection it adds directly, with no dialog', async () => {
    const s = setup();
    window.dispatchEvent(pasteEvent([png('a.png')]));
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalledOnce());
    expect(s.show).not.toHaveBeenCalled();
  });

  it('several pasted images add directly, with no dialog', async () => {
    const s = setup();
    selectI1(s);
    window.dispatchEvent(pasteEvent([png('a.png'), png('b.png')]));
    await vi.waitFor(() => expect(s.addImages).toHaveBeenCalled());
    expect(s.show).not.toHaveBeenCalled();
  });
});

// View (stage #3181, VE1, decision 14): a pasted or dropped image file is not taken; the toast says how to add images.
describe('useImageIntake: View (editing off)', () => {
  it('a dropped image adds and replaces nothing, shows the toast and sets dropEffect to none', () => {
    const s = setup();
    s.harness.context.ui.editing.value = false;
    const over = dropEvent([png('a.png')]);
    (over.dataTransfer as unknown as { dropEffect: string }).dropEffect = 'copy';
    s.intake().dropHandlers.onDragOver(over);
    expect((over.dataTransfer as unknown as { dropEffect: string }).dropEffect).toBe(
      'none',
    );
    s.intake().dropHandlers.onDrop(dropEvent([png('a.png')]));
    expect(s.addImages).not.toHaveBeenCalled();
    expect(s.replaceImage).not.toHaveBeenCalled();
    expect(s.harness.context.ui.toast.value).toBe(t('editor.editToAddImages'));
  });

  it('dragging an image over the canvas shows the toast once (the browser fires no drop after dropEffect none)', () => {
    const s = setup();
    const { ui } = s.harness.context;
    ui.editing.value = false;
    s.intake().dropHandlers.onDragOver(dropEvent([png('a.png')]));
    expect(ui.toast.value).toBe(t('editor.editToAddImages'));
    ui.toast.value = null;
    // Already showing: another dragover leaves it alone (it would renew the timer at every event).
    ui.toast.value = t('editor.editToAddImages');
    const spy = vi.spyOn(ui.toast, 'value', 'set');
    s.intake().dropHandlers.onDragOver(dropEvent([png('a.png')]));
    expect(spy).not.toHaveBeenCalled();
  });

  it('a pasted image adds nothing and shows the toast', () => {
    const s = setup();
    s.harness.context.ui.editing.value = false;
    window.dispatchEvent(pasteEvent([png('a.png')]));
    expect(s.addImages).not.toHaveBeenCalled();
    expect(s.show).not.toHaveBeenCalled();
    expect(s.harness.context.ui.toast.value).toBe(t('editor.editToAddImages'));
  });

  it('a paste without an image file shows no toast', () => {
    const s = setup();
    s.harness.context.ui.editing.value = false;
    window.dispatchEvent(pasteEvent([]));
    expect(s.harness.context.ui.toast.value).toBeNull();
  });
});

// Stage #3249, phase CP5, decision 3: the `paste` event also takes the tab's copy of markings and containers.
describe('useImageIntake: paste of the tab copy (#3249, CP5)', () => {
  const textPaste = (text: string): ClipboardEvent => {
    const event = new Event('paste', {
      cancelable: true,
      bubbles: true,
    }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: {
        files: [],
        getData: (type: string) => (type === 'text/plain' ? text : ''),
      },
    });
    return event;
  };

  /** Ctrl+C of `ids` in the harness, so the tab holds a copy. */
  async function copied(s: ReturnType<typeof setup>, ...ids: string[]) {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn(() => Promise.resolve()) },
    });
    selectItems(
      s.harness.ui,
      ids.map((id) => ({ kind: id.startsWith('I') ? 'image' : 'marking', id })),
    );
    await copyItemsToTab(s.harness.context);
    return tabText();
  }
  const tabText = () => {
    return tabCopy()?.text ?? '';
  };
  const markingCount = (s: ReturnType<typeof setup>) =>
    s.harness.project().markings.length;

  it('pastes the text equal to the tab copy, takes the event and selects the new marking', async () => {
    const s = setup();
    const text = await copied(s, 'M3');
    const before = markingCount(s);
    const event = textPaste(text);
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(markingCount(s)).toBe(before + 1));
    expect(s.canvas.revealSelection).toHaveBeenCalled();
    expect(s.addImages).not.toHaveBeenCalled();
  });

  it('the tab copy read back with CRLF line ends (Windows) still pastes', async () => {
    const s = setup();
    const text = await copied(s, 'M3', 'M4');
    expect(text).toContain('\n');
    const before = markingCount(s);
    const event = textPaste(text.replace(/\n/g, '\r\n'));
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(markingCount(s)).toBe(before + 2));
  });

  it('other text pastes nothing and leaves the event to the browser', async () => {
    const s = setup();
    await copied(s, 'M3');
    const before = markingCount(s);
    const event = textPaste('something else');
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    await Promise.resolve();
    expect(markingCount(s)).toBe(before);
  });

  it('an image on the clipboard still goes first', async () => {
    const s = setup();
    const text = await copied(s, 'M3');
    const event = new Event('paste', {
      cancelable: true,
      bubbles: true,
    }) as ClipboardEvent;
    Object.defineProperty(event, 'clipboardData', {
      value: { files: [png('a.png')], getData: () => text },
    });
    window.dispatchEvent(event);
    expect(s.addImages).toHaveBeenCalledTimes(1);
  });

  it('nothing selected pastes on the canvas of the open page', async () => {
    const s = setup();
    const text = await copied(s, 'M3');
    selectItems(s.harness.ui, []);
    window.dispatchEvent(textPaste(text));
    await vi.waitFor(() =>
      expect(s.harness.project().markings.at(-1)?.containerId).toBeNull(),
    );
  });

  it('a container selected receives the paste inside it', async () => {
    const s = setup();
    const text = await copied(s, 'M4');
    selectItems(s.harness.ui, [{ kind: 'image', id: 'I1' }]);
    window.dispatchEvent(textPaste(text));
    await vi.waitFor(() =>
      expect(s.harness.project().markings.at(-1)?.containerId).toBe('I1'),
    );
  });

  it('a marking selected receives the paste beside it, as its sibling', async () => {
    const s = setup();
    const text = await copied(s, 'M3');
    window.dispatchEvent(textPaste(text));
    await vi.waitFor(() => {
      const last = s.harness.project().markings.at(-1);
      expect(last?.id).not.toBe('M3');
      expect(last?.parentId).toBe(
        s.harness.project().markings.find((m) => m.id === 'M3')?.parentId,
      );
    });
  });

  it('another project: pastes through the session with a source and takes the event', async () => {
    const first = setup();
    const text = await copied(first, 'M3');
    cleanup();
    const s = setup(false, true, false, 'another-project');
    const before = markingCount(s);
    const event = textPaste(text);
    const prevent = vi.spyOn(event, 'preventDefault');
    window.dispatchEvent(event);
    await vi.waitFor(() => expect(markingCount(s)).toBe(before + 1));
    expect(prevent).toHaveBeenCalled();
  });

  it('View shows the edit toast; read-only, a modal, an import and a gesture ignore it', async () => {
    const s = setup();
    const text = await copied(s, 'M3');
    const before = markingCount(s);
    s.harness.ui.editing.value = false;
    window.dispatchEvent(textPaste(text));
    expect(s.harness.ui.toast.value).toBe(t('paste.editToPaste'));
    s.harness.ui.editing.value = true;
    s.harness.ui.toast.value = null;

    modalOpen.value += 1;
    window.dispatchEvent(textPaste(text));
    modalOpen.value -= 1;

    s.canvas.isInteracting.mockReturnValue(true);
    window.dispatchEvent(textPaste(text));
    s.canvas.isInteracting.mockReturnValue(false);
    await Promise.resolve();
    expect(markingCount(s)).toBe(before);
    expect(s.harness.ui.toast.value).toBeNull();
  });

  it('read-only and an import in progress ignore it', async () => {
    const readOnly = setup(false, true, true);
    const text = await copied(readOnly, 'M3');
    const before = markingCount(readOnly);
    const event = textPaste(text);
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(markingCount(readOnly)).toBe(before);
    cleanup();

    const busy = setup(true);
    const busyText = await copied(busy, 'M3');
    const busyBefore = markingCount(busy);
    window.dispatchEvent(textPaste(busyText));
    await Promise.resolve();
    expect(markingCount(busy)).toBe(busyBefore);
  });
});
