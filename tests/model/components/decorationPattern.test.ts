import { describe, expect, it } from 'vitest';
import {
  dashRanges,
  decorationUnit,
  dotCenters,
  konvaDash,
} from '../../../src/model/components/decoration';

// Stage #3287 (DS2), decision 6: one pure pattern for the app and the MCP's PNG.
// The unit is T = max(1, fontSize / 14); `dotted` has dots at T/2 + 2T·k, `dashed` has dashes of 3T every 5T.

describe('the decoration unit', () => {
  it('is fontSize / 14, never below 1', () => {
    expect(decorationUnit(14)).toBe(1);
    expect(decorationUnit(28)).toBe(2);
    expect(decorationUnit(7)).toBe(1);
    expect(decorationUnit(0)).toBe(1);
  });
});

describe('dotted', () => {
  it('puts the first center at T/2 and the next ones every 2T (size 14)', () => {
    expect(dotCenters(10, 14)).toEqual([0.5, 2.5, 4.5, 6.5, 8.5]);
  });

  it('scales with the size (size 28: T = 2)', () => {
    expect(dotCenters(10, 28)).toEqual([1, 5, 9]);
  });

  it('keeps the last dot whose center is within the width, at the end of the line', () => {
    expect(dotCenters(8.5, 14)).toEqual([0.5, 2.5, 4.5, 6.5, 8.5]);
    expect(dotCenters(8.4, 14)).toEqual([0.5, 2.5, 4.5, 6.5]);
    expect(dotCenters(9, 28)).toEqual([1, 5, 9]);
  });

  it('has no dot on a line shorter than half a unit, nor on an empty one', () => {
    expect(dotCenters(0.4, 14)).toEqual([]);
    expect(dotCenters(0, 14)).toEqual([]);
  });
});

describe('dashed', () => {
  it('draws dashes of 3T every 5T from the start of the line (size 14)', () => {
    expect(dashRanges(16, 14)).toEqual([
      [0, 3],
      [5, 8],
      [10, 13],
      [15, 16],
    ]);
  });

  it('scales with the size (size 28: T = 2)', () => {
    expect(dashRanges(40, 28)).toEqual([
      [0, 6],
      [10, 16],
      [20, 26],
      [30, 36],
    ]);
  });

  it('cuts the last dash at the end of the line', () => {
    expect(dashRanges(12, 14)).toEqual([
      [0, 3],
      [5, 8],
      [10, 12],
    ]);
  });

  it('ends exactly at the end of a line that finishes a dash', () => {
    expect(dashRanges(13, 14)).toEqual([
      [0, 3],
      [5, 8],
      [10, 13],
    ]);
  });

  it('has no dash after a gap that ends the line', () => {
    expect(dashRanges(9, 14)).toEqual([
      [0, 3],
      [5, 8],
    ]);
  });

  it('gives one short dash for a line narrower than a dash', () => {
    expect(dashRanges(2, 14)).toEqual([[0, 2]]);
    expect(dashRanges(4, 28)).toEqual([[0, 4]]);
  });

  it('has nothing on an empty line', () => {
    expect(dashRanges(0, 14)).toEqual([]);
  });
});

describe('the Konva dash that draws the same pattern', () => {
  it('dashed: 3T on, 2T off, square ends, from the start', () => {
    expect(konvaDash('dashed', 14)).toEqual({ dash: [3, 2], offset: 0, cap: 'butt' });
    expect(konvaDash('dashed', 28)).toEqual({ dash: [6, 4], offset: 0, cap: 'butt' });
  });

  it('dotted: zero-length dashes with round ends, the first one at T/2', () => {
    // The dash phase at a distance d is d + offset: the phase is 0 at T/2, so the offset is 2T - T/2.
    expect(konvaDash('dotted', 14)).toEqual({ dash: [0, 2], offset: 1.5, cap: 'round' });
    expect(konvaDash('dotted', 28)).toEqual({ dash: [0, 4], offset: 3, cap: 'round' });
  });
});
