import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LABEL_TEXTS,
  approximateMeasurer,
  createDrawingCache,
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

describe('the drawing cache with people', () => {
  const MENTION = `Ask @[${ANA}]`;
  const project = card({ summary: MENTION });
  const drawnText = (people?: PeopleLookup, cache = createDrawingCache()) => {
    const drawings = cache(
      project,
      lib.catalog,
      approximateMeasurer,
      0,
      'Untitled',
      undefined,
      people,
    );
    return { drawings, text: JSON.stringify(drawings.get('M1')) };
  };

  it('draws @Name from the lookup and the email without it', () => {
    expect(drawnText(WITH_ANA).text).toContain('@Ana');
    expect(drawnText().text).toContain(`@${ANA}`);
  });

  it('redraws the mention when the lookup changes (a rename gives a new map)', () => {
    const cache = createDrawingCache();
    const first = drawnText(WITH_ANA, cache);
    const renamed = new Map([[ANA, 'Ana Souza']]);
    const second = drawnText(renamed, cache);
    expect(second.text).toContain('@Ana Souza');
    expect(second.drawings.get('M1')).not.toBe(first.drawings.get('M1'));
  });

  it('keeps the same drawing while the lookup is the same object', () => {
    const cache = createDrawingCache();
    const first = drawnText(WITH_ANA, cache);
    const second = drawnText(WITH_ANA, cache);
    expect(second.drawings).toBe(first.drawings);
  });
});

describe('a reference to a person or mentions field', () => {
  const linked = peopleLibrary({
    spec: (spec) => {
      spec.layers[0]!.annotationTypes[0]!.fields.push({
        key: 'link',
        type: 'ref',
        accepts: { free: true },
      });
    },
  });
  const type = linked.base.specializations
    .flatMap((s) => s.spec?.layers ?? [])
    .flatMap((l) => l.annotationTypes)
    .find((t) => t.id === 'review-card') as SpecAnnotationType;

  function linkedTo(key: string, value: unknown): Record<string, unknown> {
    let p = addCard(linked, linked.base, 'M1', { x: 0, y: 0, width: 240, height: 96 });
    p = addCard(linked, p, 'M2', { x: 300, y: 0, width: 240, height: 96 });
    p = setFieldValue(p, 'A_M2', key, value as never);
    // Written straight into the annotation: the `ref` rules of `accepts` are not what this test is about.
    p = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A_M1'
          ? { ...a, values: { ...a.values, link: { annotationId: 'A_M2', key } } }
          : a,
      ),
    };
    const annotation = p.annotations.find((a) => a.id === 'A_M1')!;
    return drawingValues(p, annotation, type, DEFAULT_LABEL_TEXTS, WITH_ANA).values;
  }

  it('reads a person field as its names', () => {
    expect(linkedTo('owner', ANA).link).toBe('Ana');
  });

  it('reads a multiple person field as its names', () => {
    expect(linkedTo('watchers', [ANA, BRUNO]).link).toBe(`Ana, ${BRUNO}`);
  });

  it('reads a mentions field with @Name', () => {
    expect(linkedTo('summary', `Ask @[${ANA}]`).link).toBe('Ask @Ana');
  });

  it('reads another text field as it is stored', () => {
    expect(linkedTo('body', `Ask @[${ANA}]`).link).toBe(`Ask @[${ANA}]`);
  });
});

describe('the reserved mention values (stage #4537, MC1, decision 2)', () => {
  const TEXT = `Ask @[${ANA}] and @[x@y.z]`;

  function faces(values: Record<string, unknown>): readonly Record<string, unknown>[] {
    return values['$mentionFaces'] as readonly Record<string, unknown>[];
  }

  it('keeps #4149 unchanged in the field value', () => {
    expect(draw(card({ summary: TEXT }), WITH_ANA).summary).toBe('Ask @Ana and @x@y.z');
  });

  it('holds the stored text in $mentionText.<key>', () => {
    expect(draw(card({ summary: TEXT }), WITH_ANA)['$mentionText.summary']).toBe(TEXT);
  });

  it('has one face row per email, in order of first appearance, deduplicated by the normalized email', () => {
    const text = `@[x@y.z] @[${ANA}] @[X@Y.z] @[${ANA}]`;
    const rows = faces(draw(card({ summary: text }), WITH_ANA));
    expect(rows.map((r) => r.email)).toEqual(['x@y.z', ANA]);
    expect(rows[1]).toMatchObject({ name: 'Ana', initials: 'A' });
    expect(Object.keys(rows[0] as object).sort()).toEqual(
      ['color', 'email', 'initials', 'name', 'person', 'photo'].sort(),
    );
  });

  it('adds nothing for a mentions field with no mention', () => {
    const values = draw(card({ summary: 'Nobody here' }), WITH_ANA);
    expect(Object.keys(values).filter((k) => k.startsWith('$mention'))).toEqual([]);
  });

  it('adds nothing for a field without mentions holding the same text', () => {
    const values = draw(card({ body: TEXT }), WITH_ANA);
    expect(Object.keys(values).filter((k) => k.startsWith('$mention'))).toEqual([]);
  });

  it("equals today's result for every other field when no people are given", () => {
    const values = draw(card({ owner: ANA, body: 'plain' }));
    expect(Object.keys(values).filter((k) => k.startsWith('$mention'))).toEqual([]);
    expect(values.owner).toBe(ANA);
    expect(values.body).toBe('plain');
  });
});
