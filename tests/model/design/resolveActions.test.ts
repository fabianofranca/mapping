import { describe, expect, it } from 'vitest';
import { resolveDesign } from '../../../src/model';
import { enumField, specOf } from './designSupport';

// `actions.primary` of `resolveDesign` (stage #3585, decision 16): one test per case.

const primaryOf = (...args: Parameters<typeof specOf>) =>
  resolveDesign(specOf(...args)).actions;

describe('actions.primary: declared', () => {
  it('takes the declared entries, with the where values as lists', () => {
    const result = primaryOf({
      types: [
        { id: 'action', fields: [enumField('look', ['loud', 'quiet', 'faint'])] },
        { id: 'fab' },
      ],
      design: {
        actions: {
          primary: [
            { type: 'action', where: { look: 'loud' } },
            { type: 'fab' },
            { type: 'action', where: { look: ['loud', 'quiet'] } },
          ],
        },
      },
    });
    expect(result.source).toBe('declared');
    expect(result.primary).toEqual([
      { type: 'action', where: { look: ['loud'] } },
      { type: 'fab' },
      { type: 'action', where: { look: ['loud', 'quiet'] } },
    ]);
  });

  it('takes an entry with no where', () => {
    const result = primaryOf({
      types: [{ id: 'fab' }],
      design: { actions: { primary: [{ type: 'fab' }] } },
    });
    expect(result).toEqual({ source: 'declared', primary: [{ type: 'fab' }] });
  });
});

describe('actions.primary: types', () => {
  it('takes a type with the button role whose emphasis field has a key that reads as one', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [
            enumField('state', ['enabled', 'disabled']),
            enumField('variant', ['primary', 'secondary', 'ghost']),
          ],
        },
      ],
    });
    expect(result).toEqual({
      source: 'types',
      primary: [{ type: 'press', where: { variant: ['primary'] } }],
    });
  });

  it('takes every option that reads as high', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [enumField('style', ['filled', 'solid', 'outlined', 'text'])],
        },
      ],
    });
    expect(result.primary).toEqual([
      { type: 'press', where: { style: ['filled', 'solid'] } },
    ]);
  });

  it('takes a type with no accessibility role whose id reads as button', () => {
    const result = primaryOf({
      types: [
        { id: 'cta', fields: [enumField('kind', ['primary', 'tertiary'])] },
        { id: 'panel', fields: [enumField('kind', ['primary', 'tertiary'])] },
      ],
    });
    expect(result).toEqual({
      source: 'types',
      primary: [{ type: 'cta', where: { kind: ['primary'] } }],
    });
  });

  it('reads the name when the id reads as nothing', () => {
    const result = primaryOf({
      types: [
        {
          id: 'x1',
          name: 'Action',
          fields: [enumField('emphasis', ['high', 'low'])],
        },
      ],
    });
    expect(result.primary).toEqual([{ type: 'x1', where: { emphasis: ['high'] } }]);
  });

  it('takes a field whose key reads as nothing but whose options read as high and low', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [enumField('flavor', ['solid', 'plain'])],
        },
      ],
    });
    expect(result.primary).toEqual([{ type: 'press', where: { flavor: ['solid'] } }]);
  });

  it('looks first at the fields whose key reads as an emphasis field', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [
            enumField('flavor', ['solid', 'plain']),
            enumField('style', ['filled', 'text']),
          ],
        },
      ],
    });
    expect(result.primary).toEqual([{ type: 'press', where: { style: ['filled'] } }]);
  });

  it('gives nothing for a field with only high options', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [enumField('variant', ['primary', 'filled', 'solid'])],
        },
      ],
    });
    expect(result).toEqual({ source: 'unknown', primary: [] });
  });

  it('ignores a type with a role other than button', () => {
    const result = primaryOf({
      types: [
        {
          id: 'action',
          role: 'link',
          fields: [enumField('variant', ['primary', 'ghost'])],
        },
        {
          id: 'press',
          role: 'none',
          fields: [enumField('variant', ['primary', 'ghost'])],
        },
      ],
    });
    expect(result).toEqual({ source: 'unknown', primary: [] });
  });

  it('keeps the file order of the types', () => {
    const result = primaryOf({
      types: [
        {
          id: 'first',
          role: 'button',
          fields: [enumField('variant', ['primary', 'ghost'])],
        },
        { id: 'second', role: 'button', fields: [enumField('tone', ['solid', 'plain'])] },
      ],
    });
    expect(result.primary.map((p) => p.type)).toEqual(['first', 'second']);
  });

  it('is not taken from a field that is not an enum', () => {
    const result = primaryOf({
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [
            { key: 'variant', label: 'Variant', type: 'string', default: 'primary' },
          ],
        },
      ],
    });
    expect(result.source).toBe('unknown');
  });
});

describe('actions.primary: unknown', () => {
  it('is an empty list when nothing is found', () => {
    expect(primaryOf()).toEqual({ source: 'unknown', primary: [] });
    expect(primaryOf({ types: [] }).source).toBe('unknown');
  });
});

describe('actions.primary: the profile of the type (stage #3588, FC2, decision 8)', () => {
  it('a declared usage.emphasis wins over the field the names suggest', () => {
    const result = primaryOf({
      formatVersion: 30,
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [
            enumField('variant', ['primary', 'ghost']),
            enumField('look', ['loud', 'quiet']),
          ],
          usage: { emphasis: { field: 'look', high: ['loud'], low: ['quiet'] } },
        },
      ],
    });
    expect(result).toEqual({
      source: 'types',
      primary: [{ type: 'press', where: { look: ['loud'] } }],
    });
  });

  it('a type with the level high and no field is a primary action', () => {
    const result = primaryOf({
      formatVersion: 30,
      types: [
        { id: 'fab', role: 'button', usage: { emphasis: 'high' } },
        { id: 'chip-button', role: 'button', usage: { emphasis: 'low' } },
      ],
    });
    expect(result).toEqual({ source: 'types', primary: [{ type: 'fab' }] });
  });

  it('a declared field without a high option gives nothing', () => {
    const result = primaryOf({
      formatVersion: 30,
      types: [
        {
          id: 'press',
          role: 'button',
          fields: [enumField('look', ['loud', 'quiet'])],
          usage: { emphasis: { field: 'look', low: ['quiet'] } },
        },
      ],
    });
    expect(result).toEqual({ source: 'unknown', primary: [] });
  });

  it('action-bar is not a button', () => {
    const result = primaryOf({
      types: [
        { id: 'action-bar', fields: [enumField('variant', ['primary', 'ghost'])] },
        { id: 'title-bar', fields: [enumField('variant', ['primary', 'ghost'])] },
      ],
    });
    expect(result).toEqual({ source: 'unknown', primary: [] });
  });
});
