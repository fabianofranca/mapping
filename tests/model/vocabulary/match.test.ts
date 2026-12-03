// Neutral vocabulary matchers (stage #3585, DG1, decision 18).
import { describe, expect, it } from 'vitest';
import { nameWords } from '../../../src/model/vocabulary/words';
import {
  emphasisOf,
  isEmphasisField,
  readsAs,
  roleOfName,
  synonymsOf,
  tokenPurposeOf,
} from '../../../src/model/vocabulary/match';

describe('readsAs', () => {
  it('reads a role, an emphasis and a token purpose', () => {
    expect(readsAs('PrimaryActionButton', 'role')).toBe('button');
    expect(readsAs('filled', 'emphasis')).toBe('high');
    expect(readsAs('space-16', 'token')).toBe('spacing');
  });
  it('the longest term wins', () => {
    expect(roleOfName('radio button')).toBe('radio');
    expect(roleOfName('search field')).toBe('searchbox');
    expect(roleOfName('tab bar')).toBe('navigation');
  });
  it('then the term that starts later (the head noun comes last)', () => {
    expect(roleOfName('title input')).toBe('textbox');
  });
  it('breaks a tie of length by the later start', () => {
    expect(roleOfName('link button')).toBe('button');
    expect(roleOfName('button link')).toBe('link');
  });
  it('reads the joined single word', () => {
    expect(roleOfName('TextField')).toBe('textbox');
    expect(roleOfName('textfield')).toBe('textbox');
    expect(roleOfName('SearchBar')).toBe('searchbox');
    expect(roleOfName('TextFields')).toBe('textbox');
  });
  it('gives undefined for a name that reads as nothing', () => {
    expect(roleOfName('Container')).toBeUndefined();
    expect(roleOfName('')).toBeUndefined();
    expect(emphasisOf('wobbly')).toBeUndefined();
  });
});

describe('the kind helpers', () => {
  it('emphasisOf', () => {
    expect(emphasisOf('filled')).toBe('high');
    expect(emphasisOf('Outlined')).toBe('medium');
    expect(emphasisOf('ghost')).toBe('low');
  });
  it('tokenPurposeOf', () => {
    expect(tokenPurposeOf('space-16')).toBe('spacing');
    expect(tokenPurposeOf('body-large')).toBe('type');
    expect(tokenPurposeOf('color-primary')).toBeUndefined();
  });
  it('isEmphasisField', () => {
    expect(isEmphasisField('variant')).toBe(true);
    expect(isEmphasisField('buttonStyle')).toBe(true);
    expect(isEmphasisField('label')).toBe(false);
  });
  it('synonymsOf gives the one-word terms of the groups that hold the word', () => {
    const s = synonymsOf('gap');
    expect(s).toContain('spacing');
    expect(s).toContain('padding');
    expect(s.every((w) => !w.includes(' '))).toBe(true);
    expect(synonymsOf('zzz')).toEqual([]);
  });
});

describe('the emphasis term', () => {
  it('matches the field key emphasis despite the singular rule', () => {
    expect(isEmphasisField('emphasis')).toBe(true);
    expect(isEmphasisField('buttonEmphasis')).toBe(true);
    expect(synonymsOf('emphasis')).toContain('variant');
    // The synonyms are in the same folded, singular form as the words of a rule (`emphasis` is `emphasi`).
    expect(synonymsOf('variant')).toContain(nameWords('emphasis').join(' '));
  });
});
