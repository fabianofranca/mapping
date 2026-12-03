import { describe, expect, it } from 'vitest';
import {
  createMarking,
  previewProject,
  removeMarking,
  replacementPairs,
  replacementState,
  replacementWarnings,
  validateAccepted,
  type Project,
  type Proposal,
  type Rect,
} from '../../src/model';
import { emptyProject, sampleProject } from './fixtures';
import { decided, propose } from './proposalFixtures';

// The replacement pairs (stage #3206, RV7, decision 11): a live removal and a live creation of
// markings that overlap in one space are one replacement. The rule is geometry only, so it runs in Node.

/** A project with the container `I1` (4000×3000) and the free markings given. */
function withMarkings(markings: Readonly<Record<string, Rect>>): Project {
  let p = sampleProject();
  p = { ...p, markings: [], annotations: [] };
  for (const [id, rect] of Object.entries(markings)) {
    p = createMarking(p, { id, containerId: 'I1', rect, name: id });
  }
  return p;
}

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** Pairs of the proposal that turns `base` into `after`, as `[removed, created]`. */
function pairsOf(base: Project, after: Project, edit?: (p: Proposal) => Proposal) {
  const proposal = edit ? edit(propose(base, after)) : propose(base, after);
  const full = previewProject(base, proposal).project;
  return {
    proposal,
    pairs: replacementPairs(proposal, base, full),
    list: replacementPairs(proposal, base, full).pairs.map((x) => [x.removed, x.created]),
  };
}

describe('replacementPairs', () => {
  it('scenario 1: a small marking removed and a bigger one created over the same place pair', () => {
    const base = withMarkings({ Small: rect(100, 100, 50, 50) });
    let after = removeMarking(base, 'Small');
    after = createMarking(after, {
      id: 'Big',
      containerId: 'I1',
      rect: rect(80, 80, 200, 200),
      name: 'Big',
    });
    expect(pairsOf(base, after).list).toEqual([['Small', 'Big']]);
  });

  it('scenario 2: a big marking removed and a smaller one created inside its area pair', () => {
    const base = withMarkings({ Big: rect(100, 100, 400, 300) });
    let after = removeMarking(base, 'Big');
    after = createMarking(after, {
      id: 'Inside',
      containerId: 'I1',
      rect: rect(200, 150, 100, 80),
      name: 'Inside',
    });
    expect(pairsOf(base, after).list).toEqual([['Big', 'Inside']]);
  });

  it('scenario 3: a date-picker replaced by a button inside its area pair', () => {
    const base = withMarkings({ 'date-picker': rect(0, 100, 360, 464) });
    let after = removeMarking(base, 'date-picker');
    after = createMarking(after, {
      id: 'button',
      containerId: 'I1',
      rect: rect(100, 300, 152, 40),
      name: 'Choose date',
    });
    const { pairs } = pairsOf(base, after);
    expect(pairs.pairs).toHaveLength(1);
    // Either side finds the pair.
    expect(pairs.of.get('date-picker')).toBe(pairs.of.get('button'));
  });

  it('only the outermost created marking pairs: a child created inside a created card does not', () => {
    const base = withMarkings({ Old: rect(100, 100, 100, 100) });
    let after = removeMarking(base, 'Old');
    after = createMarking(after, {
      id: 'Card',
      containerId: 'I1',
      rect: rect(50, 50, 300, 300),
      name: 'Card',
    });
    after = createMarking(after, {
      id: 'Child',
      containerId: 'I1',
      rect: rect(110, 110, 80, 80),
      name: 'Child',
    });
    expect(pairsOf(base, after).list).toEqual([['Old', 'Card']]);
  });

  it('only the outermost removed marking pairs: the child that leaves with its parent does not', () => {
    const base = withMarkings({
      Card: rect(50, 50, 300, 300),
      Child: rect(110, 110, 80, 80),
    });
    let after = removeMarking(base, 'Card');
    after = createMarking(after, {
      id: 'New',
      containerId: 'I1',
      rect: rect(100, 100, 100, 100),
      name: 'New',
    });
    expect(pairsOf(base, after).list).toEqual([['Card', 'New']]);
  });

  it('two created over one removed: the larger overlap wins and the other stays unpaired', () => {
    const base = withMarkings({ Old: rect(0, 0, 100, 100) });
    let after = removeMarking(base, 'Old');
    after = createMarking(after, {
      id: 'Half',
      containerId: 'I1',
      rect: rect(50, 0, 100, 100),
      name: 'Half',
    });
    after = createMarking(after, {
      id: 'Full',
      containerId: 'I1',
      rect: rect(0, 0, 100, 100),
      name: 'Full',
    });
    const { list, pairs } = pairsOf(base, after);
    expect(list).toEqual([['Old', 'Full']]);
    expect(pairs.of.has('Half')).toBe(false);
  });

  it('one created over two removed: one to one, the larger overlap wins', () => {
    const base = withMarkings({ A: rect(0, 0, 100, 100), B: rect(100, 0, 100, 100) });
    let after = removeMarking(removeMarking(base, 'A'), 'B');
    after = createMarking(after, {
      id: 'Wide',
      containerId: 'I1',
      rect: rect(-0, 0, 130, 100),
      name: 'Wide',
    });
    const { list } = pairsOf(base, after);
    expect(list).toEqual([['A', 'Wide']]);
  });

  it('different containers do not pair', () => {
    const base = withMarkings({ Old: rect(0, 0, 100, 100) });
    let after = removeMarking(base, 'Old');
    after = createMarking(after, {
      id: 'Elsewhere',
      containerId: 'I2',
      rect: rect(0, 0, 100, 100),
      name: 'Elsewhere',
    });
    expect(pairsOf(base, after).list).toEqual([]);
  });

  it('a canvas removal and a canvas creation on the same page pair', () => {
    let base = emptyProject();
    base = createMarking(base, {
      id: 'Note',
      containerId: null,
      rect: rect(0, 0, 100, 100),
      name: 'Note',
    });
    let after = removeMarking(base, 'Note');
    after = createMarking(after, {
      id: 'Note2',
      containerId: null,
      rect: rect(10, 10, 100, 100),
      name: 'Note2',
    });
    expect(pairsOf(base, after).list).toEqual([['Note', 'Note2']]);
  });

  it('below 50% of the smaller one does not pair; exactly 50% does', () => {
    const base = withMarkings({ Old: rect(0, 0, 100, 100) });
    const swap = (x: number) =>
      createMarking(removeMarking(base, 'Old'), {
        id: 'New',
        containerId: 'I1',
        rect: rect(x, 0, 100, 100),
        name: 'New',
      });
    expect(pairsOf(base, swap(60)).list).toEqual([]);
    expect(pairsOf(base, swap(50)).list).toEqual([['Old', 'New']]);
  });

  it('a decision does not undo a pair, and an applied change does', () => {
    const base = withMarkings({ Old: rect(0, 0, 100, 100) });
    const after = createMarking(removeMarking(base, 'Old'), {
      id: 'New',
      containerId: 'I1',
      rect: rect(0, 0, 100, 100),
      name: 'New',
    });
    const proposal = propose(base, after);
    // The preview ignores the decisions: a rejected creation is still in it.
    const full = previewProject(base, proposal).project;
    const rejected = decided(proposal, base, { level: 'item', id: 'New' }, 'rejected');
    expect(replacementPairs(rejected, base, full).pairs).toHaveLength(1);
    const accepted = decided(proposal, base, { level: 'item', id: 'Old' }, 'accepted');
    expect(replacementPairs(accepted, base, full).pairs).toHaveLength(1);
    const removal = proposal.changes.find(
      (c) => c.entity === 'marking' && c.kind === 'remove' && c.entityId === 'Old',
    );
    const applied: Proposal = {
      ...proposal,
      applied: { [removal?.id ?? '']: { at: '2026-10-09T13:00:00.000Z' } },
    };
    expect(replacementPairs(applied, base, full).pairs).toEqual([]);
  });

  it('containers and arrows do not pair', () => {
    const base = sampleProject();
    const proposal = propose(base, {
      ...base,
      containers: base.containers.filter((c) => c.id !== 'I2'),
      markings: base.markings.filter((m) => m.containerId !== 'I2'),
    });
    expect(replacementPairs(proposal, base, null).pairs).toEqual([]);
  });

  it('the pair carries the changes of both items, in proposal order', () => {
    const base = sampleProject();
    const after = createMarking(removeMarking(base, 'M3'), {
      id: 'M5',
      containerId: 'I1',
      rect: rect(1300, 1250, 50, 50),
      name: 'Nova',
    });
    const proposal = propose(base, after);
    const full = previewProject(base, proposal).project;
    const [pair] = replacementPairs(proposal, base, full).pairs;
    expect(pair).toBeDefined();
    const own = proposal.changes
      .filter((c) => c.markingId === 'M3' || c.markingId === 'M5')
      .map((c) => c.id);
    expect(pair?.changeIds).toEqual(own);
    expect(pair?.changeIds).toContain(pair?.removeChangeId);
    expect(pair?.changeIds).toContain(pair?.createChangeId);
  });
});

describe('replacementState', () => {
  const base = withMarkings({ Old: rect(0, 0, 100, 100) });
  const after = createMarking(removeMarking(base, 'Old'), {
    id: 'New',
    containerId: 'I1',
    rect: rect(0, 0, 100, 100),
    name: 'New',
  });
  const proposal = propose(base, after);
  const full = previewProject(base, proposal).project;
  const pair = replacementPairs(proposal, base, full).pairs[0]!;

  it('reads undecided, accepted, kept and decided separately', () => {
    expect(replacementState(proposal, pair)).toBe('undecided');
    const all = (state: 'accepted' | 'rejected') =>
      ['Old', 'New'].reduce(
        (p, id) => decided(p, base, { level: 'item', id }, state),
        proposal,
      );
    expect(replacementState(all('accepted'), pair)).toBe('accepted');
    expect(replacementState(all('rejected'), pair)).toBe('kept');
    const mixed = decided(
      decided(proposal, base, { level: 'item', id: 'New' }, 'accepted'),
      base,
      { level: 'item', id: 'Old' },
      'rejected',
    );
    expect(replacementState(mixed, pair)).toBe('separate');
  });
});

describe('replacementWarnings', () => {
  // `Hero` stays (its removal is rejected) and `Promo` is created over it: by geometry it becomes
  // a child of `Hero`.
  const base = withMarkings({ Hero: rect(100, 100, 400, 300) });
  const after = createMarking(removeMarking(base, 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: rect(150, 150, 100, 80),
    name: 'Promo',
  });
  const proposal = propose(base, after);
  const full = previewProject(base, proposal).project;
  const pairs = replacementPairs(proposal, base, full);
  const warnings = (p: Proposal) =>
    replacementWarnings(pairs, p, validateAccepted(base, p).project);

  it('warns when the creation is accepted, the removal rejected and the new one ends inside the old', () => {
    const separate = decided(
      decided(proposal, base, { level: 'item', id: 'Promo' }, 'accepted'),
      base,
      { level: 'item', id: 'Hero' },
      'rejected',
    );
    expect(warnings(separate).map((w) => [w.oldId, w.newId])).toEqual([
      ['Hero', 'Promo'],
    ]);
  });

  it('does not warn for a decision of the whole pair', () => {
    const both = (state: 'accepted' | 'rejected') =>
      ['Hero', 'Promo'].reduce(
        (p, id) => decided(p, base, { level: 'item', id }, state),
        proposal,
      );
    expect(warnings(both('accepted'))).toEqual([]);
    expect(warnings(both('rejected'))).toEqual([]);
    expect(warnings(proposal)).toEqual([]);
  });

  it('does not warn when the new marking does not end inside the old one', () => {
    // A created marking beside the removed one that still overlaps it by half.
    const side = withMarkings({ Old: rect(0, 0, 100, 100) });
    const next = createMarking(removeMarking(side, 'Old'), {
      id: 'Next',
      containerId: 'I1',
      rect: rect(50, 0, 100, 100),
      name: 'Next',
    });
    const p = propose(side, next);
    const sidePairs = replacementPairs(p, side, previewProject(side, p).project);
    expect(sidePairs.pairs).toHaveLength(1);
    const separate = decided(
      decided(p, side, { level: 'item', id: 'Next' }, 'accepted'),
      side,
      { level: 'item', id: 'Old' },
      'rejected',
    );
    expect(
      replacementWarnings(sidePairs, separate, validateAccepted(side, separate).project),
    ).toEqual([]);
  });
});
