import { beforeEach, describe, expect, it } from 'vitest';
import { createMarking, removeMarking, type Project, type Rect } from '../../src/model';
import { sampleProject } from '../model/fixtures';
import { propose } from '../model/proposalFixtures';
import { openHarness } from './proposalHarness';

// The derived state of the replacement pairs (stage #3206, RV7, decisions 11 and 13).

beforeEach(() => localStorage.clear());

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

/** `Hero` (400×300) is removed and `Promo` is created inside its area. */
function heroScenario(): { base: Project; after: Project } {
  let base: Project = { ...sampleProject(), markings: [], annotations: [] };
  base = createMarking(base, {
    id: 'Hero',
    containerId: 'I1',
    rect: rect(100, 100, 400, 300),
    name: 'Hero',
  });
  const after = createMarking(removeMarking(base, 'Hero'), {
    id: 'Promo',
    containerId: 'I1',
    rect: rect(150, 150, 100, 80),
    name: 'Promo',
  });
  return { base, after };
}

async function openHero() {
  const { base, after } = heroScenario();
  const harness = await openHarness({
    project: base,
    proposals: [propose(base, after)],
  });
  harness.review.open('P1');
  return harness;
}

describe('review.derived.replacements', () => {
  it('pairs the removed and the created marking, and decisions do not undo the pair', async () => {
    const { review } = await openHero();
    const { pairs, of } = review.derived.replacements.value;
    expect(pairs.map((x) => [x.removed, x.created])).toEqual([['Hero', 'Promo']]);
    expect(of.get('Hero')).toBe(of.get('Promo'));
    await review.decide({ level: 'item', id: 'Promo' }, 'rejected');
    expect(review.derived.replacements.value.pairs).toHaveLength(1);
    await review.decide({ level: 'item', id: 'Hero' }, 'accepted');
    expect(review.derived.replacements.value.pairs).toHaveLength(1);
  });

  it('is empty outside the review', async () => {
    const { base, after } = heroScenario();
    const { review } = await openHarness({
      project: base,
      proposals: [propose(base, after)],
    });
    expect(review.derived.replacements.value.pairs).toEqual([]);
  });
});

describe('review.derived.replacementWarnings', () => {
  it('warns on an accepted creation with a rejected removal, and only then', async () => {
    const { review } = await openHero();
    expect(review.derived.replacementWarnings.value).toEqual([]);
    await review.decide({ level: 'item', id: 'Promo' }, 'accepted');
    expect(review.derived.replacementWarnings.value).toEqual([]);
    await review.decide({ level: 'item', id: 'Hero' }, 'rejected');
    expect(
      review.derived.replacementWarnings.value.map((w) => [w.oldId, w.newId]),
    ).toEqual([['Hero', 'Promo']]);
    // The whole pair accepted: no warning.
    await review.decide({ level: 'item', id: 'Hero' }, 'accepted');
    expect(review.derived.replacementWarnings.value).toEqual([]);
  });

  it('is not an issue of the invalid set: Apply stays possible', async () => {
    const { review } = await openHero();
    await review.decide({ level: 'item', id: 'Promo' }, 'accepted');
    await review.decide({ level: 'item', id: 'Hero' }, 'rejected');
    expect(review.derived.replacementWarnings.value).toHaveLength(1);
    expect(review.derived.canApply.value).toBe(true);
    expect(review.derived.invalid.value.changeIds.size).toBe(0);
  });
});
