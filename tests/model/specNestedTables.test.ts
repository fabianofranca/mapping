// `formatVersion` 34 (stage #4119, NT1; decisions 10 to 13): a `table` column inside a `table` field's
// `columns`, up to NESTING_MAX_DEPTH levels (the top-level table is level 1). Valid from 34; before it
// `only allowed with formatVersion 34` at `…columns[c].type`; the fifth level is `spec.nestingTooDeep`
// at its path; the rules of a column hold at every level; the example rows are checked at every level.
import { describe, expect, it } from 'vitest';
import { SPEC_FORMAT_VERSION, SPEC_FORMAT_VERSIONS, parseSpec } from '../../src/model';
import { NESTING_MAX_DEPTH } from '../../src/model/spec';
import { specMessages } from '../../src/model/messages/spec';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TYPE = 'layers[0].annotationTypes[0]';
const FIELD = `${TYPE}.fields[0]`;
const TOO_DEEP =
  'a field nests at most 4 levels of tables and objects; the top-level field is level 1';

/**
 * The columns of a table that has `levels - 1` tables below it, one inside the other: `name` and `state`,
 * plus (when `levels > 1`) a table column `level<levels>` with the columns of the next one down.
 */
function nested(levels: number): Json[] {
  const columns: Json[] = [
    { key: 'name', type: 'string' },
    { key: 'state', type: 'enum', options: ['available', 'selected'] },
  ];
  if (levels > 1) {
    columns.push({ key: `level${levels}`, type: 'table', columns: nested(levels - 1) });
  }
  return columns;
}

/** A chain whose outermost table has `levels` levels (the `variations` field is level 1). */
function chain(levels: number): Json {
  return { key: 'variations', type: 'table', columns: nested(levels) };
}

function spec(formatVersion: number, edit?: (spec: Json) => void): Json {
  const result: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'nested-tables',
    name: 'Nested tables',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [
          {
            id: 'picker',
            name: 'Picker',
            fields: [
              {
                key: 'variations',
                type: 'table',
                columns: [
                  { key: 'section', type: 'string' },
                  {
                    key: 'options',
                    type: 'table',
                    columns: [
                      { key: 'value', type: 'string' },
                      { key: 'state', type: 'enum', options: ['available', 'selected'] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  edit?.(result);
  return result;
}

const issuesOf = (value: Json) => {
  const result = parseSpec(value);
  return result.ok ? [] : result.issues;
};

/** The columns of `variations.options` (level 2). */
const optionsColumns = (s: Json): Json[] =>
  s.layers[0].annotationTypes[0].fields[0].columns[1].columns;
/** The `variations` field. */
const variations = (s: Json): Json => s.layers[0].annotationTypes[0].fields[0];
const OPTIONS = `${FIELD}.columns[1]`;

describe('formatVersion 34: the nested table column', () => {
  it('35 is the current version, 34 is still accepted and the cap is 4 levels across tables and objects', () => {
    expect(SPEC_FORMAT_VERSION).toBe(35);
    expect(SPEC_FORMAT_VERSIONS).toContain(34);
    expect(SPEC_FORMAT_VERSIONS).toContain(35);
    expect(NESTING_MAX_DEPTH).toBe(4);
  });

  it('a table column inside a table is valid in 34 and is kept in the parsed spec', () => {
    const result = parseSpec(spec(34));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const field = result.spec.layers[0]?.annotationTypes[0]?.fields[0];
    expect(field).toMatchObject({
      key: 'variations',
      columns: [
        { key: 'section', type: 'string' },
        { key: 'options', type: 'table', columns: [{ key: 'value' }, { key: 'state' }] },
      ],
    });
  });

  it('below 34 the column is refused at its type, with the version in the text', () => {
    for (const version of [33, 31, 10, 7]) {
      expect(issuesOf(spec(version)), String(version)).toContainEqual(
        expect.objectContaining({
          path: `${OPTIONS}.type`,
          message: 'only allowed with formatVersion 34',
        }),
      );
    }
  });

  it('below 34 the nested level is gated at the column, not inside it', () => {
    const issues = issuesOf(spec(33));
    expect(issues.filter((i) => i.path.startsWith(OPTIONS))).toEqual([
      expect.objectContaining({ path: `${OPTIONS}.type` }),
    ]);
  });

  it('a codeRef column keeps spec.columnTypeNotAllowed', () => {
    const issues = issuesOf(
      spec(34, (s) => {
        s.layers[0].annotationTypes[0].fields[0].columns.push({
          key: 'old',
          type: 'codeRef',
        });
      }),
    );
    expect(issues).toContainEqual(
      expect.objectContaining({
        path: `${FIELD}.columns[2].type`,
        code: 'spec.columnTypeNotAllowed',
      }),
    );
  });

  it('levels 2, 3 and 4 are valid; level 5 is refused at its exact path', () => {
    for (const levels of [2, 3, 4]) {
      expect(
        issuesOf(
          spec(34, (s) => (s.layers[0].annotationTypes[0].fields = [chain(levels)])),
        ),
      ).toEqual([]);
    }
    const issues = issuesOf(
      spec(34, (s) => (s.layers[0].annotationTypes[0].fields = [chain(5)])),
    );
    // chain(5): variations (1) > level4 (2) > level3 (3) > level2 (4) > level... the fifth is the table column at depth 5.
    const tooDeep = issues.filter((i) => i.message === TOO_DEEP);
    expect(tooDeep).toHaveLength(1);
    expect(tooDeep[0]).toMatchObject({
      path: `${FIELD}.columns[2].columns[2].columns[2].columns[2].type`,
      code: 'spec.nestingTooDeep',
    });
  });

  it('the depth cap message is in the catalog', () => {
    expect(specMessages['spec.nestingTooDeep']).toBe(TOO_DEEP);
  });

  it('a table column at level 3 needs columns, not empty', () => {
    const level3 = (s: Json) => {
      optionsColumns(s).push({ key: 'parts', type: 'table', columns: [] });
    };
    expect(issuesOf(spec(34, level3))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.columns[2].columns`,
        message: 'required and not empty in a table',
      }),
    );
    const missing = (s: Json) => {
      optionsColumns(s).push({ key: 'parts', type: 'table' });
    };
    expect(issuesOf(spec(34, missing))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.columns[2].columns`,
        message: 'required and not empty in a table',
      }),
    );
  });

  it('keys are unique within their own table, and the same key in another table is fine', () => {
    const repeated = (s: Json) => {
      optionsColumns(s).push({ key: 'value', type: 'string' });
    };
    expect(issuesOf(spec(34, repeated))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.columns[2].key`,
        message: 'key "value" repeated',
      }),
    );
    // `state` repeats the outer table's key `options`? no: a column named like an outer one is allowed.
    const shadow = (s: Json) => {
      optionsColumns(s).push({ key: 'section', type: 'string' });
    };
    expect(issuesOf(spec(34, shadow))).toEqual([]);
  });

  it('rowLabel is a string column of its own table; tags need a rowLabel', () => {
    const badLabel = (s: Json) => {
      variations(s).columns[1].rowLabel = 'state';
    };
    expect(issuesOf(spec(34, badLabel))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.rowLabel`,
        message: '"state" must be a string column of the table',
      }),
    );
    const noLabel = (s: Json) => {
      variations(s).columns[1].tags = ['option'];
    };
    expect(issuesOf(spec(34, noLabel))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.rowLabel`,
        message: 'required in a table with tags',
      }),
    );
    const ok = (s: Json) => {
      variations(s).columns[1].rowLabel = 'value';
      variations(s).columns[1].tags = ['option'];
    };
    expect(issuesOf(spec(34, ok))).toEqual([]);
  });

  it('required and a description are valid on a nested table column', () => {
    const edit = (s: Json) => {
      Object.assign(variations(s).columns[1], {
        required: true,
        description: 'The options',
      });
    };
    expect(issuesOf(spec(34, edit))).toEqual([]);
  });

  it('group, visibleWhen and codeOnly are refused on a nested column, as on any column', () => {
    for (const [key, value] of [
      ['group', 'main'],
      ['codeOnly', true],
      ['visibleWhen', { field: 'section', equals: 'a' }],
    ] as const) {
      const edit = (s: Json) => {
        variations(s).columns[1][key] = value;
      };
      expect(
        issuesOf(spec(34, edit)).some((i) => i.path === `${OPTIONS}.${key}`),
        key,
      ).toBe(true);
    }
  });

  it('default, options and accepts are refused on a nested table column', () => {
    for (const [key, value] of [
      ['default', 'x'],
      ['options', ['a']],
      ['accepts', { free: true }],
    ] as const) {
      const edit = (s: Json) => {
        variations(s).columns[1][key] = value;
      };
      expect(
        issuesOf(spec(34, edit)).some((i) => i.path === `${OPTIONS}.${key}`),
        key,
      ).toBe(true);
    }
  });

  it('the string columns of a nested table take suggestions and linkedRef as today', () => {
    const ok = (s: Json) => {
      optionsColumns(s).push({ key: 'link', type: 'ref', accepts: { free: true } });
      Object.assign(optionsColumns(s)[0]!, {
        suggestions: ['Black', 'White'],
        linkedRef: 'link',
      });
    };
    expect(issuesOf(spec(34, ok))).toEqual([]);
    const bad = (s: Json) => {
      Object.assign(optionsColumns(s)[0]!, { suggestions: [] });
    };
    expect(issuesOf(spec(34, bad))).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.columns[0].suggestions`,
        message: 'cannot be empty; remove the key or list at least one suggestion',
      }),
    );
    const noRef = (s: Json) => {
      Object.assign(optionsColumns(s)[0]!, { linkedRef: 'missing' });
    };
    expect(issuesOf(spec(34, noRef))).toContainEqual(
      expect.objectContaining({ path: `${OPTIONS}.columns[0].linkedRef` }),
    );
  });

  it('notices on a nested column are checked (kind and the version)', () => {
    const edit = (s: Json) => {
      optionsColumns(s)[0]!.notices = [{ kind: 'deprecated', message: 'Use state' }];
    };
    expect(issuesOf(spec(34, edit))).toEqual([]);
    const bad = (s: Json) => {
      optionsColumns(s)[0]!.notices = [
        { kind: 'deprecated', message: 'a' },
        { kind: 'deprecated', message: 'a' },
      ];
    };
    expect(issuesOf(spec(34, bad)).length).toBeGreaterThan(0);
  });

  it('sources on a nested column read like a column: an enum value outside the options is refused', () => {
    const edit = (s: Json) => {
      optionsColumns(s)[1]!.sources = [
        { system: 'figma', name: 'State', values: { on: 'selected', off: 'gone' } },
      ];
    };
    const issues = issuesOf(spec(34, edit));
    expect(issues).toContainEqual(
      expect.objectContaining({
        path: `${OPTIONS}.columns[1].sources[0].values.off`,
      }),
    );
  });

  describe('example rows at every level', () => {
    const withExample = (values: Json) => (s: Json) => {
      s.layers[0].annotationTypes[0].examples = [{ name: 'Colors', values }];
    };
    const EXAMPLE = `${TYPE}.examples[0].values`;

    it('valid rows at both levels', () => {
      expect(
        issuesOf(
          spec(
            34,
            withExample({
              variations: [
                {
                  section: 'Color:',
                  options: [
                    { value: 'Black', state: 'selected' },
                    { value: 'White', state: 'available' },
                  ],
                },
                { section: 'Size:', options: [] },
              ],
            }),
          ),
        ),
      ).toEqual([]);
    });

    it('an unknown column, a wrong cell and a non-list cell are refused at the full path', () => {
      const issues = issuesOf(
        spec(
          34,
          withExample({
            variations: [
              { section: 'a', options: [{ value: 'x', state: 'selected' }] },
              {
                section: 'b',
                options: [
                  { value: 'x', state: 'available' },
                  { value: 'y', nope: 1 },
                  { value: 'z', state: 'gone' },
                ],
              },
              { section: 'c', options: 'not a list' },
            ],
          }),
        ),
      );
      const paths = issues.map((i) => i.path);
      expect(paths).toContain(`${EXAMPLE}.variations[1].options[1].nope`);
      expect(paths).toContain(`${EXAMPLE}.variations[1].options[2].state`);
      expect(paths).toContain(`${EXAMPLE}.variations[2].options`);
      expect(paths).not.toContain(`${EXAMPLE}.variations[0].options[0].state`);
    });

    it('a row that is not an object is refused at its index', () => {
      const issues = issuesOf(
        spec(34, withExample({ variations: [{ section: 'a', options: ['x'] }] })),
      );
      expect(issues.map((i) => i.path)).toContain(`${EXAMPLE}.variations[0].options[0]`);
    });

    it('a ref cell in a nested example row is refused, as at the first level', () => {
      const edit = (s: Json) => {
        optionsColumns(s).push({ key: 'link', type: 'ref', accepts: { free: true } });
        withExample({
          variations: [
            { section: 'a', options: [{ value: 'x', link: 'mapping://p/m/1' }] },
          ],
        })(s);
      };
      expect(issuesOf(spec(34, edit)).map((i) => i.path)).toContain(
        `${EXAMPLE}.variations[0].options[0].link`,
      );
    });

    it('the rows at level 3 and 4 are checked too', () => {
      const edit = (s: Json) => {
        s.layers[0].annotationTypes[0].fields = [chain(4)];
        s.layers[0].annotationTypes[0].examples = [
          {
            name: 'Deep',
            values: {
              variations: [
                {
                  name: 'a',
                  level4: [
                    {
                      name: 'b',
                      level3: [{ name: 'c', level2: [{ name: 'd', state: 'gone' }] }],
                    },
                  ],
                },
              ],
            },
          },
        ];
      };
      expect(issuesOf(spec(34, edit)).map((i) => i.path)).toContain(
        `${TYPE}.examples[0].values.variations[0].level4[0].level3[0].level2[0].state`,
      );
    });
  });
});
