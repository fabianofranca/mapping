import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import { createPerson, mentionFaceOf, type Person, type Thread } from '../../src/model';
import { AGENT, T0, T1, message, sampleThread } from '../model/threadFixtures';
import { NO_PEOPLE_LOOKUP, peopleLookup } from '../../src/store/peopleLookup';

// The people's names for the drawing (stage #4149, MN2): the lookup follows the people and the conversations, and it
// is a new map only when a name changes, since the drawing cache compares it by identity.

const AT = '2026-12-01T00:00:00.000Z';
const ana = (name = 'Ana'): Person =>
  createPerson({ id: 'p1', name, email: 'ana@example.com', at: AT });
const bruno = (): Person =>
  createPerson({ id: 'p2', name: 'Bruno', email: 'bruno@example.com', at: AT });

function sources(people: readonly Person[] = [], threads: readonly Thread[] = []) {
  return { people: signal(people), threads: signal(threads) };
}

describe('peopleLookup', () => {
  it('is an empty map without a project', () => {
    const lookup = peopleLookup(null);
    expect(lookup.value).toBe(NO_PEOPLE_LOOKUP);
    expect(lookup.value.size).toBe(0);
  });

  it('maps the normalized email of each profile to its current name', () => {
    const lookup = peopleLookup(sources([ana(), bruno()]));
    expect(lookup.value.get('ana@example.com')).toBe('Ana');
    expect(lookup.value.get('bruno@example.com')).toBe('Bruno');
  });

  it('includes the authors who appear only in conversations', () => {
    const thread = sampleThread({
      id: 't1',
      messages: [
        message('m1', T0, { kind: 'human', name: 'Carla', email: 'carla@example.com' }),
        message('m2', T1, AGENT, 'ok'),
      ],
    });
    const lookup = peopleLookup(sources([], [thread]));
    expect(lookup.value.get('carla@example.com')).toBe('Carla');
  });

  it("gives a new map when a profile's name changes, so the drawing is redrawn", () => {
    const s = sources([ana()]);
    const lookup = peopleLookup(s);
    const before = lookup.value;
    s.people.value = [ana('Ana Souza')];
    expect(lookup.value).not.toBe(before);
    expect(lookup.value.get('ana@example.com')).toBe('Ana Souza');
  });

  it("gives a new map when a profile's photo or color changes with the same name (CL1, F6)", () => {
    const s = sources([ana()]);
    const lookup = peopleLookup(s);
    const before = lookup.value;
    expect(mentionFaceOf(before, 'ana@example.com').photo).toBe('');
    // The photo given right after the profile was created: the name is the same, the chip's face is not.
    s.people.value = [{ ...ana(), photo: 'p1.webp' }];
    expect(lookup.value).not.toBe(before);
    expect(mentionFaceOf(lookup.value, 'ana@example.com').photo).toBe('p1.webp');
    const withPhoto = lookup.value;
    s.people.value = [{ ...ana(), photo: 'p1.webp', color: 'teal' }];
    expect(lookup.value).not.toBe(withPhoto);
    expect(mentionFaceOf(lookup.value, 'ana@example.com').color).toBe('teal');
  });

  it('keeps the same map when the lists change but no name does', () => {
    const s = sources([ana()]);
    const lookup = peopleLookup(s);
    const before = lookup.value;
    s.people.value = [ana()];
    s.threads.value = [
      sampleThread({ id: 't1', messages: [message('m1', T0, AGENT, 'hi')] }),
    ];
    expect(lookup.value).toBe(before);
  });

  it('follows a person added later', () => {
    const s = sources([ana()]);
    const lookup = peopleLookup(s);
    s.people.value = [ana(), bruno()];
    expect(lookup.value.get('bruno@example.com')).toBe('Bruno');
  });
});
