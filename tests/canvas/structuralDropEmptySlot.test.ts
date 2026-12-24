import { describe, expect, it } from 'vitest';
import {
  dropSlotsOf,
  structuralContext,
  structuralDropTarget,
} from '../../src/canvas/structuralDrop';
import {
  addComponentMarking,
  addContainer,
  applySpecialization,
  approximateMeasurer,
  createDrawingCache,
  layoutAfterOperation,
  markingCanvasRectOf,
  type Project,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { catalog, spec } from '../support/material3Adoption';

// M1 of #5896: a `hug` slot with no child is 0 units wide (the Material 3 top app bar's `actions`), so no pointer
// position was over it and a child could never be dragged into it (R29.11, R56.9).

function barWithIcon(): Project {
  let n = 0;
  const applied = applySpecialization(emptyProject(), spec, {
    newId: () => `LS${++n}`,
    packageSpecName: 'material3-compose.spec.json',
  });
  const base = addContainer(applied, {
    id: 'I1',
    file: null,
    width: 412,
    height: 300,
  } as never);
  const put = (p: Project, id: string, typeId: string, parentId: string | null) =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A_${id}`,
        containerId: 'I1',
        parentId,
        specId: spec.id,
        typeId,
        rect: parentId
          ? { x: 0, y: 0, width: 48, height: 48 }
          : { x: 0, y: 0, width: 412, height: 64 },
        values: (typeId === 'top-app-bar'
          ? { title: 'Home', navigationIcon: 'menu' }
          : { content: 'search' }) as never,
      },
      approximateMeasurer,
    );
  const p = put(put(base, 'P', 'top-app-bar', null), 'K', 'icon-button', 'P');
  return layoutAfterOperation(base, p, catalog, approximateMeasurer).project;
}

describe('drop on an empty hug slot', () => {
  const project = barWithIcon();
  const drawings = createDrawingCache()(project, catalog, approximateMeasurer, 0);
  const onCanvas = (id: string) =>
    markingCanvasRectOf(
      project,
      project.markings.find((m) => m.id === id)!,
    );
  const bar = onCanvas('P');
  const kid = onCanvas('K');

  it('the child starts in the navigation icon slot', () => {
    expect(project.markings.find((m) => m.id === 'K')!.slot).toBe('navigationIcon');
  });

  it('the empty actions slot has a box of its own inside the bar', () => {
    const slot = dropSlotsOf(project, catalog, drawings).find(
      (s) => s.slot === 'actions',
    )!;
    expect(slot.box.width).toBeGreaterThan(0);
    expect(slot.box.width).toBe(slot.box.height);
    expect(slot.box.x + slot.box.width).toBeLessThanOrEqual(bar.x + bar.width);
    expect(slot.box.x).toBeGreaterThan(bar.x + bar.width / 2);
  });

  it('a child dragged to the right end of the bar goes into actions', () => {
    const context = structuralContext(project, catalog, drawings, 'K')!;
    const point = { x: bar.x + bar.width - 28, y: kid.y + kid.height / 2 };
    const target = structuralDropTarget({
      ...context,
      draggedId: 'K',
      point,
      dropped: { ...kid, x: point.x - kid.width / 2 },
      tolerance: 2,
    });
    expect(target).toMatchObject({ kind: 'slot', parentId: 'P', slot: 'actions' });
  });
});
