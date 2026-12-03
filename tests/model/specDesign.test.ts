// `formatVersion` 29 (stage #3585, DG2; decisions 9 to 14): the `design` section at the root and `topics` on a
// library document. Both are kept as written and are outside the version contract (`diffSpecs` ignores them).
import { describe, expect, it } from 'vitest';
import {
  SPEC_FORMAT_VERSION,
  SPEC_FORMAT_VERSIONS,
  parseSpec,
  serializeSpec,
  specWarnings,
} from '../../src/model';
import { diffSpecs } from '../../src/model/specVersions';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const ONLY_V29 = 'only allowed with formatVersion 29';

/** A specialization with the tokens, the class set, the types and the documents that `design` points at. */
function base(edit?: (spec: Json) => void, formatVersion = 29): Json {
  const spec: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'ui',
    name: 'UI',
    version: 1,
    tokens: {
      values: {
        'space-4': { $value: 4, $group: 'space' },
        'space-8': { $value: 8, $group: 'space' },
        'space-16': { $value: 16, $group: 'space' },
        'space-24': { $value: 24, $group: 'space' },
        'type-title': { $value: { size: 20, weight: 600 }, $group: 'type' },
        'type-body': { $value: { size: 14, weight: 400 }, $group: 'type' },
        'type-caption': { $value: 12, $group: 'type' },
        ink: '#112233',
        family: 'Sans',
        'old-gap': {
          $value: 3,
          $group: 'old',
          $notices: [{ kind: 'deprecated', message: 'Old.' }],
        },
        'mixed-a': { $value: 5, $group: 'mixed' },
        'mixed-b': { $value: '#445566', $group: 'mixed' },
        'role-bad': { $value: '#445566', $group: 'bad-roles' },
        'role-comp': { $value: { weight: 400 }, $group: 'comp-roles' },
      },
    },
    containerClasses: [
      {
        id: 'window',
        name: 'Window',
        by: 'width',
        classes: [
          { id: 'compact', name: 'Compact', below: 600 },
          { id: 'expanded', name: 'Expanded' },
        ],
      },
    ],
    documents: [
      { id: 'conventions', name: 'Conventions', doc: 'guides/conventions.md' },
      { id: 'content', name: 'Content', doc: 'guides/content.md' },
    ],
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [
          {
            id: 'button',
            name: 'Button',
            fields: [
              {
                key: 'variant',
                type: 'enum',
                options: ['primary', 'secondary', 'ghost'],
              },
              { key: 'label', type: 'string' },
              {
                key: 'rows',
                type: 'table',
                columns: [{ key: 'tone', type: 'enum', options: ['a', 'b'] }],
              },
            ],
          },
          { id: 'floating-action', name: 'Floating action', fields: [] },
        ],
      },
    ],
    design: {
      spacing: {
        scale: { $tokens: 'space' },
        screenMargin: {
          by: 'window',
          values: { compact: { $token: 'space-16' }, expanded: 24 },
        },
      },
      typography: { roles: { $tokens: 'type' } },
      actions: {
        primary: [
          { type: 'button', where: { variant: 'primary' } },
          { type: 'floating-action' },
        ],
      },
      rules: [
        { id: 'lib.cards-gap', topic: 'spacing', text: 'Cards in a list are 8 apart.' },
        {
          overrides: 'alignment.center-short-only',
          off: true,
          reason: 'Empty states center.',
        },
        {
          overrides: 'typography.max-sizes',
          params: { max: 5 },
          reason: 'The overview adds a display size.',
        },
      ],
    },
  };
  edit?.(spec);
  return spec;
}

/** The problems of `edit(base())` as `path: message` (empty when the file is valid). */
function problems(edit: (spec: Json) => void, formatVersion = 29): string[] {
  const result = parseSpec(base(edit, formatVersion));
  return result.ok ? [] : result.issues.map((i) => `${i.path}: ${i.message}`);
}

const design = (edit: (d: Json) => void) => (spec: Json) => edit(spec.design);
const rules = (...entries: Json[]) => design((d) => (d.rules = entries));

describe('the version', () => {
  it('is 29, the last of the accepted list', () => {
    expect(SPEC_FORMAT_VERSION).toBe(29);
    expect(SPEC_FORMAT_VERSIONS[SPEC_FORMAT_VERSIONS.length - 1]).toBe(29);
  });

  it('accepts the complete section at version 29', () => {
    expect(problems(() => undefined)).toEqual([]);
  });

  it('refuses design below 29, at design', () => {
    expect(problems(() => undefined, 28)).toContain(`design: ${ONLY_V29}`);
    expect(problems(() => undefined, 21)).toContain(`design: ${ONLY_V29}`);
  });

  it('refuses topics below 29, at documents[<i>].topics', () => {
    const out = problems((s) => {
      delete s.design;
      s.documents[1].topics = ['content'];
    }, 28);
    expect(out).toEqual([`documents[1].topics: ${ONLY_V29}`]);
  });

  it('parses a version 29 file with neither key as before', () => {
    const result = parseSpec(
      base((s) => {
        delete s.design;
      }),
    );
    expect(result.ok).toBe(true);
  });
});

describe('the shape', () => {
  it.each([
    ['a group scale', { $tokens: 'space' }],
    ['a list of numbers', [4, 8, 16]],
    ['a list of tokens and numbers', [{ $token: 'space-4' }, 8, { $token: 'space-16' }]],
  ])('parses spacing.scale as %s', (_name, scale) => {
    expect(problems(design((d) => (d.spacing.scale = scale)))).toEqual([]);
  });

  it.each([
    ['a number', 16],
    ['zero', 0],
    ['a token', { $token: 'space-16' }],
    ['a map by class set', { by: 'window', values: { compact: 16 } }],
  ])('parses spacing.screenMargin as %s', (_name, margin) => {
    expect(problems(design((d) => (d.spacing.screenMargin = margin)))).toEqual([]);
  });

  it.each([
    ['a group', { $tokens: 'type' }],
    ['a list of names', ['type-title', 'type-caption']],
  ])('parses typography.roles as %s', (_name, roles) => {
    expect(problems(design((d) => (d.typography.roles = roles)))).toEqual([]);
  });

  it('parses a list of options and a bare type in actions.primary', () => {
    expect(
      problems(
        design(
          (d) =>
            (d.actions.primary = [
              { type: 'button', where: { variant: ['primary', 'secondary'] } },
              { type: 'floating-action' },
            ]),
        ),
      ),
    ).toEqual([]);
  });

  it('parses every key alone', () => {
    for (const key of ['spacing', 'typography', 'actions', 'rules']) {
      const out = problems((s) => {
        s.design = { [key]: base().design[key] };
      });
      expect(out).toEqual([]);
    }
  });

  it('refuses an empty design', () => {
    expect(problems((s) => (s.design = {}))).toEqual(['design: cannot be empty']);
  });

  it.each([
    ['design', (s: Json) => (s.design.extra = 1), 'design.extra'],
    ['spacing', (s: Json) => (s.design.spacing.extra = 1), 'design.spacing.extra'],
    [
      'screenMargin',
      (s: Json) => (s.design.spacing.screenMargin.extra = 1),
      'design.spacing.screenMargin.extra',
    ],
    [
      'typography',
      (s: Json) => (s.design.typography.extra = 1),
      'design.typography.extra',
    ],
    ['actions', (s: Json) => (s.design.actions.extra = 1), 'design.actions.extra'],
    [
      'a primary entry',
      (s: Json) => (s.design.actions.primary[0].extra = 1),
      'design.actions.primary[0].extra',
    ],
    ['an own rule', (s: Json) => (s.design.rules[0].extra = 1), 'design.rules[0].extra'],
    ['a change', (s: Json) => (s.design.rules[1].extra = 1), 'design.rules[1].extra'],
  ])('every object is strict: %s', (_name, edit, path) => {
    expect(problems(edit)).toEqual([`${path}: unknown key: extra`]);
  });
});

describe('the token checks', () => {
  it('a token group with no token', () => {
    expect(problems(design((d) => (d.spacing.scale = { $tokens: 'nope' })))).toEqual([
      'design.spacing.scale: the token group "nope" has no token',
    ]);
  });

  it('a group of only deprecated tokens has no token', () => {
    expect(problems(design((d) => (d.spacing.scale = { $tokens: 'old' })))).toEqual([
      'design.spacing.scale: the token group "old" has no token',
    ]);
  });

  it('a group member that is not a number', () => {
    expect(problems(design((d) => (d.spacing.scale = { $tokens: 'mixed' })))).toEqual([
      'design.spacing.scale: the token "mixed-b" of the group "mixed" is not a number',
    ]);
  });

  it('a token that does not exist', () => {
    expect(problems(design((d) => (d.spacing.scale = [4, { $token: 'nope' }])))).toEqual([
      'design.spacing.scale[1]: the token "nope" does not exist in the specialization tokens',
    ]);
  });

  it('a dotted field of a composite is a number token', () => {
    expect(
      problems(design((d) => (d.spacing.scale = [4, { $token: 'type-title.size' }]))),
    ).toEqual([]);
  });

  it('malformed tokens add no follow-on token errors', () => {
    const out = problems((spec) => {
      spec.tokens = { values: null };
      spec.design.spacing.scale = { $tokens: 'space' };
      spec.design.spacing.screenMargin = { $token: 'x' };
      spec.design.typography.roles = ['y'];
    });
    expect(out.filter((p) => p.startsWith('design.'))).toEqual([]);
  });

  it.each([
    ['ink', 'color'],
    ['family', 'font family'],
    ['type-title', 'composite'],
  ])('a token of another kind: %s is a %s', (name, kind) => {
    expect(problems(design((d) => (d.spacing.scale = [4, { $token: name }])))).toEqual([
      `design.spacing.scale[1]: the token "${name}" is a ${kind}, but a number is expected here`,
    ]);
  });

  it('a literal of 0 or less', () => {
    expect(problems(design((d) => (d.spacing.scale = [4, 0])))).toEqual([
      'design.spacing.scale[1]: must be a number greater than 0',
    ]);
  });

  it('a scale with fewer than two items', () => {
    expect(problems(design((d) => (d.spacing.scale = [4])))).toHaveLength(1);
  });

  it('a negative screen margin', () => {
    expect(problems(design((d) => (d.spacing.screenMargin = -1)))).toEqual([
      'design.spacing.screenMargin: must be a number of 0 or more',
    ]);
  });

  it('a margin token that does not exist', () => {
    expect(
      problems(design((d) => (d.spacing.screenMargin = { $token: 'nope' }))),
    ).toEqual([
      'design.spacing.screenMargin: the token "nope" does not exist in the specialization tokens',
    ]);
  });

  it('a class set that is not declared', () => {
    expect(
      problems(
        design((d) => (d.spacing.screenMargin = { by: 'nope', values: { compact: 16 } })),
      ),
    ).toEqual([
      'design.spacing.screenMargin.by: the container class set "nope" is not declared',
    ]);
  });

  it('a class outside its set', () => {
    expect(
      problems(
        design((d) => (d.spacing.screenMargin = { by: 'window', values: { huge: 16 } })),
      ),
    ).toEqual([
      'design.spacing.screenMargin.values.huge: the set "window" has no class "huge"',
    ]);
  });

  it('a margin by class needs at least one class', () => {
    expect(
      problems(design((d) => (d.spacing.screenMargin = { by: 'window', values: {} }))),
    ).toEqual(['design.spacing.screenMargin.values: cannot be empty']);
  });

  it('a role group whose member is not a type role', () => {
    expect(
      problems(design((d) => (d.typography.roles = { $tokens: 'bad-roles' }))),
    ).toEqual([
      'design.typography.roles: the token "role-bad" of the group "bad-roles" is not a type role (a composite with a number size, or a number)',
    ]);
    expect(
      problems(design((d) => (d.typography.roles = { $tokens: 'comp-roles' }))),
    ).toEqual([
      'design.typography.roles: the token "role-comp" of the group "comp-roles" is not a type role (a composite with a number size, or a number)',
    ]);
  });

  it('a role token that is not a type role, and one that does not exist', () => {
    expect(
      problems(design((d) => (d.typography.roles = ['type-title', 'ink', 'nope']))),
    ).toEqual([
      'design.typography.roles[1]: the token "ink" is not a type role (a composite with a number size, or a number)',
      'design.typography.roles[2]: the token "nope" does not exist in the specialization tokens',
    ]);
  });

  it('a role group with no token', () => {
    expect(problems(design((d) => (d.typography.roles = { $tokens: 'nope' })))).toEqual([
      'design.typography.roles: the token group "nope" has no token',
    ]);
  });
});

describe('actions.primary', () => {
  it('a type that does not exist', () => {
    expect(problems(design((d) => (d.actions.primary = [{ type: 'nope' }])))).toEqual([
      'design.actions.primary[0].type: the type "nope" does not exist',
    ]);
  });

  it('a field that is not a top-level enum', () => {
    expect(
      problems(
        design((d) => (d.actions.primary = [{ type: 'button', where: { label: 'x' } }])),
      ),
    ).toEqual([
      'design.actions.primary[0].where.label: the type "button" has no enum field "label"',
    ]);
    expect(
      problems(
        design((d) => (d.actions.primary = [{ type: 'button', where: { tone: 'a' } }])),
      ),
    ).toEqual([
      'design.actions.primary[0].where.tone: the type "button" has no enum field "tone"',
    ]);
  });

  it('an option outside the field, alone and in a list', () => {
    expect(
      problems(
        design(
          (d) => (d.actions.primary = [{ type: 'button', where: { variant: 'huge' } }]),
        ),
      ),
    ).toEqual([
      'design.actions.primary[0].where.variant: the field "variant" has no option "huge"',
    ]);
    expect(
      problems(
        design(
          (d) =>
            (d.actions.primary = [
              { type: 'button', where: { variant: ['primary', 'huge'] } },
            ]),
        ),
      ),
    ).toEqual([
      'design.actions.primary[0].where.variant[1]: the field "variant" has no option "huge"',
    ]);
  });

  it('an empty list', () => {
    expect(problems(design((d) => (d.actions.primary = [])))).toEqual([
      'design.actions.primary: cannot be empty',
    ]);
  });
});

describe('rules', () => {
  const own = { id: 'lib.x', topic: 'spacing', text: 'T.' };
  const change = { overrides: 'spacing.scale', reason: 'Why.', off: true };

  it('an own rule id without lib.', () => {
    expect(problems(rules({ ...own, id: 'spacing.x' }))).toEqual([
      'design.rules[0].id: invalid rule id; use lib.[a-z0-9][a-z0-9-]*',
    ]);
    expect(problems(rules({ ...own, id: 'lib.' }))).toHaveLength(1);
    expect(problems(rules({ ...own, id: 'lib.Up' }))).toHaveLength(1);
  });

  it('a repeated id', () => {
    expect(problems(rules(own, own))).toEqual([
      'design.rules[1].id: id "lib.x" repeated',
    ]);
  });

  it('an unknown topic', () => {
    expect(problems(rules({ ...own, topic: 'nope' }))).toEqual([
      'design.rules[0].topic: unknown topic "nope"',
    ]);
  });

  it('an empty overrides is "cannot be empty", not "must be text"', () => {
    expect(problems(rules({ ...change, overrides: '' }))).toEqual([
      expect.stringMatching(/^design\.rules\[0\]\.overrides: .*empty/),
    ]);
  });

  it('a missing id, topic, text or reason is required', () => {
    expect(problems(rules({ topic: 'spacing', text: 'T.' }))).toEqual([
      'design.rules[0].id: required',
    ]);
    expect(problems(rules({ id: 'lib.x', text: 'T.' }))).toEqual([
      'design.rules[0].topic: required',
    ]);
    expect(problems(rules({ id: 'lib.x', topic: 'spacing' }))).toEqual([
      'design.rules[0].text: required',
    ]);
    expect(problems(rules({ overrides: 'spacing.scale', off: true }))).toEqual([
      'design.rules[0].reason: required',
    ]);
  });

  it('the text and the reason hold 1 to 500 characters', () => {
    expect(problems(rules({ ...own, text: 'x'.repeat(500) }))).toEqual([]);
    expect(problems(rules({ ...own, text: 'x'.repeat(501) }))).toHaveLength(1);
    expect(problems(rules({ ...change, reason: 'x'.repeat(501) }))).toHaveLength(1);
    expect(problems(rules({ ...change, reason: '' }))).toHaveLength(1);
  });

  it('severity is must or should, and why is text', () => {
    expect(problems(rules({ ...own, severity: 'must', why: 'Because.' }))).toEqual([]);
    expect(problems(rules({ ...own, severity: 'should' }))).toEqual([]);
    expect(problems(rules({ ...own, severity: 'never' }))).toHaveLength(1);
  });

  it('the second change to the same rule', () => {
    expect(
      problems(
        rules(change, { ...change, params: undefined, off: undefined, check: false }),
      ),
    ).toEqual([
      'design.rules[1].overrides: the rule "spacing.scale" is already changed by another entry',
    ]);
  });

  it('a change with none of off, params and check', () => {
    expect(problems(rules({ overrides: 'spacing.scale', reason: 'Why.' }))).toEqual([
      'design.rules[0]: a change needs off, params or check',
    ]);
  });

  it('off excludes params and check', () => {
    const out = ['design.rules[0]: off excludes params and check'];
    expect(problems(rules({ ...change, params: { x: 1 } }))).toEqual(out);
    expect(problems(rules({ ...change, check: false }))).toEqual(out);
  });

  it('off is only true and check is only false', () => {
    expect(
      problems(rules({ overrides: 'spacing.scale', reason: 'Why.', off: false })),
    ).toEqual(['design.rules[0].off: must be true']);
    expect(
      problems(rules({ overrides: 'spacing.scale', reason: 'Why.', check: true })),
    ).toEqual(['design.rules[0].check: must be false']);
    expect(
      problems(rules({ overrides: 'spacing.scale', reason: 'Why.', check: false })),
    ).toEqual([]);
  });

  it('a negative parameter, and an empty params', () => {
    expect(
      problems(
        rules({ overrides: 'typography.max-sizes', reason: 'W.', params: { max: -1 } }),
      ),
    ).toEqual(['design.rules[0].params.max: must be a number of 0 or more']);
    expect(
      problems(rules({ overrides: 'typography.max-sizes', reason: 'W.', params: {} })),
    ).toEqual(['design.rules[0].params: cannot be empty']);
    expect(
      problems(
        rules({ overrides: 'typography.max-sizes', reason: 'W.', params: { max: 0 } }),
      ),
    ).toEqual([]);
  });

  it('a must rule is changed like any other, with no error and no warning', () => {
    const edit = rules({
      overrides: 'color.text-contrast',
      off: true,
      reason: 'Decorative.',
    });
    expect(problems(edit)).toEqual([]);
    const parsed = parseSpec(base(edit));
    expect(parsed.ok && specWarnings(parsed.spec)).toEqual([]);
    const loose = parseSpec(
      base(
        rules({
          overrides: 'color.text-contrast',
          params: { min: 3 },
          reason: 'Large display text only.',
        }),
      ),
    );
    expect(loose.ok && specWarnings(loose.spec)).toEqual([]);
  });
});

describe('the warnings', () => {
  it('an unknown rule id and an unknown parameter are warnings, and the file stays valid', () => {
    const parsed = parseSpec(
      base(
        rules(
          { overrides: 'spacing.future-rule', off: true, reason: 'Newer catalog.' },
          {
            overrides: 'typography.max-sizes',
            params: { max: 5, future: 1 },
            reason: 'W.',
          },
        ),
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const out = specWarnings(parsed.spec).filter((w) => w.code.startsWith('design-'));
    expect(out.map((w) => [w.code, w.path, w.message])).toEqual([
      [
        'design-unknown-rule',
        'design.rules[0].overrides',
        'the design guide has no rule "spacing.future-rule"',
      ],
      [
        'design-unknown-param',
        'design.rules[1].params.future',
        'the rule "typography.max-sizes" has no parameter "future"',
      ],
    ]);
  });

  it('a file with known rules and parameters has no design warning', () => {
    const parsed = parseSpec(base());
    expect(
      parsed.ok && specWarnings(parsed.spec).filter((w) => w.code.startsWith('design-')),
    ).toEqual([]);
  });
});

describe('documents[].topics', () => {
  it('accepts a list of distinct topic ids', () => {
    expect(
      problems((s) => (s.documents[0].topics = ['spacing', 'layout', 'components'])),
    ).toEqual([]);
  });

  it('an unknown topic and a repeated one', () => {
    expect(problems((s) => (s.documents[0].topics = ['spacing', 'nope']))).toEqual([
      'documents[0].topics[1]: unknown topic "nope"',
    ]);
    expect(problems((s) => (s.documents[0].topics = ['spacing', 'spacing']))).toEqual([
      'documents[0].topics[1]: topic "spacing" repeated',
    ]);
  });

  it('an empty list', () => {
    expect(problems((s) => (s.documents[0].topics = []))).toEqual([
      'documents[0].topics: cannot be empty',
    ]);
  });
});

describe('as written, and outside the version contract', () => {
  it('keeps design and topics as the file wrote them, references unresolved', () => {
    const input = base((s) => {
      s.documents[0].topics = ['spacing', 'layout'];
    });
    const parsed = parseSpec(input);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.design).toEqual(input.design);
    expect(parsed.spec.documents?.[0]?.topics).toEqual(['spacing', 'layout']);
    const again = parseSpec(JSON.parse(serializeSpec(parsed.spec)));
    expect(again.ok && again.spec.design).toEqual(input.design);
  });

  it('diffSpecs reports nothing when only design or topics change', () => {
    const before = parseSpec(base());
    const after = parseSpec(
      base((s) => {
        s.design.spacing.scale = [4, 8];
        s.design.rules.pop();
        s.documents[1].topics = ['content'];
      }),
    );
    expect(before.ok && after.ok).toBe(true);
    if (!before.ok || !after.ok) return;
    expect(diffSpecs(before.spec, after.spec)).toEqual([]);
  });
});
