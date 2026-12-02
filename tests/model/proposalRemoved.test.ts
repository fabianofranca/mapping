import { describe, expect, it } from 'vitest';
import {
  liveRemovals,
  projectIndex,
  removeContainer,
  removeMarking,
  withRemovedItems,
} from '../../src/model';
import { sampleProject } from './fixtures';
import { decided, propose } from './proposalFixtures';

describe('liveRemovals', () => {
  it('lists the removed markings and containers that are neither rejected nor applied', () => {
    const base = sampleProject();
    const proposal = propose(base, removeContainer(removeMarking(base, 'M3'), 'I2'));
    const live = liveRemovals(proposal);
    expect([...live.markings]).toContain('M3');
    expect([...live.containers]).toEqual(['I2']);
    // Only a marking removal: no container is listed.
    const onlyMarking = propose(base, removeMarking(base, 'M3'));
    expect(liveRemovals(onlyMarking).containers.size).toBe(0);
  });

  it('leaves out a rejected removal and an applied one', () => {
    const base = sampleProject();
    const after = removeMarking(base, 'M3');
    const proposal = propose(base, after);
    const rejected = decided(proposal, base, { level: 'item', id: 'M3' }, 'rejected');
    expect(liveRemovals(rejected).markings.has('M3')).toBe(false);
    const change = proposal.changes.find(
      (c) => c.entityId === 'M3' && c.kind === 'remove',
    );
    expect(change).toBeDefined();
    const applied = {
      ...proposal,
      applied: { [change?.id ?? '']: { at: '2026-10-09T13:00:00.000Z' } },
    };
    expect(liveRemovals(applied).markings.has('M3')).toBe(false);
  });
});

describe('withRemovedItems', () => {
  it('adds a removed marking under its parent when the parent stays', () => {
    const base = sampleProject();
    const after = removeMarking(base, 'M3');
    const proposal = propose(base, after);
    const { project, removed } = withRemovedItems(after, base, liveRemovals(proposal));
    const m3 = projectIndex(project).markings.get('M3');
    expect(m3?.parentId).toBe('M2');
    expect([...removed]).toEqual(['marking:M3']);
    expect(
      projectIndex(project)
        .children.get('M2')
        ?.map((m) => m.id),
    ).toEqual(['M3']);
  });

  it('keeps the removed descendants under the removed marking, which joins the roots', () => {
    const base = sampleProject();
    const after = removeMarking(base, 'M1');
    const proposal = propose(base, after);
    const { project, removed } = withRemovedItems(after, base, liveRemovals(proposal));
    const index = projectIndex(project);
    expect(index.markings.get('M1')?.parentId).toBeNull();
    expect(index.markings.get('M2')?.parentId).toBe('M1');
    expect(removed.has('marking:M1')).toBe(true);
    // Its annotations come along (the Tree names a typed marking by its type).
    expect(project.annotations.some((a) => a.id === 'A1' && a.markingId === 'M1')).toBe(
      true,
    );
    expect(index.children.get(null)?.map((m) => m.id)).toContain('M1');
    // The shown project is not mutated.
    expect(projectIndex(after).markings.has('M1')).toBe(false);
  });

  it('adds a removed container after the others', () => {
    const base = sampleProject();
    const after = removeContainer(base, 'I2');
    const proposal = propose(base, after);
    const { project, removed } = withRemovedItems(after, base, liveRemovals(proposal));
    expect(project.containers.map((c) => c.id)).toEqual(['I1', 'I2']);
    expect(removed.has('image:I2')).toBe(true);
    expect(projectIndex(project).markings.has('M4')).toBe(true);
  });

  it('returns the shown project itself when nothing is removed', () => {
    const base = sampleProject();
    const proposal = propose(base, removeMarking(base, 'M3'));
    const rejected = decided(proposal, base, { level: 'item', id: 'M3' }, 'rejected');
    const result = withRemovedItems(base, base, liveRemovals(rejected));
    expect(result.project).toBe(base);
    expect(result.removed.size).toBe(0);
  });
});
