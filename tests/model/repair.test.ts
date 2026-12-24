import { describe, expect, it } from 'vitest';
import {
  IMAGE_GAP,
  createMarking,
  deserialize,
  imageCanvasRect,
  repairProject,
  right,
  serialize,
  validateProject,
  type Arrow,
  type JsonValue,
  type Marking,
  type Project,
  type ProjectIconPack,
  type Style,
} from '../../src/model';
import { idGen } from './specFixtures';
import { r, raw, structureProject } from '../support/structureFixtures';
import { image, marking, sampleProject } from './fixtures';
import { libProject, libSpec } from './libraryMigrationFixtures';

function repair(p: Project) {
  return repairProject(p, validateProject(p), idGen('NEW'));
}

describe('repairProject', () => {
  it('valid project: nothing to do', () => {
    const p = sampleProject();
    expect(repair(p)).toEqual({ project: p, repaired: [], unrepaired: [] });
  });

  it('a pair with an id already used in another annotation gets a new id; the first one stays', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A2'
          ? { ...a, entries: [{ id: 'E1', key: 'type', value: 'crack' }] }
          : a,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    const entryIds = (id: string) =>
      result.project.annotations.find((a) => a.id === id)?.entries.map((e) => e.id);
    expect(entryIds('A1')).toEqual(['E1', 'E2']);
    expect(entryIds('A2')).toEqual(['NEW1']);
    expect(result.repaired).toEqual([
      { action: 'new-id', code: 'duplicate-entry-id', entity: 'annotation', id: 'A2' },
    ]);
  });

  it('a repeated pair only with a removed annotation: the id did not change, so there is no new-id', () => {
    const p = sampleProject();
    // A1 goes away because of a nonexistent marking; the E1 of A2 only collided with its own.
    const broken: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A1'
          ? { ...a, markingId: 'DOES-NOT-EXIST' }
          : a.id === 'A2'
            ? { ...a, entries: [{ id: 'E1', key: 'type', value: 'crack' }] }
            : a,
      ),
    };
    const result = repair(broken);
    expect(result.repaired.some((r) => r.action === 'new-id')).toBe(false);
    expect(result.project.annotations.find((a) => a.id === 'A2')?.entries[0]?.id).toBe(
      'E1',
    );
  });

  it('a rect outside the image is clipped to the limits', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M4' ? { ...m, rect: { x: 950, y: 900, width: 100, height: 300 } } : m,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'M4').rect).toEqual({
      x: 950,
      y: 900,
      width: 50,
      height: 100,
    });
    expect(result.repaired).toEqual([
      { action: 'clipped', code: 'rect-out-of-image', entity: 'marking', id: 'M4' },
    ]);
  });

  it('a marking that is left without area is removed, with its annotations', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      markings: p.markings.map((m) =>
        m.id === 'M4' ? { ...m, rect: { x: 1000, y: 0, width: 100, height: 100 } } : m,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.markings.map((m) => m.id)).not.toContain('M4');
    expect(result.project.annotations.map((a) => a.id)).not.toContain('A4');
    expect(result.repaired).toContainEqual({
      action: 'removed',
      code: 'rect-out-of-image',
      entity: 'marking',
      id: 'M4',
    });
    expect(result.repaired).toContainEqual({
      action: 'removed',
      code: 'missing-marking',
      entity: 'annotation',
      id: 'A4',
    });
  });

  it('a marking of a nonexistent image is removed; its children become roots', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      markings: p.markings.map((m) => (m.id === 'M2' ? { ...m, containerId: 'I9' } : m)),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.markings.map((m) => m.id)).toEqual(['M1', 'M3', 'M4']);
    expect(marking(result.project, 'M3').parentId).toBeNull();
    expect(result.repaired).toEqual([
      {
        action: 'removed',
        code: 'missing-image',
        entity: 'marking',
        id: 'M2',
        // pt-BR kept: shared fixture data (sampleProject names) asserted by other tests
        name: 'Maçaneta',
      },
      {
        action: 'made-root',
        code: 'missing-parent',
        entity: 'marking',
        id: 'M3',
        name: 'Fechadura',
      },
      {
        action: 'removed',
        code: 'missing-marking',
        entity: 'annotation',
        id: 'A3',
      },
    ]);
  });

  it('an annotation of a nonexistent marking or layer is removed, with the ones it owns', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      annotations: [
        ...p.annotations.map((a) => (a.id === 'A1' ? { ...a, layerId: 'L9' } : a)),
        { ...p.annotations[1]!, id: 'A5', parentAnnotationId: 'A1', entries: [] },
      ],
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.annotations.map((a) => a.id)).toEqual(['A2', 'A3', 'A4']);
    expect(result.repaired).toEqual([
      {
        action: 'removed',
        code: 'missing-layer',
        entity: 'annotation',
        id: 'A1',
        // pt-BR kept: shared fixture data (sampleProject names) asserted by other tests
        name: 'Amassado',
      },
      {
        action: 'removed',
        code: 'missing-parent-annotation',
        entity: 'annotation',
        id: 'A5',
      },
    ]);
  });

  it('nonexistent parent: the marking becomes a root', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      markings: p.markings.map((m) => (m.id === 'M2' ? { ...m, parentId: 'M9' } : m)),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'M2').parentId).toBeNull();
    expect(marking(result.project, 'M3').parentId).toBe('M2');
  });

  it('cycle in the hierarchy: only the markings of the cycle become roots', () => {
    const p = sampleProject();
    // M1 › M2 › M1; M3 (child of M2) enters the cycle, but is not part of it.
    const broken: Project = {
      ...p,
      markings: p.markings.map((m) => (m.id === 'M1' ? { ...m, parentId: 'M2' } : m)),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'M1').parentId).toBeNull();
    expect(marking(result.project, 'M2').parentId).toBeNull();
    expect(marking(result.project, 'M3').parentId).toBe('M2');
    expect(result.repaired.map((r) => `${r.action}:${r.id}`)).toEqual([
      'made-root:M1',
      'made-root:M2',
    ]);
  });

  it('overlapping images: the one with the highest index goes to the right of the previous ones', () => {
    const p = sampleProject();
    const first = image(p, 'I1');
    const broken: Project = {
      ...p,
      containers: p.containers.map((i) =>
        i.id === 'I2' ? { ...i, placement: { ...i.placement, x: first.placement.x } } : i,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    const moved = image(result.project, 'I2');
    expect(moved.placement.x).toBe(
      right(imageCanvasRect(first, first.placement)) + IMAGE_GAP,
    );
    expect(moved.placement.y).toBe(first.placement.y);
    expect(result.repaired).toEqual([
      {
        action: 'moved',
        code: 'images-overlap',
        entity: 'image',
        id: 'I2',
        name: 'images/frente.jpg',
      },
    ]);
  });

  it('a problem without a mechanical repair stays in unrepaired', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      markings: [
        ...p.markings.map((m) => (m.id === 'M2' ? { ...m, parentId: 'M9' } : m)),
        { ...marking(p, 'M4') },
      ],
    };
    const result = repair(broken);
    expect(result.unrepaired.map((i) => `${i.code}:${i.id}`)).toEqual([
      'duplicate-id:M4',
    ]);
  });
});

// Containment by geometry (v13): the repair only makes the project valid; it never settles.
describe('repairProject: canvas and containment', () => {
  const rect = (x: number, y: number, width: number, height: number) => ({
    x,
    y,
    width,
    height,
  });
  /** sampleProject + K (canvas, surrounds only I1) + J (canvas, inside K). */
  function withCanvas(): Project {
    let p = createMarking(sampleProject(), {
      id: 'K',
      containerId: null,
      rect: rect(-100, -100, 1200, 1000),
    });
    p = createMarking(p, { id: 'J', containerId: null, rect: rect(-50, -50, 200, 100) });
    return p;
  }
  const patchMarking = (p: Project, id: string, change: Partial<Marking>): Project => ({
    ...p,
    markings: p.markings.map((m) => (m.id === id ? { ...m, ...change } : m)),
  });
  const patchContainer = (p: Project, id: string, parentId: string | null): Project => ({
    ...p,
    containers: p.containers.map((c) => (c.id === id ? { ...c, parentId } : c)),
  });

  it('missing container parent: the container is left without a parent', () => {
    const result = repair(patchContainer(sampleProject(), 'I1', 'ZZ'));
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I1').parentId).toBeNull();
    expect(result.repaired).toEqual([
      {
        action: 'made-root',
        code: 'container-parent-missing',
        entity: 'image',
        id: 'I1',
        name: 'images/lateral.jpg',
      },
    ]);
  });

  it('container parent that is not of the canvas (of a container or floating): no parent', () => {
    const ofContainer = repair(patchContainer(withCanvas(), 'I1', 'M1'));
    expect(ofContainer.unrepaired).toEqual([]);
    expect(image(ofContainer.project, 'I1').parentId).toBeNull();
    expect(ofContainer.repaired.map((r) => `${r.action}:${r.code}:${r.id}`)).toEqual([
      'made-root:container-parent-not-canvas:I1',
    ]);

    const floating = patchMarking(
      patchMarking(withCanvas(), 'J', { parentId: null }),
      'J',
      {
        floating: true,
      },
    );
    const ofFloating = repair(patchContainer(floating, 'I1', 'J'));
    expect(ofFloating.unrepaired).toEqual([]);
    expect(image(ofFloating.project, 'I1').parentId).toBeNull();
    // The floating one itself is not touched.
    expect(marking(ofFloating.project, 'J')).toEqual(marking(floating, 'J'));
  });

  it('container outside the canvas marking: no parent', () => {
    const result = repair(patchContainer(withCanvas(), 'I2', 'K'));
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I2').parentId).toBeNull();
    expect(result.repaired.map((r) => `${r.code}:${r.id}`)).toEqual([
      'container-outside-parent:I2',
    ]);
    // The other parents stay.
    expect(image(result.project, 'I1').parentId).toBe('K');
  });

  it('a floating one inside a container: goes to the canvas, the rect converted; the children lose their parent', () => {
    const broken = patchMarking(sampleProject(), 'M1', { floating: true });
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'M1')).toMatchObject({
      containerId: null,
      parentId: null,
      floating: true,
      // 1000 px of I1 (scale 0.25, at 0,0): 250 canvas units.
      rect: rect(250, 250, 250, 250),
    });
    // M2 pointed to the floating M1: no parent. M3 stays in M2.
    expect(marking(result.project, 'M2').parentId).toBeNull();
    expect(marking(result.project, 'M3').parentId).toBe('M2');
    expect(result.repaired).toContainEqual({
      action: 'made-root',
      code: 'floating-in-container',
      entity: 'marking',
      id: 'M1',
      // pt-BR kept: shared fixture data (sampleProject names) asserted by other tests
      name: 'Porta',
    });
    expect(result.repaired).toContainEqual({
      action: 'made-root',
      code: 'parent-floating',
      entity: 'marking',
      id: 'M2',
      // pt-BR kept: shared fixture data (sampleProject names) asserted by other tests
      name: 'Maçaneta',
    });
  });

  it('floating canvas marking that has a parent: the parent goes away and the rect stays', () => {
    const broken = patchMarking(withCanvas(), 'J', { floating: true });
    expect(marking(broken, 'J').parentId).toBe('K');
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'J')).toMatchObject({
      containerId: null,
      parentId: null,
      floating: true,
      rect: rect(-50, -50, 200, 100),
    });
  });

  it('marking with a floating parent: becomes a root', () => {
    const broken = patchMarking(
      patchMarking(withCanvas(), 'K', { floating: true }),
      'K',
      {
        parentId: null,
      },
    );
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'J').parentId).toBeNull();
    // K is floating: it cannot be the parent of container I1.
    expect(image(result.project, 'I1').parentId).toBeNull();
    expect(result.repaired.map((r) => `${r.code}:${r.id}`).sort()).toEqual([
      'container-parent-not-canvas:I1',
      'parent-floating:J',
    ]);
  });

  it('a canvas marking is never an orphan nor clipped; only a container one', () => {
    // M2 points to a nonexistent container (removed); K, of the canvas, with negative coordinates, stays.
    const broken = patchMarking(withCanvas(), 'M2', { containerId: 'I9' });
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.markings.map((m) => m.id)).toEqual([
      'M1',
      'M3',
      'M4',
      'K',
      'J',
    ]);
    expect(marking(result.project, 'K')).toEqual(marking(broken, 'K'));
    expect(marking(result.project, 'J')).toEqual(marking(broken, 'J'));
  });

  it('only makes the project valid: it does not settle (a valid parent that is not the smallest stays)', () => {
    // M3 points to M1 (valid, but M2 is the smallest that contains it); M2 has a missing parent.
    let broken = patchMarking(sampleProject(), 'M3', { parentId: 'M1' });
    broken = patchMarking(broken, 'M2', { parentId: 'M9' });
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'M2').parentId).toBeNull();
    expect(marking(result.project, 'M3').parentId).toBe('M1');
    expect(validateProject(result.project)).toEqual([]);
  });

  it('the repaired project is written and re-read without going through the repair again', () => {
    const broken = patchContainer(
      patchMarking(withCanvas(), 'J', { floating: true }),
      'I2',
      'K',
    );
    const result = repair(broken);
    expect(validateProject(result.project)).toEqual([]);
    expect(deserialize(serialize(result.project)).ok).toBe(true);
  });
});

// Arrows (ME4): an arrow without an endpoint or linked to itself has nothing to link; it is removed, and its
// annotations go in the next round, like those of any owner that stopped existing.
describe('repairProject: arrows', () => {
  const arrowOf = (id: string, from: string, to: string): Arrow => ({
    id,
    from,
    to,
    fromSide: null,
    toSide: null,
    points: [],
    style: 'curve',
    name: 'Arrow',
    locked: false,
  });
  const base = (...arrows: Arrow[]): Project => {
    let p: Project = { ...sampleProject(), arrows };
    for (const a of arrows) {
      p = {
        ...p,
        annotations: [
          ...p.annotations,
          {
            id: `N${a.id}`,
            markingId: a.id,
            layerId: 'L1',
            name: null,
            parentAnnotationId: null,
            parentRole: null,
            type: null,
            values: null,
            entries: [],
          },
        ],
      };
    }
    return p;
  };

  it('nonexistent endpoint: the arrow and its annotations are removed; the others stay', () => {
    const broken = base(arrowOf('R1', 'M1', 'M9'), arrowOf('R2', 'M1', 'M4'));
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.arrows.map((a) => a.id)).toEqual(['R2']);
    expect(result.project.annotations.map((a) => a.id)).toEqual([
      'A1',
      'A2',
      'A3',
      'A4',
      'NR2',
    ]);
    expect(result.repaired).toEqual([
      {
        action: 'removed',
        code: 'arrow-endpoint-missing',
        entity: 'arrow',
        id: 'R1',
        name: 'Arrow',
      },
      { action: 'removed', code: 'missing-marking', entity: 'annotation', id: 'NR1' },
    ]);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('an arrow linked to itself and an arrow whose endpoint is another arrow are removed', () => {
    const broken = base(
      arrowOf('R1', 'M1', 'M1'),
      arrowOf('R2', 'M1', 'M4'),
      arrowOf('R3', 'R2', 'M1'),
    );
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.arrows.map((a) => a.id)).toEqual(['R2']);
    expect(result.repaired.filter((r) => r.entity === 'arrow')).toEqual([
      {
        action: 'removed',
        code: 'arrow-self',
        entity: 'arrow',
        id: 'R1',
        name: 'Arrow',
      },
      {
        action: 'removed',
        code: 'arrow-endpoint-missing',
        entity: 'arrow',
        id: 'R3',
        name: 'Arrow',
      },
    ]);
  });

  it('a marking removed by the repair takes the arrow attached to it, in a following round', () => {
    // M4 points to a nonexistent container: removed; the M1 → M4 arrow is left without an endpoint.
    const broken: Project = {
      ...base(arrowOf('R1', 'M1', 'M4')),
      markings: sampleProject().markings.map((m) =>
        m.id === 'M4' ? { ...m, containerId: 'I9' } : m,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.arrows).toEqual([]);
    expect(result.project.annotations.map((a) => a.id)).toEqual(['A1', 'A2', 'A3']);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('a repeated arrow id has no mechanical repair: it stays in unrepaired', () => {
    const broken = base(arrowOf('M2', 'M1', 'M4'));
    const result = repair(broken);
    expect(result.unrepaired.map((i) => `${i.code}:${i.entity}:${i.id}`)).toEqual([
      'duplicate-id:arrow:M2',
    ]);
    expect(result.repaired).toEqual([]);
  });

  it('a valid arrow passes intact and the repaired one is written and re-read', () => {
    const p = base(arrowOf('R1', 'M1', 'M4'));
    expect(repair(p)).toEqual({ project: p, repaired: [], unrepaired: [] });
    const fixed = repair(base(arrowOf('R1', 'M1', 'M9'), arrowOf('R2', 'M1', 'M4')));
    expect(deserialize(serialize(fixed.project)).ok).toBe(true);
  });

  describe('anchor (v20)', () => {
    const withAnchors = (anchors: Record<string, string>): Project => {
      const p = sampleProject();
      return {
        ...p,
        markings: p.markings.map((m) =>
          anchors[m.id] === undefined ? m : { ...m, anchor: { to: anchors[m.id]! } },
        ),
      };
    };
    const released = (r: ReturnType<typeof repair>) =>
      r.repaired.filter((x) => x.action === 'released');

    it.each([
      ['anchor-missing', { M2: 'DOES-NOT-EXIST' }, ['M2']],
      ['anchor-self', { M2: 'M2' }, ['M2']],
      ['anchor-other-space', { M2: 'M4' }, ['M2']],
      ['anchor-cycle', { M2: 'M3', M3: 'M2' }, ['M2', 'M3']],
    ] as const)(
      '%s: the anchor becomes null and the project opens',
      (code, anchors, ids) => {
        const result = repair(withAnchors(anchors));
        expect(result.unrepaired).toEqual([]);
        expect(released(result).map((r) => [r.code, r.id])).toEqual(
          ids.map((id) => [code, id]),
        );
        for (const id of ids) expect(marking(result.project, id).anchor).toBeNull();
        expect(validateProject(result.project)).toEqual([]);
      },
    );

    it('a valid anchor passes intact; only the broken one is released', () => {
      const p = withAnchors({ M2: 'M3', M3: 'DOES-NOT-EXIST' });
      const result = repair(p);
      expect(marking(result.project, 'M2').anchor).toEqual({ to: 'M3' });
      expect(marking(result.project, 'M3').anchor).toBeNull();
      expect(released(result).map((r) => r.id)).toEqual(['M3']);
    });

    it('the one anchored to a marking removed by the repair is released in the next round', () => {
      const p = withAnchors({ M4: 'M2' });
      const broken: Project = {
        ...p,
        markings: p.markings.map((m) =>
          m.id === 'M2' ? { ...m, containerId: 'I9' } : m,
        ),
      };
      const result = repair(broken);
      expect(result.unrepaired).toEqual([]);
      expect(marking(result.project, 'M4').anchor).toBeNull();
    });
  });
});

describe('repairProject: stored structure (v27)', () => {
  const rect = r(20, 20, 200, 100);

  it('`slot-without-parent` is repaired by removing the `slot`', () => {
    const p = structureProject([raw('B', rect, { slot: 'left' })]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(marking(result.project, 'B').slot).toBeUndefined();
    expect(result.repaired).toEqual([
      expect.objectContaining({
        action: 'slot-cleared',
        code: 'slot-without-parent',
        id: 'B',
      }),
    ]);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('a stored parent that is missing makes the marking loose and drops its `slot`', () => {
    const p = structureProject(
      [raw('card', rect, { parentId: 'ghost', slot: 'left' })],
      ['card'],
    );
    const result = repair(p);
    const card = marking(result.project, 'card');
    expect(card.parentId).toBeNull();
    expect(card.slot).toBeUndefined();
    expect(card.rect).toEqual(rect);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('a valid stored structure is left alone', () => {
    const p = structureProject(
      [
        raw('panel', r(0, 0, 500, 400)),
        raw('tile', rect, { parentId: 'panel', slot: 'left' }),
      ],
      ['panel', 'tile'],
    );
    expect(repair(p)).toEqual({ project: p, repaired: [], unrepaired: [] });
  });
});

describe('repairProject: arrow layouts of the perspectives (v28)', () => {
  const entry = (arrow: string, style: 'curve' | 'elbow' = 'curve') => ({
    arrow,
    fromSide: null,
    toSide: null,
    points: [],
    style,
  });
  function broken(arrows: ReturnType<typeof entry>[]): Project {
    const p = sampleProject();
    return {
      ...p,
      arrows: [
        {
          id: 'R1',
          from: 'M1',
          to: 'M4',
          fromSide: null,
          toSide: null,
          points: [],
          style: 'curve',
          name: null,
          locked: false,
        },
      ],
      perspectives: [
        {
          id: 'PS',
          name: 'View',
          items: [{ root: 'I1', x: 0, y: 0 }],
          arrows,
        },
      ],
    };
  }

  it('drops the entry of a missing arrow and keeps the others', () => {
    const result = repair(broken([entry('R9', 'elbow'), entry('R1')]));
    expect(result.unrepaired).toEqual([]);
    expect(result.project.perspectives[0]?.arrows).toEqual([entry('R1')]);
    expect(result.repaired.map((x) => x.code)).toEqual(['perspective-arrow-missing']);
    expect(validateProject(result.project)).toEqual([]);
  });

  it('keeps the first of the repeated entries', () => {
    const result = repair(broken([entry('R1', 'elbow'), entry('R1')]));
    expect(result.unrepaired).toEqual([]);
    expect(result.project.perspectives[0]?.arrows).toEqual([entry('R1', 'elbow')]);
    expect(result.repaired.map((x) => x.code)).toEqual(['perspective-arrow-duplicate']);
  });

  it('with only missing entries the key leaves', () => {
    const result = repair(broken([entry('R9')]));
    expect('arrows' in (result.project.perspectives[0] ?? {})).toBe(false);
    expect(validateProject(result.project)).toEqual([]);
  });
});

// Type styles and icon packs (v30, stage #4147).
describe('repairProject: type styles and icon packs', () => {
  const button = { specId: 'lib', typeId: 'button' };
  const badge = { specId: 'lib', typeId: 'badge' };
  const style = (id: string, name: string, over: Partial<Style> = {}): Style => ({
    id,
    name,
    type: button,
    values: { label: 'OK' },
    ...over,
  });
  const pack = (id: string, over: Partial<ProjectIconPack> = {}): ProjectIconPack => ({
    id,
    name: `Pack ${id}`,
    file: `icons/${id}.json`,
    icons: null,
    ...over,
  });
  const base = (): Project =>
    libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'kept' } },
      { id: 'G1', type: 'badge' },
    ]);
  const styled = (
    styles: Style[],
    onAnnotations: Record<string, string> = {},
    iconPacks?: ProjectIconPack[],
  ): Project => {
    const p = base();
    return {
      ...p,
      styles,
      ...(iconPacks === undefined ? {} : { iconPacks }),
      annotations: p.annotations.map((a) =>
        onAnnotations[a.id] === undefined ? a : { ...a, style: onAnnotations[a.id] },
      ),
    };
  };
  const ann = (p: Project, id: string) => p.annotations.find((a) => a.id === id);

  it('an annotation style that does not fit is cleared, the values stay, and it is recorded', () => {
    const p = styled([style('S1', 'A')], { B1: 'S9', G1: 'S1' });
    const free = {
      ...p,
      annotations: [
        ...p.annotations,
        { ...p.annotations[0]!, id: 'F1', type: null, values: null, style: 'S1' },
      ],
    };
    const result = repair(free);
    expect(result.unrepaired).toEqual([]);
    expect(ann(result.project, 'B1')).not.toHaveProperty('style');
    expect(ann(result.project, 'G1')).not.toHaveProperty('style');
    expect(ann(result.project, 'F1')).not.toHaveProperty('style');
    expect(ann(result.project, 'B1')?.values).toEqual(ann(free, 'B1')?.values);
    expect(result.repaired).toEqual([
      { action: 'style-cleared', code: 'style-missing', entity: 'annotation', id: 'B1' },
      {
        action: 'style-cleared',
        code: 'style-type-mismatch',
        entity: 'annotation',
        id: 'G1',
      },
      {
        action: 'style-cleared',
        code: 'style-on-free',
        entity: 'annotation',
        id: 'F1',
      },
    ]);
  });

  it('a fitting style link is left alone', () => {
    const p = styled([style('S1', 'A')], { B1: 'S1' });
    expect(repair(p)).toEqual({ project: p, repaired: [], unrepaired: [] });
  });

  it('a second style with a repeated id gets a new id; the annotations keep the first', () => {
    const p = styled([style('S1', 'A'), style('S1', 'B')], { B1: 'S1' });
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.styles?.map((s) => s.id)).toEqual(['S1', 'NEW1']);
    expect(result.project.styles?.map((s) => s.name)).toEqual(['A', 'B']);
    expect(ann(result.project, 'B1')?.style).toBe('S1');
    expect(result.repaired).toEqual([
      { action: 'new-id', code: 'duplicate-id', entity: 'style', id: 'S1', name: 'B' },
    ]);
  });

  it('empty, untrimmed and duplicate names are fixed; a duplicate is numbered', () => {
    const p = styled([
      style('S1', ''),
      style('S2', '  Mine '),
      style('S3', 'mine'),
      style('S4', 'Mine', { type: badge, values: {} }),
    ]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.styles?.map((s) => s.name)).toEqual([
      'button',
      'Mine',
      'mine (2)',
      'Mine',
    ]);
    expect(result.repaired.map((r) => [r.code, r.id])).toEqual([
      ['style-name-empty', 'S1'],
      ['style-name-untrimmed', 'S2'],
      ['style-duplicate-name', 'S3'],
    ]);
    expect(result.repaired.every((r) => r.action === 'renamed')).toBe(true);
  });

  it('style rows without ids (or repeating one) get ids; the others keep theirs', () => {
    const rows: JsonValue = [
      { _id: 'r1', col: 'a' },
      { col: 'b' },
      { _id: 'r1', col: 'c' },
    ];
    const result = repair(styled([style('S1', 'A', { values: { rows } })]));
    expect(result.unrepaired).toEqual([]);
    const fixed = result.project.styles?.[0]?.values.rows as { _id: string }[];
    expect(fixed.map((r) => r._id)).toEqual(['r1', 'NEW1', 'NEW2']);
    expect(result.repaired).toEqual([
      { action: 'fixed', code: 'style-row-id', entity: 'style', id: 'S1', name: 'A' },
    ]);
  });

  it('nested rows of a style get ids unique in the whole tree; a stray list of plain values is left alone', () => {
    const rows: JsonValue = [
      {
        _id: 'r1',
        tags: ['a', 'b'],
        options: [{ _id: 'r1' }, { col: 'x', sub: [{ _id: 'r2' }] }, { _id: 'r2' }],
      },
    ];
    const result = repair(styled([style('S1', 'A', { values: { rows } })]));
    expect(result.unrepaired).toEqual([]);
    const fixed = result.project.styles?.[0]?.values.rows as {
      _id: string;
      tags: string[];
      options: { _id: string; sub?: { _id: string }[] }[];
    }[];
    expect(fixed[0]!._id).toBe('r1');
    expect(fixed[0]!.tags).toEqual(['a', 'b']);
    const ids = [
      fixed[0]!._id,
      ...fixed[0]!.options.flatMap((o) => [o._id, ...(o.sub ?? []).map((r) => r._id)]),
    ];
    expect(new Set(ids).size).toBe(ids.length);
    // The first holder of an id (depth first) keeps it; the later repeat gets a new one.
    expect(fixed[0]!.options[1]!.sub![0]!._id).toBe('r2');
    expect(fixed[0]!.options[2]!._id).not.toBe('r2');
  });

  it('a ref key is dropped from a style, the other values stay', () => {
    const p = styled([
      style('S1', 'A', { type: badge, values: { text: 'x', target: null } }),
    ]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.styles?.[0]?.values).toEqual({ text: 'x' });
    expect(result.repaired).toEqual([
      { action: 'fixed', code: 'style-ref-value', entity: 'style', id: 'S1', name: 'A' },
    ]);
  });

  it('an icon pack file is set to icons/<id>.json; empty and duplicate names are fixed', () => {
    const p = styled([], {}, [
      pack('a', { file: 'wrong.json', name: 'Icons' }),
      pack('b', { name: ' ' }),
      pack('c', { name: 'icons' }),
    ]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.iconPacks).toEqual([
      pack('a', { name: 'Icons' }),
      pack('b', { name: 'b' }),
      pack('c', { name: 'icons (2)' }),
    ]);
    expect(result.repaired.map((r) => [r.action, r.code, r.id])).toEqual([
      ['fixed', 'icon-pack-file', 'a'],
      ['renamed', 'icon-pack-name-empty', 'b'],
      ['renamed', 'icon-pack-duplicate-name', 'c'],
    ]);
  });

  it('an icon pack with an invalid id or a repeated id stays unrepaired', () => {
    const invalid = repair(styled([], {}, [pack('Bad')]));
    expect(invalid.unrepaired.map((i) => [i.code, i.id])).toEqual([
      ['icon-pack-id', 'Bad'],
    ]);
    expect(invalid.project.iconPacks).toEqual([pack('Bad')]);
    const repeated = repair(styled([], {}, [pack('a'), pack('a', { name: 'Other' })]));
    expect(repeated.unrepaired.map((i) => [i.code, i.id])).toEqual([
      ['duplicate-id', 'a'],
    ]);
    expect(repeated.project.iconPacks).toHaveLength(2);
  });
});

describe('repairProject: layer icon on a specialization layer (v33)', () => {
  it('clears the stray icon, records it and leaves a free layer icon alone', () => {
    const p0 = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'x' } },
    ]);
    const specLayer = p0.layers.find((l) => l.spec !== null);
    if (!specLayer) throw new Error('no specialization layer');
    const bad: Project = {
      ...p0,
      layers: p0.layers.map((l) =>
        l.id === specLayer.id ? { ...l, icon: { pack: 'pk', name: 'flag' } } : l,
      ),
    };
    expect(validateProject(bad).map((i) => i.code)).toContain('layer-icon-on-spec');
    const result = repairProject(bad, validateProject(bad), idGen('R'));
    expect(result.unrepaired).toEqual([]);
    expect(result.repaired.map((r) => r.action)).toContain('icon-cleared');
    expect(
      result.project.layers.find((l) => l.id === specLayer.id)?.icon,
    ).toBeUndefined();
  });
});

describe('repairProject: mirrors (stage #5513, schema v36)', () => {
  it('a mirror whose original is gone keeps its own markings and annotations', () => {
    const p = sampleProject();
    const broken: Project = {
      ...p,
      containers: p.containers.map((c) =>
        c.id === 'I2' ? { ...c, file: null, mirrorOf: 'I9' } : c,
      ),
    };
    const result = repair(broken);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.markings).toEqual(p.markings);
    expect(result.project.annotations).toEqual(p.annotations);
    expect(result.repaired).toEqual([
      { action: 'fixed', code: 'mirror-missing', entity: 'image', id: 'I2' },
    ]);
  });
});
