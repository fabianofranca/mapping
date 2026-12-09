import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LABEL_TEXTS,
  drawingValues,
  setFieldValue,
  type Project,
  type SpecAnnotationType,
} from '../../src/model';
import { peopleLookupOf, type PeopleLookup } from '../../src/model/mentions';
import { peopleDirectory } from '../../src/model/peopleDirectory';
import { createPerson, type Person } from '../../src/model/people';
import { addCard, peopleLibrary } from '../support/peopleMentionsLibrary';

// People in the drawing (stage #4149, MN2, decision 13): a `person` field draws the names, a `mentions` field draws
// `@Name`, every other field is unchanged, and without a lookup the emails show.

const ANA = 'ana@example.com';
const BRUNO = 'bruno@example.com';

function person(id: string, name: string, email: string): Person {
  return createPerson({ id, name, email, at: '2026-12-01T00:00:00.000Z' });
}

const WITH_ANA: PeopleLookup = peopleLookupOf(
  peopleDirectory([person('p1', 'Ana', ANA)], []),
);

const lib = peopleLibrary();
const TYPE = lib.base.specializations
  .flatMap((s) => s.spec?.layers ?? [])
  .flatMap((l) => l.annotationTypes)
  .find((t) => t.id === 'review-card') as SpecAnnotationType;

function card(values: Record<string, unknown>): Project {
  let p = addCard(lib, lib.base, 'M1', { x: 0, y: 0, width: 240, height: 96 });
  for (const [key, value] of Object.entries(values)) {
    p = setFieldValue(p, 'A_M1', key, value as never);
  }
  return p;
}

function draw(p: Project, people?: PeopleLookup): Record<string, unknown> {
  const annotation = p.annotations.find((a) => a.id === 'A_M1')!;
  return drawingValues(p, annotation, TYPE, DEFAULT_LABEL_TEXTS, people).values;
}

describe('drawingValues with people', () => {
  it('draws a mention as @Name with the person in the lookup', () => {
    const p = card({ summary: `Ask @[${ANA}]` });
    expect(draw(p, WITH_ANA).summary).toBe('Ask @Ana');
  });

  it('draws the email after the @ when the person is not in the lookup', () => {
    const p = card({ summary: `Ask @[${ANA}]` });
    expect(draw(p, new Map()).summary).toBe(`Ask @${ANA}`);
  });

  it('draws a person field as the name', () => {
    const p = card({ owner: ANA });
    expect(draw(p, WITH_ANA).owner).toBe('Ana');
  });

  it('draws a multiple person field as the names, an email for who is unknown', () => {
    const p = card({ watchers: [ANA, BRUNO] });
    expect(draw(p, WITH_ANA).watchers).toBe(`Ana, ${BRUNO}`);
  });

  it('leaves a text field without mentions: true unchanged', () => {
    const text = `Ask @[${ANA}]`;
    const p = card({ body: text });
    expect(draw(p, WITH_ANA).body).toBe(text);
  });

  it('draws the email of a person field when there is no lookup argument', () => {
    const p = card({ summary: `Ask @[${ANA}]`, owner: ANA, watchers: [ANA, BRUNO] });
    const values = draw(p);
    expect(values.summary).toBe(`Ask @${ANA}`);
    expect(values.owner).toBe(ANA);
    expect(values.watchers).toBe(`${ANA}, ${BRUNO}`);
  });

  it('keeps every empty field empty', () => {
    const values = draw(
      card({ summary: '', owner: '', watchers: [], body: '' }),
      WITH_ANA,
    );
    expect(values.summary).toBeNull();
    expect(values.owner).toBeNull();
    expect(values.watchers).toBeNull();
    expect(values.body).toBeNull();
  });

  it('does not change a field of another kind with or without the lookup', () => {
    const p = card({ body: 'plain' });
    expect(draw(p, WITH_ANA)).toEqual(draw(p));
  });
});
