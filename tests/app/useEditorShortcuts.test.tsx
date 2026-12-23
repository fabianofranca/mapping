import { act, cleanup, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { HelpTip } from '../../src/ui/controls';
import { modalOpen } from '../../src/ui/focus';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasController } from '../../src/canvas/CanvasController';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import type { ProjectCommands } from '../../src/app/useProjectCommands';
import { useEditorShortcuts } from '../../src/app/useEditorShortcuts';
import { t } from '../../src/i18n';
import {
  ITEM_CLIPBOARD_MIME,
  createArrow,
  parseAnyRef,
  parseRef,
  type Project,
} from '../../src/model';
import * as imageCrop from '../../src/storage/imageCrop';
import {
  RESIZE_STEP,
  hideToolWindow,
  isToolWindowOpen,
  resetToolWindowSize,
  showToolWindow,
  toolWindowSizes,
} from '../../src/store/toolWindows';
import { EditorContext } from '../../src/ui/EditorContext';
import { locale } from '../../src/store/settings';
import { clearTabCopy, tabCopy } from '../../src/app/itemClipboard';
import { selectItems, setEditing } from '../../src/store/ui';
import { createHarness, type Harness } from '../components/harness';
import { buildMergeProposal, mergeProjects, renameMarking } from '../../src/model';
import {
  PanelWithShortcuts,
  openReviewHarness,
  renderInEditor,
} from '../components/review/reviewHarness';
import { sampleProject } from '../model/fixtures';
import { cadastroProject } from '../model/specFixtures';
import { viewProject } from '../support/viewDrawingFixtures';
import { projectWithModes } from '../components/drawingModeFixtures';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';

// Editor shortcuts wired to the store, the UI and the canvas: what each key really does
// (the key → shortcut translation is tested separately, in `shortcuts.test.ts`).

type Mods = Partial<Record<'ctrl' | 'meta' | 'shift' | 'alt', boolean>>;

interface Fake {
  readonly harness: Harness;
  readonly dialogs: {
    [K in keyof EditorDialogs]: EditorDialogs[K] extends (...a: never[]) => unknown
      ? ReturnType<typeof vi.fn>
      : EditorDialogs[K];
  };
  readonly commands: {
    exportProject: ReturnType<typeof vi.fn>;
    closeProject: () => Promise<void>;
  };
  readonly canvas: {
    cancelInteraction: ReturnType<typeof vi.fn>;
    isInteracting: ReturnType<typeof vi.fn>;
    centerSelection: ReturnType<typeof vi.fn>;
    revealSelection: ReturnType<typeof vi.fn>;
    zoomBy: ReturnType<typeof vi.fn>;
    zoomTo: ReturnType<typeof vi.fn>;
    fitAll: ReturnType<typeof vi.fn>;
    fitSelection: ReturnType<typeof vi.fn>;
  };
  readonly press: (key: string, mods?: Mods, init?: KeyboardEventInit) => KeyboardEvent;
  readonly rerender: (dialogs: EditorDialogs) => void;
  readonly unmount: () => void;
}

function Probe({
  dialogs,
  commands,
  enabled,
  busy,
}: {
  readonly dialogs: EditorDialogs;
  readonly commands: ProjectCommands;
  readonly enabled: boolean;
  readonly busy: boolean;
}) {
  useEditorShortcuts(dialogs, commands, enabled, busy);
  return null;
}

function setup({
  enabled = true,
  readOnly = false,
  busy = false,
  project = sampleProject(),
}: {
  enabled?: boolean;
  readOnly?: boolean;
  busy?: boolean;
  project?: Project;
} = {}): Fake {
  const harness = createHarness(project, readOnly);
  const canvas = {
    cancelInteraction: vi.fn(() => false),
    isInteracting: vi.fn(() => false),
    centerSelection: vi.fn(),
    revealSelection: vi.fn(),
    zoomBy: vi.fn(),
    zoomTo: vi.fn(),
    fitAll: vi.fn(),
    fitSelection: vi.fn(),
  };
  harness.context.canvas.current = canvas as unknown as CanvasController;
  const dialogs = {
    current: null,
    show: vi.fn(),
    close: vi.fn(),
    requestDeleteImage: vi.fn(),
    requestDeleteMarking: vi.fn(),
    requestDeleteItems: vi.fn(),
  } as unknown as Fake['dialogs'];
  const commands = {
    exportProject: vi.fn(() => Promise.resolve()),
    closeProject: () => Promise.resolve(),
  };
  const tree = (d: EditorDialogs) => (
    <EditorContext.Provider value={harness.context}>
      <Probe dialogs={d} commands={commands} enabled={enabled} busy={busy} />
    </EditorContext.Provider>
  );
  const view = render(tree(dialogs as unknown as EditorDialogs));
  return {
    harness,
    dialogs,
    commands,
    canvas,
    press: (key, mods = {}, init = {}) => {
      const event = new KeyboardEvent('keydown', {
        key,
        ctrlKey: mods.ctrl ?? false,
        metaKey: mods.meta ?? false,
        shiftKey: mods.shift ?? false,
        altKey: mods.alt ?? false,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      window.dispatchEvent(event);
      return event;
    },
    rerender: (d) => view.rerender(tree(d)),
    unmount: view.unmount,
  };
}

const marking = (h: Harness, id: string) => {
  const found = h.project().markings.find((m) => m.id === id);
  if (!found) throw new Error(id);
  return found;
};

/** Fires the event from an element (the target matters for text fields). */
function pressOn(el: Element, key: string, mods: Mods = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    bubbles: true,
    cancelable: true,
  });
  el.dispatchEvent(event);
  return event;
}

beforeEach(() => {
  for (const id of ['tree', 'details', 'incomplete'] as const) hideToolWindow(id);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('useEditorShortcuts: editing', () => {
  it('Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo, and the browser does not receive the key', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    expect(s.press('z', { ctrl: true }).defaultPrevented).toBe(true);
    expect(s.harness.project().layers[0]?.name).toBe('Lataria');
    s.press('z', { ctrl: true, shift: true });
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
    s.press('z', { ctrl: true });
    s.press('y', { ctrl: true });
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
  });

  it('Cmd+Z also undoes (macOS)', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    s.press('z', { meta: true });
    expect(s.harness.project().layers[0]?.name).toBe('Lataria');
  });

  it('outside field focus: Ctrl+Z in a text field belongs to the field, not the editor', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    const input = document.createElement('input');
    document.body.append(input);
    const event = pressOn(input, 'z', { ctrl: true });
    expect(event.defaultPrevented).toBe(false);
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
  });

  it('Ctrl+Z and Ctrl+Shift+Z reach the editor with the focus on a checkbox, a radio or a button (F3)', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    const radio = document.createElement('input');
    radio.type = 'radio';
    const button = document.createElement('button');
    document.body.append(checkbox, radio, button);
    for (const target of [checkbox, radio, button]) {
      expect(pressOn(target, 'z', { ctrl: true }).defaultPrevented).toBe(true);
      expect(s.harness.project().layers[0]?.name).toBe('Lataria');
      expect(pressOn(target, 'z', { ctrl: true, shift: true }).defaultPrevented).toBe(
        true,
      );
      expect(s.harness.project().layers[0]?.name).toBe('Pintura');
    }
    checkbox.remove();
    radio.remove();
    button.remove();
  });

  it('Esc without a gesture in progress clears the selection; with a gesture, it only cancels the gesture', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.canvas.cancelInteraction.mockReturnValue(true);
    s.press('Escape');
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    s.canvas.cancelInteraction.mockReturnValue(false);
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
  });

  it('Esc with the help tip open closes only the tip and does not clear the selection', async () => {
    locale.value = 'en-US';
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    render(<HelpTip name="Width" text="In pixels of the image." />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    const button = screen.getByRole('button', { name: 'About Width' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    // With no tip open, Esc goes to whoever handles it today.
    await user.keyboard('{Escape}');
    expect(s.harness.ui.selection.value).toBeNull();
  });

  it('Esc with the Catalog open and focus on the strip Catalog button closes only the Catalog and keeps the selection', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const button = document.createElement('button');
    button.setAttribute('data-strip-window', 'catalog');
    document.body.append(button);
    button.focus();
    showToolWindow('catalog');
    const event = s.press('Escape');
    expect(isToolWindowOpen('catalog')).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(event.defaultPrevented).toBe(true);
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    // With the Catalog closed, the next Esc clears the selection as before.
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
    button.remove();
  });

  it('Esc with the Catalog open and focus elsewhere (canvas) still clears the selection', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    showToolWindow('catalog');
    s.press('Escape');
    expect(isToolWindowOpen('catalog')).toBe(true);
    expect(s.harness.ui.selection.value).toBeNull();
    hideToolWindow('catalog');
  });

  it('Esc without a mounted canvas also clears the selection', () => {
    const s = setup();
    s.harness.context.canvas.current = null;
    s.harness.ui.selection.value = { kind: 'image', id: 'I1' };
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
  });
});

describe('useEditorShortcuts: delete', () => {
  it('Delete and Backspace request deletion of the selected marking', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    s.press('Delete');
    s.press('Backspace');
    expect(s.dialogs.requestDeleteMarking).toHaveBeenCalledTimes(2);
    expect(s.dialogs.requestDeleteMarking.mock.calls[0]?.[0]).toMatchObject({ id: 'M2' });
    expect(s.dialogs.requestDeleteImage).not.toHaveBeenCalled();
  });

  it('with an image selected, requests deletion of the image', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'image', id: 'I2' };
    s.press('Delete');
    expect(s.dialogs.requestDeleteImage.mock.calls[0]?.[0]).toMatchObject({ id: 'I2' });
  });

  it('without a selection or in a read-only project, does nothing', () => {
    const none = setup();
    none.press('Delete');
    expect(none.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
    expect(none.dialogs.requestDeleteImage).not.toHaveBeenCalled();
    cleanup();
    const ro = setup({ readOnly: true });
    ro.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    ro.press('Delete');
    expect(ro.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
  });

  it('in a text field, Delete erases text and not the item', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const input = document.createElement('input');
    document.body.append(input);
    expect(pressOn(input, 'Delete').defaultPrevented).toBe(false);
    expect(s.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
  });
});

describe('useEditorShortcuts: Alt+H', () => {
  it('does nothing: the key stays free for the browser, in View and in Edit', () => {
    const s = setup();
    s.harness.ui.mode.value = 'draw';
    expect(s.press('h', { alt: true }).defaultPrevented).toBe(false);
    expect(s.harness.ui.mode.value).toBe('draw');
    act(() => setEditing(s.harness.ui, false));
    expect(s.press('h', { alt: true }).defaultPrevented).toBe(false);
  });
});

describe('useEditorShortcuts: Esc without view mode', () => {
  it('Esc in View clears the selection like in Edit', () => {
    const s = setup();
    act(() => setEditing(s.harness.ui, false));
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
  });
});

describe('useEditorShortcuts: drawing view (Alt+M, stage #4347)', () => {
  const FOUR = {
    axes: { theme: ['light', 'dark', 'sepia', 'ocean'] },
    values: {},
  };
  // The person's view is stored per project copy: each test starts from an empty store.
  beforeEach(() => localStorage.clear());

  it('cycles the first axis, wraps around, shows the toast and writes nothing', () => {
    const s = setup({ project: viewProject(FOUR) });
    const before = s.harness.project();
    expect(s.press('m', { alt: true }, { code: 'KeyM' }).defaultPrevented).toBe(true);
    expect(s.harness.ui.viewDrawingMode.value).toEqual({
      mode: { theme: 'dark' },
      lastAxis: 'theme',
    });
    expect(s.harness.ui.toast.value).toBe(
      t('drawingView.toast', { value: 'theme Dark' }),
    );
    s.press('m', { alt: true }, { code: 'KeyM' });
    s.press('m', { alt: true }, { code: 'KeyM' });
    expect(s.harness.ui.viewDrawingMode.value.mode).toEqual({ theme: 'ocean' });
    s.press('m', { alt: true }, { code: 'KeyM' });
    // Back to the project's own entry: the axis is cleared, `lastAxis` stays.
    expect(s.harness.ui.viewDrawingMode.value).toEqual({
      mode: {},
      lastAxis: 'theme',
    });
    s.press('m', { alt: true, shift: true }, { code: 'KeyM' });
    expect(s.harness.ui.viewDrawingMode.value.mode).toEqual({ theme: 'ocean' });
    expect(s.harness.project()).toBe(before);
    expect(s.harness.store.canUndo.value).toBe(false);
  });

  it('follows lastAxis, and the toast of the mode axis shows only the entry', () => {
    const s = setup({ project: viewProject() });
    s.harness.ui.viewDrawingMode.value = { mode: {}, lastAxis: 'contrast' };
    s.press('m', { alt: true }, { code: 'KeyM' });
    expect(s.harness.ui.viewDrawingMode.value.mode).toEqual({ contrast: 'high' });
    cleanup();
    const modes = setup({ project: projectWithModes() });
    modes.press('m', { alt: true }, { code: 'KeyM' });
    expect(modes.harness.ui.toast.value).toBe(t('drawingView.toast', { value: 'Dark' }));
  });

  it('works in View and in a read-only project', () => {
    const view = setup({ project: viewProject(FOUR), readOnly: true });
    view.harness.ui.editing.value = false;
    view.press('m', { alt: true }, { code: 'KeyM' });
    expect(view.harness.ui.viewDrawingMode.value.mode).toEqual({ theme: 'dark' });
  });

  it('does nothing in a text field, and nothing without a declared axis of 2+ entries', () => {
    const typing = setup({ project: viewProject(FOUR) });
    const input = document.createElement('input');
    document.body.append(input);
    expect(pressOn(input, 'm', { alt: true }).defaultPrevented).toBe(false);
    expect(typing.harness.ui.viewDrawingMode.value).toBe(VIEW_DRAWING_START);
    cleanup();
    const none = setup();
    expect(none.press('m', { alt: true }, { code: 'KeyM' }).defaultPrevented).toBe(false);
    expect(none.harness.ui.viewDrawingMode.value).toBe(VIEW_DRAWING_START);
    expect(none.harness.ui.toast.value).toBeNull();
  });
});

describe('useEditorShortcuts: lock (Alt+L)', () => {
  it('locks and unlocks the selected marking, with one undo entry each', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    expect(s.press('l', { alt: true }).defaultPrevented).toBe(true);
    expect(marking(s.harness, 'M2').locked).toBe(true);
    s.press('l', { alt: true });
    expect(marking(s.harness, 'M2').locked).toBe(false);
    expect(s.harness.store.revision.value).toBe(2);
    s.harness.store.undo();
    expect(marking(s.harness, 'M2').locked).toBe(true);
  });

  it('locks the selected image', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'image', id: 'I1' };
    s.press('l', { alt: true });
    expect(s.harness.project().containers[0]?.locked).toBe(true);
    s.press('l', { alt: true });
    expect(s.harness.project().containers[0]?.locked).toBe(false);
  });

  it('the locked item stays selected', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.press('l', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('without a selection, read-only or in a text field, does nothing', () => {
    const none = setup();
    none.press('l', { alt: true });
    expect(none.harness.store.canUndo.value).toBe(false);
    cleanup();
    const ro = setup({ readOnly: true });
    ro.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    ro.press('l', { alt: true });
    expect(marking(ro.harness, 'M1').locked).toBe(false);
    cleanup();
    const typing = setup();
    typing.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const input = document.createElement('input');
    document.body.append(input);
    pressOn(input, 'l', { alt: true });
    expect(marking(typing.harness, 'M1').locked).toBe(false);
  });
});

describe('useEditorShortcuts: walking the selection (Alt+↑ / Alt+↓)', () => {
  it('Alt+↑ goes up to the parent and, on the root marking, to the image', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
    s.press('ArrowUp', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    s.press('ArrowUp', { alt: true });
    s.press('ArrowUp', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'image', id: 'I1' });
    expect(s.canvas.revealSelection).toHaveBeenCalledTimes(3);
    expect(s.canvas.centerSelection).not.toHaveBeenCalled();
  });

  it('Alt+↓ goes down to the first child; from the image, to the first root marking', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'image', id: 'I1' };
    s.press('ArrowDown', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    s.press('ArrowDown', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    expect(s.canvas.revealSelection).toHaveBeenCalledTimes(2);
    expect(s.canvas.centerSelection).not.toHaveBeenCalled();
  });

  it('without children, Alt+↓ does not change the selection; without a selection, nothing happens', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
    s.press('ArrowDown', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M3' });
    s.harness.ui.selection.value = null;
    s.press('ArrowUp', { alt: true });
    expect(s.harness.ui.selection.value).toBeNull();
    expect(s.canvas.centerSelection).not.toHaveBeenCalled();
    expect(s.canvas.revealSelection).not.toHaveBeenCalled();
  });

  it('the image without markings has nowhere to go down to', () => {
    const s = setup();
    s.harness.actions.removeMarking('M4');
    s.harness.ui.selection.value = { kind: 'image', id: 'I2' };
    s.press('ArrowDown', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'image', id: 'I2' });
  });
});

const keyup = (key = 'ArrowRight') =>
  window.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));

describe('useEditorShortcuts: arrows move the selection', () => {
  const x = (s: Fake) => marking(s.harness, 'M1').rect.x;

  it('press and release is one undo entry; Ctrl+Z reverts everything', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const x0 = x(s);
    const event = s.press('ArrowRight');
    expect(event.defaultPrevented).toBe(true);
    keyup();
    expect(x(s)).toBe(x0 + 1);
    s.press('ArrowRight', { shift: true });
    keyup();
    expect(x(s)).toBe(x0 + 11);
    s.press('z', { ctrl: true });
    expect(x(s)).toBe(x0 + 1);
    s.press('z', { ctrl: true });
    expect(x(s)).toBe(x0);
    expect(s.harness.store.canUndo.value).toBe(false);
  });

  it('holding (repeated keydown, one keyup) is a single gesture', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const x0 = x(s);
    s.press('ArrowRight');
    for (let i = 0; i < 4; i++) s.press('ArrowRight', {}, { repeat: true });
    expect(s.harness.store.canUndo.value).toBe(false);
    keyup();
    expect(x(s)).toBe(x0 + 5);
    s.press('z', { ctrl: true });
    expect(x(s)).toBe(x0);
    expect(s.harness.store.canUndo.value).toBe(false);
  });

  it('losing window focus closes the gesture', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    s.press('ArrowRight');
    window.dispatchEvent(new Event('blur'));
    expect(s.harness.store.canUndo.value).toBe(true);
  });

  it('does not move with focus in a field, defaultPrevented, read-only or a pointer gesture', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const x0 = x(s);
    const input = document.createElement('input');
    document.body.append(input);
    pressOn(input, 'ArrowRight');
    input.remove();
    s.press('ArrowRight', {}, { cancelable: true });
    keyup();
    expect(x(s)).toBe(x0 + 1);
    // defaultPrevented: an earlier listener already handled it.
    const stop = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', stop, true);
    s.press('ArrowRight');
    window.removeEventListener('keydown', stop, true);
    keyup();
    expect(x(s)).toBe(x0 + 1);
    s.canvas.isInteracting.mockReturnValue(true);
    s.press('ArrowRight');
    keyup();
    expect(x(s)).toBe(x0 + 1);
    s.unmount();
    const ro = setup({ readOnly: true });
    selectItems(ro.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const r0 = x(ro);
    ro.press('ArrowRight');
    keyup();
    expect(x(ro)).toBe(r0);
  });

  it('a locked item does not move and nothing enters the undo history', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    s.harness.actions.setMarkingLocked('M1', true);
    const x0 = x(s);
    s.harness.store.undo();
    s.harness.actions.setMarkingLocked('M1', true);
    const revision = s.harness.store.revision.value;
    s.press('ArrowRight');
    keyup();
    expect(x(s)).toBe(x0);
    expect(s.harness.store.revision.value).toBe(revision);
  });
});

describe('useEditorShortcuts: zoom, help, settings and project', () => {
  it('Shift+1 frames all and Shift+2 the selection, but in a text field the key belongs to the field', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    s.press('!', { shift: true }, { code: 'Digit1' });
    s.press('@', { shift: true }, { code: 'Digit2' });
    expect(s.canvas.fitAll).toHaveBeenCalledTimes(1);
    expect(s.canvas.fitSelection).toHaveBeenCalledTimes(1);
    const input = document.createElement('input');
    document.body.append(input);
    const typed = new KeyboardEvent('keydown', {
      key: '@',
      code: 'Digit2',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(typed);
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '!',
        code: 'Digit1',
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(typed.defaultPrevented).toBe(false);
    expect(s.canvas.fitAll).toHaveBeenCalledTimes(1);
    expect(s.canvas.fitSelection).toHaveBeenCalledTimes(1);
  });

  it('Shift+2 with nothing to fit leaves the key to the browser (no selection, missing item)', () => {
    const s = setup();
    const shift2 = () => s.press('@', { shift: true }, { code: 'Digit2' });
    expect(shift2().defaultPrevented).toBe(false);
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'gone' }]);
    expect(shift2().defaultPrevented).toBe(false);
    expect(s.canvas.fitSelection).not.toHaveBeenCalled();
  });

  it('Shift+2 fits the selection in View as well as in Edit', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    act(() => setEditing(s.harness.ui, false));
    expect(s.press('@', { shift: true }, { code: 'Digit2' }).defaultPrevented).toBe(true);
    expect(s.canvas.fitSelection).toHaveBeenCalledTimes(1);
  });

  it('Ctrl+= and Ctrl+− zoom by step, and Ctrl+0 goes back to 100%', () => {
    const s = setup();
    s.press('=', { ctrl: true });
    s.press('-', { ctrl: true });
    s.press('0', { ctrl: true });
    expect(s.canvas.zoomBy).toHaveBeenNthCalledWith(1, 1.25);
    expect(s.canvas.zoomBy).toHaveBeenNthCalledWith(2, 1 / 1.25);
    expect(s.canvas.zoomTo).toHaveBeenCalledWith(1);
  });

  it('F1 opens Help and Ctrl+, opens Settings', () => {
    const s = setup();
    s.press('F1');
    s.press(',', { ctrl: true });
    expect(s.dialogs.show).toHaveBeenNthCalledWith(1, { kind: 'help' });
    expect(s.dialogs.show).toHaveBeenNthCalledWith(2, { kind: 'settings' });
  });

  it('Ctrl+, opens Settings from an input, a textarea and a contentEditable element (#2226)', () => {
    const s = setup();
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    // jsdom does not implement `isContentEditable`.
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    document.body.append(input, textarea, editable);
    let calls = 0;
    for (const el of [input, textarea, editable]) {
      const event = pressOn(el, ',', { ctrl: true });
      calls += 1;
      expect(event.defaultPrevented).toBe(true);
      expect(s.dialogs.show).toHaveBeenCalledTimes(calls);
      expect(s.dialogs.show).toHaveBeenLastCalledWith({ kind: 'settings' });
    }
  });

  it('Shift+1 and F1 in an input still belong to the field (#2226)', () => {
    const s = setup();
    const input = document.createElement('input');
    document.body.append(input);
    const f1 = pressOn(input, 'F1');
    input.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '!',
        code: 'Digit1',
        shiftKey: true,
        bubbles: true,
      }),
    );
    expect(f1.defaultPrevented).toBe(false);
    expect(s.dialogs.show).not.toHaveBeenCalled();
    expect(s.canvas.fitAll).not.toHaveBeenCalled();
  });

  it('Ctrl+, in a text field does nothing with a dialog open (#2226)', () => {
    const s = setup();
    const input = document.createElement('input');
    document.body.append(input);
    modalOpen.value += 1;
    try {
      pressOn(input, ',', { ctrl: true });
    } finally {
      modalOpen.value -= 1;
    }
    expect(s.dialogs.show).not.toHaveBeenCalled();
  });

  it('Ctrl+E exports the project', () => {
    const s = setup();
    s.press('e', { ctrl: true });
    expect(s.commands.exportProject).toHaveBeenCalledOnce();
  });

  it('Ctrl+E with an import in progress (busy) does not export, like the buttons (#971, item 4)', () => {
    const s = setup({ busy: true });
    s.press('e', { ctrl: true });
    expect(s.commands.exportProject).not.toHaveBeenCalled();
  });
});

describe('useEditorShortcuts: windows', () => {
  it('Ctrl+Shift+N opens the window; again, with it focused, hides it', () => {
    const s = setup();
    s.press('1', { ctrl: true, shift: true }, { code: 'Digit1' });
    expect(isToolWindowOpen('tree')).toBe(true);
    // With focus inside the window, the same shortcut hides it.
    const el = document.createElement('section');
    el.className = 'tool-window';
    el.setAttribute('data-window', 'tree');
    el.tabIndex = 0;
    document.body.append(el);
    el.focus();
    s.press('1', { ctrl: true, shift: true }, { code: 'Digit1' });
    expect(isToolWindowOpen('tree')).toBe(false);
  });

  it('Alt+N opens the window where the browser allows it (outside Linux)', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (Windows NT 10.0)',
    );
    const s = setup();
    s.press('3', { alt: true }, { code: 'Digit3' });
    expect(isToolWindowOpen('details')).toBe(true);
  });

  it('on Chrome for Linux, Alt+number is ignored (the browser switches tabs)', () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (X11; Linux x86_64)',
    );
    const s = setup();
    s.press('3', { alt: true }, { code: 'Digit3' });
    expect(isToolWindowOpen('details')).toBe(false);
  });

  it('Shift+Esc hides the focused window (and without focus does nothing)', () => {
    const s = setup();
    showToolWindow('details');
    s.press('Escape', { shift: true });
    expect(isToolWindowOpen('details')).toBe(true);
    const el = document.createElement('section');
    el.className = 'tool-window';
    el.setAttribute('data-window', 'details');
    el.tabIndex = 0;
    document.body.append(el);
    el.focus();
    s.press('Escape', { shift: true });
    expect(isToolWindowOpen('details')).toBe(false);
  });

  it('Shift+Esc with a pointer gesture in progress cancels the gesture and does not hide the window', () => {
    const s = setup();
    showToolWindow('details');
    const el = document.createElement('section');
    el.className = 'tool-window';
    el.setAttribute('data-window', 'details');
    el.tabIndex = 0;
    document.body.append(el);
    el.focus();
    s.canvas.cancelInteraction.mockReturnValue(true);
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.press('Escape', { shift: true });
    expect(s.canvas.cancelInteraction).toHaveBeenCalled();
    expect(isToolWindowOpen('details')).toBe(true);
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
  });

  it('Ctrl+Shift+arrows resize the focused window in steps of 16 px', () => {
    const s = setup();
    resetToolWindowSize('right', { width: 1400, height: 800, otherWidth: 0 });
    showToolWindow('details');
    const before = toolWindowSizes.value.right;
    // Without focus in a window, nothing changes.
    s.press('ArrowLeft', { ctrl: true, shift: true });
    expect(toolWindowSizes.value.right).toBe(before);
    const el = document.createElement('section');
    el.className = 'tool-window';
    el.setAttribute('data-window', 'details');
    el.tabIndex = 0;
    document.body.append(el);
    el.focus();
    s.press('ArrowLeft', { ctrl: true, shift: true });
    expect(toolWindowSizes.value.right).toBe(before + RESIZE_STEP);
    s.press('ArrowRight', { ctrl: true, shift: true });
    expect(toolWindowSizes.value.right).toBe(before);
  });
});

describe('useEditorShortcuts: Alt+N', () => {
  it('does nothing: neither triggers a button nor opens Details (the active layer is gone)', () => {
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const button = document.createElement('button');
    button.setAttribute('data-action', 'add-annotation');
    const click = vi.fn();
    button.addEventListener('click', click);
    const input = document.createElement('input');
    document.body.append(button, input);
    const details = isToolWindowOpen('details');
    const event = pressOn(input, 'n', { alt: true });
    expect(event.defaultPrevented).toBe(false);
    expect(click).not.toHaveBeenCalled();
    expect(isToolWindowOpen('details')).toBe(details);
  });
});

describe('useEditorShortcuts: when the keys do not apply', () => {
  it('with a dialog open, the keyboard belongs to the dialog', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    // Stage 8 (8.3), F4: an open modal counts in `modalOpen` (instead of looking for
    // `dialog[open]` in the document).
    modalOpen.value += 1;
    try {
      s.press('z', { ctrl: true });
      s.press('F1');
    } finally {
      modalOpen.value -= 1;
    }
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
    expect(s.dialogs.show).not.toHaveBeenCalled();
  });

  it('Ctrl+Z and Ctrl+Shift+Z still undo and redo with Manage pages open (PF5 findings 2 and 4)', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    (s.dialogs as { current: unknown }).current = { kind: 'managePages' };
    s.rerender(s.dialogs as unknown as EditorDialogs);
    modalOpen.value += 1;
    try {
      s.press('z', { ctrl: true });
      expect(s.harness.project().layers[0]?.name).not.toBe('Pintura');
      s.press('z', { ctrl: true, shift: true });
      expect(s.harness.project().layers[0]?.name).toBe('Pintura');
      // Only undo and redo pass: F1 still waits for the dialog to close.
      s.press('F1');
      expect(s.dialogs.show).not.toHaveBeenCalled();
    } finally {
      modalOpen.value -= 1;
    }
  });

  it('Ctrl+Z stays blocked with another dialog open (Settings)', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    (s.dialogs as { current: unknown }).current = { kind: 'settings' };
    s.rerender(s.dialogs as unknown as EditorDialogs);
    modalOpen.value += 1;
    try {
      s.press('z', { ctrl: true });
    } finally {
      modalOpen.value -= 1;
    }
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
  });

  it('an already handled event (defaultPrevented) is ignored', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    window.addEventListener('keydown', (e) => e.preventDefault(), {
      capture: true,
      once: true,
    });
    s.press('z', { ctrl: true });
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
  });

  it('turned off (narrow window, editor behind the notice), no key applies', () => {
    const s = setup({ enabled: false });
    s.harness.actions.renameLayer('L1', 'Pintura');
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    expect(s.press('z', { ctrl: true }).defaultPrevented).toBe(false);
    s.press('Delete');
    s.press('F1');
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
    expect(s.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
    expect(s.dialogs.show).not.toHaveBeenCalled();
  });

  it('keys without a shortcut are not intercepted', () => {
    const s = setup();
    expect(s.press('a').defaultPrevented).toBe(false);
    expect(s.press('Enter').defaultPrevented).toBe(false);
  });

  it('on unmount, the listener leaves the window', () => {
    const s = setup();
    s.harness.actions.renameLayer('L1', 'Pintura');
    // Preact 11 runs the cleanup of passive effects after the paint; `act` flushes it.
    act(() => s.unmount());
    s.press('z', { ctrl: true });
    expect(s.harness.project().layers[0]?.name).toBe('Pintura');
  });

  it('always uses the current version of the dialogs, without re-registering the listener', () => {
    const s = setup();
    const next = {
      current: null,
      show: vi.fn(),
      close: vi.fn(),
      requestDeleteImage: vi.fn(),
      requestDeleteMarking: vi.fn(),
    };
    s.rerender(next as unknown as EditorDialogs);
    s.press('F1');
    expect(next.show).toHaveBeenCalledWith({ kind: 'help' });
    expect(s.dialogs.show).not.toHaveBeenCalled();
  });
});

// Stage 3a.2: Ctrl+C copies the reference and Ctrl+Alt+C the crop, without taking away the
// native copy from text fields or from text selected on the page.
describe('useEditorShortcuts: copy reference and crop', () => {
  function mockClipboard(custom = false) {
    const writeText = vi.fn((text: string) => {
      void text;
      return Promise.resolve();
    });
    const write = vi.fn((items: unknown[]) => {
      void items;
      return Promise.resolve();
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText, write },
      configurable: true,
    });
    if (custom) {
      class FakeItem {
        static supports = (type: string) => type === `web ${ITEM_CLIPBOARD_MIME}`;
        constructor(readonly data: Record<string, unknown>) {}
      }
      vi.stubGlobal('ClipboardItem', FakeItem);
      // The custom format only goes with `clipboard-read` already granted.
      Object.defineProperty(navigator, 'permissions', {
        value: { query: () => Promise.resolve({ state: 'granted' }) },
        configurable: true,
      });
    }
    return { writeText, write };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(navigator, 'permissions');
    window.getSelection()?.removeAllRanges();
  });

  it('with a marking selected, copies the reference and notifies', async () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };

    expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(true);

    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = String(writeText.mock.calls[0]?.[0]);
    // Only the URL: without the readable path (stage referencia-url, decision 1).
    // pt-BR kept: shared fixture data (project slug `projeto` of sampleProject) asserted by tests/mcp, tests/examples
    expect(text).toBe('mapping://projeto/m/m2');
    expect(parseRef(text)).toEqual({ project: 'projeto', kind: 'm', code: 'm2' });
    await vi.waitFor(() => expect(s.harness.ui.toast.value).toBe(t('copy.itemDone')));
  });

  it('Cmd+C (macOS) also copies', async () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    expect(s.press('c', { meta: true }).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  });

  it('image selected: the reference is of type i', async () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'image', id: 'I2' };
    s.press('c', { ctrl: true });
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(parseRef(String(writeText.mock.calls[0]?.[0]))).toMatchObject({
      kind: 'i',
      code: 'i2',
    });
  });

  it('also writes the item data, in the custom web format, when the browser allows it', async () => {
    const { write, writeText } = mockClipboard(true);
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.press('c', { ctrl: true });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(writeText).toHaveBeenCalledTimes(1);
    const item = write.mock.calls[0]?.[0][0] as { data: Record<string, Blob> };
    expect(Object.keys(item.data).sort()).toEqual([
      'text/plain',
      `web ${ITEM_CLIPBOARD_MIME}`,
    ]);
    const data = JSON.parse(await item.data[`web ${ITEM_CLIPBOARD_MIME}`]!.text());
    expect(data).toMatchObject({ format: 'mapping-item', kind: 'm', project: 'projeto' });
    expect(data.item.id).toBe('M1');
    expect(data.ref).toMatch(/^mapping:\/\/projeto\/m\/[0-9a-z]+$/);
    expect(await item.data['text/plain']!.text()).toBe(data.ref);
  });

  it('with nothing selected, native copy continues', () => {
    const { writeText } = mockClipboard();
    const s = setup();
    expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('with focus in a text field, native copy continues', () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const input = document.body.appendChild(document.createElement('input'));
    input.focus();
    expect(pressOn(input, 'c', { ctrl: true }).defaultPrevented).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('with text selected on the page, native copy continues', () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const p = document.body.appendChild(document.createElement('p'));
    p.textContent = 'page text';
    window.getSelection()?.selectAllChildren(p);
    expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('with focus on an annotation card (outside the fields), copies its reference', async () => {
    const { writeText } = mockClipboard();
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    const card = document.body.appendChild(document.createElement('div'));
    card.setAttribute('data-annotation', 'A1');
    const button = card.appendChild(document.createElement('button'));
    button.focus();
    expect(pressOn(button, 'c', { ctrl: true }).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const ref = parseRef(String(writeText.mock.calls[0]?.[0]));
    expect(ref).toMatchObject({ kind: 'a', code: 'a1' });
  });

  describe('the tab copy and Ctrl+D (stage #3249, phase CP5)', () => {
    beforeEach(() => clearTabCopy());

    it('several markings: one reference per line, the primary first, and the plural toast', async () => {
      const { writeText } = mockClipboard();
      const s = setup();
      selectItems(s.harness.ui, [
        { kind: 'marking', id: 'M1' },
        { kind: 'marking', id: 'M4' },
      ]);
      s.press('c', { ctrl: true });
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      const lines = String(writeText.mock.calls[0]?.[0]).split('\n');
      expect(lines).toHaveLength(2);
      expect(
        lines.every((line) => /^mapping:\/\/projeto\/m\/[0-9a-z]+$/.test(line)),
      ).toBe(true);
      // M4 is the primary (the last one selected): it comes first.
      expect(tabCopy()?.snapshot.roots.map((r) => r.id)).toEqual(['M4', 'M1']);
      expect(tabCopy()?.text).toBe(lines.join('\n'));
      await vi.waitFor(() =>
        expect(s.harness.ui.toast.value).toBe(t('copy.itemsDone', { n: 2 })),
      );
    });

    it('a project without a folder copies the labels, one per line', async () => {
      const { writeText } = mockClipboard();
      const s = setup();
      Object.defineProperty(s.harness.context.session.storage, 'folderName', {
        value: undefined,
        configurable: true,
      });
      selectItems(s.harness.ui, [
        { kind: 'marking', id: 'M1' },
        { kind: 'marking', id: 'M4' },
      ]);
      expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText.mock.calls[0]?.[0]).toBe(`${t('marking.unnamed')}\nPorta`);
    });

    it('without a folder, a property or annotation in focus leaves the key to the browser', async () => {
      const { writeText } = mockClipboard();
      const s = setup();
      Object.defineProperty(s.harness.context.session.storage, 'folderName', {
        value: undefined,
        configurable: true,
      });
      s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
      const card = document.body.appendChild(document.createElement('div'));
      card.setAttribute('data-annotation', 'A1');
      const field = card.appendChild(document.createElement('div'));
      field.setAttribute('data-field', 'name');
      const input = field.appendChild(document.createElement('input'));
      input.focus();
      expect(pressOn(input, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      const button = card.appendChild(document.createElement('button'));
      button.focus();
      expect(pressOn(button, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      await Promise.resolve();
      expect(writeText).not.toHaveBeenCalled();
      expect(tabCopy()).toBeNull();
    });

    it('only an arrow copies the reference and leaves the tab copy unchanged', async () => {
      const { writeText } = mockClipboard();
      const s = setup({
        project: createArrow(sampleProject(), { id: 'R1', from: 'M1', to: 'M4' }),
      });
      s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
      s.press('c', { ctrl: true });
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      const before = tabCopy();
      s.harness.ui.selection.value = { kind: 'arrow', id: 'R1' };
      s.press('c', { ctrl: true });
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
      expect(tabCopy()).toBe(before);
    });

    it('View and read-only still copy', async () => {
      const { writeText } = mockClipboard();
      const s = setup({ readOnly: true });
      setEditing(s.harness.ui, false);
      s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
      expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(tabCopy()).not.toBeNull();
    });

    it('in review, an item that only exists in the proposal is skipped and the browser keeps the key', () => {
      const { writeText } = mockClipboard();
      const s = setup();
      s.harness.ui.selection.value = { kind: 'marking', id: 'ONLY-IN-PROPOSAL' };
      expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(false);
      expect(writeText).not.toHaveBeenCalled();
      expect(tabCopy()).toBeNull();
    });

    it('Ctrl+D duplicates the selection, takes the key and leaves the clipboard alone', async () => {
      const { writeText } = mockClipboard();
      const s = setup();
      s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
      const before = s.harness.project().markings.length;
      expect(s.press('d', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() =>
        expect(s.harness.project().markings).toHaveLength(before + 1),
      );
      expect(writeText).not.toHaveBeenCalled();
      expect(tabCopy()).toBeNull();
    });

    it('Ctrl+D in View shows its toast and duplicates nothing', async () => {
      const s = setup();
      setEditing(s.harness.ui, false);
      s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
      const before = s.harness.project().markings.length;
      expect(s.press('d', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() =>
        expect(s.harness.ui.toast.value).toBe(t('copy.editToDuplicate')),
      );
      expect(s.harness.project().markings).toHaveLength(before);
    });

    it('Ctrl+D is ignored in a read-only project', async () => {
      const s = setup({ readOnly: true });
      s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
      const before = s.harness.project().markings.length;
      s.press('d', { ctrl: true });
      await Promise.resolve();
      expect(s.harness.project().markings).toHaveLength(before);
      expect(s.harness.ui.toast.value).toBeNull();
    });

    it("Ctrl+D in a text field is the browser's", () => {
      const s = setup();
      s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
      const input = document.body.appendChild(document.createElement('input'));
      input.focus();
      expect(pressOn(input, 'd', { ctrl: true }).defaultPrevented).toBe(false);
    });

    it('a held Ctrl+D does not duplicate once per repeat', async () => {
      const s = setup();
      s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
      const before = s.harness.project().markings.length;
      const down = new KeyboardEvent('keydown', {
        key: 'd',
        ctrlKey: true,
        repeat: true,
        cancelable: true,
        bubbles: true,
      });
      window.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
      await Promise.resolve();
      expect(s.harness.project().markings).toHaveLength(before);
    });
  });

  describe('with focus on a property (CM5, decision 32)', () => {
    /** Card `A1` with the field `type`, the pair `E1` and a table `attributes` with one row `R1`. */
    function propertyCard() {
      const card = document.body.appendChild(document.createElement('div'));
      card.setAttribute('data-annotation', 'AC');
      const field = card.appendChild(document.createElement('div'));
      field.setAttribute('data-field', 'name');
      const fieldButton = field.appendChild(document.createElement('button'));
      // The pair belongs to a free annotation (`AU`), in another card.
      const free = document.body.appendChild(document.createElement('div'));
      free.setAttribute('data-annotation', 'AU');
      const entry = free.appendChild(document.createElement('div'));
      entry.setAttribute('data-entry', 'EN');
      const entryButton = entry.appendChild(document.createElement('button'));
      const table = card.appendChild(document.createElement('div'));
      table.setAttribute('data-field', 'attributes');
      const tableButton = table.appendChild(document.createElement('button'));
      const row = table.appendChild(document.createElement('div'));
      row.setAttribute('data-row-id', 'R1');
      const rowInput = row.appendChild(document.createElement('input'));
      return { card, fieldButton, entryButton, tableButton, rowInput };
    }

    const copiedRef = (writeText: { mock: { calls: unknown[][] } }) =>
      String(writeText.mock.calls[0]?.[0]);

    it('on the field copies ...//f/<field>', async () => {
      const { writeText } = mockClipboard();
      const s = setup({ project: cadastroProject() });
      s.harness.ui.selection.value = { kind: 'marking', id: 'MF' };
      const { fieldButton } = propertyCard();
      fieldButton.focus();
      expect(pressOn(fieldButton, 'c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(parseAnyRef(copiedRef(writeText))).toMatchObject({
        project: 'projeto',
        ref: { type: 'field', key: 'name' },
      });
      expect(copiedRef(writeText)).toMatch(
        /^mapping:\/\/projeto\/a\/[0-9a-z]+\/f\/name$/,
      );
    });

    it('on the pair copies .../e/<code>', async () => {
      const { writeText } = mockClipboard();
      const s = setup({ project: cadastroProject() });
      const { entryButton } = propertyCard();
      entryButton.focus();
      expect(pressOn(entryButton, 'c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(copiedRef(writeText)).toMatch(
        /^mapping:\/\/projeto\/a\/[0-9a-z]+\/e\/[0-9a-z]+$/,
      );
      expect(s.harness.ui.toast.value).not.toBe(t('copy.failed'));
    });

    it('on the table row copies .../f/<field>/r/<code> (the row wins over the field)', async () => {
      const { writeText } = mockClipboard();
      setup({ project: cadastroProject() });
      const { rowInput } = propertyCard();
      rowInput.focus();
      expect(pressOn(rowInput, 'c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(copiedRef(writeText)).toMatch(
        /^mapping:\/\/projeto\/a\/[0-9a-z]+\/f\/attributes\/r\/[0-9a-z]+$/,
      );
    });

    it('on the table field, outside the rows, copies the field', async () => {
      const { writeText } = mockClipboard();
      setup({ project: cadastroProject() });
      const { tableButton } = propertyCard();
      tableButton.focus();
      pressOn(tableButton, 'c', { ctrl: true });
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(copiedRef(writeText)).toMatch(/\/f\/attributes$/);
    });

    it('in a text field without a selection copies the property; with selected text, native copy continues', async () => {
      const { writeText } = mockClipboard();
      setup({ project: cadastroProject() });
      const { rowInput } = propertyCard();
      rowInput.value = 'ana@example.com';
      rowInput.focus();
      rowInput.setSelectionRange(0, 3);
      expect(pressOn(rowInput, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      expect(writeText).not.toHaveBeenCalled();
      rowInput.setSelectionRange(3, 3);
      expect(pressOn(rowInput, 'c', { ctrl: true }).defaultPrevented).toBe(true);
      await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    });

    it('in a text editor (contentEditable) native copy continues', () => {
      const { writeText } = mockClipboard();
      setup({ project: cadastroProject() });
      const { field } = {
        field: propertyCard().fieldButton.parentElement as HTMLElement,
      };
      const editor = field.appendChild(document.createElement('div'));
      Object.defineProperty(editor, 'isContentEditable', { value: true });
      editor.tabIndex = 0;
      editor.focus();
      expect(pressOn(editor, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      expect(writeText).not.toHaveBeenCalled();
    });

    it('in a local project (outside a folder) it does not copy', () => {
      const { writeText } = mockClipboard();
      const s = setup({ project: cadastroProject() });
      Object.defineProperty(s.harness.context.session.storage, 'folderName', {
        value: undefined,
        configurable: true,
      });
      const { fieldButton, rowInput } = propertyCard();
      fieldButton.focus();
      expect(pressOn(fieldButton, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      rowInput.focus();
      expect(pressOn(rowInput, 'c', { ctrl: true }).defaultPrevented).toBe(false);
      expect(writeText).not.toHaveBeenCalled();
    });
  });

  it('Ctrl+Alt+C copies the crop of the selected marking as PNG', async () => {
    const { write } = mockClipboard(true);
    const s = setup();
    const png = new Blob(['png'], { type: 'image/png' });
    const crop = vi.spyOn(imageCrop, 'cropToPng').mockResolvedValue(png);
    vi.spyOn(s.harness.context.session, 'readImage').mockResolvedValue(new Blob(['jpg']));
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };

    expect(
      s.press('c', { ctrl: true, alt: true }, { code: 'KeyC' }).defaultPrevented,
    ).toBe(true);

    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    const item = write.mock.calls[0]?.[0][0] as { data: Record<string, Promise<Blob>> };
    expect(Object.keys(item.data)).toEqual(['image/png']);
    await expect(item.data['image/png']).resolves.toBe(png);
    // The crop is in pixels of the original image: the marking rect.
    expect(crop).toHaveBeenCalledWith(expect.any(Blob), marking(s.harness, 'M2').rect);
    await vi.waitFor(() => expect(s.harness.ui.toast.value).toBe(t('copy.cropDone')));
  });

  it('the crop warns when the image cannot be read', async () => {
    const { write } = mockClipboard(true);
    write.mockRejectedValue(new Error('refused'));
    const s = setup();
    vi.spyOn(s.harness.context.session, 'readImage').mockResolvedValue(null);
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    s.press('c', { ctrl: true, alt: true });
    await vi.waitFor(() => expect(s.harness.ui.toast.value).toBe(t('copy.cropFailed')));
  });

  it('Ctrl+Alt+C with an image (or nothing) selected does nothing', () => {
    const { write } = mockClipboard(true);
    const s = setup();
    expect(s.press('c', { ctrl: true, alt: true }).defaultPrevented).toBe(false);
    s.harness.ui.selection.value = { kind: 'image', id: 'I1' };
    expect(s.press('c', { ctrl: true, alt: true }).defaultPrevented).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });

  it('if the clipboard refuses, warns that it did not copy', async () => {
    const { writeText } = mockClipboard();
    writeText.mockRejectedValue(new Error('denied'));
    const s = setup();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M1' };
    s.press('c', { ctrl: true });
    await vi.waitFor(() => expect(s.harness.ui.toast.value).toBe(t('copy.failed')));
  });
});

describe('useEditorShortcuts: multiple selection', () => {
  const two = [
    { kind: 'marking', id: 'M1' },
    { kind: 'marking', id: 'M2' },
  ] as const;

  it('Esc goes back to the main item and, again, clears the selection', () => {
    const s = setup();
    selectItems(s.harness.ui, two);
    s.press('Escape');
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    expect(s.harness.ui.selectionGroup.value).toBeNull();
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
  });

  it('Esc with a gesture in progress only cancels the gesture', () => {
    const s = setup();
    selectItems(s.harness.ui, two);
    s.canvas.cancelInteraction.mockReturnValueOnce(true);
    s.press('Escape');
    expect(s.harness.ui.selectionGroup.value).not.toBeNull();
  });

  it('Delete requests ONE deletion of the whole selection', () => {
    const s = setup();
    selectItems(s.harness.ui, [...two, { kind: 'image', id: 'I2' }]);
    s.press('Delete');
    expect(s.dialogs.requestDeleteItems).toHaveBeenCalledTimes(1);
    expect(s.dialogs.requestDeleteItems.mock.calls[0]?.[0]).toHaveLength(3);
    expect(s.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
  });

  it('Alt+L locks all; with all locked, unlocks all (one undo entry)', () => {
    const s = setup();
    s.harness.actions.setMarkingLocked('M1', true);
    selectItems(s.harness.ui, two);
    s.press('l', { alt: true });
    expect(marking(s.harness, 'M1').locked).toBe(true);
    expect(marking(s.harness, 'M2').locked).toBe(true);
    s.press('l', { alt: true });
    expect(marking(s.harness, 'M1').locked).toBe(false);
    expect(marking(s.harness, 'M2').locked).toBe(false);
    s.harness.store.undo();
    expect(marking(s.harness, 'M2').locked).toBe(true);
  });

  it('read-only: Delete and Alt+L do nothing', () => {
    const s = setup({ readOnly: true });
    selectItems(s.harness.ui, two);
    s.press('Delete');
    s.press('l', { alt: true });
    expect(s.dialogs.requestDeleteItems).not.toHaveBeenCalled();
    expect(marking(s.harness, 'M1').locked).toBe(false);
  });
});

describe('useEditorShortcuts: Wrap (Ctrl/Cmd+G)', () => {
  const ids = (h: Harness) => h.project().markings.map((m) => m.id);
  const created = (h: Harness) =>
    h.project().markings.find((m) => !'M1M2M3M4'.includes(m.id));

  it('with a single item, wraps and leaves the new one selected; Ctrl+Z undoes', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    const event = s.press('g', { ctrl: true });
    expect(event.defaultPrevented).toBe(true);
    const wrap = created(s.harness);
    expect(wrap).toBeDefined();
    expect(marking(s.harness, 'M4').parentId).toBe(wrap?.id);
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: wrap?.id });
    s.press('z', { ctrl: true });
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('with three items, wraps the three in a single entry (Cmd+G also works)', () => {
    const s = setup();
    selectItems(s.harness.ui, [
      { kind: 'marking', id: 'M1' },
      { kind: 'marking', id: 'M2' },
      { kind: 'marking', id: 'M3' },
    ]);
    s.press('g', { meta: true });
    const wrap = created(s.harness);
    expect(wrap?.containerId).toBe('I1');
    for (const id of ['M1']) expect(marking(s.harness, id).parentId).toBe(wrap?.id);
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: wrap?.id });
    s.press('z', { ctrl: true });
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('does not act, and does not call preventDefault, without a selection', () => {
    const s = setup();
    expect(s.press('g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('does not act with focus in a text field', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    const input = document.createElement('input');
    document.body.append(input);
    expect(pressOn(input, 'g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('does not act with a read-only project', () => {
    const s = setup({ readOnly: true });
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    expect(s.press('g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('does not act when nothing of the selection qualifies (only a note or an arrow)', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'arrow', id: 'none' }]);
    expect(s.press('g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('does not act with the shortcut turned off (narrow window)', () => {
    const s = setup({ enabled: false });
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    expect(s.press('g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('holding Ctrl+G (repeated key) wraps only once, without nesting parents', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    s.press('g', { ctrl: true });
    const wrap = created(s.harness);
    expect(wrap).toBeDefined();
    const repeated = s.press('g', { ctrl: true }, { repeat: true });
    s.press('g', { ctrl: true }, { repeat: true });
    // The browser "find next" stays out of the way; the shortcut just does not act.
    expect(repeated.defaultPrevented).toBe(true);
    expect(s.harness.project().markings).toHaveLength(5);
    expect(marking(s.harness, wrap?.id ?? '').parentId).toBeNull();
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: wrap?.id });
    // A single undo entry.
    s.press('z', { ctrl: true });
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
  });

  it('with a drag or resize in progress, does not act or show the notice', () => {
    const s = setup();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    s.canvas.isInteracting.mockReturnValue(true);
    s.press('g', { ctrl: true });
    expect(ids(s.harness)).toEqual(['M1', 'M2', 'M3', 'M4']);
    expect(s.harness.ui.toast.value).toBeNull();
    s.canvas.isInteracting.mockReturnValue(false);
    s.press('g', { ctrl: true });
    expect(created(s.harness)).toBeDefined();
  });
});

// View (stage #3181, VE1, decision 13): with `ui.editing` off the keys that change the project are not consumed (the event goes
// on to the browser); the ones that only read, undo, copy, walk the selection or zoom work as in Edit.
describe('useEditorShortcuts: View (editing off)', () => {
  function view() {
    const s = setup();
    s.harness.ui.editing.value = false;
    return s;
  }
  const x = (s: Fake) => marking(s.harness, 'M1').rect.x;

  it('Delete and Backspace are not consumed and request nothing', () => {
    const s = view();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    expect(s.press('Delete').defaultPrevented).toBe(false);
    expect(s.press('Backspace').defaultPrevented).toBe(false);
    expect(s.dialogs.requestDeleteMarking).not.toHaveBeenCalled();
    selectItems(s.harness.ui, [
      { kind: 'marking', id: 'M1' },
      { kind: 'marking', id: 'M2' },
    ]);
    expect(s.press('Delete').defaultPrevented).toBe(false);
    expect(s.dialogs.requestDeleteItems).not.toHaveBeenCalled();
  });

  it('the arrows do not nudge and are not consumed', () => {
    const s = view();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M1' }]);
    const x0 = x(s);
    const event = s.press('ArrowRight');
    keyup();
    expect(event.defaultPrevented).toBe(false);
    expect(s.press('ArrowRight', { shift: true }).defaultPrevented).toBe(false);
    keyup();
    expect(x(s)).toBe(x0);
    expect(s.harness.store.canUndo.value).toBe(false);
  });

  it('Ctrl+G (Wrap) and Alt+L (lock) change nothing and are not consumed', () => {
    const s = view();
    selectItems(s.harness.ui, [{ kind: 'marking', id: 'M4' }]);
    expect(s.press('g', { ctrl: true }).defaultPrevented).toBe(false);
    expect(s.press('l', { alt: true }).defaultPrevented).toBe(false);
    expect(s.harness.project().markings.map((m) => m.id)).toEqual([
      'M1',
      'M2',
      'M3',
      'M4',
    ]);
    expect(marking(s.harness, 'M4').locked).toBe(false);
    expect(s.harness.store.canUndo.value).toBe(false);
  });

  it('Ctrl+Z, Ctrl+C, Alt+↑ and Shift+2 work as in Edit', () => {
    const s = setup();
    s.harness.actions.setMarkingLocked('M2', true);
    s.harness.ui.editing.value = false;
    expect(s.press('z', { ctrl: true }).defaultPrevented).toBe(true);
    expect(marking(s.harness, 'M2').locked).toBe(false);
    s.harness.ui.selection.value = { kind: 'marking', id: 'M3' };
    expect(s.press('c', { ctrl: true }).defaultPrevented).toBe(true);
    s.press('ArrowUp', { alt: true });
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M2' });
    s.press('@', { shift: true }, { code: 'Digit2' });
    expect(s.canvas.fitSelection).toHaveBeenCalledTimes(1);
  });

  it('Esc never changes View or Edit', () => {
    const s = view();
    s.harness.ui.selection.value = { kind: 'marking', id: 'M2' };
    s.press('Escape');
    expect(s.harness.ui.selection.value).toBeNull();
    expect(s.harness.ui.editing.value).toBe(false);
    const edit = setup();
    edit.press('Escape');
    expect(edit.harness.ui.editing.value).toBe(true);
  });
});

// Stage #5731, decision 53: the review keys follow the origin of the review under way.
describe('useEditorShortcuts: the keys of a merge review', () => {
  async function openMerge() {
    const base = sampleProject();
    const result = mergeProjects(
      base,
      renameMarking(base, 'M1', 'Ours M1'),
      renameMarking(base, 'M1', 'Theirs M1'),
    );
    if ('refused' in result) throw new Error('merge refused');
    const proposal = {
      ...buildMergeProposal(result, { id: 'P1', createdAt: '2026-11-29T12:00:00.000Z' }),
      baseRevision: 3,
    };
    const h = await openReviewHarness({ project: result.project, proposals: [proposal] });
    expect(h.review.open('P1').ok).toBe(true);
    renderInEditor(h, <PanelWithShortcuts />, { form: false });
    const [conflict] = h.review.derived.conflictIds.value;
    if (!conflict) throw new Error('no conflict');
    h.review.select({ level: 'change', id: conflict });
    const state = () => h.review.derived.proposal.value?.decisions[conflict]?.state;
    const type = (key: string) =>
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
        );
      });
    return { state, type };
  }

  it('1 chooses Ours and 2 Theirs; A and R decide nothing', async () => {
    const { state, type } = await openMerge();
    type('a');
    type('r');
    type('1');
    await vi.waitFor(() => expect(state()).toBe('rejected'));
    type('2');
    await vi.waitFor(() => expect(state()).toBe('accepted'));
  });
});
