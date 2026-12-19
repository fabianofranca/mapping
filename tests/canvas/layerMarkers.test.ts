// The layer marker's geometry and hit test (stage #5127, LM5, decision 31): pure functions, no Konva.
import { describe, expect, it } from 'vitest';
import type { LayerMarkerEntry } from '../../src/model';
import {
  MARKER_COMPACT_ZOOM,
  layerMarkerBox,
  layerMarkerContent,
  layerMarkerHit,
} from '../../src/canvas/layerMarkers';
import { TOKENS } from './harness';

const M = TOKENS.marker;
const entry = (layerId: string, count: number): LayerMarkerEntry => ({
  layerId,
  icon: { pack: 'p', name: 'n' },
  count,
  annotationIds: Array.from({ length: count }, (_, i) => `${layerId}${i}`),
});

describe('layerMarkerBox', () => {
  it('straddles the bottom edge with the right end clear of the handle', () => {
    const content = layerMarkerContent([entry('A', 2)], 1, M);
    const rect = { x: 100, y: 100, width: 400, height: 200 };
    const box = layerMarkerBox(rect, 1, content.width, M);
    expect(box.y + box.height / 2).toBeCloseTo(300);
    expect(box.x + box.width).toBeCloseTo(500 - (M.handle + M.gap));
    expect(box.height).toBe(M.height);
  });

  it('keeps the screen size at another zoom', () => {
    const content = layerMarkerContent([entry('A', 2)], 2, M);
    const box = layerMarkerBox(
      { x: 0, y: 0, width: 400, height: 200 },
      2,
      content.width,
      M,
    );
    expect(box.width * 2).toBeCloseTo(content.width);
    expect(box.height * 2).toBeCloseTo(M.height);
  });

  it('a narrow marking right-aligns and the pill grows to the left', () => {
    const content = layerMarkerContent([entry('A', 2)], 1, M);
    const rect = { x: 100, y: 100, width: 8, height: 40 };
    const box = layerMarkerBox(rect, 1, content.width, M);
    expect(box.x + box.width).toBeCloseTo(108);
    expect(box.x).toBeLessThan(100);
  });
});

describe('layerMarkerContent', () => {
  it('shows counts above the compact zoom and none below it', () => {
    const full = layerMarkerContent([entry('A', 12)], MARKER_COMPACT_ZOOM, M);
    const compact = layerMarkerContent([entry('A', 12)], MARKER_COMPACT_ZOOM - 0.01, M);
    expect(full.icons[0]?.digits).toBe(2);
    expect(compact.icons[0]?.digits).toBe(0);
    expect(compact.width).toBeLessThan(full.width);
  });

  it('four layers give three icons and "+1"', () => {
    const content = layerMarkerContent(
      ['A', 'B', 'C', 'D'].map((id) => entry(id, 1)),
      1,
      M,
    );
    expect(content.icons.map((i) => i.layerId)).toEqual(['A', 'B', 'C']);
    expect(content.more).toMatchObject({ count: 1, layerIds: ['D'] });
  });

  it('three layers give no "+N"', () => {
    const content = layerMarkerContent(
      ['A', 'B', 'C'].map((id) => entry(id, 1)),
      1,
      M,
    );
    expect(content.more).toBeNull();
  });
});

describe('layerMarkerHit', () => {
  const content = layerMarkerContent(
    ['A', 'B', 'C', 'D', 'E'].map((id) => entry(id, 1)),
    1,
    M,
  );

  it('returns the layer of the icon under the point', () => {
    const second = content.icons[1];
    const hit = layerMarkerHit(content, (second?.x ?? 0) + 1);
    expect(hit).toEqual({ kind: 'layer', layerId: 'B' });
  });

  it('returns "+N" over the extra count', () => {
    const hit = layerMarkerHit(content, (content.more?.x ?? 0) + 1);
    expect(hit).toEqual({ kind: 'more', layerIds: ['D', 'E'] });
  });

  it('a point in the padding (or outside) hits the nearest part inside the pill, and none outside', () => {
    expect(layerMarkerHit(content, -1)).toBeNull();
    expect(layerMarkerHit(content, content.width + 1)).toBeNull();
    expect(layerMarkerHit(content, 1)).toEqual({ kind: 'layer', layerId: 'A' });
  });
});
