import {
  addAnnotation,
  addContainer,
  addLayer,
  createMarking,
  validateProject,
  type Project,
} from '../../src/model';
import { moveItem } from '../../src/model/project';
import { projectWithLayer } from '../support/projectWithLayer';

export const NOW = '2026-09-30T12:00:00.000Z';
/** Fixed identity of the test projects (the generated files need to be stable). */
export const PROJECT_ID = '00000000-0000-4000-8000-000000000001';

export function emptyProject(): Project {
  return projectWithLayer({
    id: PROJECT_ID,
    name: 'Teste',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Lataria', color: '#D32F2F' },
    firstPage: { id: 'PG1', name: 'Page 1' },
  });
}

/**
 * Sample project of the model tests:
 * I1 (4000×3000) with M1 › M2 › M3; I2 (1000×1000) with M4.
 * Layers L1 and L2; annotations A1 (M1/L1), A2 (M1/L2), A3 (M2/L1), A4 (M4/L2).
 * The data values (names, keys) stay in Portuguese: other test files outside this phase assert on them.
 */
export function sampleProject(): Project {
  let p = emptyProject();
  p = addLayer(p, { id: 'L2', name: 'Vidros', color: '#1E88E5' });
  p = addContainer(p, {
    id: 'I1',
    file: 'images/lateral.jpg',
    width: 4000,
    height: 3000,
  });
  p = addContainer(p, { id: 'I2', file: 'images/frente.jpg', width: 1000, height: 1000 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    rect: { x: 1000, y: 1000, width: 1000, height: 1000 },
    name: 'Porta',
  });
  p = createMarking(p, {
    id: 'M2',
    containerId: 'I1',
    rect: { x: 1200, y: 1200, width: 400, height: 200 },
    name: 'Maçaneta',
  });
  p = createMarking(p, {
    id: 'M3',
    containerId: 'I1',
    rect: { x: 1300, y: 1250, width: 50, height: 50 },
    name: 'Fechadura',
  });
  p = createMarking(p, {
    id: 'M4',
    containerId: 'I2',
    rect: { x: 0, y: 0, width: 100, height: 100 },
  });
  p = addAnnotation(p, {
    id: 'A1',
    markingId: 'M1',
    layerId: 'L1',
    name: 'Amassado',
    entries: [
      { id: 'E1', key: 'tipo', value: 'amassado' },
      { id: 'E2', key: 'gravidade', value: 'média' },
    ],
  });
  p = addAnnotation(p, {
    id: 'A2',
    markingId: 'M1',
    layerId: 'L2',
    entries: [{ id: 'E3', key: 'tipo', value: 'trinca' }],
  });
  p = addAnnotation(p, { id: 'A3', markingId: 'M2', layerId: 'L1' });
  p = addAnnotation(p, { id: 'A4', markingId: 'M4', layerId: 'L2' });
  return p;
}

export function marking(p: Project, id: string) {
  const m = p.markings.find((x) => x.id === id);
  if (!m) throw new Error(`marking ${id} not found`);
  return m;
}

export function image(p: Project, id: string) {
  const i = p.containers.find((x) => x.id === id);
  if (!i) throw new Error(`image ${id} not found`);
  return i;
}

/** Ensures the operation produced a valid project. */
export function expectValid(p: Project): Project {
  const issues = validateProject(p);
  if (issues.length > 0)
    throw new Error(`invariants violated: ${JSON.stringify(issues)}`);
  return p;
}

/**
 * What the v28 → v29 migration leaves of a project: the free layers no annotation uses are gone (a
 * specialization layer stays, empty or not).
 */
export function withoutEmptyFreeLayers(p: Project): Project {
  const used = new Set(p.annotations.map((a) => a.layerId));
  return {
    ...p,
    layers: p.layers.filter((l) => l.spec !== null || used.has(l.id)),
  };
}

/**
 * Moves a layer to `toIndex`, to build projects whose layers are in another order (a proposal's
 * `position`, a merge). The app has no layer reordering since stage #3180 (the order is the creation order).
 */
export function moveLayerForTest(p: Project, layerId: string, toIndex: number): Project {
  const from = p.layers.findIndex((l) => l.id === layerId);
  if (from < 0 || toIndex < 0 || toIndex >= p.layers.length) {
    throw new Error('invalid-index');
  }
  return { ...p, layers: moveItem(p.layers, from, toIndex) };
}
