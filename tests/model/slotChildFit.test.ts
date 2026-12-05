import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  childrenOutOfTheirSlot,
  type Project,
} from '../../src/model';
import { addFill, layout, r, rectOf, std } from '../support/slotFillLibrary';

// The "did not fit" check of the children of a slot, read from the laid-out project (stage #3596): each child is judged
// against the siblings before it, never against the ones created after it.

function withRect(p: Project, id: string, rect: ReturnType<typeof r>): Project {
  return { ...p, markings: p.markings.map((m) => (m.id === id ? { ...m, rect } : m)) };
}

describe('childrenOutOfTheirSlot in a grid slot', () => {
  it('flags the later child that covers an earlier one, not the earlier one', () => {
    let p = addFill(std, std.base, 'C', 'cells', r(0, 0, 300, 100));
    p = addFill(std, p, 'D1', 'dot', r(1, 1, 20, 20), { parentId: 'C' });
    p = addFill(std, p, 'D2', 'dot', r(1, 1, 20, 20), { parentId: 'C' });
    const laid = layout(std, p);
    // D2 lands over D1 (as when the grid has no free cell left).
    const crowded = withRect(laid, 'D2', rectOf(laid, 'D1'));
    const out = childrenOutOfTheirSlot(crowded, std.catalog, 'C', approximateMeasurer, [
      { id: 'D1', slot: undefined, typeId: 'dot' },
      { id: 'D2', slot: undefined, typeId: 'dot' },
    ]);
    expect([...out]).toEqual(['D2']);
  });
});
