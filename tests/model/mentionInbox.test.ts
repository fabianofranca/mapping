// The mention inbox (stage #4149, MN6, decision 20): the items of one person's email, of three kinds, with their keys.
import { describe, expect, it } from 'vitest';
import {
  mentionInbox,
  textSignature,
  type Thread,
  type ThreadAuthor,
} from '../../src/model';
import { ANA, BRUNO, project } from '../support/mentionProject';
import { AGENT, T0, T1, T2, sampleThread } from './threadFixtures';

function thread(text: string, author: ThreadAuthor = BRUNO, over: Partial<Thread> = {}) {
  return sampleThread({
    id: 'T1',
    messages: [{ id: 'm1', author, at: T1, text, proposal: null }],
    ...over,
  });
}

describe('the text items', () => {
  it('lists one text item for a mentions field that mentions the person', () => {
    const items = mentionInbox(project({ note: 'ping @[ana@x.org] please' }), [], ANA);
    expect(items).toEqual([
      expect.objectContaining({
        kind: 'text',
        key: 't:A1:note',
        annotationId: 'A1',
        fieldKey: 'note',
        at: null,
        author: null,
      }),
    ]);
  });

  it('matches the email without case or surrounding space', () => {
    expect(
      mentionInbox(project({ note: '@[Ana@X.org]' }), [], ' ANA@x.org '),
    ).toHaveLength(1);
  });

  it('ignores a mention of someone else and a bare email', () => {
    expect(mentionInbox(project({ note: '@[bruno@x.org]' }), [], ANA)).toEqual([]);
    expect(mentionInbox(project({ note: 'ana@x.org' }), [], ANA)).toEqual([]);
  });

  it('ignores a field that does not take mentions', () => {
    expect(mentionInbox(project({ body: '@[ana@x.org]' }), [], ANA)).toEqual([]);
  });
});

describe('the signature of a text item', () => {
  const signatureOf = (note: string) =>
    mentionInbox(project({ note }), [], ANA)[0]?.signature;

  it('is the 32-bit FNV-1a, in hex, of the field text', () => {
    expect(textSignature('')).toBe('811c9dc5');
    expect(textSignature('a')).toBe('e40c292c');
    expect(signatureOf('@[ana@x.org]')).toMatch(/^[0-9a-f]{8}$/);
    expect(signatureOf('@[ana@x.org]')).toBe(signatureOf('@[ana@x.org]'));
  });

  it('differs when the text changes and still mentions the person', () => {
    expect(signatureOf('@[ana@x.org] please')).not.toBe(signatureOf('@[ana@x.org]'));
    expect(signatureOf('see @[ana@x.org]')).not.toBe(signatureOf('@[ana@x.org] see'));
  });

  it('is empty on an assigned item and on a message item', () => {
    const [assigned] = mentionInbox(project({ owner: 'ana@x.org' }), [], ANA);
    expect(assigned?.signature).toBe('');
    const [message] = mentionInbox(project({}), [thread('hi @[ana@x.org]')], ANA);
    expect(message?.kind).toBe('message');
    expect(message?.signature).toBe('');
  });
});

describe('the assigned items', () => {
  it('lists one for an owner that is the person', () => {
    const items = mentionInbox(project({ owner: 'ana@x.org' }), [], ANA);
    expect(items.map((i) => [i.kind, i.key])).toEqual([['assigned', 'a:A1:owner']]);
  });

  it('lists one for a watchers list holding the person among others', () => {
    const items = mentionInbox(
      project({ watchers: ['bruno@x.org', 'ANA@x.org'] }),
      [],
      ANA,
    );
    expect(items.map((i) => i.key)).toEqual(['a:A1:watchers']);
  });

  it('ignores a person field that does not hold the person', () => {
    expect(
      mentionInbox(project({ owner: 'bruno@x.org', watchers: ['caio@x.org'] }), [], ANA),
    ).toEqual([]);
  });

  it('lists a text item and an assigned item of one annotation separately', () => {
    const items = mentionInbox(
      project({ owner: 'ana@x.org', note: '@[ana@x.org]' }),
      [],
      ANA,
    );
    expect(items.map((i) => i.key).sort()).toEqual(['a:A1:owner', 't:A1:note']);
  });
});

describe('the message items', () => {
  it('lists a message by another person that mentions the person, with who and when', () => {
    const items = mentionInbox(project({}), [thread('hi @[ana@x.org]')], ANA);
    expect(items).toEqual([
      expect.objectContaining({
        kind: 'message',
        key: 'm:T1:m1',
        threadId: 'T1',
        messageId: 'm1',
        author: BRUNO,
        at: T1,
      }),
    ]);
  });

  it('lists it in a resolved conversation too', () => {
    const resolved = thread('hi @[ana@x.org]', BRUNO, {
      resolved: { by: { name: 'Bruno', email: 'bruno@x.org' }, at: T2 },
    });
    expect(mentionInbox(project({}), [resolved], ANA)).toHaveLength(1);
  });

  it('lists a message by an agent', () => {
    expect(
      mentionInbox(project({}), [thread('hi @[ana@x.org]', AGENT)], ANA),
    ).toHaveLength(1);
  });

  it('does not list her own message', () => {
    const own: ThreadAuthor = { kind: 'human', name: 'Ana', email: 'ANA@x.org' };
    expect(mentionInbox(project({}), [thread('me @[ana@x.org]', own)], ANA)).toEqual([]);
  });

  it('does not list a mention inside code', () => {
    expect(mentionInbox(project({}), [thread('use `@[ana@x.org]` here')], ANA)).toEqual(
      [],
    );
  });

  it('lists one item per message', () => {
    const t = sampleThread({
      id: 'T1',
      messages: [
        { id: 'm1', author: BRUNO, at: T0, text: '@[ana@x.org]', proposal: null },
        {
          id: 'm2',
          author: BRUNO,
          at: T2,
          text: '@[ana@x.org] @[ana@x.org]',
          proposal: null,
        },
        { id: 'm3', author: BRUNO, at: T2, text: 'no one', proposal: null },
      ],
    });
    expect(mentionInbox(project({}), [t], ANA).map((i) => i.key)).toEqual([
      'm:T1:m1',
      'm:T1:m2',
    ]);
  });
});

describe('the person', () => {
  it('gives nothing for an empty email', () => {
    expect(mentionInbox(project({ owner: 'ana@x.org' }), [], '  ')).toEqual([]);
  });
});
