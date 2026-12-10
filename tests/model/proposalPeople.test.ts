import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addComponentMarking,
  addContainer,
  applyAccepted,
  approximateMeasurer,
  arriveInPrincipal,
  buildProposal,
  buildRestoreProposal,
  componentMinSize,
  prepareRevision,
  previewProject,
  setContainerPlacement,
  validateAccepted,
  type PeopleLookup,
  type Perspective,
  type Project,
  type Proposal,
  type RestoreInput,
} from '../../src/model';
import type { SettleOptions } from '../../src/model/hierarchySettle';
import { proposalAnchors, simulateApplied } from '../../src/model/proposalAnchors';
import {
  BAR_LOOKUP as LOOKUP,
  BAR_MENTION as MENTION,
  BAR_SPEC as SPEC,
  barLibrary,
} from '../support/barNamesLibrary';

// Proposals and perspective arrivals measure with the people's names (stage #4752, B2, decisions 9 and 10). The
// test-local `bar` component (`tests/support/barNamesLibrary.ts`) keeps a minimum width that follows the text it
// draws; the lookup names the person `Ana`, so the drawing shows `@Ana` and the email would be far wider. Every entry
// point that settles a proposal or an arrival hands the settle a `minSizeOf` that reads the lookup it was given:
// the test looks at what the settle is given, as `settleUnitsEntryPoints.test.ts` does. Without a lookup every
// result is what it was before.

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

const lib = barLibrary();
const { catalog } = lib;
const AT = '2026-12-01T00:00:00.000Z';
const HOME = { x: 0, y: 0, scale: 1 };
const AWAY = { x: 20000, y: 0, scale: 1 };

/** I1 far from the canvas, with the bar `B1` (a mention in its note) waiting on the canvas where I1 will land. */
function base(): Project {
  const away = setContainerPlacement(lib.base, 'I1', AWAY);
  return addComponentMarking(
    away,
    catalog,
    {
      markingId: 'B1',
      annotationId: 'A_B1',
      containerId: null,
      parentId: null,
      specId: SPEC,
      typeId: 'bar',
      rect: { x: 100, y: 100, width: 300, height: 40 },
      values: { note: MENTION },
    },
    approximateMeasurer,
  );
}

/** The proposed project with only the container moved over the canvas. */
function moved(p: Project): Project {
  return {
    ...p,
    containers: p.containers.map((c) => (c.id === 'I1' ? { ...c, placement: HOME } : c)),
  };
}

function accepted(p: Proposal): Proposal {
  return {
    ...p,
    decisions: Object.fromEntries(
      p.changes.map((c) => [c.id, { state: 'accepted' as const, at: AT }]),
    ),
  };
}

function proposalOf(p: Project): Proposal {
  return buildProposal(p, moved(p), { id: 'P1', title: 'Move', createdAt: AT });
}

const minWith = (p: Project, people?: PeopleLookup) =>
  componentMinSize(p, catalog, 'B1', undefined, people)!;

/** The minimum of `B1` the last settle was given, or `undefined` when it got no `minSizeOf`. */
function settledMin() {
  const options = settleCalls.last as SettleOptions | undefined;
  expect(options).toBeDefined();
  return options!.minSizeOf?.('B1');
}

beforeEach(() => {
  settleCalls.last = undefined;
});

it('the fixture is a case where the names matter: the email is wider than @Ana', () => {
  const p = base();
  expect(minWith(p, LOOKUP).width).toBeLessThan(minWith(p).width);
});

describe.each([
  [
    'validateAccepted',
    (p: Project, pr: Proposal, o: object) => validateAccepted(p, pr, o),
  ],
  ['previewProject', (p: Project, pr: Proposal, o: object) => previewProject(p, pr, o)],
  ['applyAccepted', (p: Project, pr: Proposal, o: object) => applyAccepted(p, pr, AT, o)],
])('%s', (_name, run) => {
  it('settles with the minimum measured with the names', () => {
    const p = base();
    // A new project object each time: the validation keeps the last outcome by identity.
    run({ ...p }, accepted(proposalOf(p)), { catalog, people: LOOKUP });
    expect(settledMin()).toEqual(minWith(p, LOOKUP));
  });

  it('without people it is the minimum measured with the emails', () => {
    const p = base();
    run({ ...p }, accepted(proposalOf(p)), { catalog });
    expect(settledMin()).toEqual(minWith(p));
  });
});

describe('validateAccepted keeps the outcome per lookup', () => {
  it('a lookup the outcome was not computed with recomputes it', () => {
    const p = base();
    const proposal = accepted(proposalOf(p));
    validateAccepted(p, proposal, { catalog });
    settleCalls.last = undefined;
    validateAccepted(p, proposal, { catalog, people: LOOKUP });
    expect(settledMin()).toEqual(minWith(p, LOOKUP));
  });
});

describe('simulateApplied', () => {
  it('settles with the minimum measured with the names', () => {
    const p = base();
    const after = moved(p);
    simulateApplied(p, after, proposalAnchors(p, after), { catalog, people: LOOKUP });
    expect(settledMin()).toEqual(minWith(p, LOOKUP));
  });

  it('without people it is what it was before', () => {
    const p = base();
    const after = moved(p);
    simulateApplied(p, after, proposalAnchors(p, after), { catalog });
    expect(settledMin()).toEqual(minWith(p));
  });
});

describe('prepareRevision', () => {
  it('settles with the minimum measured with the names', () => {
    const p = base();
    prepareRevision(p, proposalOf(p), [], { catalog, people: LOOKUP });
    expect(settledMin()).toEqual(minWith(p, LOOKUP));
  });

  it('without people it is what it was before', () => {
    const p = base();
    prepareRevision(p, proposalOf(p), [], { catalog });
    expect(settledMin()).toEqual(minWith(p));
  });
});

describe('buildRestoreProposal', () => {
  function input(over: Partial<RestoreInput>): RestoreInput {
    const current = base();
    return {
      current,
      snapshot: moved(current),
      commit: {
        hash: 'abcdef0123456789abcdef0123456789abcdef01',
        subject: 'Move',
        author: null,
        date: AT,
      },
      taken: new Set(),
      unreadable: new Set(),
      specFiles: [],
      id: 'restore-abcdef0',
      author: null,
      now: AT,
      title: 'Restore',
      describe: () => 'Restored.',
      ...over,
    };
  }

  it('settles with the minimum measured with the names', () => {
    const build = buildRestoreProposal(input({ catalog, people: LOOKUP }));
    expect(build.kind).toBe('proposal');
    expect(settledMin()).toEqual(minWith(base(), LOOKUP));
  });

  it('without people it is what it was before', () => {
    buildRestoreProposal(input({ catalog }));
    expect(settledMin()).toEqual(minWith(base()));
  });
});

describe('arriveInPrincipal', () => {
  // `placeRootIn` never lands a root over a canvas marking, so no real space change can be built here: the test
  // looks at what the settle is given.
  function arrival(): { p: Project; from: Perspective } {
    let p = base();
    p = addContainer(p, { id: 'X', file: 'images/x.png', width: 400, height: 300 });
    p = setContainerPlacement(p, 'X', { x: 9000, y: 9000, scale: 1 });
    const from: Perspective = {
      id: 'PS',
      name: 'Flow',
      items: [{ root: 'X', x: 0, y: 0 }],
    };
    return { p: { ...p, perspectives: [from] }, from };
  }

  it('settles with the minimum measured with the names', () => {
    const { p, from } = arrival();
    arriveInPrincipal(p, 'X', from, { catalog, people: LOOKUP });
    expect(settledMin()).toEqual(minWith(p, LOOKUP));
  });

  it('without people it is what it was before', () => {
    const { p, from } = arrival();
    arriveInPrincipal(p, 'X', from, { catalog });
    expect(settledMin()).toEqual(minWith(p));
  });
});
