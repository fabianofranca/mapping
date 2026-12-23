import { describe, expect, it } from 'vitest';
import { anchorsOf, changedExcerpt } from '../../src/ui/review/excerpt';

// The changed excerpt of a long text in a merge conflict (stage #5731, decision 71).

const words = (from: number, to: number): string =>
  Array.from({ length: to - from + 1 }, (_, i) => `word${from + i}`).join(' ');

const BASE = words(1, 30);
const replace = (text: string, word: string, next: string): string =>
  text
    .split(' ')
    .map((w) => (w === word ? next : w))
    .join(' ');

describe('changedExcerpt', () => {
  it('returns a text of 60 characters or less whole', () => {
    expect(changedExcerpt('a short one', ['a short one', 'another one'])).toBe(
      'a short one',
    );
  });

  it('cuts the end when the change is at the start', () => {
    const ours = replace(BASE, 'word1', 'ours');
    const theirs = replace(BASE, 'word1', 'theirs');
    const sides = [ours, theirs, BASE];
    expect(changedExcerpt(ours, sides)).toBe('ours word2 word3 word4 word5 …');
    expect(changedExcerpt(theirs, sides)).toBe('theirs word2 word3 word4 word5 …');
    expect(changedExcerpt(BASE, sides)).toBe('word1 word2 word3 word4 word5 …');
  });

  it('keeps four words on each side of a change in the middle', () => {
    const ours = replace(BASE, 'word15', 'ours');
    const sides = [ours, BASE, BASE];
    expect(changedExcerpt(ours, sides)).toBe(
      `… ${words(11, 14)} ours ${words(16, 19)} …`,
    );
    expect(changedExcerpt(BASE, sides)).toBe(`… ${words(11, 19)} …`);
  });

  it('cuts the start when the change is at the end', () => {
    const theirs = `${BASE} theirs`;
    expect(changedExcerpt(theirs, [BASE, theirs, BASE])).toBe(
      `… ${words(27, 30)} theirs`,
    );
    expect(changedExcerpt(BASE, [BASE, theirs, BASE])).toBe(`… ${words(27, 30)}`);
  });

  it('shows two changes far apart, each with its context', () => {
    const ours = replace(BASE, 'word6', 'first');
    const theirs = replace(BASE, 'word24', 'second');
    const sides = [ours, theirs, BASE];
    expect(changedExcerpt(ours, sides)).toBe(
      `… ${words(2, 5)} first ${words(7, 10)} … ${words(20, 28)} …`,
    );
    expect(changedExcerpt(theirs, sides)).toBe(
      `… ${words(2, 10)} … ${words(20, 23)} second ${words(25, 28)} …`,
    );
  });

  it('cuts a side that deleted the words at the same place', () => {
    const ours = BASE.replace(' word15', '');
    expect(changedExcerpt(ours, [ours, BASE, BASE])).toBe(
      `… ${words(11, 14)} ${words(16, 19)} …`,
    );
  });

  it('starts at the beginning when the texts have nothing in common', () => {
    const ours = words(1, 20);
    const theirs = words(101, 120);
    expect(changedExcerpt(ours, [ours, theirs])).toBe(ours);
    expect(changedExcerpt(theirs, [ours, theirs])).toBe(theirs);
  });

  it('returns the whole text when there is nothing to compare with', () => {
    expect(changedExcerpt(BASE, [])).toBe(BASE);
    expect(changedExcerpt(BASE, [BASE])).toBe(BASE);
  });
});

describe('anchorsOf', () => {
  it('computes the common words once for the same side texts', () => {
    const sides = [BASE, replace(BASE, 'word3', 'ours')];
    expect(anchorsOf([...sides])).toBe(anchorsOf([...sides]));
  });

  it('keeps only a few entries', () => {
    const first = anchorsOf([BASE, 'first']);
    for (let i = 0; i < 100; i++) anchorsOf([BASE, `other ${i}`]);
    expect(anchorsOf([BASE, 'first'])).not.toBe(first);
  });
});
