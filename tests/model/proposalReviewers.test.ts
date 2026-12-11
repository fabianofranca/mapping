// Who decided each change (stage #4168, DB1): the optional `by` (`{ name, email }`) on a decision, an apply and
// a note, `formatVersion` 19, the `creationRule` marker that keeps an old proposal applying as it did, the
// raise helper `withReviewerFormat` and `decidersOf`. Rules: docs/PROPOSAL-FORMAT.md.
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_REVIEWERS_FORMAT_VERSION,
  PROPOSAL_STYLES_FORMAT_VERSION,
  addNote,
  applyAccepted,
  decide,
  decidersOf,
  editNote,
  parseProposal,
  patchOptionsOf,
  prepareRevision,
  proposalFormatVersionFor,
  renameMarking,
  reviewTree,
  reviseProposal,
  serializeProposal,
  setMarkingParent,
  withReviewerFormat,
  approximateMeasurer,
  type Project,
  type Proposal,
  type ProposalPerson,
} from '../../src/model';
import {
  addObservation,
  addStructured,
  structureBase,
  structureCatalog,
} from '../support/structureLibrary';
import { sampleProject } from './fixtures';
import { AT, LATER, changeOf, decided, propose } from './proposalFixtures';

const ANA: ProposalPerson = { name: 'Ana Costa', email: 'ana@example.com' };
const MARINA: ProposalPerson = { name: 'Marina Alves', email: 'marina@example.com' };
const T3 = '2026-12-12T09:00:00.000Z';
const T4 = '2026-12-12T10:00:00.000Z';

/** The raw JSON of a proposal, for a test that edits it before parsing. */
const jsonOf = (p: Proposal): Record<string, unknown> =>
  JSON.parse(serializeProposal(p)) as Record<string, unknown>;

/** A two-change proposal on the sample project: a rename of `M4` and a rename of `M1`. */
function twoChanges(): { base: Project; p: Proposal; m4: string; m1: string } {
  const base = sampleProject();
  const p = propose(base, renameMarking(renameMarking(base, 'M4', 'Lamp'), 'M1', 'Door'));
  return {
    base,
    p,
    m4: changeOf(p, 'marking', 'M4', 'name').id,
    m1: changeOf(p, 'marking', 'M1', 'name').id,
  };
}

/** The proposal as the app writes it at 19, with a `by` on a decision, an apply and a note. */
function reviewed(): Proposal {
  const { base, p, m4, m1 } = twoChanges();
  const tree = reviewTree(p, base);
  const accepted = decide(p, tree, { level: 'change', id: m4 }, 'accepted', AT, ANA);
  if (!accepted.ok) throw new Error(accepted.reason);
  const rejected = decide(
    { ...p, decisions: accepted.decisions },
    tree,
    { level: 'change', id: m1 },
    'rejected',
    LATER,
    MARINA,
  );
  if (!rejected.ok) throw new Error(rejected.reason);
  const withDecisions = { ...p, decisions: rejected.decisions };
  const applied = applyAccepted(base, withDecisions, T3, {}, MARINA);
  if (!applied.ok) throw new Error(JSON.stringify(applied.issues));
  return {
    ...addNote(
      applied.proposal,
      { level: 'change', id: m1 },
      'Keep the old name',
      T4,
      'n1',
      ANA,
    ),
    formatVersion: PROPOSAL_REVIEWERS_FORMAT_VERSION,
  };
}

describe('the 19 version', () => {
  it('is the next one after 18, listed, and creation never writes it', () => {
    expect(PROPOSAL_REVIEWERS_FORMAT_VERSION).toBe(19);
    expect(PROPOSAL_REVIEWERS_FORMAT_VERSION).toBe(PROPOSAL_STYLES_FORMAT_VERSION + 1);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(proposalFormatVersionFor([], 4)).toBe(4);
    expect(proposalFormatVersionFor([], 5, 18)).toBe(18);
    // A revision of a 19 file stays 19.
    expect(proposalFormatVersionFor([], 5, PROPOSAL_REVIEWERS_FORMAT_VERSION)).toBe(
      PROPOSAL_REVIEWERS_FORMAT_VERSION,
    );
  });

  it('round-trips a `by` on a decision, an apply and a note byte for byte', () => {
    const p = reviewed();
    expect(p.decisions).toMatchObject({});
    const text = serializeProposal(p);
    const read = parseProposal(JSON.parse(text));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(serializeProposal(read.proposal)).toBe(text);
    const json = JSON.parse(text) as {
      decisions: Record<string, { by?: ProposalPerson }>;
      applied: Record<string, { by?: ProposalPerson }>;
      notes: { by?: ProposalPerson }[];
    };
    expect(Object.values(json.decisions).map((d) => d.by)).toEqual([ANA, MARINA]);
    expect(Object.values(json.applied).map((a) => a.by)).toEqual([MARINA]);
    expect(json.notes[0]?.by).toEqual(ANA);
  });

  it('refuses a `by` below 19, with the path and the message', () => {
    const p = reviewed();
    const [decisionId] = Object.keys(p.decisions);
    const [appliedId] = Object.keys(p.applied);
    if (decisionId === undefined || appliedId === undefined) throw new Error('fixture');
    for (const version of [4, 14, 18]) {
      const old = { ...jsonOf(p), formatVersion: version };
      const r = parseProposal(version === 5 ? { ...old, revisions: [] } : old);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.issues).toContainEqual({
        path: `decisions.${decisionId}.by`,
        message: 'who decided only exists in formatVersion 19 or later',
      });
      expect(r.issues).toContainEqual({
        path: `applied.${appliedId}.by`,
        message: 'who decided only exists in formatVersion 19 or later',
      });
      expect(r.issues).toContainEqual({
        path: 'notes[0].by',
        message: 'who wrote only exists in formatVersion 19 or later',
      });
    }
  });

  it('refuses `creationRule` below 19, at `creationRule`, and anything but true', () => {
    const base = { ...jsonOf(reviewed()) };
    const strip = (json: Record<string, unknown>) => {
      const { decisions, applied, notes, ...rest } = json;
      void decisions;
      void applied;
      void notes;
      return { ...rest, decisions: {}, applied: {}, notes: [] };
    };
    const old = parseProposal({ ...strip(base), formatVersion: 14, creationRule: true });
    expect(old.ok).toBe(false);
    if (!old.ok) {
      expect(old.issues).toContainEqual({
        path: 'creationRule',
        message: `the creation rule marker only exists in formatVersion ${PROPOSAL_REVIEWERS_FORMAT_VERSION} or later`,
      });
    }
    const current = { ...strip(base), formatVersion: 19 };
    expect(parseProposal({ ...current, creationRule: true }).ok).toBe(true);
    expect(parseProposal({ ...current, creationRule: false }).ok).toBe(false);
  });

  it('refuses an empty name or email in a `by`, as `resolved.by` does', () => {
    const p = reviewed();
    const [decisionId] = Object.keys(p.decisions);
    if (decisionId === undefined) throw new Error('fixture');
    for (const [field, value] of [
      ['name', '  '],
      ['email', ''],
    ] as const) {
      const json = jsonOf(p) as {
        decisions: Record<string, { by: Record<string, string> }>;
      };
      (json.decisions[decisionId] as { by: Record<string, string> }).by[field] = value;
      const r = parseProposal(json);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.issues).toContainEqual({
          path: `decisions.${decisionId}.by.${field}`,
          message: 'cannot be empty',
        });
      }
    }
  });
});

describe('withReviewerFormat', () => {
  it('raises a 4, a 5, a 14, a 15, a 16, a 17 and an 18 file to 19, keeping everything', () => {
    const { base, p, m4 } = twoChanges();
    const decidedP = decided(p, base, { level: 'change', id: m4 }, 'accepted');
    const noted = addNote(decidedP, { level: 'proposal', id: null }, 'hello', AT, 'n1');
    const files: [number, Record<string, unknown>][] = [
      [4, {}],
      [5, { revisions: [] }],
      [14, {}],
      [15, {}],
      [16, { merge: { kept: [] } }],
      [17, {}],
      [18, {}],
    ];
    for (const [version, extra] of files) {
      const old = { ...noted, formatVersion: version, ...extra } as unknown as Proposal;
      const raised = withReviewerFormat(old);
      expect(raised.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
      const { formatVersion, creationRule, ...rest } = raised;
      const { formatVersion: before, ...kept } = old;
      void formatVersion;
      void before;
      void creationRule;
      expect(rest).toEqual(kept);
      // The raised file is a valid file.
      expect(parseProposal(JSON.parse(serializeProposal(raised))).ok).toBe(true);
    }
  });

  it('adds `creationRule: true` below 15 only, and returns a 19 file unchanged', () => {
    const { p } = twoChanges();
    for (const version of [4, 5, 14]) {
      const old = {
        ...p,
        formatVersion: version,
        ...(version === 5 ? { revisions: [] } : {}),
      } as unknown as Proposal;
      expect(withReviewerFormat(old).creationRule).toBe(true);
    }
    for (const version of [15, 16, 17, 18]) {
      const old = {
        ...p,
        formatVersion: version,
        ...(version === 16 ? { merge: { kept: [] } } : {}),
      } as unknown as Proposal;
      expect(withReviewerFormat(old)).not.toHaveProperty('creationRule');
    }
    const current = reviewed();
    expect(withReviewerFormat(current)).toBe(current);
    const marked = { ...current, creationRule: true as const };
    expect(withReviewerFormat(marked)).toBe(marked);
  });
});

describe('the creation rule survives the raise', () => {
  /** A created materialized marking whose stored parent is not the one the geometry gives. */
  function storedAgainstGeometry(): { base: Project; after: Project } {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    const created = addStructured(base, 'T1', 'tile', { center: { x: 300, y: 300 } });
    return {
      base,
      after: setMarkingParent(created, structureCatalog, approximateMeasurer, 'T1', null),
    };
  }

  const parentOf = (project: Project) =>
    project.markings.find((m) => m.id === 'T1')?.parentId;

  function applyAll(base: Project, p: Proposal): Project {
    const all = decided(p, base, { level: 'proposal', id: null }, 'accepted');
    const r = applyAccepted(base, all, LATER, { catalog: structureCatalog });
    if (!r.ok) throw new Error(JSON.stringify(r.issues));
    return r.project;
  }

  it('a 14 file gives the same tree before and after the raise; a 15 file keeps the stored parent', () => {
    const { base, after } = storedAgainstGeometry();
    const fifteen = propose(base, after);
    expect(parentOf(applyAll(base, fifteen))).toBeNull();
    const old = { ...fifteen, formatVersion: 14 } as Proposal;
    expect(parentOf(applyAll(base, old))).toBe('Area');
    const raised = withReviewerFormat(old);
    expect(raised.creationRule).toBe(true);
    expect(patchOptionsOf(raised)).toEqual({ creationRule: true });
    expect(parentOf(applyAll(base, raised))).toBe('Area');
    // A 15 file raised has no marker: the stored parent still applies as it comes.
    const raised15 = withReviewerFormat(fifteen);
    expect(raised15).not.toHaveProperty('creationRule');
    expect(patchOptionsOf(raised15)).toEqual({});
    expect(parentOf(applyAll(base, raised15))).toBeNull();
  });

  it('a revision of a raised file keeps 19 and the marker', () => {
    const { base, p } = twoChanges();
    const raised = withReviewerFormat({ ...p, formatVersion: 4 } as Proposal);
    expect(raised.creationRule).toBe(true);
    const prep = prepareRevision(base, raised, []);
    if (!prep.ok) throw new Error(prep.error.code);
    const after = renameMarking(prep.proposed, 'M4', 'Lantern');
    const r = reviseProposal(base, raised, { drop: [], at: T3, after });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.proposal.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(r.proposal.creationRule).toBe(true);
  });
});

describe('the marker and stored structure', () => {
  it('a revision that adds a stored parent drops `creationRule`, as the 14 file would become 15', () => {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    const first = addStructured(base, 'T1', 'tile', { center: { x: 300, y: 300 } });
    const loose = setMarkingParent(
      first,
      structureCatalog,
      approximateMeasurer,
      'T1',
      null,
    );
    const old = { ...propose(base, first), formatVersion: 14 } as Proposal;
    const raised = withReviewerFormat(old);
    expect(raised.creationRule).toBe(true);
    const prep = prepareRevision(base, raised, []);
    if (!prep.ok) throw new Error(prep.error.code);
    const r = reviseProposal(base, raised, { drop: [], at: T3, after: loose });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.proposal.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(r.proposal).not.toHaveProperty('creationRule');
    expect(patchOptionsOf(r.proposal)).toEqual({});
  });

  it('refuses `creationRule` on a file that stores structure', () => {
    const base = addObservation(structureBase, 'Area', {
      x: 10,
      y: 10,
      width: 900,
      height: 700,
    });
    const withPanel = addStructured(base, 'P', 'panel', { center: { x: 300, y: 200 } });
    const p = propose(
      withPanel,
      addStructured(withPanel, 'T2', 'tile', { parentId: 'P', slot: 'left' }),
    );
    const r = parseProposal({
      ...jsonOf({ ...p, formatVersion: PROPOSAL_REVIEWERS_FORMAT_VERSION }),
      creationRule: true,
    });
    expect(r.ok).toBe(false);
  });
});

describe('decide with a `by`', () => {
  it('writes `by` on every decision whose state it writes, the cascaded ones included', () => {
    const base = sampleProject();
    const created = addObservation(base, 'N1', { x: 500, y: 500, width: 80, height: 80 });
    const p = propose(base, created);
    const tree = reviewTree(p, base);
    const r = decide(p, tree, { level: 'proposal', id: null }, 'accepted', AT, ANA);
    if (!r.ok) throw new Error(r.reason);
    expect(Object.keys(r.decisions).length).toBeGreaterThan(0);
    for (const d of Object.values(r.decisions)) {
      expect(d).toEqual({ state: 'accepted', at: AT, by: ANA });
    }
  });

  it('a decision whose state does not change keeps its old `by` and `at`', () => {
    const { base, p, m4 } = twoChanges();
    const tree = reviewTree(p, base);
    const first = decide(p, tree, { level: 'change', id: m4 }, 'accepted', AT, ANA);
    if (!first.ok) throw new Error(first.reason);
    const again = decide(
      { ...p, decisions: first.decisions },
      tree,
      { level: 'proposal', id: null },
      'accepted',
      LATER,
      MARINA,
    );
    if (!again.ok) throw new Error(again.reason);
    expect(again.decisions[m4]).toEqual({ state: 'accepted', at: AT, by: ANA });
    const other = Object.keys(again.decisions).find((id) => id !== m4);
    expect(again.decisions[other as string]).toEqual({
      state: 'accepted',
      at: LATER,
      by: MARINA,
    });
  });

  it('clearing removes the entry, and without `by` the result is the same as today', () => {
    const { base, p, m4 } = twoChanges();
    const tree = reviewTree(p, base);
    const signed = decide(p, tree, { level: 'change', id: m4 }, 'accepted', AT, ANA);
    if (!signed.ok) throw new Error(signed.reason);
    const cleared = decide(
      { ...p, decisions: signed.decisions },
      tree,
      { level: 'change', id: m4 },
      null,
      LATER,
      ANA,
    );
    if (!cleared.ok) throw new Error(cleared.reason);
    expect(cleared.decisions).toEqual({});
    const plain = decide(p, tree, { level: 'change', id: m4 }, 'accepted', AT);
    if (!plain.ok) throw new Error(plain.reason);
    expect(plain.decisions[m4]).toEqual({ state: 'accepted', at: AT });
    expect(plain.decisions[m4]).not.toHaveProperty('by');
  });
});

describe('applyAccepted, addNote and editNote with a `by`', () => {
  it('writes `applied[id].by` on each applied change, and none without it', () => {
    const { base, p } = twoChanges();
    const all = decided(p, base, { level: 'proposal', id: null }, 'accepted');
    const signed = applyAccepted(base, all, T3, {}, MARINA);
    if (!signed.ok) throw new Error('blocked');
    expect(Object.values(signed.proposal.applied)).toEqual([
      { at: T3, by: MARINA },
      { at: T3, by: MARINA },
    ]);
    const plain = applyAccepted(base, all, T3);
    if (!plain.ok) throw new Error('blocked');
    expect(Object.values(plain.proposal.applied)).toEqual([{ at: T3 }, { at: T3 }]);
  });

  it('records who wrote the current text: an edit replaces `by` as it replaces `at`', () => {
    const { p } = twoChanges();
    const target = { level: 'proposal' as const, id: null };
    const noted = addNote(p, target, 'first', AT, 'n1', ANA);
    expect(noted.notes[0]).toMatchObject({ text: 'first', at: AT, by: ANA });
    const edited = editNote(noted, 'n1', 'second', LATER, MARINA);
    expect(edited.notes[0]).toMatchObject({ text: 'second', at: LATER, by: MARINA });
    const anonymous = editNote(noted, 'n1', 'third', LATER);
    expect(anonymous.notes[0]).toEqual({
      id: 'n1',
      target,
      text: 'third',
      at: LATER,
    });
    expect(addNote(p, target, 'plain', AT, 'n2').notes[0]).not.toHaveProperty('by');
  });
});

describe('the agent revision of a 19 file', () => {
  it('keeps 19, the untouched decisions `by` and the notes `by` (a withdrawn change note moves up with its `by`)', () => {
    const base = sampleProject();
    const p0 = propose(
      base,
      renameMarking(renameMarking(base, 'M4', 'Lamp'), 'M1', 'Door'),
    );
    const m4 = changeOf(p0, 'marking', 'M4', 'name').id;
    const m1 = changeOf(p0, 'marking', 'M1', 'name').id;
    const tree = reviewTree(p0, base);
    const r1 = decide(p0, tree, { level: 'change', id: m4 }, 'rejected', AT, ANA);
    if (!r1.ok) throw new Error(r1.reason);
    const r2 = decide(
      { ...p0, decisions: r1.decisions },
      tree,
      { level: 'change', id: m1 },
      'rejected',
      LATER,
      MARINA,
    );
    if (!r2.ok) throw new Error(r2.reason);
    let p: Proposal = { ...p0, decisions: r2.decisions };
    p = addNote(p, { level: 'change', id: m4 }, 'Not this one', AT, 'n4', ANA);
    p = addNote(p, { level: 'change', id: m1 }, 'Maybe later', LATER, 'n1', MARINA);
    p = { ...p, formatVersion: PROPOSAL_REVIEWERS_FORMAT_VERSION };

    const prep = prepareRevision(base, p, [m4]);
    if (!prep.ok) throw new Error(prep.error.code);
    const r = reviseProposal(base, p, { drop: [m4], at: T3, after: prep.proposed });
    if (!r.ok) throw new Error(r.error.code);
    expect(r.proposal.formatVersion).toBe(PROPOSAL_REVIEWERS_FORMAT_VERSION);
    expect(r.proposal.decisions[m1]).toEqual({
      state: 'rejected',
      at: LATER,
      by: MARINA,
    });
    expect(r.proposal.decisions[m4]).toBeUndefined();
    const lifted = r.proposal.notes.find((n) => n.id === 'n4');
    expect(lifted).toMatchObject({
      target: { level: 'proposal', id: null },
      by: ANA,
    });
    expect(r.proposal.notes.find((n) => n.id === 'n1')?.by).toEqual(MARINA);
    // The revision history gains no `by`.
    const history = JSON.stringify(r.proposal.revisions);
    expect(history).not.toContain('ana@example.com');
    expect(history).not.toContain('marina@example.com');
    expect(parseProposal(JSON.parse(serializeProposal(r.proposal))).ok).toBe(true);
  });
});

describe('decidersOf', () => {
  const decision = (by: ProposalPerson | undefined, at: string) => ({
    state: 'accepted' as const,
    at,
    ...(by === undefined ? {} : { by }),
  });

  it('lists the people by normalized email with counts, most decisions first, then the latest `at`', () => {
    const { p } = twoChanges();
    const q: Proposal = {
      ...p,
      decisions: {
        c1: decision(ANA, '2026-12-01T10:00:00.000Z'),
        c2: decision({ name: 'Marina A.', email: ' Marina@Example.com ' }, T3),
        c3: decision(MARINA, '2026-12-02T10:00:00.000Z'),
        c4: decision(ANA, '2026-12-03T10:00:00.000Z'),
        c5: decision(undefined, T4),
        c6: decision({ name: 'Bruno', email: 'bruno@example.com' }, T4),
      },
    };
    const list = decidersOf(q);
    expect(list.map((d) => [d.person.email.trim().toLowerCase(), d.count])).toEqual([
      ['marina@example.com', 2],
      ['ana@example.com', 2],
      ['bruno@example.com', 1],
    ]);
    // Marina and Ana tie on 2: the one with the latest decision comes first; the latest name is kept.
    expect(list[0]?.person.name).toBe('Marina A.');
    expect(list[0]?.lastAt).toBe(T3);
    expect(list[1]?.lastAt).toBe('2026-12-03T10:00:00.000Z');
  });

  it('is empty when no decision carries a `by`', () => {
    const { base, p, m4 } = twoChanges();
    expect(decidersOf(p)).toEqual([]);
    expect(decidersOf(decided(p, base, { level: 'change', id: m4 }, 'accepted'))).toEqual(
      [],
    );
  });
});
