import { signal } from '@preact/signals';
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { addLayer, setLayerIcon } from '../../src/model';
import { createEditorDerived } from '../../src/store/derived';
import { CanvasFilterPanel } from '../../src/ui/CanvasFilterPanel';
import { EditorContext } from '../../src/ui/EditorContext';
import { createHarness, renderLive } from './harness';
import { MARKS_SET, catalogWith, iconProject } from './layerIconFixture';

// The "Layer markers" group of "Show on canvas" (stage #5127, LM4, decisions 26 and 27).

beforeEach(() => localStorage.clear());
afterEach(cleanup);

function setup(withIcons: boolean) {
  let p = iconProject();
  p = addLayer(p, { id: 'F2', name: 'Second', color: '#43A047' });
  p = addLayer(p, { id: 'F3', name: 'Plain', color: '#E53935' });
  if (withIcons) {
    p = setLayerIcon(p, 'F1', { spec: 'marks', name: 'bolt' });
    p = setLayerIcon(p, 'F2', { pack: 'brand', name: 'heart' });
  }
  const h = createHarness(p);
  const context = {
    ...h.context,
    derived: createEditorDerived(h.store, h.ui, undefined, {
      catalog: signal(catalogWith(MARKS_SET)),
      fontsEpoch: signal(0),
    }),
  };
  renderLive(h, () => (
    <EditorContext.Provider value={context}>
      <CanvasFilterPanel />
    </EditorContext.Provider>
  ));
  fireEvent.click(screen.getByRole('button', { name: t('view.panelOpen') }));
  return { h, dialog: screen.getByRole('dialog', { name: t('view.panelTitle') }) };
}

describe('Show on canvas: the Layer markers group', () => {
  it('lists the layers with a resolved icon, with their icons, and not the others', () => {
    const { dialog } = setup(true);
    expect(within(dialog).getByText(t('view.groupMarkers'))).toBeTruthy();
    const boxes = [...dialog.querySelectorAll('[aria-label], [role="group"]')].find(
      (el) => el.getAttribute('aria-label') === t('view.groupMarkers'),
    ) as HTMLElement;
    const labels = [...boxes.querySelectorAll('label')].map((l) => l.textContent?.trim());
    expect(labels).toEqual(['Free', 'Second']);
    expect(boxes.querySelectorAll('svg.layer-icon')).toHaveLength(2);
    expect(within(dialog).queryByRole('checkbox', { name: /Plain/ })).toBeNull();
  });

  it('each row sets --layer-color so the icon takes the layer color', () => {
    const { dialog } = setup(true);
    const rows = [...dialog.querySelectorAll('.view-panel-layer')] as HTMLElement[];
    expect(rows).toHaveLength(2);
    for (const row of rows)
      expect(row.style.getPropertyValue('--layer-color')).not.toBe('');
  });

  it('with no layer with an icon, the group is absent', () => {
    const { dialog } = setup(false);
    expect(within(dialog).queryByText(t('view.groupMarkers'))).toBeNull();
  });

  it('each box stores or clears the layer id in hiddenMarkers', () => {
    const { h, dialog } = setup(true);
    const free = within(dialog).getByRole('checkbox', {
      name: /Free/,
    }) as HTMLInputElement;
    expect(free.checked).toBe(true);
    fireEvent.click(free);
    expect([...h.ui.canvasFilter.value.hiddenMarkers]).toEqual(['F1']);
    expect(free.checked).toBe(false);
    fireEvent.click(free);
    expect([...h.ui.canvasFilter.value.hiddenMarkers]).toEqual([]);
  });
});
