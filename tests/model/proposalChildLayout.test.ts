// The marking's own layout keys in a proposal (stage #5491, A1): fields compared like `decorative`, carried by the whole
// marking of a creation or removal, and `formatVersion` 23, written only when a change or a created marking carries a
// key; an earlier file with them is refused, and the review lists the change as any marking field.
import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_ANCHOR_FORMAT_VERSION,
  PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION,
  PROPOSAL_FORMAT_VERSIONS,
  PROPOSAL_FORMAT_VERSION,
  PROPOSAL_MERGE_FORMAT_VERSION,
  addBackgroundContainer,
  applyAccepted,
  buildMergeProposal,
  buildProposal,
  createMarking,
  decide,
  parseProposalText,
  proposalFormatVersionFor,
  reviewTree,
  serializeProposal,
  setChildLayout,
  usesChildLayout,
  type Project,
  type Proposal,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';

const AT = '2026-12-20T10:00:00.000Z';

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
  buildProposal(from, after, { title: 'Child layout', createdAt: AT });

function accept(from: Project, proposal: Proposal): Project {
  const tree = reviewTree(proposal, from);
  const decided = decide(proposal, tree, { level: 'proposal', id: null }, 'accepted', AT);
  if (!decided.ok) throw new Error(decided.reason);
  const applied = applyAccepted(from, { ...proposal, decisions: decided.decisions }, AT);
  if (!applied.ok) throw new Error('blocked');
  return applied.project;
}

const s1 = (p: Project) => p.markings.find((m) => m.id === 'S1')!;

describe('proposal with the marking’s own layout', () => {
  it('without the keys the proposal keeps its version and 23 is a readable version', () => {
    const proposal = build(base, base);
    expect(proposal.formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    expect(usesChildLayout(proposal.changes)).toBe(false);
    expect(PROPOSAL_FORMAT_VERSIONS).toContain(PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION);
  });

  it('a field change writes the new version and is one change per key', () => {
    const after = setChildLayout(base, 'S1', { weight: 2, align: 'center' });
    const proposal = build(base, after);
    expect(proposal.formatVersion).toBe(PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION);
    const changes = proposal.changes.filter((c) => c.entity === 'marking');
    expect(changes.map((c) => c.field).sort()).toEqual(['align', 'weight']);
    expect(changes.find((c) => c.field === 'weight')).toMatchObject({
      kind: 'update',
      entityId: 'S1',
      from: null,
      to: 2,
    });
  });

  it('a created marking that carries a key writes the new version, and one without does not', () => {
    const plain = createMarking(base, {
      id: 'S2',
      containerId: 'c1',
      rect: { x: 150, y: 30, width: 100, height: 60 },
    });
    expect(build(base, plain).formatVersion).toBe(PROPOSAL_FORMAT_VERSION);
    const carrying = setChildLayout(plain, 'S2', { span: 2 });
    const proposal = build(base, carrying);
    expect(proposal.formatVersion).toBe(PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION);
    const create = proposal.changes.find(
      (c) => c.entity === 'marking' && c.kind === 'create',
    );
    expect(create?.to).toMatchObject({ id: 'S2', span: 2 });
  });

  it('accepting applies the keys, and null clears one', () => {
    const set = setChildLayout(base, 'S1', { weight: 2, justify: 'end' });
    const applied = accept(base, build(base, set));
    expect(s1(applied).weight).toBe(2);
    expect(s1(applied).justify).toBe('end');
    const cleared = setChildLayout(set, 'S1', { weight: null });
    const back = accept(set, build(set, cleared));
    expect('weight' in s1(back)).toBe(false);
    expect(s1(back).justify).toBe('end');
  });

  it('a revision never goes down', () => {
    expect(proposalFormatVersionFor([], 5, PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION)).toBe(
      PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION,
    );
  });

  it('round trip keeps the version, and an earlier file with the keys is refused', () => {
    const proposal = build(base, setChildLayout(base, 'S1', { align: 'stretch' }));
    const text = serializeProposal(proposal);
    const parsed = parseProposalText(text);
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
    const raw = JSON.parse(text) as { formatVersion: number };
    raw.formatVersion = 22;
    const refused = parseProposalText(JSON.stringify(raw));
    expect(refused.ok).toBe(false);
  });

  it('the review lists each key as a change of the marking', () => {
    const proposal = build(
      base,
      setChildLayout(base, 'S1', { span: 3, justify: 'center' }),
    );
    const tree = reviewTree(proposal, base);
    const item = tree.root.children[0]?.children[0];
    expect(item?.id).toBe('S1');
    expect(item?.changeIds).toHaveLength(2);
  });
});

// An `anchor` value has its own `align` (stage #5702, A1): only a whole marking is read for the child-layout keys.
describe('an aligned anchor is not the child’s own layout', () => {
  const change = {
    id: 'c1',
    kind: 'update' as const,
    entity: 'marking' as const,
    entityId: 'S1',
    imageId: 'c1',
    markingId: 'S1',
    field: 'anchor',
    from: null,
    to: { to: 'm1', side: 'end', align: 'center' },
    requires: [],
  };

  it('asks for the anchor’s version, not the child layout’s', () => {
    expect(proposalFormatVersionFor([change], 4)).toBe(PROPOSAL_ANCHOR_FORMAT_VERSION);
    expect(usesChildLayout([change])).toBe(false);
  });

  it('is read in a formatVersion 20 file with no issue', () => {
    const file = {
      ...build(base, setChildLayout(base, 'S1', { align: 'stretch' })),
      formatVersion: 20,
      changes: [change],
    };
    const parsed = parseProposalText(JSON.stringify(file));
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
  });

  it('keeps the merge proposal at the merge version', () => {
    const proposal = buildMergeProposal(
      { project: base, conflicts: [change], kept: [] },
      { id: 'MERGE1', createdAt: AT },
    );
    expect(proposal.formatVersion).toBe(PROPOSAL_MERGE_FORMAT_VERSION);
  });
});
