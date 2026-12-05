import { describe, expect, it } from 'vitest';
import {
  faceOf,
  peopleDirectory,
  personColorFor,
  personFor,
  type Person,
  type Thread,
  type ThreadAuthor,
} from '../../src/model';
import { AGENT, T0, T1, T2, T3, message, sampleThread } from './threadFixtures';

function person(overrides: Partial<Person> = {}): Person {
  return {
    format: 'mapping-person',
    formatVersion: 1,
    id: 'p-1',
    name: 'Marina Alves',
    email: 'marina@example.com',
    role: null,
    color: 'teal',
    photo: null,
    createdAt: T0,
    updatedAt: T0,
    revision: 0,
    ...overrides,
  };
}

function human(name: string, email: string): ThreadAuthor {
  return { kind: 'human', name, email };
}

function thread(
  id: string,
  messages: Thread['messages'],
  resolved: Thread['resolved'] = null,
) {
  return sampleThread({ id, messages, resolved });
}

describe('peopleDirectory', () => {
  it('lists the readable profiles sorted by name', () => {
    const dir = peopleDirectory(
      [
        person({ id: 'b', name: 'Bruno', email: 'b@x.com' }),
        person({ id: 'a', name: 'Ana', email: 'a@x.com' }),
      ],
      [],
    );
    expect(dir.profiles.map((p) => p.name)).toEqual(['Ana', 'Bruno']);
    expect(dir.authors).toEqual([]);
    expect(dir.duplicates).toEqual([]);
  });

  it('lists the authors who appear only in conversations (messages and resolutions)', () => {
    const threads = [
      thread('t1', [
        message('m1', T0, human('Carla', 'carla@x.com')),
        message('m2', T1, AGENT, 'oi'),
        message('m3', T2, human('Marina A.', 'MARINA@example.com')),
      ]),
      thread('t2', [message('m1', T0, human('Marina A.', 'marina@example.com'))], {
        by: { name: 'Diego', email: ' diego@x.com ' },
        at: T3,
      }),
    ];
    const dir = peopleDirectory([person()], threads);
    // Marina has a profile; the agent is never a person.
    expect(dir.authors.map((a) => [a.name, a.email])).toEqual([
      ['Carla', 'carla@x.com'],
      ['Diego', 'diego@x.com'],
    ]);
    expect(dir.authors.every((a) => a.profile === null)).toBe(true);
  });

  it('takes the name of the latest message of an author without a profile', () => {
    const threads = [
      thread('t1', [
        message('m1', T0, human('Carla Old', 'carla@x.com')),
        message('m2', T2, human('Carla New', 'carla@x.com')),
        message('m3', T1, human('Carla Mid', 'carla@x.com')),
      ]),
    ];
    const dir = peopleDirectory([], threads);
    expect(dir.authors.map((a) => a.name)).toEqual(['Carla New']);
  });

  it('answers duplicates by the latest updatedAt, then the smaller id', () => {
    const older = person({ id: 'p-2', name: 'Old', updatedAt: T0 });
    const newer = person({
      id: 'p-3',
      name: 'New',
      email: ' Marina@Example.com',
      updatedAt: T2,
    });
    const tieA = person({ id: 'a-1', name: 'Tie A', email: 't@x.com', updatedAt: T1 });
    const tieB = person({ id: 'a-2', name: 'Tie B', email: 't@x.com', updatedAt: T1 });
    const dir = peopleDirectory([older, newer, tieB, tieA], []);
    expect(dir.profiles).toHaveLength(4);
    expect(personFor(dir, 'marina@example.com')?.id).toBe('p-3');
    expect(personFor(dir, 't@x.com')?.id).toBe('a-1');
    expect(dir.duplicates).toHaveLength(2);
    const marina = dir.duplicates.find((d) => d.email === 'marina@example.com');
    expect(marina?.winner.id).toBe('p-3');
    expect(marina?.people.map((p) => p.id)).toEqual(['p-3', 'p-2']);
    // Both files of a duplicate are listed, never merged away.
    const tie = dir.duplicates.find((d) => d.email === 't@x.com');
    expect(tie?.people.map((p) => p.id)).toEqual(['a-1', 'a-2']);
    expect(dir.authors).toEqual([]);
  });

  it('compares dates as instants, not as text (a date with no milliseconds)', () => {
    const a = person({ id: 'p-a', name: 'A', updatedAt: '2026-12-04T13:20:11Z' });
    const b = person({ id: 'p-b', name: 'B', updatedAt: '2026-12-04T13:20:11.500Z' });
    expect(personFor(peopleDirectory([a, b], []), 'marina@example.com')?.id).toBe('p-b');
    const threads = [
      thread('t1', [
        { ...message('m1', '2026-12-04T13:20:11Z', human('Carla Old', 'carla@x.com')) },
        {
          ...message('m2', '2026-12-04T13:20:11.500Z', human('Carla New', 'carla@x.com')),
        },
      ]),
    ];
    expect(peopleDirectory([], threads).authors.map((x) => x.name)).toEqual([
      'Carla New',
    ]);
  });

  it('is memoized by the two lists', () => {
    const people = [person()];
    const threads = [sampleThread()];
    const first = peopleDirectory(people, threads);
    expect(peopleDirectory(people, threads)).toBe(first);
    expect(peopleDirectory([...people], threads)).not.toBe(first);
    expect(peopleDirectory(people, [...threads])).not.toBe(first);
  });
});

describe('personFor', () => {
  it('finds a profile by email ignoring case and spaces', () => {
    const dir = peopleDirectory([person()], []);
    expect(personFor(dir, '  MARINA@example.com ')?.id).toBe('p-1');
    expect(personFor(dir, 'other@x.com')).toBeNull();
    expect(personFor(dir, '')).toBeNull();
    expect(personFor(dir, null)).toBeNull();
  });
});

describe('faceOf', () => {
  const dir = peopleDirectory(
    [person({ name: 'Marina Alves', color: 'pink', photo: 'p-1.webp' })],
    [],
  );

  it("gives the profile's current name, color and photo (case and spaces ignored)", () => {
    const face = faceOf(dir, human('M. Old Name', '  Marina@Example.COM '));
    expect(face).toMatchObject({
      name: 'Marina Alves',
      initials: 'MA',
      color: 'pink',
      photoPath: 'people/p-1.webp',
    });
    expect(face.profile?.id).toBe('p-1');
  });

  it('gives the stored name and the derived color without a profile', () => {
    const face = faceOf(dir, human('  Carla Dias ', 'carla@x.com'));
    expect(face).toMatchObject({
      name: 'Carla Dias',
      initials: 'CD',
      color: personColorFor('carla@x.com'),
      photoPath: null,
      profile: null,
    });
  });

  it('never gives the agent a profile', () => {
    const withAgentEmail = peopleDirectory([person({ email: 'agent@x.com' })], []);
    const face = faceOf(withAgentEmail, {
      kind: 'agent',
      name: 'Claude Code',
      email: null,
    });
    expect(face).toMatchObject({
      name: 'Claude Code',
      initials: 'AG',
      photoPath: null,
      profile: null,
    });
  });

  it('uses the profile without a photo as a null path', () => {
    const noPhoto = peopleDirectory([person({ photo: null })], []);
    expect(faceOf(noPhoto, human('x', 'marina@example.com')).photoPath).toBeNull();
  });
});
