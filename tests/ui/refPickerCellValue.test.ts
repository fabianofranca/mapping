// Closing review of #4557: the picker of a `ref` subfield inside an object column of a table row reads the current
// value at the dotted path (`price.link`), not at a key that holds the dots.
import { describe, expect, it } from 'vitest';
import type { JsonValue } from '../../src/model';
import { currentRefValue } from '../../src/ui/RefPicker';

const link = { ref: 'x' } as unknown as JsonValue;

const annotation = {
  values: {
    items: [{ _id: 'r1', price: { amount: 3, link } }],
  },
} as unknown as Parameters<typeof currentRefValue>[0];

describe('currentRefValue', () => {
  it('reads a ref subfield of an object column of a row at its dotted path', () => {
    expect(
      currentRefValue(
        annotation,
        { key: 'price.link' },
        { tableKey: 'items', rowId: 'r1' },
      ),
    ).toEqual(link);
  });

  it('reads a plain column of a row by its key', () => {
    const a = {
      values: { items: [{ _id: 'r1', link }] },
    } as unknown as typeof annotation;
    expect(
      currentRefValue(a, { key: 'link' }, { tableKey: 'items', rowId: 'r1' }),
    ).toEqual(link);
  });

  it('reads a ref field of the annotation without a cell (a dotted path through an object)', () => {
    const a = { values: { variant: { link } } } as unknown as typeof annotation;
    expect(currentRefValue(a, { key: 'variant.link' })).toEqual(link);
  });
});
