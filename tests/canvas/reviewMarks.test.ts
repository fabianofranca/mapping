import { describe, expect, it } from 'vitest';
import {
  IDENTITY_PLACEMENT,
  addBackgroundContainer,
  addComponentMarking,
  applySpecialization,
  approximateMeasurer,
  markingTypeName,
  parseSpec,
  changeType,
  createMarking,
  createPage,
  moveMarking,
  moveRootsToPage,
  pageOfItem,
  previewProject,
  projectIndex,
  removeMarking,
  reviewTree,
  type Project,
  type Proposal,
} from '../../src/model';
import {
  partnerOutline,
  proposedDisplay,
  removedOnPage,
  reviewMarks,
  type ReviewView,
} from '../../src/canvas/reviewMarks';
import { visibleBadges } from '../../src/canvas/renderers/review';
import { SPEC_ID, SPEC_JSON, testCatalog } from '../model/componentFixtures';
import { emptyProject, sampleProject } from '../model/fixtures';
import { decided, propose } from '../model/proposalFixtures';
import { richScenario } from '../store/proposalHarness';

// Review marks on the canvas (HANDOFF-PROPOSALS 4): the shape of the line and the badge tell the
// type; rejected: the existing one only in the Current view, the creation (ghost) in both; moved with a ghost in the other position.

function marks(
  p: Proposal,
  base: Project,
  view: ReviewView,
  extra: { conflicts?: string[]; invalid?: string[] } = {},
) {
  const preview = previewProject(base, p).project;
  return reviewMarks({
    proposal: p,
    tree: reviewTree(p, base),
    types: new Map(p.changes.map((c) => [c.id, changeType(c)])),
    conflicts: new Set(extra.conflicts ?? []),
    invalid: new Set(extra.invalid ?? []),
    view,
    current: base,
    drawn: view === 'before' ? base : proposedDisplay(preview, p),
  });
}

describe('reviewMarks', () => {
  it('Both: created solid in, moved solid in with the old rectangle out, changed double', () => {
    const { base, proposal } = richScenario();
    const m = marks(proposal, base, 'both');
    expect(m.markings.get('M5')).toEqual({
      line: 'created',
      dim: false,
      badges: ['created'],
    });
    expect(m.images.get('I3')).toEqual({ line: 'created', badges: ['created'] });
    expect(m.markings.get('M4')).toEqual({
      line: null,
      dim: false,
      badges: ['moved'],
      outlineIn: true,
    });
    expect(m.markings.get('M1')).toEqual({
      line: 'changed',
      dim: false,
      badges: ['changed'],
    });
    expect(m.ghosts).toEqual([
      expect.objectContaining({
        key: 'moved:M4',
        kind: 'moved',
        rect: { x: 0, y: 0, width: 100, height: 100 },
      }),
    ]);
  });

  it('Before: the created one does not appear; the moved one is outlined out at its current place', () => {
    const { base, proposal } = richScenario();
    const m = marks(proposal, base, 'before');
    expect(m.markings.has('M5')).toBe(false);
    expect(m.images.has('I3')).toBe(false);
    expect(m.ghosts.map((g) => [g.key, g.kind, g.rect])).toEqual([
      ['moved:M4', 'moved', { x: 0, y: 0, width: 100, height: 100 }],
    ]);
    // The moved marking itself is not outlined in (the new place is not drawn in Before).
    expect(m.markings.get('M4')?.outlineIn).toBeUndefined();
  });

  it('After: what comes is outlined as in Both and nothing that leaves is drawn', () => {
    const { base, proposal } = richScenario();
    const both = marks(proposal, base, 'both');
    const after = marks(proposal, base, 'after');
    expect(after.markings).toEqual(both.markings);
    expect(after.images).toEqual(both.images);
    expect(after.ghosts).toEqual([]);
    expect(after.removed).toEqual([]);
    const removal = propose(sampleProject(), removeMarking(sampleProject(), 'M3'));
    expect(marks(removal, sampleProject(), 'after').removed).toEqual([]);
  });

  it('rejected: dotted and dimmed with ✕ only in the Current view', () => {
    const { base, proposal } = richScenario();
    const rejected = decided(proposal, base, { level: 'item', id: 'M1' }, 'rejected');
    expect(marks(rejected, base, 'both').markings.has('M1')).toBe(false);
    expect(marks(rejected, base, 'before').markings.get('M1')).toEqual({
      line: 'rejected',
      dim: true,
      badges: ['rejected'],
    });
    // The rejected creation on an image that exists becomes a ghost with ✕ in both views.
    const added = propose(
      base,
      createMarking(base, {
        id: 'M9',
        containerId: 'I1',
        rect: { x: 10, y: 10, width: 50, height: 50 },
        name: 'New',
      }),
    );
    const noItem = decided(added, base, { level: 'item', id: 'M9' }, 'rejected');
    expect(marks(noItem, base, 'before').ghosts.map((g) => [g.key, g.badges])).toEqual([
      ['rejected:M9', ['rejected']],
    ]);
    expect(marks(noItem, base, 'both').ghosts.map((g) => [g.key, g.badges])).toEqual([
      ['rejected:M9', ['rejected']],
    ]);
  });

  it('matrix: created and changed marking by decision state, in each view', () => {
    const base = sampleProject();
    const created = propose(
      base,
      createMarking(base, {
        id: 'M9',
        containerId: 'I1',
        rect: { x: 10, y: 10, width: 50, height: 50 },
        name: 'New',
      }),
    );
    const item = { level: 'item', id: 'M9' } as const;
    const ghostsOf = (m: ReturnType<typeof marks>) =>
      m.ghosts
        .filter((g) => g.key.startsWith('rejected:'))
        .map((g) => [g.key, g.name, g.badges]);
    const rejectedGhost = [['rejected:M9', 'New', ['rejected']]];
    const createdMark = { line: 'created', dim: false, badges: ['created'] };
    const cases = [
      ['pending', created, undefined, createdMark, []],
      ['accepted', decided(created, base, item, 'accepted'), undefined, createdMark, []],
      [
        'rejected',
        decided(created, base, item, 'rejected'),
        undefined,
        undefined,
        rejectedGhost,
      ],
      [
        'invalid',
        created,
        [created.changes[0]!.id],
        { line: 'invalid', dim: false, badges: ['invalid', 'created'] },
        [],
      ],
    ] as const satisfies readonly (readonly [
      string,
      Proposal,
      readonly string[] | undefined,
      unknown,
      unknown,
    ])[];
    for (const [state, proposal, invalid, mark, ghosts] of cases) {
      const proposed = marks(proposal, base, 'both', {
        invalid: invalid ? [...invalid] : [],
      });
      expect(proposed.markings.get('M9'), `${state}, Proposed`).toEqual(mark);
      expect(ghostsOf(proposed), `${state}, Proposed`).toEqual(ghosts);
      const current = marks(proposal, base, 'before', {
        invalid: invalid ? [...invalid] : [],
      });
      expect(current.markings.has('M9'), `${state}, Current`).toBe(false);
      expect(ghostsOf(current), `${state}, Current`).toEqual(ghosts);
    }

    // Existing changed: the rejected ghost only exists in the Current (the rejected change
    // stays out of the "how it would look"); pending and accepted never have it.
    const moved = propose(base, moveMarking(base, 'M4', 10, 10));
    const rejectedMove = decided(moved, base, { level: 'item', id: 'M4' }, 'rejected');
    for (const [state, proposal] of [
      ['pending', moved],
      ['accepted', decided(moved, base, { level: 'item', id: 'M4' }, 'accepted')],
    ] as const) {
      for (const view of ['both', 'before'] as const)
        expect(ghostsOf(marks(proposal, base, view)), `${state}, ${view}`).toEqual([]);
    }
    expect(ghostsOf(marks(rejectedMove, base, 'both'))).toEqual([]);
    expect(marks(rejectedMove, base, 'both').markings.has('M4')).toBe(false);
    expect(marks(rejectedMove, base, 'before').markings.get('M4')).toEqual({
      line: 'rejected',
      dim: true,
      badges: ['rejected'],
    });
  });

  it('rejected creation of a component (no name): the ghost carries the type name', () => {
    const spec = parseSpec(SPEC_JSON);
    if (!spec.ok) throw new Error(spec.errors.join('\n'));
    let n = 0;
    let base = applySpecialization(emptyProject(), spec.spec, {
      newId: () => `LS${++n}`,
      packageSpecName: 'test.spec.json',
    });
    base = addBackgroundContainer(base, {
      id: 'B1',
      name: 'Screen',
      width: 400,
      height: 600,
      background: '#FFFFFF',
      center: { x: 500, y: 300 },
    });
    const withText = addComponentMarking(
      base,
      testCatalog(),
      {
        markingId: 'N1',
        annotationId: 'A_N1',
        containerId: 'B1',
        parentId: null,
        specId: SPEC_ID,
        typeId: 'text',
        rect: { x: 20, y: 100, width: 100, height: 40 },
      },
      approximateMeasurer,
    );
    const typeName = markingTypeName(withText, 'N1');
    expect(typeName).toBeTruthy();
    const proposal = decided(
      propose(base, withText),
      base,
      { level: 'item', id: 'N1' },
      'rejected',
    );
    for (const view of ['both', 'before'] as const) {
      expect(
        marks(proposal, base, view).ghosts.map((g) => [g.key, g.name, g.badges]),
      ).toEqual([['rejected:N1', typeName, ['rejected']]]);
    }
  });

  it('removed: the shape with the name (struck through) in Both and Before, none in After', () => {
    const base = sampleProject();
    const p = propose(base, removeMarking(base, 'M3'));
    for (const view of ['both', 'before'] as const) {
      const m = marks(p, base, view);
      expect(m.removed).toEqual([
        expect.objectContaining({
          key: 'marking:M3',
          kind: 'removed',
          entity: 'marking',
          id: 'M3',
          // pt-BR kept: shared fixture data (sampleProject) asserted by tests/model, tests/components
          name: 'Fechadura',
          badges: ['removed'],
          rect: { x: 1300, y: 1250, width: 50, height: 50 },
        }),
      ]);
    }
  });

  it('conflict and invalid set add the alert badge to the type', () => {
    const { base, proposal, ids } = richScenario();
    expect(
      marks(proposal, base, 'both', { conflicts: [ids.rect] }).markings.get('M4'),
    ).toEqual({ line: null, dim: false, badges: ['conflict', 'moved'], outlineIn: true });
    expect(
      marks(proposal, base, 'both', { invalid: [ids.rect] }).markings.get('M4'),
    ).toEqual({
      line: 'invalid',
      dim: false,
      badges: ['invalid', 'moved'],
      outlineIn: true,
    });
  });

  it('created in Proposed: pending and accepted give the same mark; invalid changes the line and adds the badge', () => {
    const { base, proposal, ids } = richScenario();
    const pending = marks(proposal, base, 'both').markings.get('M5');
    const accepted = marks(
      decided(proposal, base, { level: 'item', id: 'M5' }, 'accepted'),
      base,
      'both',
    ).markings.get('M5');
    expect(pending).toEqual({ line: 'created', dim: false, badges: ['created'] });
    expect(accepted).toEqual(pending);
    expect(
      marks(proposal, base, 'both', { invalid: [ids.marking] }).markings.get('M5'),
    ).toEqual({ line: 'invalid', dim: false, badges: ['invalid', 'created'] });
    // In the Current view the created one has no mark, invalid or not.
    expect(
      marks(proposal, base, 'before', { invalid: [ids.marking] }).markings.has('M5'),
    ).toBe(false);
  });

  it('the "how it would look" draws the new image of the file waiting in proposals/', () => {
    const { base, proposal } = richScenario();
    const preview = previewProject(base, proposal).project;
    const shown = proposedDisplay(preview, proposal);
    expect(shown.containers.find((i) => i.id === 'I3')?.file).toBe(
      // pt-BR kept: shared fixture data (proposalFixtures file name) asserted by tests/model
      'proposals/P1/images/nova.webp',
    );
    // The other images do not change (same object).
    expect(shown.containers.find((i) => i.id === 'I1')).toBe(
      preview.containers.find((i) => i.id === 'I1'),
    );
    // Memoized by the version of the "how it would look".
    expect(proposedDisplay(preview, proposal)).toBe(shown);
  });
});

// Canvas markings (v13): their space is the identity, and the space change is a single change
// (`space`), with the ghost in the space of each side.
describe('reviewMarks: canvas markings', () => {
  /** sampleProject with C1 on the canvas, away from the images (I1 at 0..1000 × 0..750, I2 from 1050). */
  function withCanvasMarking(): Project {
    return createMarking(sampleProject(), {
      id: 'C1',
      containerId: null,
      rect: { x: -3000, y: -3000, width: 400, height: 300 },
      name: 'Group',
    });
  }

  it('created on the canvas and rejected: ghost with the identity position in the Current view', () => {
    const base = sampleProject();
    const after = createMarking(base, {
      id: 'C9',
      containerId: null,
      rect: { x: -500, y: -400, width: 120, height: 80 },
      name: 'New',
    });
    const p = propose(base, after);
    const rejected = decided(p, base, { level: 'item', id: 'C9' }, 'rejected');
    const ghosts = marks(rejected, base, 'before').ghosts;
    expect(ghosts).toEqual([
      expect.objectContaining({
        key: 'rejected:C9',
        placement: IDENTITY_PLACEMENT,
        rect: { x: -500, y: -400, width: 120, height: 80 },
        name: 'New',
        badges: ['rejected'],
      }),
    ]);
    // Accepted, it appears as created in the Proposed view.
    expect(marks(p, base, 'both').markings.get('C9')).toEqual({
      line: 'created',
      dim: false,
      badges: ['created'],
    });
  });

  it('moved on the canvas: the old rectangle is in the identity space, in Both and Before; none in After', () => {
    const base = withCanvasMarking();
    const p = propose(base, moveMarking(base, 'C1', 100, 50));
    const proposed = marks(p, base, 'both');
    expect(proposed.markings.get('C1')).toEqual({
      line: null,
      dim: false,
      badges: ['moved'],
      outlineIn: true,
    });
    expect(proposed.ghosts).toEqual([
      expect.objectContaining({
        key: 'moved:C1',
        placement: IDENTITY_PLACEMENT,
        rect: { x: -3000, y: -3000, width: 400, height: 300 },
      }),
    ]);
    expect(marks(p, base, 'before').ghosts).toEqual([
      expect.objectContaining({
        key: 'moved:C1',
        placement: IDENTITY_PLACEMENT,
        rect: { x: -3000, y: -3000, width: 400, height: 300 },
      }),
    ]);
    expect(marks(p, base, 'after').ghosts).toEqual([]);
  });

  it('space change (from a container to the canvas): the old rectangle is in the origin space, in Both and Before', () => {
    const base = sampleProject();
    // M4 (0,0,100×100 in I2, which is at (1050, 0) at scale 1) leaves by 5000 pixels to the left.
    const after = moveMarking(base, 'M4', -5000, 0);
    const moved = after.markings.find((m) => m.id === 'M4');
    expect(moved?.containerId).toBeNull();
    const p = propose(base, after);
    const i2 = base.containers.find((i) => i.id === 'I2');
    const proposed = marks(p, base, 'both');
    expect(proposed.ghosts).toEqual([
      expect.objectContaining({
        key: 'moved:M4',
        placement: i2?.placement,
        rect: { x: 0, y: 0, width: 100, height: 100 },
      }),
    ]);
    expect(marks(p, base, 'before').ghosts).toEqual(proposed.ghosts);
    expect(marks(p, base, 'after').ghosts).toEqual([]);
  });

  it('removed on the canvas: the outline uses the identity position', () => {
    const base = withCanvasMarking();
    const p = propose(base, removeMarking(base, 'C1'));
    for (const view of ['both', 'before'] as const) {
      expect(marks(p, base, view).removed).toEqual([
        expect.objectContaining({
          key: 'marking:C1',
          name: 'Group',
          placement: IDENTITY_PLACEMENT,
          rect: { x: -3000, y: -3000, width: 400, height: 300 },
        }),
      ]);
    }
  });
});

describe('reviewMarks: what comes and what leaves per view (stage #3206, decision 4)', () => {
  it('a resized marking (rect) is a moved one: solid in at the new rectangle, old one out in Both', () => {
    const base = sampleProject();
    const resized = {
      ...base,
      markings: base.markings.map((m) =>
        m.id === 'M4' ? { ...m, rect: { ...m.rect, width: 150 } } : m,
      ),
    };
    const p = propose(base, resized);
    const both = marks(p, base, 'both');
    expect(both.markings.get('M4')?.outlineIn).toBe(true);
    expect(both.ghosts.map((g) => [g.kind, g.rect.width])).toEqual([['moved', 100]]);
  });

  it('a rejected move is not outlined in, and the old rectangle is not outlined out in Both', () => {
    const base = sampleProject();
    const moved = propose(base, moveMarking(base, 'M4', 10, 10));
    const rejected = decided(moved, base, { level: 'item', id: 'M4' }, 'rejected');
    expect(marks(rejected, base, 'both').ghosts).toEqual([]);
    expect(marks(rejected, base, 'before').markings.get('M4')?.outlineIn).toBeUndefined();
  });

  it('the changed double line without a rect change is not outlined in', () => {
    const { base, proposal } = richScenario();
    expect(marks(proposal, base, 'both').markings.get('M1')?.outlineIn).toBeUndefined();
  });

  it('a removed container leaves in Both and Before (the badge says removed), not in After', () => {
    const base = sampleProject();
    const p = propose(base, {
      ...base,
      containers: base.containers.filter((c) => c.id !== 'I2'),
      markings: base.markings.filter((m) => m.containerId !== 'I2'),
    });
    for (const view of ['both', 'before'] as const) {
      const shape = marks(p, base, view).removed.find((s) => s.key === 'image:I2');
      expect(shape, view).toEqual(
        expect.objectContaining({ kind: 'removed', entity: 'image', id: 'I2' }),
      );
      expect(shape?.badges).toContain('removed');
    }
    expect(marks(p, base, 'after').removed).toEqual([]);
  });

  it('a removed marking with a conflict keeps both badges, the alert first', () => {
    const base = sampleProject();
    const p = propose(base, removeMarking(base, 'M3'));
    const ids = p.changes.map((c) => c.id);
    const m = marks(p, base, 'both', { conflicts: ids });
    expect(m.removed[0]?.badges).toEqual(['conflict', 'removed']);
  });
});

describe('removedOnPage: what leaves is cut to the open page (stage #3206 review)', () => {
  it('keeps the removed ones of the open page only; a single page is not cut', () => {
    const single = sampleProject();
    const home = pageOfItem(single, 'M3');
    expect(home).not.toBeNull();
    const whole = marks(propose(single, removeMarking(single, 'M3')), single, 'both');
    expect(removedOnPage(whole.removed, single, home ?? undefined)).toBe(whole.removed);

    // Two pages: M3's container goes to the second page.
    let base = createPage(single, { id: 'PG2', name: 'Second' });
    const containerId = projectIndex(base).markings.get('M3')?.containerId ?? '';
    base = moveRootsToPage(base, [containerId], 'PG2');
    const m = marks(propose(base, removeMarking(base, 'M3')), base, 'both');
    expect(m.removed.map((r) => r.id)).toEqual(['M3']);
    expect(removedOnPage(m.removed, base, home ?? undefined)).toEqual([]);
    expect(removedOnPage(m.removed, base, 'PG2')).toEqual(m.removed);
    expect(removedOnPage(m.removed, base, undefined)).toBe(m.removed);
  });
});

describe('visible badges', () => {
  const rect = (side: number) => ({ x: 0, y: 0, width: side, height: side });

  it('small marking on screen: only the important ones; smaller than the badge, none', () => {
    expect(visibleBadges(['conflict', 'moved'], rect(200), 1)).toEqual([
      'conflict',
      'moved',
    ]);
    expect(visibleBadges(['conflict', 'moved'], rect(30), 1)).toEqual(['conflict']);
    expect(visibleBadges(['created'], rect(30), 1)).toEqual([]);
    expect(visibleBadges(['changed'], rect(10), 1)).toEqual([]);
    // What counts is the size on screen (zoom).
    expect(visibleBadges(['created'], rect(30), 4)).toEqual(['created']);
  });
});

describe('reviewMarks: composite space (CL1, pending defect PG4-b)', () => {
  /** M4 (in I2) lands inside I1: the container changes, so the `space` change carries both sides. */
  function crossContainer() {
    const base = sampleProject();
    const after = moveMarking(base, 'M4', -1000, 0);
    return { base, after, moved: after.markings.find((m) => m.id === 'M4') };
  }

  it('accepted: the old rectangle is in the origin space, in Both and Before', () => {
    const { base, after, moved } = crossContainer();
    expect(moved?.containerId).not.toBe('I2');
    const p = propose(base, after);
    const i2 = base.containers.find((i) => i.id === 'I2');
    expect(marks(p, base, 'both').ghosts).toEqual([
      expect.objectContaining({
        key: 'moved:M4',
        placement: i2?.placement,
        rect: { x: 0, y: 0, width: 100, height: 100 },
      }),
    ]);
    expect(marks(p, base, 'before').ghosts).toEqual(marks(p, base, 'both').ghosts);
  });

  it('rejected: the Current view draws the ghost of the rejected destination, in its space', () => {
    const { base, after, moved } = crossContainer();
    const p = propose(base, after);
    const rejected = decided(p, base, { level: 'item', id: 'M4' }, 'rejected');
    const destination = base.containers.find((i) => i.id === moved?.containerId);
    expect(marks(rejected, base, 'before').ghosts).toEqual([
      expect.objectContaining({
        key: 'rejected:M4',
        placement: destination?.placement,
        rect: moved?.rect,
        badges: ['rejected'],
      }),
    ]);
    expect(marks(rejected, base, 'both').ghosts).toEqual([]);
  });

  it('rejected creation inside a created container: the ghost has the container placement', () => {
    const base = sampleProject();
    let after = addBackgroundContainer(base, {
      id: 'IN',
      width: 400,
      height: 300,
      background: '#FFFFFF',
    });
    after = createMarking(after, {
      id: 'CN',
      containerId: 'IN',
      rect: { x: 10, y: 20, width: 60, height: 40 },
      name: 'Inside',
    });
    const p = propose(base, after);
    const rejected = decided(p, base, { level: 'item', id: 'CN' }, 'rejected');
    const created = after.containers.find((i) => i.id === 'IN');
    expect(marks(rejected, base, 'before').ghosts).toEqual([
      expect.objectContaining({
        key: 'rejected:CN',
        placement: created?.placement,
        rect: { x: 10, y: 20, width: 60, height: 40 },
      }),
    ]);
  });
});

describe('reviewMarks: the partner of a replacement pair (stage #3206, RV7)', () => {
  function pairScenario() {
    let base: Project = { ...sampleProject(), markings: [], annotations: [] };
    base = createMarking(base, {
      id: 'Hero',
      containerId: 'I1',
      rect: { x: 100, y: 100, width: 400, height: 300 },
      name: 'Hero',
    });
    const after = createMarking(removeMarking(base, 'Hero'), {
      id: 'Promo',
      containerId: 'I1',
      rect: { x: 150, y: 150, width: 100, height: 80 },
      name: 'Promo',
    });
    return { base, p: propose(base, after) };
  }

  const withPair = (selected: string, view: ReviewView) => {
    const { base, p } = pairScenario();
    const preview = previewProject(base, p).project;
    const drawn = view === 'before' ? base : proposedDisplay(preview, p);
    const review = reviewMarks({
      proposal: p,
      tree: reviewTree(p, base),
      types: new Map(p.changes.map((c) => [c.id, changeType(c)])),
      conflicts: new Set(),
      invalid: new Set(),
      view,
      current: base,
      drawn,
    });
    return {
      partner: partnerOutline(
        { pair: { selected, removed: 'Hero', created: 'Promo' }, view, drawn },
        review.removed,
      ),
    };
  };

  it('the created side selected outlines the removed marking (Both and Before)', () => {
    for (const view of ['both', 'before'] as const) {
      expect(withPair('Promo', view).partner, view).toEqual(
        expect.objectContaining({
          id: 'Hero',
          rect: { x: 100, y: 100, width: 400, height: 300 },
        }),
      );
    }
    expect(withPair('Promo', 'after').partner).toBeNull();
  });

  it('the removed side selected outlines the created marking where it is drawn', () => {
    expect(withPair('Hero', 'both').partner).toEqual(
      expect.objectContaining({
        id: 'Promo',
        rect: { x: 150, y: 150, width: 100, height: 80 },
      }),
    );
    expect(withPair('Hero', 'before').partner).toBeNull();
  });

  it('no pair, or another marking selected: no partner', () => {
    expect(withPair('Other', 'both').partner).toBeNull();
    const { base, p } = pairScenario();
    const drawn = proposedDisplay(previewProject(base, p).project, p);
    expect(partnerOutline({ pair: null, view: 'both', drawn }, [])).toBeNull();
  });
});
