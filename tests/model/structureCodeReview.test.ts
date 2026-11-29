// Defects the /code-review of the whole epic confirmed (stage #3087): each one is reproduced here first.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addLayer,
  removeLayer,
  itemClipboardData,
  pasteMarking,
  addTypedAnnotation,
  creationParent,
  addComponentMarking,
  addContainer,
  applySpecialization,
  loadSpecComponents,
  parseSpec,
  slotReader,
  type ComponentCatalog,
  type Project,
  type Rect,
  approximateMeasurer,
  convertAnnotationToFree,
  moveMarking,
  removeAnnotation,
  removeSpecialization,
  setMarkingParent,
  settleHierarchy,
  validateProject,
} from '../../src/model';

import { SPEC_ID } from './componentFixtures';
import { emptyProject } from './fixtures';
import {
  COMPONENT_LAYER,
  find,
  r,
  raw,
  structureProject,
} from '../support/structureFixtures';

const codes = (p: Parameters<typeof validateProject>[0]): string[] =>
  validateProject(p).map((i) => i.code);

describe('a stored-parent child moved past the edge of its container', () => {
  const p = () =>
    structureProject(
      [raw('P', r(0, 0, 600, 500)), raw('C', r(20, 20, 100, 50), { parentId: 'P' })],
      ['P', 'C'],
    );

  it('keeps a valid rectangle and its stored parent', () => {
    const moved = moveMarking(p(), 'C', 2000, 0);
    expect(codes(moved)).not.toContain('rect-out-of-image');
    expect(find(moved, 'C').parentId).toBe('P');
    const image = { width: 1000, height: 800 };
    const c = find(moved, 'C').rect;
    expect(c.x + c.width).toBeLessThanOrEqual(image.width);
  });

  it('is already settled', () => {
    const moved = moveMarking(p(), 'C', 2000, 0);
    expect(settleHierarchy(moved).markings).toEqual(moved.markings);
  });

  it('stops a parent that stays inside when its overhanging child would leave the image', () => {
    const base = structureProject(
      [raw('P', r(0, 0, 300, 300)), raw('C', r(250, 0, 200, 50), { parentId: 'P' })],
      ['P', 'C'],
    );
    const moved = moveMarking(base, 'P', 600, 0);
    expect(codes(moved)).not.toContain('rect-out-of-image');
    expect(find(moved, 'C').parentId).toBe('P');
    // The set keeps its layout: it stops where the child touches the edge of the image.
    expect(find(moved, 'P').rect.x).toBe(550);
    expect(find(moved, 'C').rect.x).toBe(800);
  });

  it('keeps a grandchild inside too', () => {
    const base = structureProject(
      [
        raw('P', r(0, 0, 600, 500)),
        raw('C', r(20, 20, 100, 50), { parentId: 'P' }),
        raw('G', r(30, 30, 20, 20), { parentId: 'C' }),
      ],
      ['P', 'C', 'G'],
    );
    const moved = moveMarking(base, 'C', 2000, 0);
    expect(codes(moved)).not.toContain('rect-out-of-image');
    expect(find(moved, 'G').parentId).toBe('C');
  });
});

const holderProject = (): Project =>
  structureProject(
    [
      raw('A', r(0, 0, 600, 500)),
      raw('card', r(20, 20, 300, 200), { parentId: 'A', slot: 'content' }),
    ],
    ['A', 'card'],
  );

describe('a parent that stops being a slot holder', () => {
  const holder = holderProject;

  it('clears the slot of its children when it loses its component annotation', () => {
    const p = holder();
    expect(find(p, 'card').slot).toBe('content');
    const bare = removeAnnotation(p, 'A_A_text');
    expect(find(bare, 'card').slot).toBeUndefined();
    expect(codes(bare)).not.toContain('slot-without-parent');
  });

  it('does the same when the annotation is converted to free', () => {
    const bare = convertAnnotationToFree(holder(), 'A_A_text');
    expect(find(bare, 'card').slot).toBeUndefined();
    expect(codes(bare)).not.toContain('slot-without-parent');
  });

  it('does the same when the specialization is removed and its annotations converted', () => {
    const bare = removeSpecialization(holder(), SPEC_ID, 'convert');
    expect(find(bare, 'card').slot).toBeUndefined();
    expect(codes(bare)).not.toContain('slot-without-parent');
  });
});

// The `slots` library (`bar` with the slots `navigationIcon` and `actions`, `pin` with none), as structureOps uses it.
const DIR = 'tests/fixtures/slots';
const SLOTS_ID = 'slots';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function slotsSpec() {
  const parsed = parseSpec(JSON.parse(read('slots.spec.json')));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

function slotsCatalog(): ComponentCatalog {
  const texts = new Map(
    ['bar', 'pin', 'rounded-bar'].map((id) => [
      `specs/slots/components/${id}.json`,
      read(`components/${id}.json`),
    ]),
  );
  const loaded = loadSpecComponents(
    slotsSpec(),
    'specs/slots/slots.spec.json',
    1,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  return new Map([[SLOTS_ID, loaded]]);
}

const slotsCat = slotsCatalog();

function slotsProject(): Project {
  let n = 0;
  const p = applySpecialization(emptyProject(), slotsSpec(), {
    newId: () => `LS${++n}`,
    packageSpecName: 'slots.spec.json',
  });
  return addContainer(p, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1000,
    height: 800,
  });
}

const rc = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

function addPart(p: Project, id: string, typeId: string, rect: Rect): Project {
  return addComponentMarking(
    p,
    slotsCat,
    {
      markingId: id,
      annotationId: `A_${id}`,
      containerId: 'I1',
      parentId: null,
      specId: SLOTS_ID,
      typeId,
      rect,
    },
    approximateMeasurer,
  );
}

describe('an index among children that store no slot (a v26 file)', () => {
  const legacy = (): Project => {
    let p = slotsProject();
    p = addPart(p, 'B', 'bar', rc(100, 100, 360, 56));
    p = addPart(p, 'T1', 'pin', rc(380, 116, 24, 24));
    p = addPart(p, 'T2', 'pin', rc(410, 116, 24, 24));
    p = addPart(p, 'T3', 'pin', rc(600, 700, 24, 24));
    // The children of a migrated file store no slot: the geometry puts them in `actions`.
    return {
      ...p,
      markings: p.markings.map((m) => {
        const { slot, ...rest } = m;
        void slot;
        return rest;
      }),
    };
  };

  it('counts them in the slot the geometry gives them, as the drop does', () => {
    const p = legacy();
    const reader = slotReader(slotsCat, approximateMeasurer);
    expect(reader(p, 'B', 'T1')).toBe('actions');
    const next = setMarkingParent(p, slotsCat, approximateMeasurer, 'T3', {
      parentId: 'B',
      slot: 'actions',
      index: 1,
    });
    expect(next.markings.filter((m) => m.parentId === 'B').map((m) => m.id)).toEqual([
      'T1',
      'T3',
      'T2',
    ]);
  });
});

describe('the creation rule never picks a marking of its own stored subtree', () => {
  // `D` is a stored child of `E` that overhangs it: the smallest marking that contains `E` is its own child.
  const overhang = () =>
    structureProject(
      [raw('E', r(100, 100, 50, 50)), raw('D', r(0, 0, 500, 500), { parentId: 'E' })],
      ['D'],
    );

  it('creationParent leaves it out', () => {
    expect(creationParent(overhang(), 'E')).not.toBe('D');
  });

  it('a marking that becomes materialized keeps its stored child', () => {
    const next = addTypedAnnotation(overhang(), {
      id: 'A_E_text',
      markingId: 'E',
      layerId: COMPONENT_LAYER,
      type: { specId: SPEC_ID, typeId: 'text' },
    });
    expect(find(next, 'D').parentId).toBe('E');
    expect(find(next, 'E').parentId).not.toBe('D');
  });

  it('a paste of a marking with such a child keeps the copy of the child below the copy', () => {
    const p = structureProject(
      [raw('E', r(100, 100, 50, 50)), raw('D', r(0, 0, 500, 500), { parentId: 'E' })],
      ['E', 'D'],
    );
    const data = itemClipboardData(p, 'm', 'E', { project: 'x', ref: 'mapping://x/m/E' });
    let n = 0;
    const next = pasteMarking(
      p,
      data,
      { containerId: 'I1', at: { x: 300, y: 300 } },
      { newId: () => `N${++n}` },
    );
    const copies = next.markings.filter((m) => m.id.startsWith('N'));
    expect(copies).toHaveLength(2);
    const root = copies.find((m) => m.rect.width === 50);
    const kid = copies.find((m) => m.rect.width === 500);
    expect(kid?.parentId).toBe(root?.id);
    expect(root?.parentId).not.toBe(kid?.id);
  });
});

describe('deleting a layer that cascades to a component annotation', () => {
  // The free annotation `AF` (layer `LF`) owns the component annotation of `A`: deleting `LF` deletes both.
  const linked = (): Project => {
    let p = addLayer(holderProject(), { id: 'LF', name: 'Free', color: '#1E88E5' });
    p = addAnnotation(p, { id: 'AF', markingId: 'A', layerId: 'LF' });
    return {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A_A_text' ? { ...a, parentAnnotationId: 'AF' } : a,
      ),
    };
  };

  it('clears the slot of the children of the marking that stops being a component', () => {
    const p = linked();
    const next = removeLayer(p, 'LF');
    expect(next.annotations.some((a) => a.id === 'A_A_text')).toBe(false);
    expect(find(next, 'card').slot).toBeUndefined();
    expect(codes(next)).not.toContain('slot-without-parent');
  });
});
