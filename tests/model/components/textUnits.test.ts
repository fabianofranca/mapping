// The text units of the text operations (decision 3 of #3288): grapheme clusters, or code points
// where `Intl.Segmenter` does not exist.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { textUnits } from '../../../src/model/components/textUnits';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('textUnits', () => {
  it('ASCII is one unit per letter', () => {
    expect(textUnits('abc')).toEqual(['a', 'b', 'c']);
  });

  it('an empty text has no units', () => {
    expect(textUnits('')).toEqual([]);
  });

  it('an e plus a combining accent (U+0301) is one unit', () => {
    expect(textUnits('é')).toEqual(['é']);
  });

  it('a family emoji (ZWJ sequence) and a flag are one unit each', () => {
    const family = '\u{1F468}‍\u{1F469}‍\u{1F467}';
    const flag = '\u{1F1E7}\u{1F1F7}';
    expect(textUnits(`${family}${flag}`)).toEqual([family, flag]);
  });

  it('without Intl.Segmenter the units are the code points', async () => {
    vi.stubGlobal('Intl', { ...Intl, Segmenter: undefined });
    vi.resetModules();
    const fresh = await import('../../../src/model/components/textUnits');
    expect(fresh.textUnits('é')).toEqual(['e', '́']);
    expect(fresh.textUnits('\u{1F44D}a')).toEqual(['\u{1F44D}', 'a']);
  });
});
