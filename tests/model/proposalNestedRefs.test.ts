import { describe, expect, it } from 'vitest';
import type { Change } from '../../src/model/proposal';
import { toSideRefs } from '../../src/model/proposalValues';

// The weak references a proposal's annotation carries include the `ref` cells of nested rows (stage #4119, NT4).
const create = (values: unknown): Change =>
  ({
    id: 'c1',
    kind: 'create',
    entity: 'annotation',
    entityId: 'A',
    imageId: null,
    markingId: 'M',
    field: null,
    from: null,
    to: { id: 'A', markingId: 'M', layerId: 'L', values },
  }) as unknown as Change;

describe('toSideRefs of an annotation with nested rows', () => {
  it('finds the `ref` cell of a row at every level', () => {
    const ref = (annotationId: string) => ({
      annotationId,
      key: 'variations',
      rowId: 'r',
    });
    const refs = toSideRefs(
      create({
        picks: [
          { _id: 'P1', choice: ref('T1'), inner: [{ _id: 'I1', target: ref('T2') }] },
        ],
      }),
    ).filter((r) => !r.strong);
    expect(refs.map((r) => r.key).sort()).toEqual(['annotation:T1', 'annotation:T2']);
  });
});
