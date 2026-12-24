// A pending proposal that writes a name a migration renamed (stage #5789, decisions 24 and 26).
import { describe, expect, it } from 'vitest';
import { NOTES_ID } from '../../libraries/notes';
import {
  addTypedAnnotation,
  applySpecialization,
  changeStatus,
  createMarking,
  renamedFieldKey,
  renamedTypeId,
  setFieldValue,
  validateAccepted,
  type Change,
  type Project,
  type Proposal,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { AT, changeOf, propose } from './proposalFixtures';
import {
  addNote,
  base13,
  loadSpec,
  oldNamesProposal,
  update14,
} from './renamedProposalFixtures';

const accepted = (p: Proposal): Proposal => ({
  ...p,
  decisions: Object.fromEntries(
    p.changes.map((c) => [c.id, { state: 'accepted' as const, at: AT }]),
  ),
});

const renamedOf = (p: Proposal, c: Change, project: Project) =>
  changeStatus(p, c, project).renamed;

const refused = (project: Project, p: Proposal) =>
  validateAccepted(project, accepted(p))
    .issues.filter((i) => i.code === 'field-mismatch')
    .flatMap((i) => i.changeIds);

const CARD = { kind: 'field', from: 'card', to: 'noteType' };

describe('a proposal made against notes 13, reviewed at notes 14', () => {
  const base = base13();
  const current = update14(base);
  const proposal = oldNamesProposal(base);

  it.each([
    ['the creation of a note', () => changeOf(proposal, 'annotation', 'A1')],
    ['the update of values.card', () => changeOf(proposal, 'annotation', 'A0')],
    ['the creation of a type style', () => changeOf(proposal, 'style', 'S1')],
  ])('%s is in conflict, says the new name and is not applied', (_name, change) => {
    const c = change();
    expect(changeStatus(proposal, c, current).conflict).toBe(true);
    expect(renamedOf(proposal, c, current)).toMatchObject(CARD);
    expect(refused(current, proposal)).toContain(c.id);
  });

  it('a creation with the old type id is in conflict', () => {
    const creation = changeOf(proposal, 'annotation', 'A1');
    const to = creation.to as Record<string, unknown>;
    const old: Change = {
      ...creation,
      to: { ...to, type: { specId: NOTES_ID, typeId: 'nota' }, values: {} },
    };
    const p = {
      ...proposal,
      changes: proposal.changes.map((c) => (c.id === old.id ? old : c)),
    };
    expect(renamedOf(p, old, current)).toMatchObject({
      kind: 'type',
      from: 'nota',
      to: 'note',
    });
    expect(changeStatus(p, old, current).conflict).toBe(true);
    expect(refused(current, p)).toContain(old.id);
  });

  it('the same proposal reads as before while the project is still at notes 13', () => {
    for (const c of proposal.changes) {
      expect(changeStatus(proposal, c, base).conflict).toBe(false);
      expect(renamedOf(proposal, c, base)).toBeUndefined();
    }
    expect(validateAccepted(base, accepted(proposal)).ok).toBe(true);
  });

  it('a change with the new names is not in conflict', () => {
    let after = setFieldValue(current, 'A0', 'noteType', 'sticky');
    after = setFieldValue(
      addNote(after, 'A2', 'M2', 520),
      'A2',
      'noteType',
      'compact card',
    );
    const p = propose(current, after);
    for (const c of p.changes) expect(renamedOf(p, c, current)).toBeUndefined();
    expect(validateAccepted(current, accepted(p)).ok).toBe(true);
  });

  it('clearing the old key writes nothing and is not in conflict by its name', () => {
    const clear = { ...changeOf(proposal, 'annotation', 'A0'), to: null };
    expect(renamedOf(proposal, clear, current)).toBeUndefined();
  });
});

/** A library whose type `memo` became `post` then `card`, and its field `a` became `b` then `c`. */
function chained(version: number): Spec {
  const names = [
    ['memo', 'a'],
    ['post', 'b'],
    ['card', 'c'],
  ];
  const [type, field] = names[version - 1]!;
  const migrations = [];
  for (let from = 1; from < version; from++) {
    const [oldType, oldField] = names[from - 1]!;
    const [newType, newField] = names[from]!;
    migrations.push({
      from,
      to: from + 1,
      steps: [
        { op: 'rename-type', from: oldType, to: newType },
        { op: 'rename-field', type: newType, from: oldField, to: newField },
      ],
    });
  }
  // The reader checks each step against the last version, so the chain is added after reading.
  const parsed = loadSpec(
    JSON.stringify({
      format: 'mapping-spec',
      formatVersion: 4,
      id: 'chain',
      name: 'Chain',
      version,
      layers: [
        {
          id: 'main',
          name: 'Main',
          color: '#336699',
          annotationTypes: [
            {
              id: type,
              name: 'Thing',
              fields: [
                { key: field, label: 'Field', type: 'string' },
                { key: 'other', type: 'string' },
              ],
            },
          ],
        },
      ],
    }),
  );
  return { ...parsed, migrations: migrations as Spec['migrations'] };
}

describe('two chained renames', () => {
  const spec = chained(3);

  it('answers the current name of each old one', () => {
    expect(renamedTypeId(spec, 'memo')).toBe('card');
    expect(renamedTypeId(spec, 'post')).toBe('card');
    expect(renamedFieldKey(spec, 'card', 'a')).toBe('c');
    expect(renamedFieldKey(spec, 'card', 'b')).toBe('c');
  });

  it('a name declared today is never old, and an unrenamed key has no new name', () => {
    expect(renamedTypeId(spec, 'card')).toBeNull();
    expect(renamedFieldKey(spec, 'card', 'c')).toBeNull();
    expect(renamedFieldKey(spec, 'card', 'other')).toBeNull();
    expect(renamedFieldKey(spec, 'card', 'ghost')).toBeNull();
    expect(renamedTypeId(spec, 'ghost')).toBeNull();
  });

  it('a creation with an old key of a key no migration renamed behaves as today', () => {
    let p = applySpecialization(emptyProject(), spec, { newId: () => 'LC' });
    const base = p;
    p = createMarking(p, {
      id: 'M1',
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
      floating: true,
    });
    p = addTypedAnnotation(p, {
      id: 'A1',
      markingId: 'M1',
      layerId: 'LC',
      type: { specId: 'chain', typeId: 'card' },
    });
    const proposal = propose(base, p);
    const creation = changeOf(proposal, 'annotation', 'A1');
    const to = creation.to as { values: Record<string, unknown> };
    const change: Change = {
      ...creation,
      to: { ...(creation.to as object), values: { ...to.values, ghost: 'x' } },
    };
    expect(renamedOf(proposal, change, base)).toBeUndefined();
  });
});
