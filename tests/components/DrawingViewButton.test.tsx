import { cleanup, screen, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DrawingViewButton } from '../../src/app/DrawingViewButton';
import { SHORTCUT_LABELS } from '../../src/app/shortcuts';
import { t } from '../../src/i18n';
import { setContainerDrawingMode, setProjectDrawingMode } from '../../src/model';
import { locale } from '../../src/store/settings';
import { selectItems } from '../../src/store/ui';
import { VIEW_DRAWING_START } from '../../src/store/viewDrawingMode';
import { viewProject, withText, viewCatalog } from '../support/viewDrawingFixtures';
import { createHarness, renderLive } from './harness';

// VM2 (stage #4347, decisions 18 and 19): the toolbar button and its popover. It only moves the
// person's view (`ui.viewDrawingMode`): nothing is written and nothing enters undo.

beforeEach(() => {
  locale.value = 'en-US';
  localStorage.clear();
});
afterEach(cleanup);

const FOUR = {
  axes: { theme: ['light', 'dark', 'sepia', 'ocean'] },
  values: { bg: { $axis: 'theme', light: '#ffffff', dark: '#111111' } },
};

function setup(project = viewProject(FOUR)) {
  const harness = createHarness(project);
  renderLive(harness, () => <DrawingViewButton />);
  return { harness, user: userEvent.setup() };
}

const button = () => screen.queryByRole('button', { name: /^Drawing:/ });
const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(button()!);
  return screen.getByRole('listbox', { name: t('drawingView.list') });
};

describe('DrawingViewButton: visibility and label', () => {
  it('is hidden without a declared axis, and with an axis of one entry', () => {
    setup(viewProject({ axes: { theme: ['light'] }, values: {} }));
    expect(button()).toBeNull();
    cleanup();
    setup(createHarnessProjectWithoutAxes());
    expect(button()).toBeNull();
  });

  it('shows with an axis of two or more entries, and in a locked store', () => {
    const { harness } = setup();
    expect(button()).not.toBeNull();
    expect(harness.store.locked.value).toBe(false);
    cleanup();
    const locked = createHarness(viewProject(FOUR), true);
    renderLive(locked, () => <DrawingViewButton />);
    expect(button()).not.toBeNull();
  });

  it('the label shows the entry of the one axis', () => {
    setup();
    expect(button()?.textContent).toContain('Drawing:');
    expect(button()?.textContent).toContain('Light');
  });

  it('the label joins the entries of several axes with " · "', () => {
    setup(viewProject());
    expect(button()?.getAttribute('aria-label')).toBe(
      t('drawingView.label', { value: 'Light · normal' }),
    );
  });

  it('the tooltip names the view, the project default and the shortcut', () => {
    const { harness } = setup(
      setProjectDrawingMode(viewProject(FOUR), { theme: 'dark' }),
    );
    const tip = document.querySelector('[data-tooltip]');
    expect(tip?.textContent).toContain(
      t('drawingView.tooltip', { value: 'Dark', project: 'Dark' }),
    );
    expect(tip?.textContent).toContain(SHORTCUT_LABELS.drawingView);
    harness.ui.viewDrawingMode.value = { mode: { theme: 'sepia' }, lastAxis: 'theme' };
  });
});

describe('DrawingViewButton: the popover', () => {
  it('has the heading and the line, and no axis title with one axis', async () => {
    const { user } = setup();
    await open(user);
    expect(screen.getByText(t('drawingView.heading'))).toBeTruthy();
    expect(screen.getByText(t('drawingView.intro'))).toBeTruthy();
    expect(screen.queryByText('theme')).toBeNull();
    const options = screen.getAllByRole('option');
    expect(options.map((o) => o.getAttribute('data-name'))).toEqual([
      'Light',
      'Dark',
      'sepia',
      'ocean',
    ]);
  });

  it('with two axes there is one list per axis, titled', async () => {
    const { user } = setup(viewProject());
    await open(user);
    expect(screen.getAllByRole('group')).toHaveLength(2);
    expect(screen.getByText('theme')).toBeTruthy();
    expect(screen.getByText('contrast')).toBeTruthy();
  });

  it('checks the effective entry and tags the project default', async () => {
    const { harness, user } = setup(
      setProjectDrawingMode(viewProject(FOUR), { theme: 'dark' }),
    );
    harness.ui.viewDrawingMode.value = { mode: { theme: 'sepia' }, lastAxis: 'theme' };
    await open(user);
    const sepia = screen.getByRole('option', { name: /sepia/ });
    expect(sepia.getAttribute('aria-selected')).toBe('true');
    const dark = screen.getByRole('option', { name: /Dark/ });
    expect(dark.getAttribute('aria-selected')).toBe('false');
    expect(within(dark).getByText(t('drawingView.projectTag'))).toBeTruthy();
    expect(within(sepia).queryByText(t('drawingView.projectTag'))).toBeNull();
  });

  it('picking sets the view and lastAxis, writes nothing and adds no undo entry', async () => {
    const { harness, user } = setup();
    const before = harness.project();
    await open(user);
    await user.click(screen.getByRole('option', { name: /sepia/ }));
    expect(harness.ui.viewDrawingMode.value).toEqual({
      mode: { theme: 'sepia' },
      lastAxis: 'theme',
    });
    expect(harness.project()).toBe(before);
    expect(harness.store.canUndo.value).toBe(false);
    expect(button()?.getAttribute('aria-label')).toContain('sepia');
    // The popover closes on choosing, and the focus is back on the button.
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("picking the project's own entry clears that axis", async () => {
    const { harness, user } = setup();
    harness.ui.viewDrawingMode.value = { mode: { theme: 'sepia' }, lastAxis: 'theme' };
    await open(user);
    await user.click(screen.getByRole('option', { name: /Light/ }));
    expect(harness.ui.viewDrawingMode.value.mode).toEqual({});
    expect(harness.ui.viewDrawingMode.value.lastAxis).toBe('theme');
  });

  it('"Use the project\'s default" is disabled when empty, and clears the whole view', async () => {
    const { harness, user } = setup(viewProject());
    await open(user);
    const clear = screen.getByRole('button', { name: t('drawingView.useProject') });
    expect((clear as HTMLButtonElement).disabled).toBe(true);
    await user.keyboard('{Escape}');
    harness.ui.viewDrawingMode.value = {
      mode: { theme: 'dark', contrast: 'high' },
      lastAxis: 'contrast',
    };
    await open(user);
    const enabled = screen.getByRole('button', { name: t('drawingView.useProject') });
    expect((enabled as HTMLButtonElement).disabled).toBe(false);
    await user.click(enabled);
    expect(harness.ui.viewDrawingMode.value).toEqual(VIEW_DRAWING_START);
  });

  it('keyboard: focus enters the checked row, the arrows move and Esc returns to the button', async () => {
    const { user } = setup();
    await open(user);
    expect(document.activeElement?.getAttribute('data-name')).toBe('Light');
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('data-name')).toBe('Dark');
    await user.keyboard('{Enter}');
    expect(button()?.getAttribute('aria-label')).toContain('Dark');
    await open(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('notes the pin of the selected container, and of the container of a selected marking', async () => {
    const catalog = viewCatalog(FOUR);
    let p = withText(viewProject(FOUR), catalog, 'M1', 'I1');
    p = setContainerDrawingMode(p, 'I1', { theme: 'dark' });
    const { harness, user } = setup(p);
    selectItems(harness.ui, [{ kind: 'image', id: 'I1' }]);
    await open(user);
    const note = t('drawingView.pin', {
      container: 'images/a.png',
      axis: 'theme',
      entry: 'Dark',
    });
    expect(screen.getByText(note)).toBeTruthy();
    await user.keyboard('{Escape}');
    selectItems(harness.ui, [{ kind: 'marking', id: 'M1' }]);
    await open(user);
    expect(screen.getByText(note)).toBeTruthy();
    await user.keyboard('{Escape}');
    selectItems(harness.ui, [{ kind: 'image', id: 'I2' }]);
    await open(user);
    expect(screen.queryByText(note)).toBeNull();
  });
});

function createHarnessProjectWithoutAxes() {
  return viewProject({ values: {} });
}
