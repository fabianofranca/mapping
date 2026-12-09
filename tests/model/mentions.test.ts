import { describe, expect, it } from 'vitest';
import {
  extractMentions,
  extractMessageMentions,
  formatMention,
  isEmailAddress,
  mentionDisplay,
  peopleDirectory,
  peopleLookupOf,
  personNames,
  type PeopleLookup,
  type Person,
} from '../../src/model';
import { T0, message, sampleThread } from './threadFixtures';

function person(overrides: Partial<Person> = {}): Person {
  return {
    format: 'mapping-person',
    formatVersion: 1,
    id: 'p-1',
    name: 'Ana',
    email: 'ana@example.com',
    role: null,
    color: 'teal',
    photo: null,
    createdAt: T0,
    updatedAt: T0,
    revision: 0,
    ...overrides,
  };
}

const LOOKUP: PeopleLookup = new Map([['ana@example.com', 'Ana']]);

describe('isEmailAddress', () => {
  it('accepts something@something without spaces, brackets or a second @', () => {
    expect(isEmailAddress('ana@example.com')).toBe(true);
    expect(isEmailAddress('not an email')).toBe(false);
    expect(isEmailAddress('a@b@c')).toBe(false);
    expect(isEmailAddress('a@b]')).toBe(false);
    expect(isEmailAddress('[a@b')).toBe(false);
    expect(isEmailAddress('')).toBe(false);
  });
});

describe('formatMention', () => {
  it('writes the email between @[ and ]', () => {
    expect(formatMention('ana@example.com')).toBe('@[ana@example.com]');
  });
});

describe('extractMentions', () => {
  it('finds a mention at the start, after a space and after a line break', () => {
    const text = '@[ana@example.com] hi @[bruno@example.com]\n@[carla@example.com]';
    expect(extractMentions(text).map((m) => m.email)).toEqual([
      'ana@example.com',
      'bruno@example.com',
      'carla@example.com',
    ]);
  });

  it('gives the span of each mention in the text', () => {
    const text = 'see @[ana@example.com]!';
    const [mention] = extractMentions(text);
    expect(mention).toEqual({ email: 'ana@example.com', start: 4, end: 22 });
    expect(text.slice(mention?.start, mention?.end)).toBe('@[ana@example.com]');
  });

  it('ignores what is not a mention', () => {
    expect(extractMentions('@[not an email]')).toEqual([]);
    expect(extractMentions('@[a@b@c]')).toEqual([]);
    expect(extractMentions('[x@y]')).toEqual([]);
    expect(extractMentions('word@[ana@example.com]')).toEqual([]);
    expect(extractMentions('')).toEqual([]);
  });

  it('keeps repeated mentions of the same person', () => {
    expect(extractMentions('@[a@x.com] @[A@x.com]').map((m) => m.email)).toEqual([
      'a@x.com',
      'A@x.com',
    ]);
  });
});

describe('extractMessageMentions', () => {
  it('finds a mention in plain text and inside bold text', () => {
    expect(extractMessageMentions('ask @[ana@example.com] please')).toEqual([
      'ana@example.com',
    ]);
    expect(extractMessageMentions('**@[ana@example.com]** and *@[bruno@x.com]*')).toEqual(
      ['ana@example.com', 'bruno@x.com'],
    );
  });

  it('finds a mention after a line break of the message', () => {
    expect(extractMessageMentions('first line\n@[ana@example.com]')).toEqual([
      'ana@example.com',
    ]);
  });

  it('ignores a mention inside inline code and inside a fenced block', () => {
    const text = [
      'literal `@[ana@example.com]` here',
      '',
      '```',
      '@[bruno@example.com]',
      '```',
      '',
      '@[carla@example.com]',
    ].join('\n');
    expect(extractMessageMentions(text)).toEqual(['carla@example.com']);
  });

  it('finds mentions in lists, quotes and tables', () => {
    const text = '- @[ana@example.com]\n\n> @[bruno@example.com]';
    expect(extractMessageMentions(text)).toEqual([
      'ana@example.com',
      'bruno@example.com',
    ]);
  });
});

describe('mentions that markdown could split', () => {
  it('does not read an email with * or a backtick as a mention (both readers agree)', () => {
    for (const text of [
      'hi @[a*b@x.org] and @[c*d@x.org]',
      'hi @[a`b@x.org] and @[c`d@x.org]',
    ]) {
      expect(extractMentions(text)).toEqual([]);
      expect(extractMessageMentions(text)).toEqual([]);
    }
  });

  it('does not read an email that starts or ends with _ next to the bracket or the @', () => {
    for (const text of ['@[_a@x.org] and @[b_@x.org]', '@[a@x.org_] _x']) {
      expect(extractMentions(text)).toEqual([]);
      expect(extractMessageMentions(text)).toEqual([]);
    }
  });

  it('keeps an underscore inside the email, in both readers', () => {
    const text = 'ask @[john_doe@x.org] and @[a_b_c@my_host.org]';
    const emails = ['john_doe@x.org', 'a_b_c@my_host.org'];
    expect(extractMentions(text).map((m) => m.email)).toEqual(emails);
    expect(extractMessageMentions(text)).toEqual(emails);
  });
});

describe('mentionDisplay', () => {
  it('shows @Name for a person in the lookup, whatever the email case', () => {
    expect(mentionDisplay('hi @[Ana@Example.COM]!', LOOKUP)).toBe('hi @Ana!');
  });

  it('shows @<email> when the person is not in the lookup', () => {
    expect(mentionDisplay('@[bruno@example.com] ok', LOOKUP)).toBe(
      '@bruno@example.com ok',
    );
  });

  it('returns a text without mentions unchanged', () => {
    const text = 'nothing to see @ here [x@y]';
    expect(mentionDisplay(text, LOOKUP)).toBe(text);
  });
});

describe('personNames', () => {
  it('gives the name of one email and the email of an unknown one', () => {
    expect(personNames('ana@example.com', LOOKUP)).toBe('Ana');
    expect(personNames('bruno@example.com', LOOKUP)).toBe('bruno@example.com');
  });

  it('joins a list with ", "', () => {
    expect(personNames(['ANA@example.com', 'bruno@example.com'], LOOKUP)).toBe(
      'Ana, bruno@example.com',
    );
  });

  it('is empty for no value', () => {
    expect(personNames(null, LOOKUP)).toBe('');
    expect(personNames('', LOOKUP)).toBe('');
    expect(personNames([], LOOKUP)).toBe('');
    expect(personNames(undefined, LOOKUP)).toBe('');
  });
});

describe('peopleLookupOf', () => {
  it('has a profile and an author who appears only in conversations', () => {
    const directory = peopleDirectory(
      [person()],
      [
        sampleThread({
          id: 't1',
          messages: [
            message('m1', T0, {
              kind: 'human',
              name: 'Bruno',
              email: 'Bruno@example.com',
            }),
          ],
        }),
      ],
    );
    const lookup = peopleLookupOf(directory);
    expect(lookup.get('ana@example.com')).toBe('Ana');
    expect(lookup.get('bruno@example.com')).toBe('Bruno');
    expect(lookup.size).toBe(2);
  });

  it('uses the current profile name, not the name stored in a message', () => {
    const directory = peopleDirectory(
      [person({ name: 'Ana Souza' })],
      [
        sampleThread({
          id: 't1',
          messages: [
            message('m1', T0, { kind: 'human', name: 'Ana', email: 'ana@example.com' }),
          ],
        }),
      ],
    );
    expect(peopleLookupOf(directory).get('ana@example.com')).toBe('Ana Souza');
  });
});
