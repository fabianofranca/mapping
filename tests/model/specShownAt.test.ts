import { describe, expect, it } from 'vitest';
import { shownAt } from '../../src/model/specFieldDisplay';

// `shownAt(type, path, values)` (decision 10 of #4557): whether the field at a path of keys is shown.
const type = {
  fieldGroups: [{ id: 'extra', name: 'Extra', visibleWhen: { mode: 'advanced' } }],
  fields: [
    { key: 'mode', type: 'enum', default: 'basic' },
    { key: 'title', type: 'string' },
    {
      key: 'variant',
      type: 'object',
      group: 'extra',
      visibleWhen: { title: ['a', 'b'] },
      fields: [
        { key: 'kind', type: 'enum', default: 'initial' },
        { key: 'label', type: 'string', visibleWhen: { kind: 'initial' } },
        { key: 'url', type: 'string', required: true, visibleWhen: { kind: 'photo' } },
        {
          key: 'nested',
          type: 'object',
          visibleWhen: { kind: ['initial', 'photo'] },
          fields: [
            { key: 'flag', type: 'enum' },
            { key: 'deep', type: 'string', visibleWhen: { flag: 'on', other: 'x' } },
            { key: 'other', type: 'string' },
          ],
        },
      ],
    },
  ],
} as const;

describe('shownAt', () => {
  it('a top-level field without conditions is shown', () => {
    expect(shownAt(type, ['title'], {})).toBe(true);
  });

  it('a top-level field reads its own visibleWhen and its group', () => {
    const values = { mode: 'advanced', title: 'a' };
    expect(shownAt(type, ['variant'], values)).toBe(true);
    expect(shownAt(type, ['variant'], { mode: 'advanced', title: 'z' })).toBe(false);
    expect(shownAt(type, ['variant'], { mode: 'basic', title: 'a' })).toBe(false);
    // the group condition falls back to the sibling's default
    expect(shownAt(type, ['variant'], { title: 'a' })).toBe(false);
  });

  it('an inner field needs the enclosing object to be shown', () => {
    const values = { mode: 'advanced', title: 'a', variant: { kind: 'initial' } };
    expect(shownAt(type, ['variant', 'label'], values)).toBe(true);
    expect(shownAt(type, ['variant', 'label'], { ...values, title: 'z' })).toBe(false);
  });

  it('an inner visibleWhen reads the stored sibling, else its default', () => {
    const base = { mode: 'advanced', title: 'a' };
    expect(shownAt(type, ['variant', 'label'], base)).toBe(true);
    expect(shownAt(type, ['variant', 'label'], { ...base, variant: {} })).toBe(true);
    expect(
      shownAt(type, ['variant', 'label'], { ...base, variant: { kind: 'photo' } }),
    ).toBe(false);
    expect(
      shownAt(type, ['variant', 'url'], { ...base, variant: { kind: 'photo' } }),
    ).toBe(true);
    expect(shownAt(type, ['variant', 'url'], base)).toBe(false);
  });

  it('a list means any, several keys mean all', () => {
    const base = { mode: 'advanced', title: 'b' };
    const at = (nested: Record<string, unknown>, kind = 'initial') => ({
      ...base,
      variant: { kind, nested },
    });
    expect(shownAt(type, ['variant', 'nested'], at({}, 'photo'))).toBe(true);
    expect(shownAt(type, ['variant', 'nested'], at({}, 'icon'))).toBe(false);
    const path = ['variant', 'nested', 'deep'];
    expect(shownAt(type, path, at({ flag: 'on', other: 'x' }))).toBe(true);
    expect(shownAt(type, path, at({ flag: 'on', other: 'y' }))).toBe(false);
    expect(shownAt(type, path, at({ flag: 'on' }))).toBe(false);
  });

  it('a hidden enclosing object hides the nested field whatever its own condition', () => {
    const values = {
      mode: 'advanced',
      title: 'a',
      variant: { kind: 'icon', nested: { flag: 'on', other: 'x' } },
    };
    expect(shownAt(type, ['variant', 'nested', 'deep'], values)).toBe(false);
  });

  it('a null or non-object stored value reads as absent', () => {
    const base = { mode: 'advanced', title: 'a' };
    expect(shownAt(type, ['variant', 'label'], { ...base, variant: null })).toBe(true);
    expect(shownAt(type, ['variant', 'label'], { ...base, variant: 'x' })).toBe(true);
  });

  it('an unknown path is not shown', () => {
    expect(shownAt(type, ['nope'], {})).toBe(false);
    expect(shownAt(type, ['variant', 'nope'], {})).toBe(false);
    expect(shownAt(type, ['title', 'x'], {})).toBe(false);
    expect(shownAt(type, [], {})).toBe(false);
  });
});
