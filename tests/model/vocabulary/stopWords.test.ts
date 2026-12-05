import { describe, expect, it } from 'vitest';
import { STOP_WORDS } from '../../../src/model/vocabulary';

// The one list of stop words (stage #3588, FC2, decision 6): #3585's decision 20, word for word.
describe('STOP_WORDS', () => {
  it('is the list of decision 20', () => {
    expect([...STOP_WORDS]).toEqual([
      'a',
      'an',
      'and',
      'are',
      'be',
      'between',
      'do',
      'does',
      'for',
      'how',
      'i',
      'in',
      'is',
      'many',
      'much',
      'my',
      'of',
      'on',
      'or',
      'should',
      'the',
      'to',
      'what',
      'which',
      'with',
    ]);
  });
});
