// The layer marker data (stage #5127, LM5, decision 30): which layers a marking shows a marker for, and how many items.
import { describe, expect, it } from 'vitest';
import {
  EMPTY_CATALOG,
  addAnnotation,
  addLayer,
  layerMarkers,
  setLayerIcon,
  type Project,
} from '../../src/model';
import { sampleProject } from './fixtures';

const SET = {
  format: 'mapping-icons',
  formatVersion: 4,
  viewBox: [24, 24],
  icons: { bolt: { paths: [{ d: 'M0 0h24v24H0z' }] } },
};

function withPack(p: Project): Project {
  return {
    ...p,
    iconPacks: [
      { id: 'brand', name: 'Brand', file: 'icons/brand.json', icons: SET as never },
    ],
  } as unknown as Project;
}

/** M1 has two annotations on a free layer `EV` (with an icon) and one on `L1`; `AC` has no icon. */
function base(): Project {
  let p = withPack(sampleProject());
  p = addLayer(p, { id: 'EV', name: 'Events', color: '#FB8C00' });
  p = addLayer(p, { id: 'AC', name: 'Actions', color: '#43A047' });
  p = setLayerIcon(p, 'EV', { pack: 'brand', name: 'bolt' });
  p = addAnnotation(p, { id: 'E1', markingId: 'M1', layerId: 'EV', name: 'Click' });
  p = addAnnotation(p, { id: 'E2', markingId: 'M1', layerId: 'EV', name: 'Press' });
  p = addAnnotation(p, { id: 'X1', markingId: 'M1', layerId: 'AC', name: 'Do' });
  return p;
}

describe('layerMarkers', () => {
  it('gives one entry per icon layer with the count and the annotation ids', () => {
    const entries = layerMarkers(base(), EMPTY_CATALOG).get('M1');
    expect(entries).toEqual([
      {
        layerId: 'EV',
        icon: { pack: 'brand', name: 'bolt' },
        count: 2,
        annotationIds: ['E1', 'E2'],
      },
    ]);
  });

  it('a layer without an icon gives nothing, and a marking with no entry is absent', () => {
    const map = layerMarkers(base(), EMPTY_CATALOG);
    expect(map.get('M2')).toBeUndefined();
    expect(map.get('M1')?.some((e) => e.layerId === 'AC')).toBe(false);
  });

  it('a dangling icon gives nothing', () => {
    const p = setLayerIcon(base(), 'EV', { pack: 'brand', name: 'missing' });
    expect(layerMarkers(p, EMPTY_CATALOG).size).toBe(0);
  });

  it('follows the order of the project layers', () => {
    let p = base();
    p = setLayerIcon(p, 'AC', { pack: 'brand', name: 'bolt' });
    const ids = layerMarkers(p, EMPTY_CATALOG)
      .get('M1')
      ?.map((e) => e.layerId);
    expect(ids).toEqual(['AC', 'EV'].sort((a, b) => order(p, a) - order(p, b)));
  });

  it('an annotation on an arrow counts for nothing', () => {
    const p = base();
    const onArrow = {
      ...p,
      annotations: [
        ...p.annotations,
        { ...p.annotations[0], id: 'AR', markingId: 'ARROW-1', layerId: 'EV' },
      ],
    } as Project;
    expect(layerMarkers(onArrow, EMPTY_CATALOG).has('ARROW-1')).toBe(false);
  });

  it('is memoized by the project version', () => {
    const p = base();
    expect(layerMarkers(p, EMPTY_CATALOG)).toBe(layerMarkers(p, EMPTY_CATALOG));
  });

  it('is linear in the annotations (10,000 under the model budget)', () => {
    const p = base();
    const many = Array.from({ length: 10_000 }, (_, i) => ({
      ...p.annotations[0],
      id: `N${i}`,
      markingId: 'M1',
      layerId: 'EV',
    }));
    const big = { ...p, annotations: [...p.annotations, ...many] } as Project;
    const start = performance.now();
    const entry = layerMarkers(big, EMPTY_CATALOG).get('M1')?.[0];
    expect(entry?.count).toBe(10_002);
    expect(performance.now() - start).toBeLessThan(250);
  });
});

function order(p: Project, id: string): number {
  return p.layers.findIndex((l) => l.id === id);
}
