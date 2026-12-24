import {
  addComponentMarking,
  approximateMeasurer,
  createMarking,
  type ComponentCatalog,
} from '../../src/model';
import {
  baseFiles,
  baseProject,
  catalogOf,
  componentTexts,
  loadSpec,
  zipOf,
} from './proposedComponentsFixture';

// Stage #4056, DI3: the project of the drawn-export e2e. A 360 × 800 white container "Screen" (no file) with a Material 3
// button `N1` drawn at (180, 100), and a plain marking `Solta` on the canvas (not a component: its "Export image…" stays
// disabled).

export async function drawnExportZip(): Promise<Buffer> {
  const applied = loadSpec('material3-compose');
  const catalog: ComponentCatalog = catalogOf(applied, componentTexts());
  let p = addComponentMarking(
    baseProject({ n: 0 }),
    catalog,
    {
      markingId: 'N1',
      annotationId: 'A_N1',
      containerId: 'B1',
      parentId: null,
      specId: 'material3-compose',
      typeId: 'button',
      center: { x: 180, y: 100 },
      values: { contentText: 'Pay' },
    },
    approximateMeasurer,
  );
  p = createMarking(p, {
    id: 'N2',
    containerId: null,
    pageId: 'PG1',
    name: 'Solta',
    rect: { x: 3000, y: 3000, width: 80, height: 40 },
  });
  return zipOf(baseFiles(p));
}
