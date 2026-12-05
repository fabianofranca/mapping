import { describe, expect, it } from 'vitest';
import {
  PEOPLE_DIR,
  PERSON_COLORS,
  PERSON_FORMAT,
  PERSON_FORMAT_VERSION,
  PERSON_ID_RE,
  PERSON_NAME_MAX,
  PERSON_ROLE_MAX,
  PersonError,
  createPerson,
  isValidEmail,
  parsePerson,
  parsePersonText,
  personColorFor,
  personFilePath,
  personPhotoPath,
  serializePerson,
  updatePerson,
  type Person,
} from '../../src/model';
import { deepFreeze } from './threadFixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

const T0 = '2026-12-01T10:00:00.000Z';
const T1 = '2026-12-02T10:00:00.000Z';

function samplePerson(overrides: Partial<Person> = {}): Person {
  return {
    format: 'mapping-person',
    formatVersion: 1,
    id: 'p-1',
    name: 'Marina Alves',
    email: 'marina@example.com',
    role: 'Designer',
    color: 'teal',
    photo: 'p-1.webp',
    createdAt: T0,
    updatedAt: T1,
    revision: 2,
    ...overrides,
  };
}

function rawPerson(): Json {
  return JSON.parse(JSON.stringify(samplePerson())) as Json;
}

function errorsOf(data: unknown): readonly string[] {
  const result = parsePerson(data);
  if (result.ok) throw new Error('expected rejection');
  return result.errors;
}

function parsedOf(data: unknown): Person {
  const result = parsePerson(data);
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.person;
}

describe('constants and paths', () => {
  it('exposes the format, the version, the limits and the palette', () => {
    expect(PERSON_FORMAT).toBe('mapping-person');
    expect(PERSON_FORMAT_VERSION).toBe(1);
    expect(PEOPLE_DIR).toBe('people');
    expect(PERSON_NAME_MAX).toBe(80);
    expect(PERSON_ROLE_MAX).toBe(60);
    expect(PERSON_COLORS).toEqual([
      'blue',
      'teal',
      'green',
      'amber',
      'orange',
      'red',
      'pink',
      'purple',
    ]);
  });

  it('builds the file and photo paths', () => {
    expect(personFilePath('p-1')).toBe('people/p-1.json');
    expect(personPhotoPath(samplePerson())).toBe('people/p-1.webp');
    expect(personPhotoPath(samplePerson({ photo: 'p-1.jpg' }))).toBe('people/p-1.jpg');
    expect(personPhotoPath(samplePerson({ photo: null }))).toBeNull();
  });

  it('accepts the conversation id rule', () => {
    expect(PERSON_ID_RE.test('a1b2-C.3_d')).toBe(true);
    expect(PERSON_ID_RE.test('.hidden')).toBe(false);
    expect(PERSON_ID_RE.test('a/b')).toBe(false);
    expect(PERSON_ID_RE.test('')).toBe(false);
  });

  it('validates the email as something@something', () => {
    expect(isValidEmail('a@b')).toBe(true);
    expect(isValidEmail('a b@c')).toBe(false);
    expect(isValidEmail('a@b@c')).toBe(false);
    expect(isValidEmail('abc')).toBe(false);
  });
});

describe('personColorFor', () => {
  it('is stable and case and space insensitive', () => {
    const a = personColorFor('marina@example.com');
    expect(personColorFor('  MARINA@Example.com ')).toBe(a);
    expect(personColorFor('marina@example.com')).toBe(a);
    expect(PERSON_COLORS).toContain(a);
  });

  it('spreads different emails over the palette', () => {
    const used = new Set(
      Array.from({ length: 64 }, (_, i) => personColorFor(`user${i}@example.com`)),
    );
    expect(used.size).toBeGreaterThan(3);
  });
});

describe('parsePerson', () => {
  it('reads a valid person', () => {
    expect(parsedOf(rawPerson())).toEqual(samplePerson());
  });

  it('accepts null role and photo and a jpg photo', () => {
    const raw = rawPerson();
    raw.role = null;
    raw.photo = 'p-1.jpg';
    expect(parsedOf(raw)).toEqual(samplePerson({ role: null, photo: 'p-1.jpg' }));
    raw.photo = null;
    expect(parsedOf(raw).photo).toBeNull();
  });

  it('drops unknown fields', () => {
    const raw = rawPerson();
    raw.nickname = 'Mari';
    expect('nickname' in parsedOf(raw)).toBe(false);
  });

  it('reads an unknown color as the color derived from the email', () => {
    const raw = rawPerson();
    raw.color = 'chartreuse';
    expect(parsedOf(raw).color).toBe(personColorFor('marina@example.com'));
  });

  it('trims the name and the email', () => {
    const raw = rawPerson();
    raw.name = '  Marina Alves ';
    raw.email = ' marina@example.com ';
    const person = parsedOf(raw);
    expect(person.name).toBe('Marina Alves');
    expect(person.email).toBe('marina@example.com');
  });

  it('normalizes dates with an offset to UTC', () => {
    const raw = rawPerson();
    raw.createdAt = '2026-12-01T07:00:00-03:00';
    expect(parsedOf(raw).createdAt).toBe(T0);
  });

  it('reports the exact path of every error', () => {
    expect(errorsOf({ ...rawPerson(), name: '   ' })).toContain('name: cannot be empty');
    expect(errorsOf({ ...rawPerson(), name: 'x'.repeat(81) })).toContain(
      'name: at most 80 characters',
    );
    expect(errorsOf({ ...rawPerson(), email: 'nope' })).toContain(
      'email: invalid email; use something@something',
    );
    expect(errorsOf({ ...rawPerson(), formatVersion: 2 })).toContain(
      'formatVersion: must be 1',
    );
    expect(errorsOf({ ...rawPerson(), format: 'mapping-thread' })).toContain(
      'format: must be "mapping-person"',
    );
    expect(errorsOf({ ...rawPerson(), id: '.hidden' })).toContain(
      'id: invalid id; use [A-Za-z0-9._-], not starting with a dot',
    );
    expect(errorsOf({ ...rawPerson(), createdAt: 'yesterday' })).toContain(
      'createdAt: invalid date; use ISO 8601 (UTC)',
    );
    expect(errorsOf({ ...rawPerson(), updatedAt: '2026-13-45' })).toContain(
      'updatedAt: invalid date; use ISO 8601 (UTC)',
    );
    expect(errorsOf({ ...rawPerson(), role: 'x'.repeat(61) })).toContain(
      'role: at most 60 characters',
    );
    expect(errorsOf({ ...rawPerson(), revision: -1 })).toHaveLength(1);
    expect(errorsOf({ ...rawPerson(), revision: 1.5 })).toHaveLength(1);
  });

  it('requires every field', () => {
    for (const key of Object.keys(rawPerson())) {
      const raw = rawPerson();
      delete raw[key];
      const result = parsePerson(raw);
      expect(result.ok, `missing ${key}`).toBe(false);
    }
  });

  it('requires the photo to be named after the id', () => {
    expect(errorsOf({ ...rawPerson(), photo: 'other.webp' })).toContain(
      'photo: must be "p-1.webp" or "p-1.jpg"',
    );
    expect(errorsOf({ ...rawPerson(), photo: '../p-1.webp' })).toHaveLength(1);
  });

  it('rejects a value that is not an object', () => {
    expect(parsePerson(null).ok).toBe(false);
    expect(parsePerson([]).ok).toBe(false);
  });
});

describe('parsePersonText and serializePerson', () => {
  it('round trips a valid person', () => {
    const person = samplePerson();
    const result = parsePersonText(serializePerson(person));
    expect(result.ok && result.person).toEqual(person);
  });

  it('round trips with null role and photo', () => {
    const person = samplePerson({ role: null, photo: null });
    const result = parsePersonText(serializePerson(person));
    expect(result.ok && result.person).toEqual(person);
  });

  it('writes the canonical text: fixed key order, 2 spaces and a final line break', () => {
    const text = serializePerson(samplePerson());
    expect(text.endsWith('}\n')).toBe(true);
    expect(Object.keys(JSON.parse(text) as Json)).toEqual([
      'format',
      'formatVersion',
      'id',
      'name',
      'email',
      'role',
      'color',
      'photo',
      'createdAt',
      'updatedAt',
      'revision',
    ]);
    expect(text).toContain('\n  "name": "Marina Alves",\n');
    // Unordered input gives the same text.
    const shuffled = parsedOf(Object.fromEntries(Object.entries(rawPerson()).reverse()));
    expect(serializePerson(shuffled)).toBe(text);
  });

  it('answers invalid JSON with an error', () => {
    const result = parsePersonText('{ nope');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^invalid JSON: /);
  });
});

describe('createPerson', () => {
  const args = {
    id: 'p-9',
    name: ' Ana Lima ',
    email: ' ana@example.com ',
    at: T0,
  };

  it('builds revision 0 with the derived color and no role or photo', () => {
    const person = createPerson(args);
    expect(person).toEqual({
      format: 'mapping-person',
      formatVersion: 1,
      id: 'p-9',
      name: 'Ana Lima',
      email: 'ana@example.com',
      role: null,
      color: personColorFor('ana@example.com'),
      photo: null,
      createdAt: T0,
      updatedAt: T0,
      revision: 0,
    });
  });

  it('keeps the given role, color and photo (an empty role becomes null)', () => {
    const person = createPerson({
      ...args,
      role: 'Dev',
      color: 'red',
      photo: 'p-9.jpg',
    });
    expect(person).toMatchObject({ role: 'Dev', color: 'red', photo: 'p-9.jpg' });
    expect(createPerson({ ...args, role: '   ' }).role).toBeNull();
  });

  it('throws invalid-person with the errors', () => {
    const fail = () => createPerson({ ...args, name: '  ' });
    expect(fail).toThrow(PersonError);
    try {
      fail();
    } catch (e) {
      expect((e as PersonError).code).toBe('invalid-person');
      expect((e as PersonError).message).toContain('name: cannot be empty');
    }
    expect(() => createPerson({ ...args, email: 'nope' })).toThrow(/invalid-person/);
    expect(() => createPerson({ ...args, id: '.x' })).toThrow(/invalid-person/);
  });

  it('refuses an email another profile already has (case and spaces ignored)', () => {
    const other = samplePerson({ id: 'p-1', email: 'Ana@Example.com' });
    try {
      createPerson({ ...args, others: [other] });
      throw new Error('expected rejection');
    } catch (e) {
      expect(e).toBeInstanceOf(PersonError);
      expect((e as PersonError).code).toBe('person-email-taken');
    }
  });
});

describe('updatePerson', () => {
  it('returns the same object when nothing changes', () => {
    const person = deepFreeze(samplePerson());
    expect(updatePerson(person, {}, T1)).toBe(person);
    expect(updatePerson(person, { name: 'Marina Alves' }, T1)).toBe(person);
    expect(updatePerson(person, { name: ' Marina Alves ', role: 'Designer' }, T1)).toBe(
      person,
    );
    expect(updatePerson(person, { photo: 'p-1.webp', color: 'teal' }, T1)).toBe(person);
  });

  it('raises revision and updatedAt on a change and keeps the rest', () => {
    const person = deepFreeze(samplePerson());
    const next = updatePerson(
      person,
      { name: 'Marina A.', role: null },
      '2026-12-03T10:00:00.000Z',
    );
    expect(next).toEqual({
      ...person,
      name: 'Marina A.',
      role: null,
      updatedAt: '2026-12-03T10:00:00.000Z',
      revision: 3,
    });
    expect(next.createdAt).toBe(T0);
  });

  it('changes the photo, the color and the email', () => {
    const person = samplePerson();
    expect(updatePerson(person, { photo: null }, T1).photo).toBeNull();
    expect(updatePerson(person, { photo: 'p-1.jpg' }, T1).photo).toBe('p-1.jpg');
    expect(updatePerson(person, { color: 'pink' }, T1).color).toBe('pink');
    expect(updatePerson(person, { email: 'new@example.com' }, T1).email).toBe(
      'new@example.com',
    );
  });

  it('throws invalid-person on an invalid patch', () => {
    const person = samplePerson();
    expect(() => updatePerson(person, { name: '' }, T1)).toThrow(/invalid-person/);
    expect(() => updatePerson(person, { email: 'nope' }, T1)).toThrow(/invalid-person/);
    expect(() => updatePerson(person, { role: 'x'.repeat(61) }, T1)).toThrow(
      /invalid-person/,
    );
    expect(() => updatePerson(person, { photo: 'other.webp' }, T1)).toThrow(
      /invalid-person/,
    );
  });

  it('refuses an email another profile has, but not its own', () => {
    const person = samplePerson();
    const other = samplePerson({ id: 'p-2', email: 'bia@example.com' });
    try {
      updatePerson(person, { email: ' BIA@example.com' }, T1, [person, other]);
      throw new Error('expected rejection');
    } catch (e) {
      expect((e as PersonError).code).toBe('person-email-taken');
    }
    // Its own email in the list is not a conflict.
    expect(updatePerson(person, { name: 'Mari' }, T1, [person, other]).name).toBe('Mari');
  });
});
