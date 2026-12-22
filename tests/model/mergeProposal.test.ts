import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_STYLES_FORMAT_VERSION,
  addPerspective,
  PROPOSAL_ID_RE,
  buildMergeProposal,
  copiedImageName,
  mergeProjects,
  mergeProposalId,
  packageFoldersOf,
  wantsFiles,
  withAgreedPacks,
  type Change,
  type MergeSides,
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
    // A conflict on custom columns needs 20 (the reader refuses a `columns.<key>` field below it).
    const columns = {
      ...change,
      id: 'c3',
      kind: 'update' as const,
      entity: 'style' as const,
      field: 'columns.items',
      from: null,
      to: [{ id: 'a', name: 'A', type: 'string' }],
    };
    const withColumns = buildMergeProposal(
      { ...result, conflicts: [...result.conflicts, change, columns] },
      { id: 'MERGE7', createdAt: AT },
    );
    expect(withColumns.formatVersion).toBe(20);
  });

  it('writes formatVersion 23 for a conflict on a marking’s child layout and reads it back', () => {
    const { result } = merged();
    const layout = {
      ...result.conflicts[0]!,
      id: 'c9',
      kind: 'update' as const,
      entity: 'marking' as const,
      entityId: 'M4',
      field: 'align',
      from: null,
      to: 'end',
    } as Change;
    const p = buildMergeProposal(
      { ...result, conflicts: [layout] },
      { id: 'MERGE8', createdAt: AT },
    );
    expect(p.formatVersion).toBe(23);
    expect(parseProposalText(serializeProposal(p)).ok).toBe(true);
  });

  it('writes formatVersion 20 for a conflict on a tag and reads it back with no issue', () => {
    const { result } = merged();
    const tag = {
      ...result.conflicts[0]!,
      id: 'c1',
      kind: 'update' as const,
      entity: 'tag' as const,
      entityId: 'T1',
      imageId: null,
      markingId: null,
      field: 'name',
      from: 'Ours',
      to: 'Theirs',
    } as Change;
    const p = buildMergeProposal(
      { ...result, conflicts: [tag] },
      { id: 'MERGE9', createdAt: AT },
    );
    expect(p.formatVersion).toBe(20);
    const back = parseProposalText(serializeProposal(p));
    expect(back.ok ? [] : back.errors).toEqual([]);
  });
});

describe('merge driver helpers', () => {
  it('copiedImageName keeps the stem and extension and adds the container id', () => {
    expect(copiedImageName('images/a.png', 'I2')).toBe('images/a-I2.png');
    expect(copiedImageName('dir/with.dots/name.tar.png', 'I2')).toBe(
      'images/name.tar-I2.png',
    );
    expect(copiedImageName('noext', 'I2')).toBe('images/noext-I2');
    expect(copiedImageName('images/.hidden', 'I2')).toBe('images/.hidden-I2');
    expect(copiedImageName('.png', 'I2')).toBe('images/.png-I2');
  });

  it('packageFoldersOf lists the package folders of non-removed specialization changes', () => {
    const change = (kind: string, entity: string, file: unknown): Change =>
      ({ entity, kind, entityId: 'x', to: { file } }) as unknown as Change;
    const folders = packageFoldersOf([
      change('create', 'specialization', 'specs/lib/spec.json'),
      change('update', 'specialization', 'specs/lib/other.json'),
      change('remove', 'specialization', 'specs/gone/spec.json'),
      change('create', 'image', 'images/a.png'),
      change('create', 'specialization', 7),
    ]);
    expect(folders).toEqual(['specs/lib']);
  });

  it('wantsFiles is true when something a proposal could carry was kept', () => {
    const kept = (entity: string): MergeResult =>
      ({ kept: [{ entity, id: 'x', field: null }] }) as unknown as MergeResult;
    expect(wantsFiles(kept('image'))).toBe(true);
    expect(wantsFiles(kept('specialization'))).toBe(true);
    expect(wantsFiles(kept('iconPack'))).toBe(true);
    expect(wantsFiles(kept('marking'))).toBe(false);
  });

  it('withAgreedPacks blanks a pack with no content on one side on all three', () => {
    const base = sampleProject();
    const pack = (icons: unknown) => ({ id: 'p', file: 'icons/p.json', icons }) as never;
    const sides: MergeSides = {
      base: { ...base, iconPacks: [pack({ name: 'x' })] },
      ours: { ...base, iconPacks: [pack({ name: 'x' })] },
      theirs: { ...base, iconPacks: [pack(null)] },
    };
    const agreed = withAgreedPacks(sides);
    for (const side of ['base', 'ours', 'theirs'] as const)
      expect(agreed[side].iconPacks?.[0]?.icons).toBeNull();
    const known: MergeSides = { base: sides.base, ours: sides.base, theirs: sides.base };
    expect(withAgreedPacks(known)).toBe(known);
  });

  it('mergeProposalId stamps the UTC time and takes the suffix', () => {
    const id = mergeProposalId(new Date('2026-03-04T05:06:07.890Z'), 'ab12');
    expect(id).toBe('merge-20260304-050607-ab12');
    expect(PROPOSAL_ID_RE.test(id)).toBe(true);
  });
});
