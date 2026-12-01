import { signal } from '@preact/signals';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  applySpecialization,
  approximateMeasurer,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { COMPONENTS } from '../model/componentFixtures';
import { createEditorDerived } from '../../src/store/derived';
import { createProjectStore } from '../../src/store/history';
import { setMarkingDisplay, setShowComponentsOnPhotos } from '../../src/store/settings';
import { createEditorUi, type EditorUi } from '../../src/store/ui';
import { setCanvasFilter, toggleDrawings } from '../../src/store/canvasFilter';
import { withArrow } from '../model/arrowFixtures';
import { VIEW_SPEC_ID, viewCatalog, viewLayerIds, viewProject } from './viewModeFixtures';

const OTHER_ID = 'outra';
const OTHER_FILE = 'specs/outra/outra.spec.json';
const OTHER_SPEC = {
  format: 'mapping-spec',
  formatVersion: 4,
  id: OTHER_ID,
  name: 'Outra',
  version: 1,
  layers: [
    {
      id: 'cx',
      name: 'Camada X',
      color: '#E53935',
      annotationTypes: [
        {
          id: 'tx',
          name: 'Tipo X',
          component: 'components/tx.json',
          fields: [{ key: 'label', type: 'string', default: 'X' }],
        },
      ],
    },
  ],
};

/** The view project plus a second specialization with one drawing layer and a marking `TX`. */
function twoSpecs(): { project: Project; catalog: ComponentCatalog } {
  const parsed = parseSpec(OTHER_SPEC);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const text = JSON.stringify({ ...COMPONENTS.text, id: 'tx', name: 'tx' });
  const loaded = loadSpecComponents(parsed.spec, OTHER_FILE, 1, (path) =>
    path === 'specs/outra/components/tx.json' ? text : undefined,
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  const catalog = new Map(viewCatalog());
  catalog.set(OTHER_ID, loaded);
  let n = 0;
  let p = applySpecialization(viewProject(), parsed.spec, {
    newId: () => `OL${++n}`,
    packageSpecName: 'outra.spec.json',
  });
  p = addComponentMarking(
    p,
    catalog,
    {
      markingId: 'TX',
      annotationId: 'A_TX',
      containerId: 'B1',
      parentId: null,
      specId: OTHER_ID,
      typeId: 'tx',
      rect: { x: 20, y: 500, width: 100, height: 40 },
    },
    approximateMeasurer,
  );
  return { project: p, catalog };
}

function setup(
  project: Project = viewProject(),
  catalog: ComponentCatalog = viewCatalog(),
) {
  const store = createProjectStore({ now: () => '2026-01-01T00:00:00.000Z' });
  store.load(project, { readOnly: false });
  const ui = createEditorUi();
  const derived = createEditorDerived(store, ui, undefined, {
    catalog: signal(catalog),
    fontsEpoch: signal(0),
  });
  return { store, ui, derived, ids: viewLayerIds(project) };
}

function showOnlyLayer(ui: EditorUi, project: Project, layerId: string): void {
  ui.hiddenLayers.value = new Set(
    project.layers.filter((l) => l.id !== layerId).map((l) => l.id),
  );
}

const sorted = (set: ReadonlySet<string>) => [...set].sort();

beforeEach(() => {
  setMarkingDisplay('all');
  setShowComponentsOnPhotos(false);
});

describe('derived: layers and specializations with a drawing', () => {
  it('drawingLayers are only the layers that have a type with a component', () => {
    const { derived, ids } = setup();
    expect(derived.drawingLayers.value.map((l) => l.id)).toEqual([ids.a, ids.b]);
    expect(derived.drawingLayers.value.map((l) => l.id)).not.toContain(ids.c);
  });

  it('without any component, the lists are empty (and stable)', () => {
    const store = createProjectStore({ now: () => '2026-01-01T00:00:00.000Z' });
    store.load(viewProject(), { readOnly: false });
    const bare = createEditorDerived(store, createEditorUi());
    expect(bare.drawingLayers.value).toEqual([]);
    expect(bare.drawingSpecs.value).toEqual([]);
    expect(bare.drawingSpecs.value).toBe(bare.drawingSpecs.value);
  });

  it('drawingSpecs has one entry per specialization, with the first drawing layer color', () => {
    const { derived } = setup();
    expect(derived.drawingSpecs.value).toEqual([
      { specId: VIEW_SPEC_ID, name: 'Duas', color: '#6750A4' },
    ]);
  });

  it('drawingSpecs follows the order of the first drawing layer of each specialization', () => {
    const { project, catalog } = twoSpecs();
    const { derived } = setup(project, catalog);
    expect(derived.drawingSpecs.value).toEqual([
      { specId: VIEW_SPEC_ID, name: 'Duas', color: '#6750A4' },
      { specId: OTHER_ID, name: 'Outra', color: '#E53935' },
    ]);
  });

  it('drawingSpecs is the same array while the specializations do not change', () => {
    const { derived, ui } = setup();
    const before = derived.drawingSpecs.value;
    setCanvasFilter(ui, { arrows: false });
    toggleDrawings(ui, VIEW_SPEC_ID);
    expect(derived.drawingSpecs.value).toBe(before);
  });
});

describe('derived: unchecked specializations leave `drawn`', () => {
  it('removes the drawings of ALL its layers, in View and in Edit', () => {
    for (const editing of [true, false]) {
      const { project, catalog } = twoSpecs();
      const { ui, derived } = setup(project, catalog);
      ui.editing.value = editing;
      expect(sorted(derived.drawnMarkings.value)).toEqual(['TA', 'TB', 'TX']);
      toggleDrawings(ui, VIEW_SPEC_ID);
      expect(sorted(derived.drawnMarkings.value)).toEqual(['TX']);
      toggleDrawings(ui, OTHER_ID);
      expect(derived.drawnMarkings.value.size).toBe(0);
      toggleDrawings(ui, VIEW_SPEC_ID);
      expect(sorted(derived.drawnMarkings.value)).toEqual(['TA', 'TB']);
    }
  });

  it('a hidden specialization that does not exist has no effect', () => {
    const { ui, derived } = setup();
    toggleDrawings(ui, 'does-not-exist');
    expect(sorted(derived.drawnMarkings.value)).toEqual(['TA', 'TB']);
    expect(derived.drawingSpecs.value).toHaveLength(1);
  });

  it('a hidden drawing counts as not drawn for the marking visibility', () => {
    const { ui, derived } = setup();
    setMarkingDisplay('hide');
    showOnlyLayer(ui, viewProject(), viewLayerIds(viewProject()).c);
    expect(derived.markingVisibility.value.get('TA')).toBe('full');
    toggleDrawings(ui, VIEW_SPEC_ID);
    expect(derived.markingVisibility.value.get('TA')).toBe('hidden');
  });

  it('toggling outline, names and arrows keeps the same `drawn` set and drawings cache', () => {
    const { ui, derived, store } = setup();
    toggleDrawings(ui, 'other-spec');
    const drawnBefore = derived.drawnMarkings.value;
    const project = store.project.value;
    const cache = derived.drawingsOf(project);
    setCanvasFilter(ui, { outline: false });
    setCanvasFilter(ui, { names: false });
    setCanvasFilter(ui, { arrows: false });
    setCanvasFilter(ui, { images: false, containers: false });
    expect(derived.drawnMarkings.value).toBe(drawnBefore);
    expect(derived.drawingsOf(project)).toBe(cache);
    toggleDrawings(ui, VIEW_SPEC_ID);
    expect(derived.drawingsOf(project)).toBe(cache);
  });

  it('the photo follows "Show components over photos"', () => {
    const { derived } = setup();
    expect(derived.drawnMarkings.value.has('TF')).toBe(false);
    setShowComponentsOnPhotos(true);
    expect(derived.drawnMarkings.value.has('TF')).toBe(true);
  });
});

describe('derived: visibility is the normal marking visibility', () => {
  it('a selected marking is not hidden by any view-mode special case', () => {
    const { ui, derived } = setup();
    ui.selection.value = { kind: 'marking', id: 'TA' };
    const marks = derived.markingVisibility.value;
    expect(marks.get('TA')).toBe('full');
    expect([...marks.values()].every((v) => v === 'hidden')).toBe(false);
  });

  it('the filter flags do not change the visibility map', () => {
    const project = withArrow(viewProject(), 'R1', 'TA', 'TB');
    const { ui, derived } = setup(project);
    const before = derived.markingVisibility.value;
    setCanvasFilter(ui, { outline: false, names: false, arrows: false });
    expect(derived.markingVisibility.value).toBe(before);
    expect(before.get('TA')).toBe('full');
    expect('canvasVisibility' in derived).toBe(false);
  });
});
