import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_STYLES_FORMAT_VERSION,
  addPerspective,
  buildMergeProposal,
  mergeProjects,
  parseProposalText,
  PROPOSAL_MERGE_FORMAT_VERSION,
  renameMarking,
  renamePerspective,
  serializeProposal,
  type MergeResult,
  type Project,
} from '../../src/model';
import { AT } from './proposalFixtures';
import { expectValid, sampleProject } from './fixtures';

// The merge proposal (stage #3220, MG2): `buildMergeProposal(result, args)` turns the result of
// `mergeProjects` into a proposal with the `merge` marker (decision 14), written in the proposal
// `formatVersion` that carries it (decision 15) and read back unchanged.

function merged(): { base: Project; result: MergeResult } {
  const base = expectValid(
    addPerspective(sampleProject(), {
      id: 'P1',
      name: 'Original',
      items: [],
    }),
  );
  const ours = renamePerspective(renameMarking(base, 'M4', 'Ours'), 'P1', 'Ours');
  const theirs = renamePerspective(renameMarking(base, 'M4', 'Theirs'), 'P1', 'Theirs');
  const result = mergeProjects(base, ours, theirs);
  if ('refused' in result) throw new Error('merge refused');
  return { base, result };
}

describe('buildMergeProposal', () => {
  it('builds the proposal of decision 14 from the conflicts and the kept items', () => {
    const { result } = merged();
    expect(result.conflicts).toHaveLength(1);
    expect(result.kept).toEqual([{ entity: 'perspective', id: 'P1', field: null }]);
    const p = buildMergeProposal(result, { id: 'MERGE1', createdAt: AT });
    expect(p).toMatchObject({
      format: 'mapping-proposal',
      formatVersion: PROPOSAL_MERGE_FORMAT_VERSION,
      id: 'MERGE1',
      title: 'Merge of mapping.json: 1 conflicting changes',
      origin: 'git merge',
      author: null,
      createdAt: AT,
      baseRevision: result.project.revision,
      supersedes: null,
      status: 'open',
      revision: 0,
      operations: [],
      decisions: {},
      notes: [],
      applied: {},
      merge: { kept: [{ entity: 'perspective', id: 'P1', field: null }] },
    });
    expect(p.changes).toEqual(result.conflicts);
    expect(p.changes.map((c) => c.id)).toEqual(['c1']);
    expect(p.description).toContain('perspective');
    expect(p.description).toContain('P1');
  });

  it('the description lists the kept items one per line, in plain English', () => {
    const { result } = merged();
    const p = buildMergeProposal(
      {
        ...result,
        kept: [
          { entity: 'perspective', id: 'P1', field: null },
          { entity: 'image', id: 'I2', field: 'file' },
          { entity: 'projectInfo', id: 'name', field: null },
        ],
      },
      { id: 'MERGE2', createdAt: AT },
    );
    expect(p.description?.split('\n')).toHaveLength(3);
    expect(p.description).toContain('I2');
    expect(p.description).toContain('file');
  });

  it('without kept items the description is null and the marker still exists', () => {
    const { result } = merged();
    const p = buildMergeProposal(
      { ...result, kept: [] },
      { id: 'MERGE3', createdAt: AT },
    );
    expect(p.description).toBeNull();
    expect(p.merge).toEqual({ kept: [] });
  });

  it('round trip: serializeProposal → parseProposalText keeps the marker and the version', () => {
    const { result } = merged();
    const p = buildMergeProposal(result, { id: 'MERGE4', createdAt: AT });
    const text = serializeProposal(p);
    expect(JSON.parse(text).merge).toEqual({
      kept: [{ entity: 'perspective', id: 'P1', field: null }],
    });
    const back = parseProposalText(text);
    if (!back.ok) throw new Error(back.errors.join('; '));
    expect(back.proposal).toEqual(p);
    expect(serializeProposal(back.proposal)).toBe(text);
  });

  it('writes formatVersion 16 with no style, icon pack or annotation style, and 18 with one', () => {
    const { result } = merged();
    const plain = buildMergeProposal(result, { id: 'MERGE5', createdAt: AT });
    expect(plain.formatVersion).toBe(16);
    const change = {
      id: 'c2',
      kind: 'create' as const,
      entity: 'style' as const,
      entityId: 'S1',
      imageId: null,
      markingId: null,
      field: null,
      from: null,
      to: { id: 'S1', name: 'New', type: { specId: 'x', typeId: 'y' }, values: {} },
    };
    const styled = buildMergeProposal(
      { ...result, conflicts: [...result.conflicts, change] },
      { id: 'MERGE6', createdAt: AT },
    );
    expect(styled.formatVersion).toBe(PROPOSAL_STYLES_FORMAT_VERSION);
    expect(styled.formatVersion).toBe(18);
    expect(styled.merge).toBeDefined();
  });
});
