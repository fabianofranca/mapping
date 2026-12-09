// `formatVersion` 35 (stage #4557, OB1; decisions 6 to 11): the `object` field type. A top-level field, an
// inner field of an object, or a `table` column, holding `fields`; one depth cap (NESTING_MAX_DEPTH) over
// objects and tables together; `visibleWhen` inside an object reads the siblings of the same object; the
// example values are checked at every level. Valid from 35; before it `only allowed with formatVersion 35`.
import { describe, expect, it } from 'vitest';
import { SPEC_FORMAT_VERSIONS, parseSpec } from '../../src/model';
import { NESTING_MAX_DEPTH } from '../../src/model/spec';
import { specMessages } from '../../src/model/messages/spec';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const TYPE = 'layers[0].annotationTypes[0]';
const FIELD = `${TYPE}.fields[0]`;
const TOO_DEEP =
  'a field nests at most 4 levels of tables and objects; the top-level field is level 1';

/** A spec with one type whose fields are `fields`. */
function specOf(
  formatVersion: number,
  fields: Json[],
  edit?: (spec: Json) => void,
): Json {
  const result: Json = {
    format: 'mapping-spec',
    formatVersion,
    id: 'object-fields',
    name: 'Object fields',
    version: 1,
    layers: [
      {
        id: 'ui',
        name: 'Interface',
        color: '#6750A4',
        annotationTypes: [{ id: 'avatar', name: 'Avatar', fields }],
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

const V = 35;

/** `variant`: a polymorphic object. */
const variant = (): Json => ({
  key: 'variant',
  type: 'object',
  fields: [
    { key: 'kind', type: 'enum', options: ['initial', 'photo', 'icon'] },
    { key: 'category', type: 'string', visibleWhen: { kind: 'initial' } },
    { key: 'url', type: 'string', required: true, visibleWhen: { kind: 'photo' } },
  ],
});

/** An object chain with `levels` objects, the outermost being level 1. */
function chainOfObjects(levels: number): Json {
  const inner: Json[] = [{ key: 'leaf', type: 'string' }];
  if (levels > 1) inner.push(chainOfObjects(levels - 1));
  return { key: `level${levels}`, type: 'object', fields: inner };
}

describe('formatVersion 35: the object field', () => {
  it('35 is a known version and the cap is 4 levels', () => {
    expect(SPEC_FORMAT_VERSIONS).toContain(35);
    expect(NESTING_MAX_DEPTH).toBe(4);
  });

  it('an object is valid in 35 and its inner fields are kept in the parsed spec', () => {
    const result = parseSpec(specOf(V, [variant()]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.spec.layers[0]?.annotationTypes[0]?.fields[0]).toMatchObject({
      key: 'variant',
      type: 'object',
      fields: [{ key: 'kind' }, { key: 'category' }, { key: 'url' }],
    });
  });

  describe('the version gate', () => {
    it('below 35 an object is refused at its type, as a top-level field', () => {
      for (const version of [34, 31, 10, 7]) {
        expect(issuesOf(specOf(version, [variant()])), String(version)).toContainEqual(
          expect.objectContaining({
            path: `${FIELD}.type`,
            message: 'only allowed with formatVersion 35',
          }),
        );
      }
    });

    it('below 35 an object inside an object is refused at its own type', () => {
      const fields = [
        {
          key: 'outer',
          type: 'object',
          fields: [{ ...chainOfObjects(1), key: 'inner' }],
        },
      ];
      const paths = issuesOf(specOf(34, fields)).map((i) => i.path);
      expect(paths).toContain(`${FIELD}.type`);
      expect(paths).toContain(`${FIELD}.fields[0].type`);
    });

    it('below 35 an object column of a table is refused at the column type', () => {
      const table = {
        key: 'items',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          { key: 'price', type: 'object', fields: [{ key: 'amount', type: 'number' }] },
        ],
      };
      expect(issuesOf(specOf(34, [table]))).toContainEqual(
        expect.objectContaining({
          path: `${FIELD}.columns[1].type`,
          message: 'only allowed with formatVersion 35',
        }),
      );
    });

    it('versions 1 to 34 without an object still validate', () => {
      for (const version of [7, 20, 34]) {
        expect(issuesOf(specOf(version, [{ key: 'a', type: 'string' }]))).toEqual([]);
      }
    });
  });

  describe('nesting and depth', () => {
    it('an object at levels 1 to 4 is valid', () => {
      for (const levels of [1, 2, 3, 4]) {
        expect(issuesOf(specOf(V, [chainOfObjects(levels)])), `${levels}`).toEqual([]);
      }
    });

    it('level 5 of objects is spec.nestingTooDeep at the exact type path', () => {
      const issues = issuesOf(specOf(V, [chainOfObjects(5)]));
      const deep = issues.filter((i) => i.message === TOO_DEEP);
      expect(deep).toHaveLength(1);
      // level5 (1) > level4 (2) > level3 (3) > level2 (4) > level1 (5): fields[1] each time.
      expect(deep[0]).toMatchObject({
        path: `${FIELD}.fields[1].fields[1].fields[1].fields[1].type`,
        code: 'spec.nestingTooDeep',
      });
    });

    it('the message is in the catalog', () => {
      expect(specMessages['spec.nestingTooDeep']).toBe(TOO_DEEP);
    });

    it('an object as a table column and a table inside an object are valid', () => {
      const table = {
        key: 'items',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          {
            key: 'price',
            type: 'object',
            fields: [
              { key: 'amount', type: 'number' },
              { key: 'currency', type: 'enum', options: ['usd', 'eur'] },
            ],
          },
        ],
      };
      const filters = {
        key: 'filters',
        type: 'object',
        fields: [
          { key: 'label', type: 'string' },
          {
            key: 'chips',
            type: 'table',
            columns: [{ key: 'text', type: 'string' }],
          },
        ],
      };
      expect(issuesOf(specOf(V, [table, filters]))).toEqual([]);
    });

    it('objects and tables count together: table > object > table > object > table is level 5', () => {
      const leafTable = {
        key: 'e',
        type: 'table',
        columns: [{ key: 'x', type: 'string' }],
      };
      const field = {
        key: 'a',
        type: 'table',
        columns: [
          {
            key: 'b',
            type: 'object',
            fields: [
              {
                key: 'c',
                type: 'table',
                columns: [{ key: 'd', type: 'object', fields: [leafTable] }],
              },
            ],
          },
        ],
      };
      const deep = issuesOf(specOf(V, [field])).filter((i) => i.message === TOO_DEEP);
      expect(deep).toHaveLength(1);
      expect(deep[0]?.path).toBe(
        `${FIELD}.columns[0].fields[0].columns[0].fields[0].type`,
      );
    });

    it('a table at level 5 under objects is refused too', () => {
      const field = {
        key: 'a',
        type: 'object',
        fields: [
          {
            key: 'b',
            type: 'object',
            fields: [
              {
                key: 'c',
                type: 'object',
                fields: [
                  {
                    key: 'd',
                    type: 'object',
                    fields: [
                      {
                        key: 'e',
                        type: 'table',
                        columns: [{ key: 'x', type: 'string' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };
      expect(
        issuesOf(specOf(V, [field])).filter((i) => i.code === 'spec.nestingTooDeep'),
      ).toEqual([
        expect.objectContaining({
          path: `${FIELD}.fields[0].fields[0].fields[0].fields[0].type`,
        }),
      ]);
    });
  });

  describe('the rules of an object', () => {
    it('fields is required and not empty', () => {
      const missing = issuesOf(specOf(V, [{ key: 'o', type: 'object' }]));
      expect(missing.map((i) => i.path)).toContain(`${FIELD}.fields`);
      const empty = issuesOf(specOf(V, [{ key: 'o', type: 'object', fields: [] }]));
      expect(empty).toContainEqual(
        expect.objectContaining({
          path: `${FIELD}.fields`,
          message: 'required and not empty in an object',
        }),
      );
    });

    it('inner keys are unique within the object, and may repeat in another object', () => {
      const dup = {
        key: 'o',
        type: 'object',
        fields: [
          { key: 'a', type: 'string' },
          { key: 'a', type: 'string' },
        ],
      };
      expect(issuesOf(specOf(V, [dup]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.fields[1].key` }),
      );
      const twin = (key: string): Json => ({
        key,
        type: 'object',
        fields: [{ key: 'a', type: 'string' }],
      });
      expect(issuesOf(specOf(V, [twin('p'), twin('q')]))).toEqual([]);
    });

    it('an object refuses required, default, options, accepts, tags and rowLabel, naming the key', () => {
      const refused: Record<string, unknown> = {
        required: true,
        default: {},
        options: ['a'],
        accepts: { free: true },
        tags: ['t'],
        rowLabel: 'a',
      };
      for (const [key, value] of Object.entries(refused)) {
        const field = {
          key: 'o',
          type: 'object',
          fields: [{ key: 'a', type: 'string' }],
          [key]: value,
        };
        const hit = issuesOf(specOf(V, [field])).filter(
          (i) => i.path === `${FIELD}.${key}`,
        );
        expect(hit, key).toHaveLength(1);
        expect(hit[0]?.message, key).toContain(`"${key}"`);
      }
    });

    it('an inner field refuses group, codeOnly and appearance as top-level only', () => {
      for (const [key, value] of [
        ['group', 'g'],
        ['codeOnly', true],
        ['appearance', true],
      ] as const) {
        const field = {
          key: 'o',
          type: 'object',
          fields: [{ key: 'a', type: 'string', [key]: value }],
        };
        expect(issuesOf(specOf(V, [field])), key).toContainEqual(
          expect.objectContaining({
            path: `${FIELD}.fields[0].${key}`,
            message: 'only valid on a top-level field',
          }),
        );
      }
    });

    it('a top-level object takes group, visibleWhen, codeOnly and appearance', () => {
      const field = {
        ...variant(),
        group: 'extra',
        visibleWhen: { mode: 'rich' },
        codeOnly: true,
        appearance: true,
      };
      const fields = [{ key: 'mode', type: 'enum', options: ['plain', 'rich'] }, field];
      const edit = (s: Json) => {
        s.layers[0].annotationTypes[0].fieldGroups = [{ id: 'extra', name: 'Extra' }];
      };
      expect(issuesOf(specOf(V, fields, edit))).toEqual([]);
    });

    it('an object column of a table refuses the column-level keys but its inner fields take visibleWhen', () => {
      const column = (extra: Json): Json => ({
        key: 'items',
        type: 'table',
        columns: [
          {
            key: 'price',
            type: 'object',
            ...extra,
            fields: [
              { key: 'mode', type: 'enum', options: ['a', 'b'] },
              { key: 'amount', type: 'number', visibleWhen: { mode: 'a' } },
            ],
          },
        ],
      });
      expect(issuesOf(specOf(V, [column({})]))).toEqual([]);
      expect(issuesOf(specOf(V, [column({ visibleWhen: { x: 'y' } })]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.columns[0].visibleWhen` }),
      );
    });
  });

  describe('visibleWhen inside an object', () => {
    const object = (fields: Json[]): Json => ({ key: 'o', type: 'object', fields });
    const pathsOf = (fields: Json[], extra: Json[] = []) =>
      issuesOf(specOf(V, [...extra, object(fields)])).map((i) => i.path);

    it('a sibling enum, string or number of the same object is valid', () => {
      const fields = [
        { key: 'kind', type: 'enum', options: ['a', 'b'] },
        { key: 'name', type: 'string' },
        { key: 'count', type: 'number' },
        { key: 'x', type: 'string', visibleWhen: { kind: ['a', 'b'] } },
        { key: 'y', type: 'string', visibleWhen: { name: 'n', count: 2 } },
      ];
      expect(pathsOf(fields)).toEqual([]);
    });

    it('a field outside the object is an error, even one that exists at the top level', () => {
      const outer = { key: 'outer', type: 'enum', options: ['a'] };
      const fields = [{ key: 'x', type: 'string', visibleWhen: { outer: 'a' } }];
      expect(pathsOf(fields, [outer])).toEqual([
        `${TYPE}.fields[1].fields[0].visibleWhen.outer`,
      ]);
    });

    it('itself, a missing sibling and a non-citable sibling are errors', () => {
      const fields = [
        { key: 'self', type: 'string', visibleWhen: { self: 'x' } },
        { key: 'ghost', type: 'string', visibleWhen: { nope: 'x' } },
        { key: 'when', type: 'date' },
        { key: 'byDate', type: 'string', visibleWhen: { when: '2026-01-01' } },
      ];
      const paths = pathsOf(fields);
      expect(paths).toContain(`${FIELD}.fields[0].visibleWhen.self`);
      expect(paths).toContain(`${FIELD}.fields[1].visibleWhen.nope`);
      expect(paths).toContain(`${FIELD}.fields[3].visibleWhen.when`);
    });

    it('a value that does not fit the sibling is an error at the value', () => {
      const fields = [
        { key: 'kind', type: 'enum', options: ['a', 'b'] },
        { key: 'x', type: 'string', visibleWhen: { kind: ['a', 'zzz'] } },
      ];
      expect(pathsOf(fields)).toEqual([`${FIELD}.fields[1].visibleWhen.kind[1]`]);
    });

    it('a table inside the object cannot read the object through its own columns', () => {
      const fields = [
        { key: 'kind', type: 'enum', options: ['a'] },
        {
          key: 'rows',
          type: 'table',
          visibleWhen: { kind: 'a' },
          columns: [
            { key: 'c', type: 'string' },
            { key: 'd', type: 'string', visibleWhen: { c: 'x' } },
          ],
        },
      ];
      const paths = pathsOf(fields);
      expect(paths).toEqual([`${FIELD}.fields[1].columns[1].visibleWhen`]);
    });

    it('inner required with visibleWhen is valid; the top-level rule is unchanged', () => {
      expect(issuesOf(specOf(V, [variant()]))).toEqual([]);
      const top = [
        { key: 'mode', type: 'enum', options: ['a', 'b'] },
        { key: 'name', type: 'string', required: true, visibleWhen: { mode: 'a' } },
      ];
      expect(issuesOf(specOf(V, top))).toContainEqual(
        expect.objectContaining({
          path: `${TYPE}.fields[1].required`,
          code: 'spec.visibleWhenRequired',
        }),
      );
      const grouped = [
        { key: 'mode', type: 'enum', options: ['a', 'b'] },
        { key: 'name', type: 'string', required: true, group: 'g' },
      ];
      const edit = (s: Json) => {
        s.layers[0].annotationTypes[0].fieldGroups = [
          { id: 'g', name: 'G', visibleWhen: { mode: 'a' } },
        ];
      };
      expect(issuesOf(specOf(V, grouped, edit))).toContainEqual(
        expect.objectContaining({ code: 'spec.visibleWhenRequired' }),
      );
    });

    it('a top-level field cannot read an inner field', () => {
      const fields = [
        variant(),
        { key: 'x', type: 'string', visibleWhen: { kind: 'initial' } },
      ];
      expect(issuesOf(specOf(V, fields))).toContainEqual(
        expect.objectContaining({
          path: `${TYPE}.fields[1].visibleWhen.kind`,
          code: 'spec.visibleWhenUnknownField',
        }),
      );
    });

    it('a top-level object cannot be cited by a condition (it is not an enum, string or number)', () => {
      const fields = [
        variant(),
        { key: 'x', type: 'string', visibleWhen: { variant: 'a' } },
      ];
      expect(issuesOf(specOf(V, fields))).toContainEqual(
        expect.objectContaining({
          path: `${TYPE}.fields[1].visibleWhen.variant`,
          code: 'spec.visibleWhenFieldType',
        }),
      );
    });
  });

  describe('tags', () => {
    it('a simple inner field takes tags when only objects enclose it', () => {
      const field = {
        key: 'form',
        type: 'object',
        fields: [
          { key: 'formId', type: 'string' },
          { key: 'fieldName', type: 'string', tags: ['form-field'] },
          {
            key: 'deeper',
            type: 'object',
            fields: [{ key: 'name', type: 'string', tags: ['deep'] }],
          },
        ],
      };
      expect(issuesOf(specOf(V, [field]))).toEqual([]);
    });

    it('a simple inner field is refused tags when a table is on its path', () => {
      const field = {
        key: 'items',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          {
            key: 'price',
            type: 'object',
            fields: [{ key: 'amount', type: 'number', tags: ['t'] }],
          },
        ],
      };
      expect(issuesOf(specOf(V, [field]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.columns[1].fields[0].tags` }),
      );
    });

    it('a table column keeps its refusal of tags', () => {
      const field = {
        key: 'items',
        type: 'table',
        columns: [{ key: 'name', type: 'string', tags: ['t'] }],
      };
      expect(issuesOf(specOf(V, [field]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.columns[0].tags` }),
      );
    });

    it('a table inside an object takes tags with rowLabel, as a nested table does', () => {
      const field = (rowLabel?: string): Json => ({
        key: 'o',
        type: 'object',
        fields: [
          {
            key: 'rows',
            type: 'table',
            tags: ['row'],
            ...(rowLabel === undefined ? {} : { rowLabel }),
            columns: [
              { key: 'name', type: 'string' },
              { key: 'n', type: 'number' },
            ],
          },
        ],
      });
      expect(issuesOf(specOf(V, [field('name')]))).toEqual([]);
      expect(issuesOf(specOf(V, [field()]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.fields[0].rowLabel` }),
      );
      expect(issuesOf(specOf(V, [field('n')]))).toContainEqual(
        expect.objectContaining({ path: `${FIELD}.fields[0].rowLabel` }),
      );
    });
  });

  describe('linkedRef inside an object', () => {
    const withLinked = (siblingType: string): Json[] => [
      {
        key: 'form',
        type: 'object',
        fields: [
          { key: 'label', type: 'string', linkedRef: 'target' },
          { key: 'target', type: siblingType },
        ],
      },
    ];

    it('a linkedRef that names a sibling that is not a ref says "ref field", not "ref column"', () => {
      const issues = issuesOf(specOf(V, withLinked('string')));
      const messages = issues.map((i) => i.message);
      expect(messages).toContain(
        specMessages['spec.linkedRefNotRefField'].replace('{key}', 'target'),
      );
      expect(messages).not.toContain(
        specMessages['spec.linkedRefNotRefColumn'].replace('{key}', 'target'),
      );
    });
  });

  describe('the rules of the inner field types', () => {
    it('an inner enum needs options, an inner ref needs accepts, a default must fit', () => {
      const field = {
        key: 'o',
        type: 'object',
        fields: [
          { key: 'e', type: 'enum' },
          { key: 'r', type: 'ref' },
          { key: 'n', type: 'number', default: 'x' },
        ],
      };
      const paths = issuesOf(specOf(V, [field])).map((i) => i.path);
      expect(paths).toContain(`${FIELD}.fields[0].options`);
      expect(paths).toContain(`${FIELD}.fields[1].accepts`);
      expect(paths).toContain(`${FIELD}.fields[2].default`);
    });

    it('an inner field of the removed type is refused inside an object', () => {
      const field = { key: 'o', type: 'object', fields: [{ key: 'x', type: 'codeRef' }] };
      expect(issuesOf(specOf(V, [field])).map((i) => i.path)).toContain(
        `${FIELD}.fields[0].type`,
      );
    });

    it('an unknown type inside an object is refused at its type', () => {
      const field = { key: 'o', type: 'object', fields: [{ key: 'x', type: 'banana' }] };
      expect(issuesOf(specOf(V, [field])).map((i) => i.path)).toContain(
        `${FIELD}.fields[0].type`,
      );
    });

    it('fields is only allowed in an object', () => {
      const field = { key: 's', type: 'string', fields: [{ key: 'a', type: 'string' }] };
      expect(issuesOf(specOf(V, [field]))).toContainEqual(
        expect.objectContaining({
          path: `${FIELD}.fields`,
          message: 'only allowed in an object',
        }),
      );
    });

    it('sources on inner fields are checked like top-level ones', () => {
      const field = {
        key: 'o',
        type: 'object',
        sources: [{ system: 'figma', name: 'Variant' }],
        fields: [
          {
            key: 'kind',
            type: 'enum',
            options: ['a'],
            sources: [{ system: 'figma', name: 'Kind', values: { x: 'gone' } }],
          },
          {
            key: 'label',
            type: 'string',
            sources: [{ system: 'figma', name: 'L', values: { x: 'a' } }],
          },
        ],
      };
      const paths = issuesOf(specOf(V, [field])).map((i) => i.path);
      expect(paths).toContain(`${FIELD}.fields[0].sources[0].values.x`);
      expect(paths).toContain(`${FIELD}.fields[1].sources[0].values`);
    });
  });

  describe('example values at every level', () => {
    const EXAMPLE = `${TYPE}.examples[0].values`;
    const withExample = (values: Json) => (s: Json) => {
      s.layers[0].annotationTypes[0].examples = [{ name: 'One', values }];
    };
    const catalog = (): Json[] => [
      variant(),
      {
        key: 'filters',
        type: 'object',
        fields: [
          { key: 'label', type: 'string' },
          {
            key: 'inner',
            type: 'object',
            fields: [
              { key: 'n', type: 'number' },
              {
                key: 'chips',
                type: 'table',
                columns: [
                  { key: 'text', type: 'string' },
                  { key: 'tone', type: 'enum', options: ['soft', 'hard'] },
                ],
              },
            ],
          },
        ],
      },
      {
        key: 'items',
        type: 'table',
        columns: [
          { key: 'name', type: 'string' },
          {
            key: 'price',
            type: 'object',
            fields: [
              { key: 'amount', type: 'number' },
              { key: 'currency', type: 'enum', options: ['usd', 'eur'] },
            ],
          },
        ],
      },
    ];
    const issuesWith = (values: Json) =>
      issuesOf(specOf(V, catalog(), withExample(values)));

    it('valid object values at every level, tables inside without _id', () => {
      expect(
        issuesWith({
          variant: { kind: 'initial', category: 'a' },
          filters: {
            label: 'x',
            inner: { n: 1, chips: [{ text: 'a', tone: 'soft' }, { text: 'b' }] },
          },
          items: [{ name: 'a', price: { amount: 3, currency: 'usd' } }],
        }),
      ).toEqual([]);
    });

    it('a non-object value for an object field is refused at its path', () => {
      const paths = issuesWith({
        variant: 'initial',
        items: [{ name: 'a', price: 3 }],
      }).map((i) => i.path);
      expect(paths).toContain(`${EXAMPLE}.variant`);
      expect(paths).toContain(`${EXAMPLE}.items[0].price`);
    });

    it('an unknown inner key and a wrong inner value are refused at the full path', () => {
      const paths = issuesWith({
        variant: { kind: 'zzz', nope: 1 },
        filters: { inner: { n: 'x', chips: [{ text: 'a', tone: 'gone' }, { bad: 1 }] } },
        items: [{ name: 'a', price: { amount: 1, extra: 2 } }],
      }).map((i) => i.path);
      expect(paths).toContain(`${EXAMPLE}.variant.kind`);
      expect(paths).toContain(`${EXAMPLE}.variant.nope`);
      expect(paths).toContain(`${EXAMPLE}.filters.inner.n`);
      expect(paths).toContain(`${EXAMPLE}.filters.inner.chips[0].tone`);
      expect(paths).toContain(`${EXAMPLE}.filters.inner.chips[1].bad`);
      expect(paths).toContain(`${EXAMPLE}.items[0].price.extra`);
      expect(paths).not.toContain(`${EXAMPLE}.variant.category`);
    });

    it('a table inside an object takes a list of rows', () => {
      expect(
        issuesWith({ filters: { inner: { chips: 'nope' } } }).map((i) => i.path),
      ).toContain(`${EXAMPLE}.filters.inner.chips`);
    });

    it('null clears an object value and an inner value', () => {
      expect(issuesWith({ variant: null, filters: { label: null } })).toEqual([]);
    });
  });
});
