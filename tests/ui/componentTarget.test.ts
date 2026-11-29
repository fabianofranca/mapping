import { afterEach, describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  componentTypes,
  createDrawingCache,
  type Project,
  type Rect,
} from '../../src/model';
import { locale } from '../../src/store/settings';
import {
  addLabel,
  componentDropTarget,
  slotTargetName,
} from '../../src/ui/componentTarget';
import { marking, sampleProject } from '../model/fixtures';
import { withNoteInstance } from '../model/notesFixtures';
import {
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';

// Label of Add with a target in a component with a slot (ME2 test round, R12.12):
// reuses the label of the marking (name; with no name, the one of the type it draws).
function project(): Project {
  return withNoteInstance(sampleProject());
}

describe('Add label inside a component with a slot', () => {
  afterEach(() => {
    locale.value = 'en-US';
  });

  it('uses the marking name when it has one', () => {
    const p = project();
    expect(slotTargetName(p, { id: 'N1', name: 'Product list' })).toBe('Product list');
  });

  it('with no name, uses the name of the type the instance draws', () => {
    locale.value = 'en-US';
    const p = project();
    const name = slotTargetName(p, marking(p, 'N1'));
    // pt-BR kept: shared fixture data asserted by tests/model, tests/components (type name of notesFixtures)
    expect(name).toBe('Note');
    expect(
      addLabel({ containerId: 'A', parentId: 'M', destination: { kind: 'slot', name } }),
    ).toBe('Add inside Note');
    locale.value = 'pt-BR';
    // pt-BR kept: the locale switch is the object of this assertion
    expect(
      addLabel({ containerId: 'A', parentId: 'M', destination: { kind: 'slot', name } }),
    ).toBe('Adicionar dentro de Note');
  });

  it('with no name and no component type, keeps the default name', () => {
    locale.value = 'en-US';
    const p = project();
    expect(slotTargetName(p, marking(p, 'M4'))).toBe('Unnamed marking');
  });
});

// Dropping a palette type on a slot (stage #3087, MS4, decision 12): the drop target carries the slot under the
// pointer, which the creation then stores with the parent.
describe('componentDropTarget with slots', () => {
  const panel = (): Project =>
    addStructured(structureBase, 'P', 'panel', {
      rect: { x: 100, y: 100, width: 300, height: 100 },
    });
  const tile = componentTypes(structureBase, structureCatalog).find(
    (c) => c.typeId === 'tile',
  )!;
  const dropAt = (p: Project, point: { x: number; y: number }) => {
    const drawings = createDrawingCache()(p, structureCatalog, approximateMeasurer, 0);
    return componentDropTarget({
      project: p,
      catalog: structureCatalog,
      visibility: new Map(),
      drawings,
      point,
      zoom: 1,
      type: tile,
    });
  };
  const slotBox = (p: Project, slot: string): Rect =>
    createDrawingCache()(p, structureCatalog, approximateMeasurer, 0)
      .get('P')!
      .slots.find((s) => s.id === slot)!.box;

  it('carries the slot under the pointer and lights up its box', () => {
    const p = panel();
    const right = slotBox(p, 'right');
    const target = dropAt(p, { x: right.x + 5, y: right.y + 5 });
    expect(target).toMatchObject({ containerId: 'I1', parentId: 'P', slot: 'right' });
    expect(target.highlight).toMatchObject({
      markingId: 'P',
      slot: 'right',
      box: right,
    });
  });

  it('over the marking but outside every slot, the slot is left to the placement', () => {
    const p = panel();
    const target = dropAt(p, { x: 101, y: 101 });
    expect(target.parentId).toBe('P');
    expect(target.slot).toBeUndefined();
    expect(target.highlight).toEqual({ containerId: 'I1', markingId: 'P' });
  });
});
