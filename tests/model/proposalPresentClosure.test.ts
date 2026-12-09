// Rejecting a creation whose dependent is a creation already present in the project (a conflict): the
// present one is rejected along, but the rejection does not go on through it to what cites it, because
// rejecting a present creation keeps the entity, so its own dependents still have what they cite.
import { describe, expect, it } from 'vitest';
import { addAnnotation, addContainer, createMarking, reviewTree } from '../../src/model';
import { emptyProject } from './fixtures';
import { changeOf, decided, propose, stateOf } from './proposalFixtures';

describe('rejection closure and present creations', () => {
  it('does not cross a present creation reached as a dependent', () => {
    let base = emptyProject();
    base = addContainer(base, {
      id: 'I0',
      file: 'images/old.png',
      width: 400,
      height: 300,
    });
    // The project already holds the marking `LBL` (made after the proposal was written).
    const current = createMarking(base, {
      id: 'LBL',
      containerId: 'I0',
      name: 'Label',
      rect: { x: 10, y: 10, width: 50, height: 20 },
    });
    let after = addContainer(base, {
      id: 'SC',
      file: 'images/screen.png',
      width: 400,
      height: 300,
    });
    after = createMarking(after, {
      id: 'LBL',
      containerId: 'SC',
      name: 'Label',
      rect: { x: 10, y: 10, width: 50, height: 20 },
    });
    after = addAnnotation(after, { id: 'A-LBL', markingId: 'LBL', layerId: 'L1' });
    let proposal = propose(base, after);
    const image = changeOf(proposal, 'image', 'SC');
    const marking = changeOf(proposal, 'marking', 'LBL');
    const annotation = changeOf(proposal, 'annotation', 'A-LBL');
    expect(reviewTree(proposal, current).present.has(marking.id)).toBe(true);
    proposal = decided(proposal, current, { level: 'change', id: image.id }, 'rejected');
    expect(stateOf(proposal, marking.id)).toBe('rejected');
    expect(stateOf(proposal, annotation.id)).toBeNull();
  });
});
