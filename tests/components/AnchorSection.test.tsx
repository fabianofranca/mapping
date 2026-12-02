import { cleanup, render, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorDialogs } from '../../src/app/useEditorDialogs';
import type { ProjectCommands } from '../../src/app/useProjectCommands';
import { useEditorShortcuts } from '../../src/app/useEditorShortcuts';
import { t } from '../../src/i18n';
import type { Rect } from '../../src/model';
import { locale } from '../../src/store/settings';
import { CanvasContextMenu } from '../../src/ui/CanvasContextMenu';
import { EditorContext } from '../../src/ui/EditorContext';
import { MarkingPanel } from '../../src/ui/MarkingPanel';
import { libraryHarness, type LibraryHarness } from './libraryHarness';
import { renderLive } from './harness';

// Anchor in the app (R4, decision 13): the Anchor section of the Details (Select of the markings in
// the same space, Side, Alignment, Offset and Snap to anchor) and the Fit to materialization of a stored size that differs.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

interface Scene {
  readonly harness: LibraryHarness;
  /** The button (anchor target), the FAB (anchored) and a button in another image (I2). */
  readonly button: string;
  readonly fab: string;
  readonly other: string;
}

async function scene(
  options: { readOnly?: boolean; fabAnchor?: Record<string, unknown> } = {},
): Promise<Scene> {
  const { fabAnchor } = options;
  const harness = await libraryHarness({
    mutate:
      fabAnchor === undefined
        ? undefined
        : (files) => {
            const path = 'components/m3-fab.json';
            const json = JSON.parse(files.get(path) as string) as Record<string, unknown>;
            files.set(path, JSON.stringify({ ...json, anchor: fabAnchor }));
          },
  });
  const add = (typeId: string, containerId: string) => {
    const result = harness.actions.addComponent({
      containerId,
      parentId: null,
      specId: 'material3',
      typeId,
    });
    if (!result.ok) throw new Error(result.error);
    return result.value.markingId;
  };
  const button = add('m3-button', 'I1');
  const fab = add('m3-fab', 'I1');
  const other = add('m3-button', 'I2');
  if (options.readOnly) harness.store.load(harness.project(), { readOnly: true });
  return { harness, button, fab, other };
}

const marking = (harness: LibraryHarness, id: string) =>
  harness.project().markings.find((m) => m.id === id)!;

/**
 * Writes a rectangle straight into the project, as a file edited by hand or by another tool would (stage #3136): the
 * layout runs after every operation of the store, so only a project that comes from outside differs from its
 * materialization. History starts over (`load`).
 */
function overwriteRect(harness: LibraryHarness, id: string, rect: Rect): void {
  const project = harness.project();
  harness.store.load({
    ...project,
    markings: project.markings.map((m) => (m.id === id ? { ...m, rect } : m)),
  });
}

function renderPanel(harness: LibraryHarness, markingId: string) {
  // The Marking and Anchor sections of a materialized marking start collapsed: these tests need them open.
  harness.ui.collapsed.value = new Set();
  renderLive(harness, (project) => {
    const item = project.markings.find((m) => m.id === markingId);
    const image = project.containers.find((i) => i.id === item?.containerId);
    if (!item || !image) return null;
    return (
      <MarkingPanel
        project={project}
        marking={item}
        image={image}
        readOnly={harness.store.locked.value}
        onDelete={() => undefined}
        onGoToAnnotation={() => undefined}
      />
    );
  });
  return userEvent.setup();
}

const select = () =>
  screen.getByLabelText<HTMLSelectElement>(t('anchor.target'), { selector: 'select' });
const snapButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: t('anchor.snap') });
const optionTexts = (el: HTMLElement) =>
  within(el)
    .getAllByRole('option', { hidden: true })
    .map((o) => o.textContent);
const group = (name: string) => screen.getByRole('group', { name });
const pressed = (name: string, label: string) =>
  within(group(name))
    .getByRole<HTMLButtonElement>('button', { name: label })
    .getAttribute('aria-pressed');

describe('Anchor section of the Details', () => {
  it('appears on the marking that draws a component, without an anchor ("None") and with the rest disabled', async () => {
    const { harness, fab } = await scene();
    renderPanel(harness, fab);
    expect(screen.getByRole('region', { name: t('anchor.section') })).toBeTruthy();
    expect(select().value).toBe('');
    expect(optionTexts(select())[0]).toBe(t('anchor.none'));
    expect(snapButton().disabled).toBe(true);
    for (const name of [t('anchor.side'), t('anchor.align')]) {
      for (const b of within(group(name)).getAllByRole<HTMLButtonElement>('button')) {
        expect(b.disabled).toBe(true);
      }
    }
    for (const name of [t('anchor.offsetMain'), t('anchor.offsetCross')]) {
      expect(screen.getByLabelText<HTMLInputElement>(name).disabled).toBe(true);
    }
  });

  it('the Select lists only the markings in the same space (and "None"), not itself nor those of another container', async () => {
    const { harness, fab, other } = await scene();
    renderPanel(harness, fab);
    const texts = optionTexts(select());
    const inI1 = harness
      .project()
      .markings.filter((m) => m.containerId === 'I1' && m.id !== fab);
    expect(texts).toHaveLength(1 + inI1.length);
    const values = within(select())
      .getAllByRole<HTMLOptionElement>('option', { hidden: true })
      .map((o) => o.value);
    expect(values).toEqual(['', ...inI1.map((m) => m.id)]);
    expect(values).not.toContain(fab);
    expect(values).not.toContain(other);
  });

  it('choosing the anchor saves with undo, without moving the marking; "None" removes it', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    const before = marking(harness, fab).rect;
    await user.selectOptions(select(), button);
    expect(marking(harness, fab).anchor).toEqual({ to: button });
    expect(marking(harness, fab).rect).toEqual(before);
    expect(select().value).toBe(button);
    expect(snapButton().disabled).toBe(false);

    harness.store.undo();
    expect(marking(harness, fab).anchor ?? null).toBeNull();
    harness.store.redo();
    await user.selectOptions(select(), '');
    expect(marking(harness, fab).anchor).toBeNull();
  });

  it('Side and Alignment save the chosen value, each in one undo entry', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    // With nothing saved, the default of the place applies: above and centered.
    expect(pressed(t('anchor.side'), t('anchor.sideTop'))).toBe('true');
    expect(pressed(t('anchor.align'), t('anchor.alignCenter'))).toBe('true');

    await user.click(
      within(group(t('anchor.side'))).getByRole('button', {
        name: t('anchor.sideBottom'),
      }),
    );
    expect(marking(harness, fab).anchor).toEqual({ to: button, side: 'bottom' });
    await user.click(
      within(group(t('anchor.align'))).getByRole('button', {
        name: t('anchor.alignEnd'),
      }),
    );
    expect(marking(harness, fab).anchor).toEqual({
      to: button,
      side: 'bottom',
      align: 'end',
    });
    expect(pressed(t('anchor.side'), t('anchor.sideBottom'))).toBe('true');
    expect(pressed(t('anchor.align'), t('anchor.alignEnd'))).toBe('true');

    harness.store.undo();
    expect(marking(harness, fab).anchor).toEqual({ to: button, side: 'bottom' });
    harness.store.undo();
    expect(marking(harness, fab).anchor).toEqual({ to: button });
  });

  it('Offset saves the distance and the offset along the side, with undo', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    const main = screen.getByLabelText<HTMLInputElement>(t('anchor.offsetMain'));
    const cross = screen.getByLabelText<HTMLInputElement>(t('anchor.offsetCross'));
    expect(main.value).toBe('0');
    expect(cross.value).toBe('0');

    await user.clear(main);
    await user.type(main, '12{Enter}');
    expect(marking(harness, fab).anchor).toEqual({
      to: button,
      offset: { main: 12, cross: 0 },
    });
    await user.clear(cross);
    await user.type(cross, '-6{Enter}');
    expect(marking(harness, fab).anchor).toEqual({
      to: button,
      offset: { main: 12, cross: -6 },
    });
    harness.store.undo();
    expect(marking(harness, fab).anchor).toEqual({
      to: button,
      offset: { main: 12, cross: 0 },
    });
  });

  it('a value that is not a number is refused with the section error and does not save', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    const main = screen.getByLabelText<HTMLInputElement>(t('anchor.offsetMain'));
    await user.clear(main);
    await user.type(main, '{Enter}');
    expect(marking(harness, fab).anchor).toEqual({ to: button });
  });

  it('Snap to anchor moves the marking and Ctrl+Z returns it, in a single entry', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    const before = marking(harness, fab).rect;
    const target = marking(harness, button).rect;
    await user.click(snapButton());
    const after = marking(harness, fab).rect;
    // Above the anchor (default), centered on it; the size does not change.
    expect(after.width).toBe(before.width);
    expect(after.height).toBe(before.height);
    expect(after.y).toBe(target.y - after.height);
    expect(after.x).toBe(Math.round(target.x + (target.width - after.width) / 2));
    expect(harness.ui.toast.value).toBe(t('anchor.snapped'));

    harness.store.undo();
    expect(marking(harness, fab).rect).toEqual(before);
    expect(marking(harness, fab).anchor).toEqual({ to: button });

    harness.store.redo();
    await user.click(snapButton());
    expect(harness.ui.toast.value).toBe(t('anchor.snapNothing'));
  });

  it('read-only: everything disabled', async () => {
    const { harness, button, fab } = await scene();
    harness.actions.setMarkingAnchor(fab, { to: button });
    harness.store.load(harness.project(), { readOnly: true });
    renderPanel(harness, fab);
    expect(select().disabled).toBe(true);
    expect(snapButton().disabled).toBe(true);
    for (const b of within(group(t('anchor.side'))).getAllByRole<HTMLButtonElement>(
      'button',
    )) {
      expect(b.disabled).toBe(true);
    }
  });

  it('locked marking: saves the anchor but does not snap', async () => {
    const { harness, button, fab } = await scene();
    harness.actions.setMarkingAnchor(fab, { to: button });
    harness.actions.setMarkingLocked(fab, true);
    const user = renderPanel(harness, fab);
    expect(select().disabled).toBe(false);
    expect(snapButton().disabled).toBe(true);
    await user.selectOptions(select(), '');
    expect(marking(harness, fab).anchor).toBeNull();
  });

  it('a marking without a component and without an anchor has no section; with an anchor (from the MCP) it does', async () => {
    const { harness, button } = await scene();
    const created = harness.actions.createMarking('I1', {
      x: 5,
      y: 5,
      width: 30,
      height: 30,
    });
    if (!created.ok) throw new Error(created.error);
    renderPanel(harness, created.value);
    expect(screen.queryByRole('region', { name: t('anchor.section') })).toBeNull();
    cleanup();
    harness.actions.setMarkingAnchor(created.value, { to: button });
    renderPanel(harness, created.value);
    expect(screen.getByRole('region', { name: t('anchor.section') })).toBeTruthy();
  });

  it('a marking that does not show the section does not compute the anchor candidates', async () => {
    const { harness } = await scene();
    const created = harness.actions.createMarking('I1', {
      x: 5,
      y: 5,
      width: 30,
      height: 30,
    });
    if (!created.ok) throw new Error(created.error);
    const read = vi.spyOn(harness.context.derived.markingsBySpace, 'value', 'get');
    renderPanel(harness, created.value);
    expect(screen.queryByRole('region', { name: t('anchor.section') })).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('texts come from t()', async () => {
    const { harness, fab } = await scene();
    locale.value = 'en-US';
    renderPanel(harness, fab);
    expect(t('anchor.snap')).toBe('Snap to anchor');
    expect(screen.getByRole('button', { name: 'Snap to anchor' })).toBeTruthy();
  });
});

const cornerBox = () =>
  screen.getByRole<HTMLInputElement>('checkbox', {
    name: new RegExp(t('anchor.corner')),
  });
const alignButton = (label: string) =>
  within(group(t('anchor.align'))).getByRole<HTMLButtonElement>('button', {
    name: label,
  });

describe('Corner alignment in the Anchor section (stage #2093, CC4)', () => {
  it('the checkbox is disabled with Center and enabled with Start or End', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    expect(cornerBox().disabled).toBe(true);
    await user.click(alignButton(t('anchor.alignEnd')));
    expect(cornerBox().disabled).toBe(false);
    await user.click(alignButton(t('anchor.alignStart')));
    expect(cornerBox().disabled).toBe(false);
  });

  it('checking it writes corner-end with End and corner-start with Start, one undo entry each', async () => {
    const { harness, button, fab } = await scene();
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    await user.click(alignButton(t('anchor.alignEnd')));
    await user.click(cornerBox());
    expect(marking(harness, fab).anchor?.align).toBe('corner-end');
    harness.store.undo();
    expect(marking(harness, fab).anchor?.align).toBe('end');
    await user.click(alignButton(t('anchor.alignStart')));
    await user.click(cornerBox());
    expect(marking(harness, fab).anchor?.align).toBe('corner-start');
  });

  it('with corner-end saved, End shows pressed and the box checked; Center writes center and unchecks', async () => {
    const { harness, button, fab } = await scene();
    harness.actions.setMarkingAnchor(fab, { to: button, align: 'corner-end' });
    const user = renderPanel(harness, fab);
    expect(pressed(t('anchor.align'), t('anchor.alignEnd'))).toBe('true');
    expect(cornerBox().checked).toBe(true);
    await user.click(alignButton(t('anchor.alignCenter')));
    expect(marking(harness, fab).anchor?.align).toBe('center');
    expect(cornerBox().checked).toBe(false);
    expect(cornerBox().disabled).toBe(true);
  });

  it('unchecking goes back to end', async () => {
    const { harness, button, fab } = await scene();
    harness.actions.setMarkingAnchor(fab, { to: button, align: 'corner-end' });
    const user = renderPanel(harness, fab);
    await user.click(cornerBox());
    expect(marking(harness, fab).anchor?.align).toBe('end');
  });

  it('pressing Start or End while checked keeps the corner', async () => {
    const { harness, button, fab } = await scene();
    harness.actions.setMarkingAnchor(fab, { to: button, align: 'corner-end' });
    const user = renderPanel(harness, fab);
    await user.click(alignButton(t('anchor.alignStart')));
    expect(marking(harness, fab).anchor?.align).toBe('corner-start');
  });

  it('a component root default of corner-end shows checked when the marking does not say', async () => {
    const { harness, button, fab } = await scene({
      fabAnchor: { side: 'top', align: 'corner-end' },
    });
    const user = renderPanel(harness, fab);
    await user.selectOptions(select(), button);
    expect(marking(harness, fab).anchor).toEqual({ to: button });
    expect(cornerBox().checked).toBe(true);
    expect(pressed(t('anchor.align'), t('anchor.alignEnd'))).toBe('true');
  });
});

describe('Fit to materialization on a marking with a stored size that differs', () => {
  const fitName = () => new RegExp(t('fit.action'));

  it('the leaf (FAB) has no Fit button while its size is its materialization; with another stored size it gets one, and it fits in a single entry', async () => {
    const { harness, fab } = await scene();
    renderPanel(harness, fab);
    expect(screen.queryByRole('button', { name: fitName() })).toBeNull();
    cleanup();

    const fitted = marking(harness, fab).rect;
    overwriteRect(harness, fab, { ...fitted, width: fitted.width + 40 });
    const stale = marking(harness, fab).rect;
    const user = renderPanel(harness, fab);
    const fit = screen.getByRole<HTMLButtonElement>('button', { name: fitName() });
    expect(fit.disabled).toBe(false);
    await user.click(fit);
    expect(marking(harness, fab).rect).toEqual(fitted);
    expect(harness.ui.toast.value).toBe(t('fit.done'));
    harness.store.undo();
    expect(marking(harness, fab).rect).toEqual(stale);
  });

  it('the canvas menu offers Fit on the marking that differs and not on the one that does not', async () => {
    const { harness, fab } = await scene();
    render(
      <EditorContext.Provider value={harness.context}>
        <CanvasContextMenu />
      </EditorContext.Provider>,
    );
    const user = userEvent.setup();
    harness.ui.canvasMenu.value = { x: 10, y: 10, target: { kind: 'm', id: fab } };
    let menu = await screen.findByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: t('fit.action') })).toBeNull();

    harness.ui.canvasMenu.value = null;
    const fitted = marking(harness, fab).rect;
    overwriteRect(harness, fab, { ...fitted, height: fitted.height + 30 });
    harness.ui.canvasMenu.value = { x: 10, y: 10, target: { kind: 'm', id: fab } };
    menu = await screen.findByRole('menu');
    await user.click(within(menu).getByRole('menuitem', { name: t('fit.action') }));
    expect(marking(harness, fab).rect).toEqual(fitted);
  });

  describe('Alt+Shift+A shortcut', () => {
    function Probe() {
      useEditorShortcuts(
        { current: null, show: vi.fn(), close: vi.fn() } as unknown as EditorDialogs,
        { exportProject: vi.fn(), closeProject: vi.fn() } as unknown as ProjectCommands,
      );
      return null;
    }

    it('no longer does anything (Arrange left the app)', async () => {
      const { harness, button, fab } = await scene();
      harness.actions.setMarkingAnchor(fab, { to: button });
      harness.ui.selection.value = { kind: 'marking', id: fab };
      render(
        <EditorContext.Provider value={harness.context}>
          <Probe />
        </EditorContext.Provider>,
      );
      const before = marking(harness, fab).rect;
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'A',
          code: 'KeyA',
          altKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(marking(harness, fab).rect).toEqual(before);
      expect(harness.ui.toast.value).toBeNull();
    });
  });
});
