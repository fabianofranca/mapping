import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { FitSelectionButton, OverflowMenu, PinsButton } from '../../src/app/EditorTools';
import { t } from '../../src/i18n';
import { selectItems } from '../../src/store/ui';
import { EditorContext } from '../../src/ui/EditorContext';
import { CanvasFilterPanel } from '../../src/ui/CanvasFilterPanel';
import type { Thread } from '../../src/model';
import { sampleProject } from '../model/fixtures';
import { AGENT, HUMAN, T0, T1, message, sampleThread } from '../model/threadFixtures';
import { createHarness, renderLive } from './harness';

afterEach(cleanup);

const WAITING_HUMAN: Thread = sampleThread({
  id: 'h',
  anchor: { kind: 'marking', id: 'M1' },
  messages: [message('h1', T0, HUMAN, 'hi'), message('h2', T1, AGENT, 'and then?')],
});

function setup() {
  const h = createHarness(sampleProject());
  renderLive(h, () => (
    <EditorContext.Provider value={h.context}>
      <OverflowMenu />
      <FitSelectionButton />
      <PinsButton />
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
  it('opens with Threads, Show on canvas, Fit all and Fit selection, in that order, with no View item', () => {
    setup();
    open();
    const names = items().map((el) => el.textContent ?? '');
    expect(names).toHaveLength(4);
    expect(names[0]).toContain(t('comments.pins'));
    expect(names[1]).toContain(t('view.panelOpen'));
    expect(names[2]).toContain(t('editor.fitAll'));
    expect(names[3]).toContain(t('editor.fitSelection'));
    expect(names.some((n) => n.includes('Alt+H'))).toBe(false);
  });

  it('the Threads item shows the checked state and toggles the pins', () => {
    const h = setup();
    open();
    const pins = item(t('comments.pins'));
    expect(pins.getAttribute('role')).toBe('menuitemcheckbox');
    expect(pins.getAttribute('aria-checked')).toBe(String(h.ui.commentPins.value));
    const before = h.ui.commentPins.value;
    fireEvent.click(pins);
    expect(h.ui.commentPins.value).toBe(!before);
    open();
    expect(item(t('comments.pins')).getAttribute('aria-checked')).toBe(String(!before));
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

  it('the count badge and the unread dot show on the "⋯" with threads off', async () => {
    const h = createHarness(sampleProject());
    await h.context.session.threads.create(WAITING_HUMAN);
    const { container } = render(
      <EditorContext.Provider value={h.context}>
        <OverflowMenu />
      </EditorContext.Provider>,
    );
    expect(container.querySelector('.icon-button-badge')?.textContent).toBe('1');
    expect(container.querySelector('.icon-button-alert')).toBeTruthy();
    // When on, the pins already show: the "⋯" does not repeat the badge.
    act(() => {
      h.ui.commentPins.value = true;
    });
    expect(container.querySelector('.icon-button-badge')).toBeNull();
    expect(container.querySelector('.icon-button-alert')).toBeNull();
  });
});
