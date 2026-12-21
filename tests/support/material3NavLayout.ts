// A4 of #5493: the destinations of the navigation bars, rails and drawers are child markings. This lays a parent out
// with its children the way the store does (`layoutAfterOperation`) and gives back the rectangles.
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  layoutAfterOperation,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { catalog, spec } from './material3Adoption';

export interface NavKid {
  readonly type: string;
  readonly values: Record<string, unknown>;
}

/** The parent at 0, 0 in a container of the `box` size, its children in the content slot, laid out. */
export function layoutNavigation(
  parentId: string,
  parentValues: Record<string, unknown>,
  kids: readonly NavKid[],
  box: { width: number; height: number },
): { project: Project; parentRect: Rect; kidRects: Rect[] } {
  let n = 0;
  const empty = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const base = addContainer(empty, { id: 'I1', file: null, ...box } as never);
  const put = (
    p: Project,
    id: string,
    typeId: string,
    values: object,
    parent: string | null,
  ) =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId: parent,
        specId: spec.id,
        typeId,
        rect:
          parent === null
            ? { x: 0, y: 0, ...box }
            : { x: 0, y: 0, width: 40, height: Math.min(40, box.height) },
        values: values as never,
      },
      approximateMeasurer,
    );
  let p = put(base, 'P', parentId, parentValues, null);
  kids.forEach((k, i) => {
    p = put(p, `K${i}`, k.type, k.values, 'P');
  });
  const project = layoutAfterOperation(base, p, catalog, approximateMeasurer).project;
  const rectOf = (id: string) => project.markings.find((m) => m.id === id)!.rect;
  return {
    project,
    parentRect: rectOf('P'),
    kidRects: kids.map((_, i) => rectOf(`K${i}`)),
  };
}
type Rect = { x: number; y: number; width: number; height: number };
