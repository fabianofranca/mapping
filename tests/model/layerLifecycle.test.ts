import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addContainer,
  addLayer,
  addLayerWithAnnotation,
  addPerspective,
  buildPerspective,
  createArrow,
  createMarking,
  createProject,
  dropEmptiedLayers,
  removeAnnotation,
  removeLayer,
  removeMarking,
  removeSpecialization,
  setAnnotationParent,
  type Project,
} from '../../src/model';
import { NOW, PROJECT_ID } from './fixtures';
import { cadastroProject, specProject } from './specFixtures';

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? 'other';
  }
  return 'none';
}

/** Project with two markings M1/M2 on a container, an arrow and no layer. */
function base(): Project {
  let p = createProject({ id: PROJECT_ID, name: 'Lifecycle', now: NOW });
  p = addContainer(p, { id: 'I1', file: 'images/a.jpg', width: 1000, height: 1000 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 10, y: 10, width: 100, height: 100 },
    name: 'One',
  });
  p = createMarking(p, {
    id: 'M2',
    containerId: 'I1',
    rect: { x: 300, y: 300, width: 100, height: 100 },
    name: 'Two',
  });
  return createArrow(p, { id: 'R1', from: 'M1', to: 'M2' });
}

function withLayers(): Project {
  let p = base();
  p = addLayerWithAnnotation(p, {
    layerId: 'L1',
    name: 'First',
    color: '#D32F2F',
    annotationId: 'A1',
    ownerId: 'M1',
  });
  p = addLayerWithAnnotation(p, {
    layerId: 'L2',
    name: 'Second',
    color: '#1E88E5',
    annotationId: 'A2',
    ownerId: 'M1',
  });
  return addAnnotation(p, { id: 'A3', markingId: 'M2', layerId: 'L1' });
}

const ids = (p: Project): string[] => p.layers.map((l) => l.id);

describe('dropEmptiedLayers', () => {
  it('removes a free layer whose last annotation was removed', () => {
    const before = withLayers();
    const after = dropEmptiedLayers(before, removeAnnotation(before, 'A2'));
    expect(ids(after)).toEqual(['L1']);
  });

  it('keeps the layer when another annotation is removed', () => {
    const before = withLayers();
    const raw = removeAnnotation(before, 'A3');
    expect(dropEmptiedLayers(before, raw)).toBe(raw);
  });

  it('removes the layer when the marking that carries its last annotation goes away', () => {
    const before = withLayers();
    const after = dropEmptiedLayers(before, removeMarking(before, 'M2'));
    expect(ids(after)).toEqual(['L1', 'L2']);
    // M1 carries A1 and A2; L1 survives through A3 on M2, L2 loses its only annotation.
    const gone = dropEmptiedLayers(before, removeMarking(before, 'M1'));
    expect(ids(gone)).toEqual(['L1']);
  });

  it('removes the layer of the annotations linked to a removed one', () => {
    let before = withLayers();
    before = setAnnotationParent(before, 'A2', 'A1');
    const after = dropEmptiedLayers(before, removeAnnotation(before, 'A1'));
    // A2 (L2) goes with A1; L1 stays through A3.
    expect(ids(after)).toEqual(['L1']);
  });

  it('removes a free layer created with no annotation', () => {
    const before = withLayers();
    const raw = addLayer(before, { id: 'L3', name: 'Third', color: '#2E7D32' });
    expect(ids(dropEmptiedLayers(before, raw))).toEqual(['L1', 'L2']);
  });

  it('keeps a free layer that is empty before and after', () => {
    const before = addLayer(withLayers(), { id: 'L3', name: 'Third', color: '#2E7D32' });
    const raw = removeAnnotation(before, 'A3');
    expect(dropEmptiedLayers(before, raw)).toBe(raw);
  });

  it('never removes a specialization layer, even empty or new', () => {
    const p = specProject();
    const specIds = p.layers.filter((l) => l.spec !== null).map((l) => l.id);
    expect(specIds.length).toBeGreaterThan(0);
    const empty = createProject({ id: PROJECT_ID, name: 'Empty', now: NOW });
    const after = dropEmptiedLayers(empty, p);
    expect(after.layers.filter((l) => l.spec !== null).map((l) => l.id)).toEqual(specIds);
    expect(dropEmptiedLayers(p, p)).toBe(p);
  });

  it('converting a specialization drops its empty layers and keeps the used ones free', () => {
    const before = cadastroProject();
    const used = new Set(before.annotations.map((a) => a.layerId));
    const specLayers = before.layers.filter((l) => l.spec?.specId === 'sdui');
    expect(specLayers.some((l) => used.has(l.id))).toBe(true);
    expect(specLayers.some((l) => !used.has(l.id))).toBe(true);
    const raw = removeSpecialization(before, 'sdui', 'convert');
    const after = dropEmptiedLayers(before, raw);
    for (const l of specLayers) {
      const kept = after.layers.find((x) => x.id === l.id);
      if (used.has(l.id)) expect(kept?.spec).toBeNull();
      else expect(kept).toBeUndefined();
    }
    expect(after.annotations).toBe(raw.annotations);
  });

  it('returns the same reference when nothing is dropped', () => {
    const p = withLayers();
    expect(dropEmptiedLayers(p, p)).toBe(p);
    const raw = removeLayer(p, 'L2');
    expect(dropEmptiedLayers(p, raw)).toBe(raw);
  });

  it('prunes the hiddenLayers of the perspectives', () => {
    let before = withLayers();
    before = addPerspective(
      before,
      buildPerspective(before, {
        id: 'P1',
        name: 'View',
        startFrom: 'empty',
        hiddenLayers: ['L2'],
      }),
    );
    const after = dropEmptiedLayers(before, removeAnnotation(before, 'A2'));
    expect(ids(after)).toEqual(['L1']);
    expect(after.perspectives[0]?.hiddenLayers).toEqual([]);
  });
});

describe('addLayerWithAnnotation', () => {
  const args = {
    layerId: 'L9',
    name: '  Notes  ',
    color: '#1e88e5',
    annotationId: 'A9',
  };

  it('adds the layer at the end and a free annotation on a marking', () => {
    const before = withLayers();
    const p = addLayerWithAnnotation(before, { ...args, ownerId: 'M2' });
    expect(ids(p)).toEqual(['L1', 'L2', 'L9']);
    expect(p.layers[2]).toMatchObject({ name: 'Notes', color: '#1E88E5', spec: null });
    expect(p.annotations.at(-1)).toMatchObject({
      id: 'A9',
      markingId: 'M2',
      layerId: 'L9',
      name: null,
      entries: [],
      type: null,
    });
  });

  it('works on an arrow', () => {
    const p = addLayerWithAnnotation(base(), { ...args, ownerId: 'R1' });
    expect(p.annotations[0]).toMatchObject({ markingId: 'R1', layerId: 'L9' });
  });

  it('refuses an empty name, a bad color and an unknown owner', () => {
    const p = base();
    expect(
      codeOf(() => addLayerWithAnnotation(p, { ...args, name: '  ', ownerId: 'M1' })),
    ).toBe('invalid-name');
    expect(
      codeOf(() => addLayerWithAnnotation(p, { ...args, color: 'red', ownerId: 'M1' })),
    ).toBe('invalid-color');
    expect(codeOf(() => addLayerWithAnnotation(p, { ...args, ownerId: 'nope' }))).toBe(
      'not-found',
    );
  });
});

describe('the last layer can go', () => {
  it('removeLayer leaves the project with no layer', () => {
    const p = addLayer(base(), { id: 'L1', name: 'Only', color: '#D32F2F' });
    expect(removeLayer(p, 'L1').layers).toEqual([]);
  });
});

// Seeded generator (mulberry32): a failure shows the seed and the step.
function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Step = (p: Project, rnd: () => number, n: number) => Project;

function pick<T>(rnd: () => number, items: readonly T[]): T | undefined {
  return items[Math.floor(rnd() * items.length)];
}

const STEPS: readonly Step[] = [
  (p, _r, n) => addLayer(p, { id: `NL${n}`, name: `Layer ${n}`, color: '#2E7D32' }),
  (p, rnd, n) => {
    const free = p.layers.filter((l) => !l.spec);
    const layer = pick(rnd, free);
    const owner = pick(rnd, [
      ...p.markings.map((m) => m.id),
      ...p.arrows.map((a) => a.id),
    ]);
    if (!layer || !owner) return p;
    return addAnnotation(p, { id: `NA${n}`, markingId: owner, layerId: layer.id });
  },
  (p, rnd) => {
    const a = pick(rnd, p.annotations);
    return a ? removeAnnotation(p, a.id) : p;
  },
  (p, rnd) => {
    const m = pick(rnd, p.markings);
    return m ? removeMarking(p, m.id) : p;
  },
  (p) => {
    const spec = p.specializations[0];
    return spec ? removeSpecialization(p, spec.id, 'convert') : p;
  },
];

describe('dropEmptiedLayers property', () => {
  it('only drops free layers that are empty after and were not empty-and-free before', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = makeRng(seed);
      let p = cadastroProject();
      for (let n = 0; n < 25; n++) {
        const before = p;
        const step = pick(rnd, STEPS) as Step;
        const raw = step(before, rnd, n);
        const after = dropEmptiedLayers(before, raw);
        const where = `seed ${seed} step ${n}`;
        const used = new Set(after.annotations.map((a) => a.layerId));
        const beforeLayers = new Map(before.layers.map((l) => [l.id, l]));
        const beforeUsed = new Set(before.annotations.map((a) => a.layerId));
        for (const l of after.layers) {
          if (l.spec || used.has(l.id)) continue;
          const old = beforeLayers.get(l.id);
          expect(old && !old.spec && !beforeUsed.has(l.id), where).toBe(true);
        }
        for (const l of raw.layers.filter((x) => x.spec)) {
          expect(
            after.layers.some((x) => x.id === l.id),
            where,
          ).toBe(true);
        }
        expect(after.annotations, where).toBe(raw.annotations);
        if (after.layers.length === raw.layers.length) expect(after, where).toBe(raw);
        p = after;
      }
    }
  });
});
