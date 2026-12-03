import { describe, expect, it } from 'vitest';
import { removedGhostOf } from '../../src/canvas/removedGhost';
import type { ReviewCanvas, ReviewShape } from '../../src/canvas/reviewMarks';
import type { ComponentDrawing, ComponentDrawings } from '../../src/model';
import { sampleProject } from '../model/fixtures';

// What leaves, faded in Both (stage #3206, RV2): the removed containers and the drawings of the
// removed markings, read from the committed project.

function shape(entity: 'marking' | 'image', id: string): ReviewShape {
  return {
    key: `${entity}:${id}`,
    kind: 'removed',
    entity,
    id,
    placement: { x: 0, y: 0, scale: 1 },
    rect: { x: 0, y: 0, width: 10, height: 10 },
    name: null,
    badges: ['removed'],
  };
}

function review(view: ReviewCanvas['view'], removed: ReviewShape[]): ReviewCanvas {
  return { view, markings: new Map(), images: new Map(), ghosts: [], removed };
}

const drawing = (markingId: string) => ({ markingId }) as unknown as ComponentDrawing;
const drawings = (...ids: string[]): ComponentDrawings =>
  new Map(ids.map((id) => [id, drawing(id)]));

describe('removedGhostOf', () => {
  const committed = sampleProject();

  it('only Both has it, and only with something removed', () => {
    const removed = [shape('marking', 'M1')];
    expect(
      removedGhostOf(review('before', removed), committed, drawings('M1')),
    ).toBeNull();
    expect(
      removedGhostOf(review('after', removed), committed, drawings('M1')),
    ).toBeNull();
    expect(removedGhostOf(review('both', []), committed, drawings('M1'))).toBeNull();
    // A removed marking with no drawing and no removed container: nothing to fade.
    expect(removedGhostOf(review('both', removed), committed, drawings())).toBeNull();
  });

  it('keeps the drawings of the removed markings only, from the committed project', () => {
    const all = drawings('M1', 'M2', 'M3');
    const ghost = removedGhostOf(
      review('both', [shape('marking', 'M1'), shape('marking', 'M3')]),
      committed,
      all,
    );
    expect([...(ghost?.drawings.keys() ?? [])]).toEqual(['M1', 'M3']);
    // The same drawing objects (no copy of the drawing), so the layer diffs by identity.
    expect(ghost?.drawings.get('M1')).toBe(all.get('M1'));
    expect(ghost?.project.containers).toEqual([]);
    expect(ghost?.project.markings).toEqual([]);
  });

  it('a removed container is drawn alone, and its markings are not drawn', () => {
    const inside = committed.markings.find((m) => m.containerId === 'I2');
    expect(inside).toBeDefined();
    const ghost = removedGhostOf(
      review('both', [shape('image', 'I2'), shape('marking', inside?.id ?? '')]),
      committed,
      drawings(inside?.id ?? ''),
    );
    expect(ghost?.project.containers.map((c) => c.id)).toEqual(['I2']);
    expect(ghost?.project.markings).toEqual([]);
    expect(ghost?.drawings.size).toBe(0);
  });
});
