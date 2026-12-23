import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  annotationsByMarking,
  buildIncompleteList,
  createArrow,
  createMarking,
  layerSections,
} from '../../src/model';
import { sampleProject } from './fixtures';

describe('incomplete list', () => {
  const p = sampleProject();
  // A2 (M1/L2) and A3 (M2/L1) in I1; A4 (M4/L2) in I2.
  const issues = new Map([
    ['A4', [{ code: 'layer-mismatch' as const }]],
    ['A3', [{ code: 'required-empty' as const, key: 'id' }]],
    ['A2', [{ code: 'unknown-type' as const }]],
  ]);

  it('groups by image, depth first, with layer and reasons', () => {
    const list = buildIncompleteList(p, issues);
    expect(list.map((i) => i.image?.id)).toEqual(['I1', 'I2']);
    expect(
      list[0]?.items.map((i) => [i.marking.id, i.annotation.id, i.layer.id]),
    ).toEqual([
      ['M1', 'A2', 'L2'],
      ['M2', 'A3', 'L1'],
    ]);
    expect(list[0]?.items[1]?.path.map((m) => m.id)).toEqual(['M1', 'M2']);
    expect(list[0]?.items[1]?.issues).toEqual([{ code: 'required-empty', key: 'id' }]);
  });

  it('a pending item of a canvas marking goes in the Canvas group', () => {
    let q = createMarking(p, {
      id: 'C1',
      containerId: null,
      rect: { x: -50, y: -50, width: 900, height: 700 },
    });
    q = addAnnotation(q, { id: 'AC', markingId: 'C1', layerId: 'L1' });
    const list = buildIncompleteList(
      q,
      new Map([['AC', [{ code: 'unknown-type' as const }]]]),
    );
    expect(list.map((i) => i.image?.id ?? null)).toEqual([null]);
    expect(list[0]?.items[0]?.marking.id).toBe('C1');
  });

  it('an annotation in a layer that does not exist is also listed (the counter and the list agree)', () => {
    const orphan = {
      ...(p.annotations.find((x) => x.id === 'A3') as (typeof p.annotations)[number]),
      id: 'AX',
      layerId: 'LX',
    };
    const q = { ...p, annotations: [...p.annotations, orphan] };
    const list = buildIncompleteList(
      q,
      new Map([['AX', [{ code: 'component-overflow' as const }]]]),
    );
    expect(
      list.flatMap((i) => i.items.map((x) => [x.annotation.id, x.layer.id])),
    ).toEqual([['AX', 'LX']]);
  });

  it('with no pending items the list is empty', () => {
    expect(buildIncompleteList(p, new Map())).toEqual([]);
  });
});

describe('arrows in the incomplete list (ME4)', () => {
  function withArrow() {
    let q = createArrow(sampleProject(), { id: 'AR1', from: 'M1', to: 'M4' });
    q = addAnnotation(q, { id: 'AA', markingId: 'AR1', layerId: 'L1' });
    return q;
  }

  it('the pending item of the arrow annotation comes with the origin and the arrow', () => {
    const q = withArrow();
    const list = buildIncompleteList(
      q,
      new Map([['AA', [{ code: 'unknown-type' as const }]]]),
    );
    expect(list[0]?.items[0]).toMatchObject({
      arrow: { id: 'AR1' },
      marking: { id: 'M1' },
    });
  });
});

describe('layer sections', () => {
  const p = sampleProject();

  it('layerSections follows the order of the given layers', () => {
    const index = annotationsByMarking(p);
    const reversed = [...p.layers].reverse();
    expect(layerSections(index, 'M1', reversed).map((s) => s.layer.id)).toEqual([
      'L2',
      'L1',
    ]);
    expect(layerSections(index, 'M3', p.layers)).toEqual([]);
  });
});
