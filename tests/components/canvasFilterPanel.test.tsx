import { signal } from '@preact/signals';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { createEditorDerived } from '../../src/store/derived';
import { setCanvasFilter, toggleDrawings } from '../../src/store/canvasFilter';
import { setEditing } from '../../src/store/ui';
import { CanvasFilterPanel } from '../../src/ui/CanvasFilterPanel';
import { EditorContext } from '../../src/ui/EditorContext';
import { sampleProject } from '../model/fixtures';
import { VIEW_SPEC_ID, viewCatalog, viewProject } from '../store/viewModeFixtures';
import { createHarness, renderLive } from './harness';

// The filter is kept per project copy in `localStorage`: each test starts clean.
beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup(withDrawing: boolean) {
  // pt-BR kept: shared fixture data (spec 'Duas', layers 'Camada A', 'Camada B' of viewModeFixtures) asserted by tests/canvas and tests/store
  const project = withDrawing ? viewProject() : sampleProject();
  const h = createHarness(project);
  const context = withDrawing
    ? {
        ...h.context,
        derived: createEditorDerived(h.store, h.ui, undefined, {
          catalog: signal(viewCatalog()),
          fontsEpoch: signal(0),
        }),
      }
    : h.context;
  renderLive(h, () => (
    <EditorContext.Provider value={context}>
      <CanvasFilterPanel />
    </EditorContext.Provider>
  ));
  return { h };
}

const eye = () => screen.getByRole('button', { name: t('view.panelOpen') });
const dialog = () => screen.getByRole('dialog', { name: t('view.panelTitle') });
const noDialog = () => screen.queryByRole('dialog', { name: t('view.panelTitle') });
const box = (name: string) =>
  within(dialog()).getByRole('checkbox', { name: new RegExp(name) });

describe('Show on canvas: the eye', () => {
  it('is an always enabled button that opens and closes the panel', () => {
    setup(false);
    expect(eye().hasAttribute('disabled')).toBe(false);
    expect(noDialog()).toBeNull();
    fireEvent.click(eye());
    expect(dialog()).toBeTruthy();
    fireEvent.click(eye());
    expect(noDialog()).toBeNull();
  });

  it('stays enabled in View (editing off) and in Edit', () => {
    const { h } = setup(false);
    act(() => setEditing(h.ui, false));
    expect(eye().hasAttribute('disabled')).toBe(false);
    fireEvent.click(eye());
    expect(dialog()).toBeTruthy();
  });

  it('carries the accent dot only with something unchecked', () => {
    const { h } = setup(true);
    const marked = () => eye().querySelector('.icon-button-marked');
    expect(marked()).toBeNull();
    act(() => setCanvasFilter(h.ui, { names: false }));
    expect(marked()).toBeTruthy();
    act(() => setCanvasFilter(h.ui, { names: true }));
    expect(marked()).toBeNull();
    act(() => toggleDrawings(h.ui, VIEW_SPEC_ID));
    expect(marked()).toBeTruthy();
    act(() => toggleDrawings(h.ui, VIEW_SPEC_ID));
    expect(marked()).toBeNull();
    // The dot is the accent one, not the alert one.
    act(() => setCanvasFilter(h.ui, { arrows: false }));
    expect(eye().querySelector('.icon-button-alert')).toBeNull();
  });
});

describe('Show on canvas: layout reads', () => {
  it('reads no computed style on mount nor on a re-render while the panel is closed', () => {
    const spy = vi.spyOn(globalThis, 'getComputedStyle');
    try {
      const { h } = setup(true);
      expect(noDialog()).toBeNull();
      act(() => setCanvasFilter(h.ui, { names: false }));
      expect(spy).not.toHaveBeenCalled();
      // Opening reads it (the bar may hide the eye), and the panel opens and closes as before.
      fireEvent.click(eye());
      expect(dialog()).toBeTruthy();
      fireEvent.click(eye());
      expect(noDialog()).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Show on canvas: the panel', () => {
  it('brings the five elements, all checked, and no footer nor hint sentence', () => {
    setup(true);
    fireEvent.click(eye());
    expect(within(dialog()).getByText(t('view.groupElements'))).toBeTruthy();
    for (const key of [
      'view.containers',
      'view.images',
      'view.outline',
      'view.names',
      'view.panelArrows',
    ] as const) {
      expect((box(t(key)) as HTMLInputElement).checked, key).toBe(true);
    }
    expect(within(dialog()).getByText(t('view.panelArrowsHint'))).toBeTruthy();
    expect(within(dialog()).queryByRole('button')).toBeNull();
  });

  it('checking and unchecking an element changes the filter', () => {
    const { h } = setup(true);
    fireEvent.click(eye());
    fireEvent.click(box(t('view.outline')));
    expect(h.ui.canvasFilter.value.outline).toBe(false);
    fireEvent.click(box(t('view.panelArrows')));
    expect(h.ui.canvasFilter.value.arrows).toBe(false);
    fireEvent.click(box(t('view.outline')));
    expect(h.ui.canvasFilter.value.outline).toBe(true);
  });

  it('lists one row per specialization with a drawing; unchecking it stores the spec id', () => {
    const { h } = setup(true);
    fireEvent.click(eye());
    expect(within(dialog()).getByText(t('view.groupDrawings'))).toBeTruthy();
    const row = box('Duas') as HTMLInputElement;
    expect(row.checked).toBe(true);
    expect(within(dialog()).queryByRole('checkbox', { name: /Camada/ })).toBeNull();
    expect(dialog().querySelector('.layer-dot')).toBeTruthy();
    fireEvent.click(row);
    expect([...h.ui.canvasFilter.value.hiddenDrawings]).toEqual([VIEW_SPEC_ID]);
    expect((box('Duas') as HTMLInputElement).checked).toBe(false);
  });

  it('without any specialization with a drawing, the Drawings group does not appear', () => {
    setup(false);
    fireEvent.click(eye());
    expect(within(dialog()).queryByText(t('view.groupDrawings'))).toBeNull();
    expect(box(t('view.containers'))).toBeTruthy();
  });

  it('moves focus inside the panel on open', () => {
    setup(true);
    fireEvent.click(eye());
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it('Esc closes the panel and gives the focus back to the eye', () => {
    setup(true);
    fireEvent.click(eye());
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(noDialog()).toBeNull();
    expect(document.activeElement).toBe(eye());
  });

  it('a close by resizing does not pull the focus out of another field', () => {
    setup(true);
    const other = document.createElement('input');
    document.body.append(other);
    fireEvent.click(eye());
    other.focus();
    fireEvent(window, new Event('resize'));
    expect(noDialog()).toBeNull();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('opens from the store flag too (the overflow item), and closing it sets the flag off', () => {
    const { h } = setup(false);
    act(() => {
      h.ui.viewPanel.value = true;
    });
    expect(dialog()).toBeTruthy();
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(h.ui.viewPanel.value).toBe(false);
  });
});
