import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  createArrow,
  layerDotsByMarking,
  markingVisibility,
} from '../../src/model';
import { sampleProject } from './fixtures';

// Door (M1) › Handle (M2) › Lock (M3); A1 (M1/L1) and A3 (M2/L1) are own.
const p = sampleProject();
const [, l2] = p.layers;
const both = p.layers;

describe('layer dots', () => {
  it('only considers the visible layers', () => {
    const dots = layerDotsByMarking(p, [l2 as NonNullable<typeof l2>]);
    expect(dots.has('M3')).toBe(false);
    expect(dots.get('M1')?.map((d) => d.layer.id)).toEqual(['L2']);
  });
});

describe('layer dots: arrows', () => {
  it('an arrow with an annotation is keyed by its own id, like markings', () => {
    let q = createArrow(p, { id: 'R1', from: 'M1', to: 'M4' });
    q = createArrow(q, { id: 'R2', from: 'M2', to: 'M3' });
    q = addAnnotation(q, { id: 'AR', markingId: 'R1', layerId: 'L2' });
    const dots = layerDotsByMarking(q, both);
    expect(dots.get('R1')?.map((d) => d.layer.id)).toEqual(['L2']);
    expect(dots.has('R2')).toBe(false);
    // Markings stay as before.
    expect(dots.get('M1')?.map((d) => d.layer.id)).toEqual(['L1', 'L2']);
  });
});

describe('marking visibility', () => {
  it('outside View mode every marking is full, with or without annotations', () => {
    const v = markingVisibility(p);
    expect([...v.keys()].sort()).toEqual(p.markings.map((m) => m.id).sort());
    expect([...v.values()].every((x) => x === 'full')).toBe(true);
    // M3 has no annotation of its own: it is drawn like any other.
    expect(v.get('M3')).toBe('full');
    expect(v.get('M1')).toBe('full');
  });
});
