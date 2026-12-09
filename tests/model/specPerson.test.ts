// The `person` field type and `mentions` on a `string` field (stage #4149, MN1; decisions 8 to 10): a
// specialization of `MENTIONS_VERSION` declares them, below it they are `only allowed with formatVersion`, the
// refusals come at their exact path, and the value of a `person` field is an email (or a list of emails).
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import {
  MENTIONS_VERSION,
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  addTypedAnnotation,
  applySpecialization,
  checkSimpleValue,
  createMarking,
  defaultFieldValue,
  getAnnotationIssues,
  isEmptyFieldValue,
  parseSpec,
  setFieldValue,
  specWarnings,
  type JsonValue,
  type Project,
  type Spec,
  type SpecSimpleColumn,
} from '../../src/model';
import { emptyProject } from './fixtures';

type Json = Record<string, any>;

const TYPE = 'layers[0].annotationTypes[0]';
const FIELDS = `${TYPE}.fields`;
const ONLY = `only allowed with formatVersion ${MENTIONS_VERSION}`;

function spec(formatVersion: number, fields: Json[]): Json {
  return {
    format: 'mapping-spec',
    formatVersion,
    id: 'people',
    name: 'People',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [{ id: 'card', name: 'Card', fields }],
      },
    ],
  };
}

const issuesOf = (value: Json) => {
  const result = parseSpec(value);
  return result.ok
    ? []
    : result.issues.map((i) => ({ path: i.path, message: i.message }));
};

function parsed(fields: Json[], version = MENTIONS_VERSION): Spec {
  const result = parseSpec(spec(version, fields));
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.spec;
}

describe('the version', () => {
  it('is the current format version and is accepted on import', () => {
    expect(MENTIONS_VERSION).toBe(SPEC_FORMAT_VERSION);
    expect(SPEC_FORMAT_VERSIONS).toContain(MENTIONS_VERSION);
    expect(SPEC_FORMAT_VERSIONS).toContain(MENTIONS_VERSION - 1);
  });
});

describe('the person field', () => {
  it('parses a single and a multiple person field and keeps them', () => {
    const s = parsed([
      { key: 'owner', type: 'person', label: 'Owner', required: true },
      { key: 'watchers', type: 'person', multiple: true, description: 'Who follows it' },
    ]);
    expect(s.layers[0]?.annotationTypes[0]?.fields).toEqual([
      expect.objectContaining({ key: 'owner', type: 'person', required: true }),
      expect.objectContaining({ key: 'watchers', type: 'person', multiple: true }),
    ]);
  });

  it('is refused below the version, at the type, and multiple below it at its own path', () => {
    for (const version of [MENTIONS_VERSION - 1, 31, 10]) {
      expect(
        issuesOf(spec(version, [{ key: 'owner', type: 'person' }])),
        String(version),
      ).toContainEqual({ path: `${FIELDS}[0].type`, message: ONLY });
      expect(
        issuesOf(spec(version, [{ key: 'w', type: 'person', multiple: true }])),
        String(version),
      ).toContainEqual({ path: `${FIELDS}[0].multiple`, message: ONLY });
    }
  });

  it('is refused on a table column', () => {
    const issues = issuesOf(
      spec(MENTIONS_VERSION, [
        { key: 'rows', type: 'table', columns: [{ key: 'who', type: 'person' }] },
      ]),
    );
    expect(issues).toContainEqual({
      path: `${FIELDS}[0].columns[0].type`,
      message: 'only valid on a field, not on a table column',
    });
  });

  it('refuses multiple on another field type', () => {
    for (const field of [
      { key: 'a', type: 'string', multiple: true },
      { key: 'a', type: 'enum', options: ['x'], multiple: true },
      { key: 'a', type: 'number', multiple: true },
    ]) {
      expect(issuesOf(spec(MENTIONS_VERSION, [field])), field.type).toContainEqual({
        path: `${FIELDS}[0].multiple`,
        message: 'only allowed in a person field',
      });
    }
    expect(
      issuesOf(
        spec(MENTIONS_VERSION, [
          {
            key: 'rows',
            type: 'table',
            columns: [{ key: 'c', type: 'string', multiple: true }],
          },
        ]),
      ),
    ).toContainEqual({
      path: `${FIELDS}[0].columns[0].multiple`,
      message: 'only allowed in a person field',
    });
  });

  it('takes no default, suggestions, completion, linkedRef, mentions or tags', () => {
    const issues = issuesOf(
      spec(MENTIONS_VERSION, [
        { key: 'ref', type: 'ref', accepts: { tags: ['x'] } },
        {
          key: 'who',
          type: 'person',
          default: 'ana@example.com',
          suggestions: ['a'],
          completion: { rules: [{ after: '@(\\w*)', items: ['a'] }] },
          linkedRef: 'ref',
          mentions: true,
          tags: ['x'],
        },
      ]),
    );
    const at = (key: string) => issues.filter((i) => i.path === `${FIELDS}[1].${key}`);
    expect(at('default')).toHaveLength(1);
    expect(at('suggestions')).toEqual([
      {
        path: `${FIELDS}[1].suggestions`,
        message: 'only allowed in a string field or column',
      },
    ]);
    expect(at('linkedRef')).toHaveLength(1);
    expect(at('mentions')).toEqual([
      {
        path: `${FIELDS}[1].mentions`,
        message: 'only allowed in a string field or column',
      },
    ]);
    expect(at('tags')).toHaveLength(1);
    expect(at('completion')).toEqual([
      {
        path: `${FIELDS}[1].completion`,
        message: 'only allowed in a string field or column',
      },
    ]);
  });

  it('cannot be a labelField, a rowLabel or a visibleWhen key', () => {
    const labelField = spec(MENTIONS_VERSION, [{ key: 'who', type: 'person' }]);
    labelField.layers[0].annotationTypes[0].labelField = 'who';
    expect(issuesOf(labelField).map((i) => i.path)).toContain(`${TYPE}.labelField`);

    const visible = spec(MENTIONS_VERSION, [
      { key: 'who', type: 'person' },
      { key: 'note', type: 'string', visibleWhen: { who: 'a@b.c' } },
    ]);
    expect(issuesOf(visible)).toContainEqual({
      path: `${FIELDS}[1].visibleWhen.who`,
      message: 'visibleWhen only cites enum, string or number fields: "who" is person',
    });

    const rows = spec(MENTIONS_VERSION, [
      {
        key: 'rows',
        type: 'table',
        rowLabel: 'who',
        columns: [{ key: 'who', type: 'person' }],
      },
    ]);
    expect(issuesOf(rows).map((i) => i.path)).toContain(`${FIELDS}[0].rowLabel`);
  });

  it('works with required, description, notices, group, codeOnly and sources', () => {
    const s = parsed([
      {
        key: 'owner',
        type: 'person',
        required: true,
        description: 'Owner',
        codeOnly: true,
        notices: [{ kind: 'pending', message: 'ok' }],
        sources: [{ system: 'figma', name: 'Owner' }],
      },
    ]);
    expect(s.layers[0]?.annotationTypes[0]?.fields[0]).toMatchObject({ type: 'person' });
  });
});

describe('mentions on a string field', () => {
  it('parses true and false on a top-level string field', () => {
    const s = parsed([
      { key: 'text', type: 'string', mentions: true },
      { key: 'plain', type: 'string', mentions: false },
    ]);
    expect(s.layers[0]?.annotationTypes[0]?.fields).toEqual([
      expect.objectContaining({ key: 'text', mentions: true }),
      expect.objectContaining({ key: 'plain', mentions: false }),
    ]);
  });

  it('is refused below the version, at its path', () => {
    for (const version of [MENTIONS_VERSION - 1, 28, 10]) {
      expect(
        issuesOf(spec(version, [{ key: 'text', type: 'string', mentions: true }])),
        String(version),
      ).toContainEqual({ path: `${FIELDS}[0].mentions`, message: ONLY });
    }
  });

  it('is refused on a table column and on another field type', () => {
    expect(
      issuesOf(
        spec(MENTIONS_VERSION, [
          {
            key: 'rows',
            type: 'table',
            columns: [{ key: 'c', type: 'string', mentions: true }],
          },
        ]),
      ),
    ).toContainEqual({
      path: `${FIELDS}[0].columns[0].mentions`,
      message: 'only valid on a field, not on a table column',
    });
    expect(
      issuesOf(
        spec(MENTIONS_VERSION, [
          { key: 'e', type: 'enum', options: ['a'], mentions: true },
        ]),
      ),
    ).toContainEqual({
      path: `${FIELDS}[0].mentions`,
      message: 'only allowed in a string field or column',
    });
  });

  it('keeps accepting suggestions on a mentions field', () => {
    expect(
      issuesOf(
        spec(MENTIONS_VERSION, [
          { key: 'text', type: 'string', mentions: true, suggestions: ['a', 'b'] },
        ]),
      ),
    ).toEqual([]);
  });
});

describe('the mentions and completion warning', () => {
  const warnings = (after: string, mentions = true) =>
    specWarnings(
      parsed([
        {
          key: 'text',
          type: 'string',
          mentions,
          completion: {
            rules: [
              { after: '<(\\w*)', items: ['<a>'] },
              { after, items: ['x'] },
            ],
          },
        },
      ]),
    ).filter((w) => w.code === 'mentions-completion');

  it('warns at the rule whose after matches @a', () => {
    expect(warnings('@(\\w*)').map((w) => w.path)).toEqual([
      `${FIELDS}[0].completion.rules[1].after`,
    ]);
    expect(warnings('@(\\w*)')[0]?.message).toContain('people list');
  });

  it('warns for a rule that matches @ after a space', () => {
    expect(warnings('\\s@(\\w*)')).toHaveLength(1);
  });

  it('warns for a rule that only waits for the @ itself', () => {
    expect(warnings('@()')).toHaveLength(1);
    expect(warnings('\\s@()')).toHaveLength(1);
    expect(warnings('(?:^|\\s)@()')).toHaveLength(1);
  });

  it('does not warn for a rule that never matches @', () => {
    expect(warnings('<(\\w*)')).toEqual([]);
    expect(warnings('(\\w+)')).toEqual([]);
  });

  it('does not warn on a field without mentions', () => {
    expect(warnings('@(\\w*)', false)).toEqual([]);
  });
});

// ---- Values ---------------------------------------------------------------------------------------------

const single = (parsedField: Json): SpecSimpleColumn => parsedField as SpecSimpleColumn;
const ONE = single({ key: 'owner', type: 'person' });
const MANY = single({ key: 'watchers', type: 'person', multiple: true });

describe('the person value', () => {
  it('accepts an email, and a list of emails with no repeats on a multiple field', () => {
    expect(checkSimpleValue(ONE, 'ana@example.com')).toBeNull();
    expect(checkSimpleValue(MANY, ['ana@example.com', 'bruno@example.com'])).toBeNull();
  });

  it('is empty with null, "", no value and []', () => {
    for (const field of [ONE, MANY]) {
      expect(isEmptyFieldValue(field, null)).toBe(true);
      expect(isEmptyFieldValue(field, '')).toBe(true);
      expect(isEmptyFieldValue(field, undefined)).toBe(true);
      expect(isEmptyFieldValue(field, [])).toBe(true);
    }
    expect(isEmptyFieldValue(ONE, 'ana@example.com')).toBe(false);
    expect(isEmptyFieldValue(MANY, ['ana@example.com'])).toBe(false);
  });

  it('refuses what is not an email as invalid-value', () => {
    expect(checkSimpleValue(ONE, 'ana')).toBe('invalid-value');
    expect(checkSimpleValue(ONE, 'a@b@c')).toBe('invalid-value');
    expect(checkSimpleValue(ONE, '[ana@example.com]')).toBe('invalid-value');
    expect(checkSimpleValue(ONE, 3)).toBe('invalid-value');
    expect(checkSimpleValue(MANY, ['ana'])).toBe('invalid-value');
  });

  it('refuses a repeat after normalizing the email', () => {
    expect(checkSimpleValue(MANY, ['ana@x.com', 'ANA@x.com'])).toBe('invalid-value');
    expect(checkSimpleValue(MANY, [' ana@x.com', 'ana@x.com'])).toBe('invalid-value');
  });

  it('refuses a string on a multiple field and a list on a single one', () => {
    expect(checkSimpleValue(MANY, 'ana@example.com')).toBe('invalid-value');
    expect(checkSimpleValue(ONE, ['ana@example.com'])).toBe('invalid-value');
  });

  it('starts empty', () => {
    expect(defaultFieldValue(ONE)).toBeNull();
    expect(defaultFieldValue(MANY)).toBeNull();
  });
});

describe('the person value in a project', () => {
  const s = parsed([
    { key: 'owner', type: 'person', required: true },
    { key: 'watchers', type: 'person', multiple: true },
    { key: 'summary', type: 'string', mentions: true },
  ]);

  function project(): Project {
    let p = applySpecialization(emptyProject(), s, { newId: () => 'LP' });
    p = createMarking(p, {
      id: 'M1',
      containerId: null,
      rect: { x: 0, y: 0, width: 100, height: 50 },
    });
    return addTypedAnnotation(p, {
      id: 'A1',
      markingId: 'M1',
      layerId: 'LP',
      type: { specId: 'people', typeId: 'card' },
    });
  }

  const withValues = (p: Project, values: Record<string, JsonValue>): Project => ({
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === 'A1' ? { ...a, values: { ...a.values, ...values } } : a,
    ),
  });
  const codes = (p: Project) =>
    getAnnotationIssues(p, 'A1').map((i) => [i.code, 'key' in i ? i.key : '']);

  it('an empty required person is pending, and so is [] on a multiple one', () => {
    expect(codes(project())).toEqual([['required-empty', 'owner']]);
    expect(
      codes(withValues(project(), { owner: 'ana@example.com', watchers: [] })),
    ).toEqual([]);
  });

  it('a stored value that is not an email is invalid-value', () => {
    const p = withValues(project(), {
      owner: 'ana',
      watchers: ['ana@x.com', 'ANA@x.com'],
    });
    expect(codes(p)).toEqual([
      ['invalid-value', 'owner'],
      ['invalid-value', 'watchers'],
    ]);
    expect(
      codes(withValues(project(), { owner: 'a@x.com', watchers: 'b@x.com' })),
    ).toEqual([['invalid-value', 'watchers']]);
  });

  it('an email that is not among the people is valid (the tool never locks)', () => {
    expect(
      codes(
        withValues(project(), { owner: 'stranger@elsewhere.org', watchers: ['x@y.z'] }),
      ),
    ).toEqual([]);
  });

  it('setFieldValue stores a valid value, normalizes the empties to null and refuses the rest', () => {
    let p = setFieldValue(project(), 'A1', 'owner', 'ana@example.com');
    p = setFieldValue(p, 'A1', 'watchers', ['bruno@example.com']);
    expect(p.annotations[0]?.values).toMatchObject({
      owner: 'ana@example.com',
      watchers: ['bruno@example.com'],
    });
    p = setFieldValue(p, 'A1', 'watchers', []);
    expect(p.annotations[0]?.values?.watchers).toBeNull();
    expect(() => setFieldValue(p, 'A1', 'owner', 'ana')).toThrow();
    expect(() => setFieldValue(p, 'A1', 'watchers', 'a@b.c')).toThrow();
    expect(() => setFieldValue(p, 'A1', 'watchers', ['a@b.c', 'A@B.C'])).toThrow();
  });
});
