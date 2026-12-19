import { act, cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { FitSelectionButton, OverflowMenu } from '../../src/app/EditorTools';
import { t } from '../../src/i18n';
import { selectItems } from '../../src/store/ui';
import { EditorContext } from '../../src/ui/EditorContext';
import { CanvasFilterPanel } from '../../src/ui/CanvasFilterPanel';
import { sampleProject } from '../model/fixtures';
import { createHarness, renderLive } from './harness';

afterEach(cleanup);

function setup() {
  const h = createHarness(sampleProject());
  renderLive(h, () => (
    <EditorContext.Provider value={h.context}>
      <OverflowMenu />
      <FitSelectionButton />
      <CanvasFilterPanel />
    </EditorContext.Provider>
  ));
  return h;
}

const more = () => screen.getByRole('button', { name: t('editor.moreControls') });
const open = () => {
  fireEvent.click(more());
  return screen.getByRole('menu', { name: t('editor.moreControls') });
};
const items = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')];
const item = (name: string) =>
  items().find((el) => el.textContent?.includes(name)) as HTMLElement;

describe('The "⋯" of the hidden controls of the canvas bar', () => {
  it('opens with Show on canvas, Fit all and Fit selection, in that order, with no Conversations and no View item', () => {
    setup();
    open();
    const names = items().map((el) => el.textContent ?? '');
    expect(names).toHaveLength(3);
    expect(names[0]).toContain(t('view.panelOpen'));
    expect(names[1]).toContain(t('editor.fitAll'));
    expect(names[2]).toContain(t('editor.fitSelection'));
    expect(names.some((n) => n.includes('Alt+H'))).toBe(false);
  });

  it('Show on canvas is always enabled and opens the panel', () => {
    const h = setup();
    open();
    expect(item(t('view.panelOpen')).hasAttribute('disabled')).toBe(false);
    fireEvent.click(item(t('view.panelOpen')));
    expect(h.ui.viewPanel.value).toBe(true);
    expect(screen.getByRole('dialog', { name: t('view.panelTitle') })).toBeTruthy();
  });

  it('Fit all does what the button does', () => {
    const h = setup();
    let fitted = 0;
    h.context.canvas.current = { fitAll: () => fitted++ } as never;
    open();
    fireEvent.click(item(t('editor.fitAll')));
    expect(fitted).toBe(1);
  });

  it('Fit selection (button and menu item) is enabled only with an item that still exists', () => {
    const h = setup();
    const button = () =>
      screen.getByRole('button', { name: new RegExp(t('editor.fitSelection')) });
    const enabled = () => !(button() as HTMLButtonElement).disabled;
    act(() => selectItems(h.ui, [{ kind: 'marking', id: 'gone' }]));
    expect(enabled()).toBe(false);
    open();
    expect(item(t('editor.fitSelection')).hasAttribute('disabled')).toBe(true);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    act(() => selectItems(h.ui, [{ kind: 'marking', id: 'M1' }]));
    expect(enabled()).toBe(true);
    open();
    expect(item(t('editor.fitSelection')).hasAttribute('disabled')).toBe(false);
  });
});
