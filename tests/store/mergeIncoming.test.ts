import { describe, expect, it, vi } from 'vitest';
import {
  computeChanges,
  createMarking,
  renameMarking,
  setMarkingRect,
} from '../../src/model';
import {
  incomingChanges,
  incomingReviewProposal,
  readIncoming,
} from '../../src/store/mergeIncoming';
import { isMergeProposal } from '../../src/ui/review/mergeText';
import { sampleProject } from '../model/fixtures';

// What enters a merge without a conflict (stage #5229, RV8, D30, D31): HEAD against the merged
// project, minus the conflicts, in memory. Nothing is written.

const head = sampleProject();
const added = createMarking(head, {
  id: 'M9',
  containerId: 'I2',
  rect: { x: 200, y: 200, width: 100, height: 100 },
  name: 'New',
});

describe('incomingChanges', () => {
  it('is HEAD against the merged project, with ids that never clash with the conflicts', () => {
    const changes = incomingChanges(head, added, null);
    expect(changes).toHaveLength(computeChanges(head, added).length);
    expect(changes[0]).toMatchObject({
      kind: 'create',
      entity: 'marking',
      entityId: 'M9',
    });
    expect(changes.every((c) => c.id.startsWith('in-'))).toBe(true);
  });

  it('is empty when the merge brings nothing in', () => {
    expect(incomingChanges(head, head, null)).toEqual([]);
  });

  it('takes out what the conflicts already cover', () => {
    const renamed = renameMarking(added, 'M1', 'Theirs');
    const conflicts = {
      changes: computeChanges(head, renameMarking(head, 'M1', 'Theirs')),
    };
    expect(conflicts.changes.length).toBeGreaterThan(0);
    const changes = incomingChanges(head, renamed, conflicts);
    expect(changes.some((c) => c.entityId === 'M1')).toBe(false);
    expect(changes.some((c) => c.entityId === 'M9')).toBe(true);
  });

  it('keeps what comes in on another field of an entity a conflict covers', () => {
    const conflicts = {
      changes: computeChanges(head, renameMarking(head, 'M1', 'Theirs')),
    };
    const rect = { x: 1100, y: 1100, width: 900, height: 900 };
    const merged = setMarkingRect(renameMarking(head, 'M1', 'Theirs'), 'M1', rect);
    const changes = incomingChanges(head, merged, conflicts);
    expect(changes.some((c) => c.entityId === 'M1' && c.field === 'name')).toBe(false);
    expect(changes.some((c) => c.entityId === 'M1' && c.field === 'rect')).toBe(true);
  });

  it('changes neither project', () => {
    const before = JSON.stringify([head, added]);
    incomingChanges(head, added, null);
    expect(JSON.stringify([head, added])).toBe(before);
  });
});

describe('readIncoming', () => {
  it('reads HEAD through the history and returns the project it read with the changes', async () => {
    const history = { readHeadProject: vi.fn().mockResolvedValue(head) };
    const out = await readIncoming(history, added, null);
    expect(history.readHeadProject).toHaveBeenCalledTimes(1);
    expect(out?.head).toBe(head);
    expect(out?.changes.some((c) => c.entityId === 'M9')).toBe(true);
  });

  it('is null when HEAD cannot be read', async () => {
    const history = { readHeadProject: vi.fn().mockResolvedValue(null) };
    expect(await readIncoming(history, added, null)).toBeNull();
  });
});

describe('incomingReviewProposal', () => {
  it('is an open merge proposal with no change, to show and never to write', () => {
    const p = incomingReviewProposal(added, {
      title: 'Merge of feature/x',
      createdAt: '2026-12-01T10:00:00.000Z',
    });
    expect(p.status).toBe('open');
    expect(p.changes).toEqual([]);
    expect(isMergeProposal(p)).toBe(true);
    expect(p.merge?.kept).toEqual([]);
    expect(p.title).toBe('Merge of feature/x');
  });
});
