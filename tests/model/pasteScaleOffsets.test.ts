// The offsets of a copied set across containers of different scales (stage #3249, fix phase CL1, finding 1.3): the
// relation between the copies and the container edge must survive the conversion.
import { describe, expect, it } from 'vitest';
import { addContainer, createMarking, type Marking, type Project } from '../../src/model';
import { copySnapshot } from '../../src/model/copySnapshot';
import { pasteItems } from '../../src/model/pasteItems';
import { copiesOf, ids, rc } from '../support/pasteWorld';
import { emptyProject } from './fixtures';

/** `SU` (200 × 400 px) at scale 2.066 holding `N` and `R` at x = 2; `LG` (200 × 400 px) at scale 2, far to the right. */
function twoScales(): Project {
  let p = emptyProject();
  p = addContainer(p, { id: 'SU', file: 'images/su.png', width: 200, height: 400 });
  p = addContainer(p, { id: 'LG', file: 'images/lg.png', width: 200, height: 400 });
  p = {
    ...p,
    containers: p.containers.map((c) =>
      c.id === 'SU'
        ? { ...c, placement: { x: 0, y: 0, scale: 2.066 } }
        : { ...c, placement: { x: 1000, y: 0, scale: 2 } },
    ),
  };
  p = createMarking(p, { id: 'N', containerId: 'SU', rect: rc(2, 191, 166, 40) });
  return createMarking(p, { id: 'R', containerId: 'SU', rect: rc(2, 260, 166, 40) });
}

const bothOf = (p: Project, containerId: string) => {
  const snapshot = copySnapshot(p, [
    { kind: 'm', id: 'N' },
    { kind: 'm', id: 'R' },
  ]);
  const { project } = pasteItems(
    p,
    snapshot,
    { kind: 'container', containerId, point: null },
    ids(),
    new Map(),
  );
  return copiesOf(project);
};

/** The copies stay 69 px apart at scale 2.066, 71.3 at scale 2 (the model stores whole pixels: within one). */
const expectApart = (n: Marking | undefined, r: Marking | undefined) =>
  expect(Math.abs((r?.rect.y ?? 0) - (n?.rect.y ?? 0) - 69 * (2.066 / 2))).toBeLessThan(
    1,
  );

describe('pasteItems: a set that changes scale (finding 1.3, the documented behavior)', () => {
  it('keeps the offsets between the copies, converted to the scale of the target, and centers the set', () => {
    const [n, r] = bothOf(twoScales(), 'LG');
    // The set (172 px wide in `LG`) is centered on the container, not kept at its 2 px offset from the edge.
    expect(n?.rect.x).toBe(14);
    expect(r?.rect.x).toBe(n?.rect.x);
    // 69 px of vertical distance at scale 2.066 are 71.3 px at scale 2.
    expectApart(n, r);
  });

  it('a set as wide as the target container starts at its edge (the clamp), the copies still apart as before', () => {
    const p = twoScales();
    const narrow: Project = {
      ...p,
      containers: p.containers.map((c) => (c.id === 'LG' ? { ...c, width: 173 } : c)),
    };
    const [n, r] = bothOf(narrow, 'LG');
    expect(n?.rect.x).toBeLessThanOrEqual(1);
    expect(r?.rect.x).toBe(n?.rect.x);
    expectApart(n, r);
  });
});
