import { describe, expect, it } from 'vitest';
import { createEditorDerived } from '../../src/store/derived';
import { createProjectStore } from '../../src/store/history';
import { createEditorUi } from '../../src/store/ui';
import { sampleProject } from '../model/fixtures';

// Layers L1 and L2; annotations A1 (M1/L1), A2 (M1/L2), A3 (M2/L1), A4 (M4/L2).
// Stage #3180 (L5): the interface has no layer visibility, so every derived count and list covers
// every layer of the project.
function setup() {
  const store = createProjectStore();
  store.load(sampleProject());
  const ui = createEditorUi();
  const derived = createEditorDerived(store, ui);
  return { store, ui, derived };
}

describe('derived state covers every layer', () => {
  it('has no visible-layers signal and no layer visibility in the UI state', () => {
    const { ui, derived } = setup();
    expect('visibleLayers' in derived).toBe(false);
    expect('hiddenLayers' in ui).toBe(false);
    expect('noticesVisibleOnly' in ui).toBe(false);
    expect('incompleteVisibleOnly' in ui).toBe(false);
  });

  it('draws every marking in full, with or without annotations', () => {
    const { derived } = setup();
    const visibility = derived.markingVisibility.value;
    expect(visibility.size).toBeGreaterThan(0);
    expect([...visibility.values()].every((v) => v === 'full')).toBe(true);
    expect(visibility.get('M3')).toBe('full');
  });

  it('the dots and the list count the annotations of every layer', () => {
    const { derived } = setup();
    const dots = derived.layerDots.value;
    expect(dots.get('M2')?.map((d) => d.layer.id)).toEqual(['L1']);
    expect(dots.get('M4')?.map((d) => d.layer.id)).toEqual(['L2']);
    expect(dots.get('M1')?.map((d) => d.layer.id)).toEqual(['L1', 'L2']);
    const rows = derived.listing.value.flatMap((image) => image.markings);
    const layerIds = new Set(rows.flatMap((row) => row.sections.map((s) => s.layer.id)));
    expect(layerIds).toEqual(new Set(['L1', 'L2']));
  });
});
