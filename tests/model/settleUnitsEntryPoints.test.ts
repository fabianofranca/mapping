import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applyAccepted,
  approximateMeasurer,
  arriveInPrincipal,
  buildProposal,
  componentMinSize,
  computeChanges,
  patchProject,
  prepareRevision,
  previewProject,
  setContainerDensity,
  setContainerPlacement,
  validateAccepted,
  type ComponentCatalog,
  type Marking,
  type Perspective,
  type Project,
  type Proposal,
  type Rect,
} from '../../src/model';
import { settleHierarchy, type SettleOptions } from '../../src/model/hierarchySettle';
import { proposalAnchors, simulateApplied } from '../../src/model/proposalAnchors';
import { SPEC_ID, componentProject, testCatalog } from './componentFixtures';

// Stage #2335 (SE2): the settles of a proposal (`patchProject` and what builds on it, `simulateApplied`) and
// the arrival in Main (`arriveInPrincipal`) learn which markings draw a component through the `catalog`
// option, so a component that the geometry moves to a space with another `density × scale` keeps its size
// in units there as it does in the store and in the MCP batch (decision 3). Without the catalog the result
// is today's (the size on screen).

const settleCalls = vi.hoisted(() => ({ last: undefined as unknown }));

vi.mock('../../src/model/hierarchySettle', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/model/hierarchySettle')>();
  return {
    ...real,
    settleHierarchy: (...args: Parameters<typeof real.settleHierarchy>) => {
      settleCalls.last = args[1];
      return real.settleHierarchy(...args);
    },
  };
});

const catalog: ComponentCatalog = testCatalog();
const AT = '2026-12-01T00:00:00.000Z';
/** Far from the container's spot, in canvas units. */
const AWAY = { x: 20000, y: 0, scale: 1 };
const HOME = { x: 0, y: 0, scale: 1 };
const TEXT_AT: Rect = { x: 100, y: 100, width: 100, height: 40 };
const NEW_AT: Rect = { x: 400, y: 300, width: 100, height: 40 };

function text(p: Project, id: string, rect: Rect): Project {
  return addComponentMarking(
    p,
    catalog,
    {
      markingId: id,
      annotationId: `A-${id}`,
      containerId: null,
      parentId: null,
      specId: SPEC_ID,
      typeId: 'text',
      rect,
    },
    approximateMeasurer,
  );
}

/** I1 (density 2) far from the canvas. */
function awayContainer(): Project {
  return setContainerPlacement(
    setContainerDensity(componentProject(), 'I1', 2),
    'I1',
    AWAY,
  );
}

/** I1 far from the canvas, with a `text` component `T` waiting on the canvas where I1 will land. */
function base(): Project {
  return text(awayContainer(), 'T', TEXT_AT);
}

/** The proposed project with only the container moved over the canvas (not settled: the Texts are still on the canvas). */
function moved(p: Project): Project {
  return {
    ...p,
    containers: p.containers.map((c) => (c.id === 'I1' ? { ...c, placement: HOME } : c)),
  };
}

const marking = (p: Project, id: string): Marking => p.markings.find((m) => m.id === id)!;

function expectRect(m: Marking, rect: Rect): void {
  expect(m.rect.x).toBeCloseTo(rect.x, 0);
  expect(m.rect.y).toBeCloseTo(rect.y, 0);
  expect(m.rect.width).toBeCloseTo(rect.width, 0);
  expect(m.rect.height).toBeCloseTo(rect.height, 0);
}

/** `proposal` with every change accepted and nothing applied. */
function accepted(p: Proposal): Proposal {
  return {
    ...p,
    decisions: Object.fromEntries(
      p.changes.map((c) => [c.id, { state: 'accepted' as const, at: AT }]),
    ),
  };
}

/** The proposal that only moves the container (and, with `created`, creates a `text` over where it lands). */
function proposalOf(p: Project, created = false): Proposal {
  const after = created ? moved(text(p, 'N', NEW_AT)) : moved(p);
  return buildProposal(p, after, { id: 'P1', title: 'Move', createdAt: AT });
}

// Today (and without the catalog) the Text keeps the size on screen when the geometry moves it into I1.
const ON_SCREEN: Rect = TEXT_AT;
// With the catalog its size in units is kept: I1 has density 2, the canvas 1.
const IN_UNITS: Rect = { x: 100, y: 100, width: 200, height: 80 };

describe('patchProject, previewProject, validateAccepted and applyAccepted', () => {
  it('(a) patchProject keeps the Text in units with the catalog and its size on screen without it', () => {
    const p = base();
    const changes = computeChanges(p, moved(p));
    expect(changes.map((c) => `${c.entity}.${c.field}`)).toEqual(['image.placement']);
    const withCatalog = patchProject(p, changes, { catalog }).project;
    expect(marking(withCatalog, 'T').containerId).toBe('I1');
    expectRect(marking(withCatalog, 'T'), IN_UNITS);
    const without = patchProject(p, changes).project;
    expect(marking(without, 'T').containerId).toBe('I1');
    expectRect(marking(without, 'T'), ON_SCREEN);
  });

  it('(a) a Text that the changes create with its annotation counts as a component', () => {
    // No other component: only the annotation of the created marking tells the settle it draws one.
    const p = awayContainer();
    const changes = computeChanges(p, moved(text(p, 'N', NEW_AT)));
    expect(changes.some((c) => c.entity === 'annotation' && c.kind === 'create')).toBe(
      true,
    );
    const result = patchProject(p, changes, { catalog }).project;
    expect(marking(result, 'N').containerId).toBe('I1');
    expectRect(marking(result, 'N'), { ...NEW_AT, width: 200, height: 80 });
    const without = patchProject(p, changes).project;
    expectRect(marking(without, 'N'), NEW_AT);
  });

  it('(b) the preview, the validation and the apply give the project patchProject gives', () => {
    const p = base();
    const proposal = accepted(proposalOf(p, true));
    const patched = patchProject(p, proposal.changes, { catalog }).project;
    expectRect(marking(patched, 'T'), IN_UNITS);
    expect(previewProject(p, proposal, { catalog }).project).toEqual(patched);
    expect(validateAccepted(p, proposal, { catalog }).project).toEqual(patched);
    const applied = applyAccepted(p, proposal, AT, { catalog });
    expect(applied.ok).toBe(true);
    if (applied.ok) expect(applied.project).toEqual(patched);
  });

  it('(b) a new catalog recomputes the cached validation', () => {
    const p = base();
    const proposal = accepted(proposalOf(p));
    const first = validateAccepted(p, proposal, { catalog });
    expect(validateAccepted(p, proposal, { catalog }).project).toBe(first.project);
    expectRect(marking(first.project, 'T'), IN_UNITS);
    // The same project and changes without the catalog are not the kept outcome.
    expectRect(marking(validateAccepted(p, proposal).project, 'T'), ON_SCREEN);
    expectRect(
      marking(validateAccepted(p, proposal, { catalog }).project, 'T'),
      IN_UNITS,
    );
    const another = new Map(catalog);
    expectRect(
      marking(validateAccepted(p, proposal, { catalog: another }).project, 'T'),
      IN_UNITS,
    );
  });
});

describe('simulateApplied and computeChanges', () => {
  it('(c) simulateApplied gives the units rect with the catalog', () => {
    const p = base();
    const after = moved(p);
    const anchors = proposalAnchors(p, after);
    const simulated = simulateApplied(p, after, anchors, { catalog });
    expect(marking(simulated, 'T').containerId).toBe('I1');
    expectRect(marking(simulated, 'T'), IN_UNITS);
    expectRect(marking(simulateApplied(p, after, anchors), 'T'), ON_SCREEN);
  });

  it('(c) patchProject over computeChanges reproduces the batch result for a Text moved in by a units settle', () => {
    const p = base();
    const minSizeOf: SettleOptions['minSizeOf'] = (id) =>
      componentMinSize(moved(p), catalog, id);
    // What the batch gives: the container moved and the settle of the store/MCP, with units.
    const after = settleHierarchy(moved(p), { minSizeOf });
    expectRect(marking(after, 'T'), IN_UNITS);
    const options = { catalog };
    const changes = computeChanges(p, after, options);
    const patched = patchProject(p, changes, options).project;
    expect(patched.markings).toEqual(after.markings);
    expect(patched.containers).toEqual(after.containers);
  });
});

describe('prepareRevision', () => {
  it('(d) the proposed state has the units rect with the catalog', () => {
    const p = base();
    const proposal = proposalOf(p);
    const prepared = prepareRevision(p, proposal, [], { catalog });
    expect(prepared.ok).toBe(true);
    if (prepared.ok) expectRect(marking(prepared.proposed, 'T'), IN_UNITS);
    const without = prepareRevision(p, proposal, []);
    if (without.ok) expectRect(marking(without.proposed, 'T'), ON_SCREEN);
  });
});

describe('arriveInPrincipal', () => {
  beforeEach(() => {
    settleCalls.last = undefined;
  });

  // `placeRootIn` never lands a root over a canvas marking, so no real space change can be built here:
  // the test looks at what the settle is given.
  function arrival(): { p: Project; from: Perspective } {
    let p = base();
    p = addContainer(p, { id: 'X', file: 'images/x.png', width: 400, height: 300 });
    p = setContainerPlacement(p, 'X', { x: 9000, y: 9000, scale: 1 });
    const from: Perspective = {
      id: 'PS',
      name: 'Flow',
      hiddenLayers: [],
      items: [{ root: 'X', x: 0, y: 0 }],
    };
    return { p: { ...p, perspectives: [from] }, from };
  }

  it('(e) with the catalog the settle knows the Text draws a component and a plain marking does not', () => {
    const { p, from } = arrival();
    arriveInPrincipal(p, 'X', from, { catalog });
    const options = settleCalls.last as SettleOptions;
    const minSizeOf = options.minSizeOf!;
    expect(minSizeOf).toBeTypeOf('function');
    expect(minSizeOf('T')).toEqual(componentMinSize(p, catalog, 'T'));
    expect(minSizeOf('T')).not.toBeNull();
    expect(minSizeOf('X')).toBeNull();
  });

  it('(e) without the catalog the settle gets no minSizeOf', () => {
    const { p, from } = arrival();
    arriveInPrincipal(p, 'X', from);
    expect((settleCalls.last as SettleOptions).minSizeOf).toBeUndefined();
  });
});
