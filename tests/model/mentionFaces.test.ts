import { describe, expect, it } from 'vitest';
import {
  mentionFaceOf,
  peopleLookupOf,
  type PeopleLookup,
} from '../../src/model/mentions';
import { peopleDirectory } from '../../src/model/peopleDirectory';
import { createPerson, personColorFor, type Person } from '../../src/model/people';
import { nameInitials } from '../../src/model/threadUsers';
import type { Thread } from '../../src/model/thread';

// The mention face (stage #4537, MC1, decision 3): what a chip draws for an email, read through the lookup.

const AT = '2026-12-01T00:00:00.000Z';

function person(args: {
  id: string;
  name: string;
  email: string;
  photo?: string | null;
}): Person {
  return { ...createPerson({ ...args, at: AT }), photo: args.photo ?? null };
}

function threadBy(name: string, email: string): Thread {
  return {
    id: 'T1',
    messages: [
      {
        id: 'M1',
        author: { kind: 'human', name, email },
        body: 'hi',
        at: AT,
      },
    ],
  } as unknown as Thread;
}

const ANA = person({
  id: 'p1',
  name: 'Ana Souza',
  email: 'ana@example.com',
  photo: 'p1.webp',
});
const DIRECTORY = peopleDirectory([ANA], [threadBy('Carla Dias', 'carla@example.com')]);
const LOOKUP = peopleLookupOf(DIRECTORY);

describe('mentionFaceOf', () => {
  it('gives a profile its current name, initials, color, id and photo file name', () => {
    expect(mentionFaceOf(LOOKUP, 'ana@example.com')).toEqual({
      email: 'ana@example.com',
      name: 'Ana Souza',
      initials: 'AS',
      color: ANA.color,
      person: 'p1',
      photo: 'p1.webp',
    });
  });

  it('matches the email normalized', () => {
    expect(mentionFaceOf(LOOKUP, ' ANA@Example.com ').name).toBe('Ana Souza');
  });

  it('gives a profile without a photo an empty photo', () => {
    const lookup = peopleLookupOf(
      peopleDirectory([person({ id: 'p2', name: 'Bia', email: 'bia@example.com' })], []),
    );
    expect(mentionFaceOf(lookup, 'bia@example.com').photo).toBe('');
  });

  it('gives a conversation author without a profile the stored name, the derived color and no photo', () => {
    expect(mentionFaceOf(LOOKUP, 'carla@example.com')).toEqual({
      email: 'carla@example.com',
      name: 'Carla Dias',
      initials: 'CD',
      color: personColorFor('carla@example.com'),
      person: '',
      photo: '',
    });
  });

  it('gives an email the lookup lacks the email as the name', () => {
    expect(mentionFaceOf(LOOKUP, 'x@y.z')).toEqual({
      email: 'x@y.z',
      name: 'x@y.z',
      initials: nameInitials('x@y.z'),
      color: personColorFor('x@y.z'),
      person: '',
      photo: '',
    });
  });

  it('gives a hand-built lookup the derived face with that name', () => {
    const lookup: PeopleLookup = new Map([['dan@example.com', 'Dan Lima']]);
    expect(mentionFaceOf(lookup, 'dan@example.com')).toEqual({
      email: 'dan@example.com',
      name: 'Dan Lima',
      initials: 'DL',
      color: personColorFor('dan@example.com'),
      person: '',
      photo: '',
    });
  });

  it('gives the same face objects for the same lookup', () => {
    expect(mentionFaceOf(LOOKUP, 'ana@example.com')).toBe(
      mentionFaceOf(LOOKUP, 'ana@example.com'),
    );
    expect(mentionFaceOf(LOOKUP, 'x@y.z')).toBe(mentionFaceOf(LOOKUP, 'X@y.z'));
    const hand: PeopleLookup = new Map([['dan@example.com', 'Dan Lima']]);
    expect(mentionFaceOf(hand, 'dan@example.com')).toBe(
      mentionFaceOf(hand, 'dan@example.com'),
    );
  });
});
