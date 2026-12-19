import { cleanup, render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { setLayerIcon } from '../../src/model';
import { EditorContext } from '../../src/ui/EditorContext';
import { LayerIcon } from '../../src/ui/LayerIcon';
import { createHarness } from './harness';
import {
  MARKS_SET,
  contextWithCatalog,
  freeLayer,
  iconProject,
} from './layerIconFixture';

// The layer's icon in the Details header (stage #5127, LM3, decision 24).

afterEach(cleanup);

function draw(
  icon: Parameters<typeof setLayerIcon>[2],
  iconsText: string | undefined = MARKS_SET,
) {
  const p = setLayerIcon(iconProject(), 'F1', icon);
  const harness = createHarness(p);
  const { container } = render(
    <EditorContext.Provider value={contextWithCatalog(harness, iconsText)}>
      <div style={{ '--layer-color': '#1E88E5' }}>
        <LayerIcon project={p} layer={freeLayer(p)} />
      </div>
    </EditorContext.Provider>,
  );
  return container;
}

describe('LayerIcon', () => {
  it('draws the icon as an SVG in currentColor, ignoring the icon own colors', () => {
    const c = draw({ spec: 'marks', name: 'bolt' });
    const svg = c.querySelector('svg.layer-icon');
    expect(svg).not.toBeNull();
    const path = svg?.querySelector('path');
    expect(path?.getAttribute('fill')).toBe('currentColor');
    expect(c.querySelector('.layer-dot')).toBeNull();
  });

  it('draws an icon of a pack', () => {
    const c = draw({ pack: 'brand', name: 'heart' });
    expect(c.querySelector('svg.layer-icon path')).not.toBeNull();
  });

  it('draws the dot without an icon', () => {
    const c = draw(null);
    expect(c.querySelector('.layer-dot')).not.toBeNull();
    expect(c.querySelector('svg')).toBeNull();
  });

  it('draws the dot when the reference dangles', () => {
    const c = draw({ spec: 'marks', name: 'missing' });
    expect(c.querySelector('.layer-dot')).not.toBeNull();
    expect(c.querySelector('svg')).toBeNull();
  });
});
