// Phase CL1 (#4699, finding 1.5 of the #4525 round, R12.56a): a proposal made against the old `notas`
// copy (update_specialization + a screen + a `notes/text` annotation) is reviewed in a project that
// already opened at `notes` 8 (the update on open). Rejecting the Project group keeps the accepted
// marking's annotation.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_LIBRARY } from '../../libraries/notes';
import {
  addContainer,
  addTypedAnnotation,
  applyAccepted,
  applySpecialization,
  createMarking,
  parseSpecText,
  reviewTree,
  setFieldValue,
  updateBundledLibrary,
  validateAccepted,
  type Project,
  type Proposal,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { decided, propose } from './proposalFixtures';

function v4Project(): Project {
  const parsed = parseSpecText(
    readFileSync(join(__dirname, 'fixtures', 'notas-v4.spec.json'), 'utf8'),
  );
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return applySpecialization(emptyProject(), parsed.spec, {
    newId: () => 'LN',
    packageSpecName: 'notas.spec.json',
  });
}

function upgraded(p: Project): Project {
  const updated = updateBundledLibrary(p, NOTES_LIBRARY, { newId: () => 'LN2' });
  if (updated === null) throw new Error('nothing to update');
  return updated.project;
}

function scenario(): { current: Project; proposal: Proposal } {
  const base = v4Project();
  let after = upgraded(base);
  after = addContainer(after, {
    id: 'SC',
    file: 'images/screen.png',
    width: 400,
    height: 300,
  });
  after = createMarking(after, {
    id: 'LBL',
    containerId: 'SC',
    name: 'Label',
    rect: { x: 154, y: 142, width: 92, height: 17 },
  });
  const layerId = after.layers.find((l) => l.spec?.specId === 'notes')!.id;
  after = addTypedAnnotation(after, {
    id: 'A-LBL',
    markingId: 'LBL',
    layerId,
    type: { specId: 'notes', typeId: 'text' },
  });
  after = setFieldValue(after, 'A-LBL', 'text', 'From the MCP');
  return { current: upgraded(base), proposal: propose(base, after) };
}

describe('R12.56a: the proposal against the old copy, Project group rejected', () => {
  it('the applied Label keeps its notes/text annotation', () => {
    const { current } = scenario();
    let { proposal } = scenario();
    proposal = decided(proposal, current, { level: 'proposal', id: null }, 'accepted');
    // Accepting everything is blocked: the update and the rename no longer fit the already updated project.
    expect(validateAccepted(current, proposal).ok).toBe(false);
    proposal = decided(proposal, current, { level: 'project', id: null }, 'rejected');
    const annotationChange = proposal.changes.find((c) => c.entity === 'annotation')!;
    expect(proposal.decisions[annotationChange.id]?.state).toBe('accepted');
    const result = applyAccepted(current, proposal, '2026-10-09T14:00:00.000Z');
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    // The Screen, the Label and the Label's annotation (before: 2, the annotation was rejected along).
    expect(result.applied).toHaveLength(3);
    expect(result.project.markings.find((m) => m.id === 'LBL')).toBeDefined();
    const ann = result.project.annotations.filter((a) => a.markingId === 'LBL');
    expect(ann).toHaveLength(1);
    expect(ann[0]!.values).toMatchObject({ text: 'From the MCP' });
  });

  it('accepting the Label item afterwards does not accept the rejected present creation again', () => {
    const { current, proposal: fresh } = scenario();
    let proposal = decided(fresh, current, { level: 'project', id: null }, 'rejected');
    const labelItem = reviewTree(proposal, current).nodes.get('item:LBL');
    expect(labelItem).toBeDefined();
    const tree = reviewTree(proposal, current);
    const present = [...tree.present];
    expect(present.length).toBeGreaterThan(0);
    for (const id of present) expect(proposal.decisions[id]?.state).toBe('rejected');
    proposal = decided(proposal, current, { level: 'item', id: 'LBL' }, 'accepted');
    for (const id of present) expect(proposal.decisions[id]?.state).toBe('rejected');
    expect(validateAccepted(current, proposal).ok).toBe(true);
  });
});
