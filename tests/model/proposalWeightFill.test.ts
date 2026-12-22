// `weightFill` in a proposal (stage #5622, WF1): a field compared like `weight`, carried by a created marking, and
// `PROPOSAL_WEIGHT_FILL_FORMAT_VERSION`, written only when a change or a created marking carries the key.
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_FORMAT_VERSION,
  PROPOSAL_WEIGHT_FILL_FORMAT_VERSION,
  addBackgroundContainer,
  applyAccepted,
  buildProposal,
  createMarking,
  decide,
  parseProposalText,
  proposalFormatVersionFor,
  reviewTree,
  serializeProposal,
  setChildLayout,
  usesWeightFill,
  type Project,
  type Proposal,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

const AT = '2026-12-21T10:00:00.000Z';

const base = createMarking(
  addBackgroundContainer(
    projectWithLayer({
      name: 'Test',
      now: AT,
      firstLayer: { id: 'l1', name: 'Layer 1', color: '#FF0000' },
    }),
    { id: 'c1', width: 400, height: 300, background: '#FFFFFF' },
  ),
  { id: 'S1', containerId: 'c1', rect: { x: 20, y: 30, width: 100, height: 60 } },
);

const build = (from: Project, after: Project): Proposal =>
  buildProposal(from, after, { title: 'Weight fill', createdAt: AT });

function accept(from: Project, proposal: Proposal): Project {
  const tree = reviewTree(proposal, from);
  const decided = decide(proposal, tree, { level: 'proposal', id: null }, 'accepted', AT);
  if (!decided.ok) throw new Error(decided.reason);
  const applied = applyAccepted(from, { ...proposal, decisions: decided.decisions }, AT);
  if (!applied.ok) throw new Error('blocked');
  return applied.project;
}

const s1 = (p: Project) => p.markings.find((m) => m.id === 'S1')!;

describe('proposal with weightFill', () => {
  it('the version follows the child layout one and is readable', () => {
    expect(PROPOSAL_WEIGHT_FILL_FORMAT_VERSION).toBeGreaterThan(
      PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION,
    );
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(PROPOSAL_WEIGHT_FILL_FORMAT_VERSION);
    const proposal = build(base, base);
    expect(proposal.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    expect(usesWeightFill(proposal.changes)).toBe(false);
  });

  it('a field change writes the new version', () => {
    const after = setChildLayout(base, 'S1', { weight: 1, weightFill: false });
    const proposal = build(base, after);
    expect(proposal.formatVersion).toBe(PROPOSAL_WEIGHT_FILL_FORMAT_VERSION);
    const change = proposal.changes.find((c) => c.field === 'weightFill');
    expect(change).toMatchObject({
      kind: 'update',
      entityId: 'S1',
      from: null,
      to: false,
    });
  });

  it('a weight alone keeps the child layout version', () => {
    const proposal = build(base, setChildLayout(base, 'S1', { weight: 2 }));
    expect(proposal.formatVersion).toBe(PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION);
  });

  it('a created marking that carries it writes the new version', () => {
    const made = createMarking(base, {
      id: 'S2',
      containerId: 'c1',
      rect: { x: 150, y: 30, width: 100, height: 60 },
    });
    const carrying = setChildLayout(made, 'S2', { weight: 1, weightFill: false });
    const proposal = build(base, carrying);
    expect(proposal.formatVersion).toBe(PROPOSAL_WEIGHT_FILL_FORMAT_VERSION);
    const create = proposal.changes.find(
      (c) => c.entity === 'marking' && c.kind === 'create',
    );
    expect(create?.to).toMatchObject({ id: 'S2', weightFill: false });
  });

  it('accepting applies it and null clears it', () => {
    const set = setChildLayout(base, 'S1', { weight: 1, weightFill: false });
    expect(s1(accept(base, build(base, set))).weightFill).toBe(false);
    const cleared = setChildLayout(set, 'S1', { weightFill: null });
    const back = accept(set, build(set, cleared));
    expect('weightFill' in s1(back)).toBe(false);
    expect(s1(back).weight).toBe(1);
  });

  it('a revision never goes down', () => {
    expect(proposalFormatVersionFor([], 5, PROPOSAL_WEIGHT_FILL_FORMAT_VERSION)).toBe(
      PROPOSAL_WEIGHT_FILL_FORMAT_VERSION,
    );
  });

  it('an earlier file that carries it is refused', () => {
    const proposal = build(base, setChildLayout(base, 'S1', { weightFill: false }));
    const text = serializeProposal(proposal);
    const parsed = parseProposalText(text);
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
    const raw = JSON.parse(text) as { formatVersion: number };
    raw.formatVersion = PROPOSAL_WEIGHT_FILL_FORMAT_VERSION - 1;
    expect(parseProposalText(JSON.stringify(raw)).ok).toBe(false);
  });

  it('the review lists it as a change of the marking', () => {
    const proposal = build(base, setChildLayout(base, 'S1', { weightFill: false }));
    const item = reviewTree(proposal, base).root.children[0]?.children[0];
    expect(item?.id).toBe('S1');
    expect(item?.changeIds).toHaveLength(1);
  });
});
