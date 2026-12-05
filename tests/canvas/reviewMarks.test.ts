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
      badges: ['created'],
    });
    expect(m.images.get('I3')).toEqual({ line: 'created', badges: ['created'] });
    expect(m.markings.get('M4')).toEqual({
      line: null,
      badges: ['moved'],
      outlineIn: true,
    });
    expect(m.markings.get('M1')).toEqual({
      line: 'changed',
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

  it('Before and After draw no review mark', () => {
    const { base, proposal } = richScenario();
    const all = proposal.changes.map((c) => c.id);
    const rejectedUpdate = decided(
      proposal,
      base,
      { level: 'item', id: 'M1' },
      'rejected',
    );
    const added = propose(
      base,
      createMarking(base, {
        id: 'M9',
        containerId: 'I1',
        rect: { x: 10, y: 10, width: 50, height: 50 },
        name: 'New',
      }),
    );
    const rejectedCreation = decided(
      added,
      base,
      { level: 'item', id: 'M9' },
      'rejected',
    );
    const removal = propose(sampleProject(), removeMarking(sampleProject(), 'M3'));
    // Both has marks in the same scenario, so the empty results below are not an accident of it.
    const both = marks(proposal, base, 'both', { conflicts: all });
    expect(both.markings.size).toBeGreaterThan(0);
    expect(both.images.size).toBeGreaterThan(0);
    expect(both.ghosts.length).toBeGreaterThan(0);
    for (const view of ['before', 'after'] as const) {
      const cases = [
        marks(proposal, base, view, { invalid: all }),
        marks(proposal, base, view, { conflicts: all }),
        marks(rejectedUpdate, base, view),
        marks(rejectedCreation, base, view),
        marks(removal, sampleProject(), view),
      ];
      for (const m of cases) {
        expect(m.view).toBe(view);
        expect(m.markings.size, view).toBe(0);
        expect(m.images.size, view).toBe(0);
        expect(m.ghosts, view).toEqual([]);
        expect(m.removed, view).toEqual([]);
      }
      // Shared constants: the controller's computed does not churn.
      expect(cases[0]!.markings).toBe(cases[1]!.markings);
      expect(cases[0]!.ghosts).toBe(cases[1]!.ghosts);
    }
  });

  it('rejected: a rejected update has no canvas mark; the rejected creation is a ghost in Both', () => {
    const { base, proposal } = richScenario();
    const rejected = decided(proposal, base, { level: 'item', id: 'M1' }, 'rejected');
    expect(marks(rejected, base, 'both').markings.has('M1')).toBe(false);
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
    const createdMark = { line: 'created', badges: ['created'] };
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
        { line: 'invalid', badges: ['invalid', 'created'] },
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
      for (const view of ['before', 'after'] as const) {
        const clean = marks(proposal, base, view, {
          invalid: invalid ? [...invalid] : [],
        });
        expect(clean.markings.has('M9'), `${state}, ${view}`).toBe(false);
        expect(ghostsOf(clean), `${state}, ${view}`).toEqual([]);
      }
    }

    // Existing changed: a rejected change has no ghost (it stays out of the "how it would look"),
    // nor does a pending or accepted one.
    const moved = propose(base, moveMarking(base, 'M4', 10, 10));
    const rejectedMove = decided(moved, base, { level: 'item', id: 'M4' }, 'rejected');
    for (const [state, proposal] of [
      ['pending', moved],
      ['accepted', decided(moved, base, { level: 'item', id: 'M4' }, 'accepted')],
    ] as const) {
      expect(ghostsOf(marks(proposal, base, 'both')), state).toEqual([]);
    }
    expect(ghostsOf(marks(rejectedMove, base, 'both'))).toEqual([]);
    expect(marks(rejectedMove, base, 'both').markings.has('M4')).toBe(false);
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
    expect(
      marks(proposal, base, 'both').ghosts.map((g) => [g.key, g.name, g.badges]),
    ).toEqual([['rejected:N1', typeName, ['rejected']]]);
  });

  it('removed: the shape with the name (struck through) in Both only', () => {
    const base = sampleProject();
    const p = propose(base, removeMarking(base, 'M3'));
    const m = marks(p, base, 'both');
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
  });

  it('conflict and invalid set add the alert badge to the type', () => {
    const { base, proposal, ids } = richScenario();
    expect(
      marks(proposal, base, 'both', { conflicts: [ids.rect] }).markings.get('M4'),
    ).toEqual({ line: null, badges: ['conflict', 'moved'], outlineIn: true });
    expect(
      marks(proposal, base, 'both', { invalid: [ids.rect] }).markings.get('M4'),
    ).toEqual({
      line: 'invalid',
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
    expect(pending).toEqual({ line: 'created', badges: ['created'] });
    expect(accepted).toEqual(pending);
    expect(
      marks(proposal, base, 'both', { invalid: [ids.marking] }).markings.get('M5'),
    ).toEqual({ line: 'invalid', badges: ['invalid', 'created'] });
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

  it('created on the canvas and rejected: ghost with the identity position in Both', () => {
    const base = sampleProject();
    const after = createMarking(base, {
      id: 'C9',
      containerId: null,
      rect: { x: -500, y: -400, width: 120, height: 80 },
      name: 'New',
    });
    const p = propose(base, after);
    const rejected = decided(p, base, { level: 'item', id: 'C9' }, 'rejected');
    const ghosts = marks(rejected, base, 'both').ghosts;
    expect(ghosts).toEqual([
      expect.objectContaining({
        key: 'rejected:C9',
        placement: IDENTITY_PLACEMENT,
        rect: { x: -500, y: -400, width: 120, height: 80 },
        name: 'New',
        badges: ['rejected'],
      }),
    ]);
    // Accepted, it appears as created in Both.
    expect(marks(p, base, 'both').markings.get('C9')).toEqual({
      line: 'created',
      badges: ['created'],
    });
  });

  it('moved on the canvas: the old rectangle is in the identity space, in Both only', () => {
    const base = withCanvasMarking();
    const p = propose(base, moveMarking(base, 'C1', 100, 50));
    const proposed = marks(p, base, 'both');
    expect(proposed.markings.get('C1')).toEqual({
      line: null,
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
  });

  it('space change (from a container to the canvas): the old rectangle is in the origin space, in Both', () => {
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
  });

  it('removed on the canvas: the outline uses the identity position', () => {
    const base = withCanvasMarking();
    const p = propose(base, removeMarking(base, 'C1'));
    expect(marks(p, base, 'both').removed).toEqual([
      expect.objectContaining({
        key: 'marking:C1',
        name: 'Group',
        placement: IDENTITY_PLACEMENT,
        rect: { x: -3000, y: -3000, width: 400, height: 300 },
      }),
    ]);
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
    expect(marks(rejected, base, 'both').markings.get('M4')?.outlineIn).toBeUndefined();
  });

  it('the changed double line without a rect change is not outlined in', () => {
    const { base, proposal } = richScenario();
    expect(marks(proposal, base, 'both').markings.get('M1')?.outlineIn).toBeUndefined();
  });

  it('a removed container leaves in Both only (the badge says removed)', () => {
    const base = sampleProject();
    const p = propose(base, {
      ...base,
      containers: base.containers.filter((c) => c.id !== 'I2'),
      markings: base.markings.filter((m) => m.containerId !== 'I2'),
    });
    const shape = marks(p, base, 'both').removed.find((s) => s.key === 'image:I2');
    expect(shape).toEqual(
      expect.objectContaining({ kind: 'removed', entity: 'image', id: 'I2' }),
    );
    expect(shape?.badges).toContain('removed');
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

  it('accepted: the old rectangle is in the origin space, in Both', () => {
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
  });

  it('rejected move: no ghost in any view (it stays out of the how-it-would-look)', () => {
    const { base, after, moved } = crossContainer();
    const p = propose(base, after);
    const rejected = decided(p, base, { level: 'item', id: 'M4' }, 'rejected');
    expect(moved).toBeDefined();
    for (const view of ['both', 'before', 'after'] as const)
      expect(marks(rejected, base, view).ghosts, view).toEqual([]);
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
    expect(marks(rejected, base, 'both').ghosts).toEqual([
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
        { pair: { selected, removed: 'Hero', created: 'Promo' }, drawn },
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
    expect(partnerOutline({ pair: null, drawn }, [])).toBeNull();
  });
});
