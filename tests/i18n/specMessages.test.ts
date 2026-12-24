import { afterEach, describe, expect, it } from 'vitest';
import { modelMessage } from '../../src/model/modelMessage';
import { MODEL_MESSAGE_TEMPLATES } from '../../src/model/messages';
import { parseSpec, type SpecIssue } from '../../src/model/spec';
import { validateLibrary } from '../../src/model/library';
import { locale } from '../../src/store/settings';
import { messageText } from '../../src/ui/modelMessage';
import { SPEC_PATTERN_CODES, specCodeForText } from '../../src/model/messages/textLookup';
import { specMessages } from '../../src/model/messages/spec';
import { specMsg } from '../../src/model/specIssueCode';
import { issueText } from '../../src/ui/LibraryIssueList';
import { ptBRText } from '../support/modelText';

// MB2 (#1357): the specialization problems up to `layerShape` (fields, suggestions, `code`,
// examples, `appliesTo`, children, documents, roles, groups, types and layers) and the default
// zod texts have a code and come out in the app's language. In pt-BR the text equals the `message`, except for the
// default zod texts (decision 6: the `message` follows zod's, in English, and the pt-BR is a
// translation); in en-US there is no Portuguese word outside the parameters.

afterEach(() => {
  locale.value = 'pt-BR';
});

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function base(): Raw {
  return {
    format: 'mapping-spec',
    formatVersion: 15,
    id: 's',
    name: 'S',
    version: 1,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          { id: 't', name: 'T', fields: [{ key: 'k', type: 'string' }] },
          { id: 'u', name: 'U', fields: [] },
        ],
      },
    ],
  };
}

const layer = (s: Raw): Raw => s.layers[0];
const type = (s: Raw, i = 0): Raw => layer(s).annotationTypes[i];

/** Puts `fields` and `fieldGroups` (formatVersion 26) on the first type. */
const fieldDisplay =
  (parts: { fields?: unknown[]; fieldGroups?: unknown[] }) =>
  (s: Raw): void => {
    s.formatVersion = 26;
    if (parts.fields !== undefined) type(s).fields = parts.fields;
    if (parts.fieldGroups !== undefined) type(s).fieldGroups = parts.fieldGroups;
  };

/** A declared file format (formatVersion 20) and the helper that puts a `fileFormats` value in the spec. */
const fmt = {
  id: 'csv',
  name: 'CSV',
  extension: 'csv',
  plugin: 'plugins/csv.js',
  contract: 1,
};
const ff = (s: Raw, value: unknown): void => {
  s.formatVersion = 20;
  s.fileFormats = value;
};
/** Container classes (formatVersion 21): a computed set `w` and a chosen set `p`, and the helper that sets the spec's `containerClasses`. */
const wSet = {
  id: 'w',
  name: 'W',
  by: 'width',
  classes: [
    { id: 'a', name: 'A', below: 10 },
    { id: 'b', name: 'B' },
  ],
};
const pSet = { id: 'p', name: 'P', classes: [{ id: 'x', name: 'X' }] };
const cc = (s: Raw, sets: unknown): void => {
  s.formatVersion = 21;
  s.containerClasses = sets;
};
const withClasses = (s: Raw, extra: Raw): void => cc(s, [{ ...wSet, ...extra }]);
const field = (s: Raw, i = 0): Raw => type(s).fields[i];

const container = (extra: Raw): Raw => ({
  id: 'c',
  name: 'C',
  width: 10,
  height: 10,
  ...extra,
});
const font = (extra: Raw): Raw => ({ family: 'F', file: 'fonts/a.ttf', ...extra });

/** A 1 → 2 migration with the given step (the specialization version goes up to 2). */
function steps(step: Raw): (s: Raw) => void {
  return (s) => {
    s.version = 2;
    s.migrations = [{ from: 1, to: 2, steps: [step] }];
  };
}

/** Type `t` gains table `tb` with string column `c`. */
function tableOf(s: Raw): void {
  type(s).fields = [
    { key: 'k', type: 'string' },
    { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'string' }] },
  ];
}

/** Type `t` gains the object `ob` with string field `c` (`formatVersion` 35). */
function objectOf(s: Raw): void {
  s.formatVersion = 35;
  type(s).fields = [
    { key: 'k', type: 'string' },
    { key: 'ob', type: 'object', fields: [{ key: 'c', type: 'string' }] },
  ];
}

/** Type `t` gains `allowedChildren` and role `r1`. */
function withRoles(s: Raw): void {
  type(s).allowedChildren = ['u'];
  type(s).childRoles = [{ id: 'r1', name: 'R1' }];
  s.formatVersion = 15;
  layer(s).annotationTypes.push({ id: 'w', name: 'W', fields: [] });
}

/** Origin declared in `origins`; the field cites the system without `path`. */
function withOrigin(s: Raw, origin: Raw): void {
  s.origins = [origin];
  field(s).sources = [{ system: origin.system }];
}

/** The field cites the declared system with the given `path`. */
function fieldPath(s: Raw, path: string): void {
  s.origins = [{ system: 'sys' }];
  field(s).sources = [{ system: 'sys', path }];
}

/** Each case: the expected code and the change that produces it from the valid specialization. */
/** `accessibility` (v18): one mutation for each code. */
function accessibilityCases(): readonly (readonly [string, (s: Raw) => void])[] {
  const a = (s: Raw, value: Raw): void => {
    s.formatVersion = 18;
    type(s).fields = [
      { key: 'k', type: 'string' },
      { key: 'n', type: 'number' },
      { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'string' }] },
    ];
    type(s).accessibility = value;
  };
  const part = (extra: Raw): Raw => ({ parts: [{ id: 'p', when: 'k', ...extra }] });
  return [
    ['spec.accessibilityRoleInvalid', (s) => a(s, { role: 'x' })],
    ['spec.accessibilityTouchNeedsRole', (s) => a(s, { touchTarget: false })],
    [
      'spec.accessibilityVariantEmptyCase',
      (s) => {
        a(s, { variants: { field: 'e', cases: { x: {} } } });
        s.formatVersion = 21;
        type(s).fields.push({ key: 'e', type: 'enum', options: ['x'] });
      },
    ],
    ['spec.accessibilityLabelFieldMissing', (s) => a(s, { label: { fields: ['zz'] } })],
    ['spec.accessibilityLabelFieldType', (s) => a(s, { label: { fields: ['n'] } })],
    [
      'spec.accessibilityLabelOtherTable',
      (s) => a(s, part({ when: 'tb', label: { fields: ['k'] } })),
    ],
    ['spec.accessibilityPartWhenInvalid', (s) => a(s, part({ when: 'zz' }))],
    ['spec.accessibilityPartColumnMissing', (s) => a(s, part({ when: 'tb.zz' }))],
    ['spec.accessibilityLabelFieldsEmpty', (s) => a(s, part({ label: { fields: [] } }))],
    [
      'spec.touchSpacingNeedsVisual',
      (s) => {
        s.formatVersion = 27;
        s.accessibility = {
          touchTarget: { width: 24, height: 24, mode: 'expanded', spacing: true },
        };
      },
    ],
    [
      'spec.touchSpacingNeedsSquare',
      (s) => {
        s.formatVersion = 27;
        s.accessibility = { touchTarget: { width: 24, height: 32, spacing: true } };
      },
    ],
    [
      'spec.accessibilityPartNoTouch',
      (s) => a(s, part({ touchTarget: { width: 1, height: 1 } })),
    ],
  ];
}

/** Puts a `completion` (formatVersion 28) on the first field; `rules` is what `make` returns when `raw` is set. */
function completionCase(make: () => unknown, raw = false) {
  return (s: Raw): void => {
    s.formatVersion = 28;
    type(s).fields[0].completion = { rules: raw ? make() : [make()] };
  };
}
const completionRule = (rule: Raw) => completionCase(() => rule);

/** The design section (formatVersion 29): tokens, a class set and an enum field for it to point at. */
const dz = (s: Raw, design: unknown): void => {
  s.formatVersion = 29;
  s.tokens = {
    values: {
      sp: { $value: 4, $group: 'space' },
      ink: { $value: '#112233', $group: 'colors' },
      fam: 'Sans',
      comp: { $value: { size: 12 }, $group: 'comps' },
      note: { $value: { weight: 400 }, $group: 'notes' },
    },
  };
  s.containerClasses = [pSet];
  type(s).fields = [
    { key: 'k', type: 'string' },
    { key: 'e', type: 'enum', options: ['one', 'two'] },
  ];
  s.design = design;
};
const rulesOf =
  (...rules: Raw[]) =>
  (s: Raw) =>
    dz(s, { rules });
/** `usage` on the type (formatVersion 30) next to an enum field for the emphasis to point at. */
const uz = (s: Raw, usage: unknown): void => {
  s.formatVersion = 30;
  type(s).fields = [{ key: 'e', type: 'enum', options: ['one', 'two'] }];
  type(s).usage = usage;
};
/** A valid screen pattern (formatVersion 32) and the helper that puts a `patterns` value in the spec. */
const pat = (id: string): Raw => ({ id, name: id, file: `patterns/${id}.json` });
/** `catalogPage` at formatVersion 33, for the `catalog*` codes. */
const cz = (s: Raw, catalogPage: unknown): void => {
  s.formatVersion = 33;
  s.catalogPage = catalogPage;
};
const pz = (s: Raw, patterns: unknown): void => {
  s.formatVersion = 32;
  s.patterns = patterns;
};
const many = (n: number): string[] => Array.from({ length: n }, (_v, i) => `v${i}`);
/** A type at formatVersion 31 with a `ref` field `r` (and the fields of `sz`), for the `appearance` and `styles` codes. */
const sz = (s: Raw, edit: (t: Raw) => void): void => {
  s.formatVersion = 31;
  type(s).fields = [
    { key: 'c', type: 'color' },
    { key: 'r', type: 'ref', accepts: { free: true } },
  ];
  edit(type(s));
};
const own = { id: 'lib.x', topic: 'spacing', text: 'T.' };
const change = { overrides: 'spacing.scale', reason: 'R.' };

/** `code.<platform>.rows` (formatVersion 42): a type with a `table` field `tb` (columns `c` string, `e` enum) and one `rows` value. */
function rowsCase(
  code: string,
  rows: unknown,
  fields?: unknown[],
): [string, (s: Raw) => void] {
  return [
    code,
    (s) => {
      s.formatVersion = 42;
      type(s).fields = fields ?? [
        {
          key: 'tb',
          type: 'table',
          columns: [
            { key: 'c', type: 'string' },
            { key: 'e', type: 'enum', options: ['a', 'b'] },
          ],
        },
        { key: 'plain', type: 'string' },
      ];
      type(s).code = { android: { symbol: 'S', rows } };
    },
  ];
}

function rowsCases(): [string, (s: Raw) => void][] {
  return [
    rowsCase('spec.rowsNotTable', { plain: { symbol: 'R' } }),
    rowsCase('spec.rowsNotColumn', { tb: { symbol: 'R', params: { zz: 'x' } } }),
    rowsCase('spec.rowsOneOf', { tb: {} }),
    rowsCase('spec.rowsValuesNotEnum', {
      tb: { symbol: 'R', values: { c: { a: 'b' } } },
    }),
    rowsCase('spec.rowsMapSame', { tb: { map: { key: 'c', value: 'c' } } }),
    rowsCase('spec.rowsMapOnlySymbol', {
      tb: { map: { key: 'c', value: 'e' }, params: { c: 'x' } },
    }),
  ];
}

const CASES: readonly (readonly [string, (s: Raw) => void])[] = [
  ['spec.notEmpty', (s) => (layer(s).id = '')],
  // Stage #5100, A1: custom table columns (`customColumns`, `sections`, `fixed`).
  [
    'spec.customColumnType',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'a',
          type: 'table',
          customColumns: true,
          columns: [{ key: 'c', type: 'color' }],
        },
      ])
    ),
  ],
  [
    'spec.requiredNotFixed',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'a',
          type: 'table',
          customColumns: true,
          columns: [{ key: 'c', type: 'string', required: true }],
        },
      ])
    ),
  ],
  [
    'spec.fixedNeedsCustomColumns',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        { key: 'a', type: 'table', columns: [{ key: 'c', type: 'string', fixed: true }] },
      ])
    ),
  ],
  [
    'spec.tagSetKey',
    (s) => ((s.formatVersion = 41), (type(s).fields = [{ key: 'a', type: 'tagSet' }])),
  ],
  [
    'spec.tagSetTopLevel',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'a',
          type: 'table',
          columns: [{ key: 'c', type: 'tagSet', set: 'topics' }],
        },
      ])
    ),
  ],
  [
    'spec.customColumnsNested',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'a',
          type: 'table',
          columns: [
            {
              key: 'c',
              type: 'table',
              customColumns: true,
              columns: [{ key: 'd', type: 'string' }],
            },
          ],
        },
      ])
    ),
  ],
  // Stage #5100, B1: the field resources of formatVersion 41.
  [
    'spec.swatchesOnlyColor',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [{ key: 'a', type: 'string', swatches: ['#112233'] }])
    ),
  ],
  [
    'spec.swatchesCount',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [{ key: 'a', type: 'color', swatches: [] }])
    ),
  ],
  [
    'spec.swatchesRepeated',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [{ key: 'a', type: 'color', swatches: ['#112233', '#112233'] }])
    ),
  ],
  [
    'spec.notAColor',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [{ key: 'a', type: 'color', swatches: ['red'] }])
    ),
  ],
  [
    'spec.visibleWhenAnyList',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        { key: 'a', type: 'enum', options: ['x', 'y'] },
        { key: 'b', type: 'string', visibleWhen: { $any: [] } },
      ])
    ),
  ],
  [
    'spec.visibleWhenAnyNested',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        { key: 'a', type: 'enum', options: ['x', 'y'] },
        { key: 'b', type: 'string', visibleWhen: { $any: [{ $any: [{ a: 'x' }] }] } },
      ])
    ),
  ],
  [
    'spec.visibleWhenStyleBoolean',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [{ key: 'b', type: 'string', visibleWhen: { $style: 'yes' } }])
    ),
  ],
  [
    'spec.visibleWhenInnerKey',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'o',
          type: 'object',
          fields: [{ key: 'i', type: 'string', visibleWhen: { $style: true } }],
        },
      ])
    ),
  ],
  ['spec.colorInvalid', (s) => (layer(s).color = 'red')],
  ['spec.tagInvalid', (s) => (field(s).tags = ['A B'])],
  ['spec.keyInvalid', (s) => (field(s).key = 'a b')],
  ['spec.keyReserved', (s) => (field(s).key = '_x')],
  ['spec.platformIdInvalid', (s) => (s.platforms = [{ id: 'A b', name: 'x' }])],
  ['spec.required', (s) => delete field(s).type],
  ['spec.fieldTypeInvalid', (s) => (field(s).type = 'foo')],
  ['spec.mustBeText', (s) => (type(s).component = 3)],
  [
    'spec.dateInvalid',
    (s) => (type(s).notices = [{ kind: 'removed', message: 'm', since: 'x' }]),
  ],
  [
    'spec.dateNonexistent',
    (s) => (type(s).notices = [{ kind: 'removed', message: 'm', since: '2024-02-31' }]),
  ],
  ['spec.packagePathInvalid', (s) => (type(s).component = '/abs.json')],
  ['spec.invalidExtension', (s) => (type(s).component = 'components/a.txt')],
  ['spec.typeSourceNeedsIdOrName', (s) => (type(s).sources = [{ system: 'figma' }])],
  [
    'spec.acceptsNeedsOne',
    (s) =>
      (s.layers[0].annotationTypes[0].fields = [{ key: 'r', type: 'ref', accepts: {} }]),
  ],
  [
    'spec.acceptsAnnotationsEmpty',
    (s) => (type(s).fields = [{ key: 'r', type: 'ref', accepts: { annotations: [] } }]),
  ],
  ['spec.noticeKindInvalid', (s) => (type(s).notices = [{ kind: 'x', message: 'm' }])],
  ['spec.noticeKindShape', (s) => (type(s).notices = [{ kind: 5, message: 'm' }])],
  [
    'spec.noticeRepeated',
    (s) =>
      (type(s).notices = [
        { kind: 'removed', message: 'm' },
        { kind: 'removed', message: 'm' },
      ]),
  ],
  [
    'spec.valueMustBeNumber',
    (s) => (type(s).fields = [{ key: 'n', type: 'number', default: 'a' }]),
  ],
  [
    'spec.valueMustBeDate',
    (s) => (type(s).fields = [{ key: 'd', type: 'date', default: 'a' }]),
  ],
  [
    'spec.valueMustBeOption',
    (s) => (type(s).fields = [{ key: 'e', type: 'enum', options: ['a'], default: 'z' }]),
  ],
  [
    'spec.valueMustBeIcon',
    (s) => (type(s).fields = [{ key: 'i', type: 'icon', default: 'A B' }]),
  ],
  [
    'spec.valueNotForTable',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'string' }],
          default: 'x',
        },
      ]),
  ],
  [
    'spec.valueNotForRef',
    (s) =>
      (type(s).fields = [
        { key: 'r', type: 'ref', accepts: { free: true }, default: 'x' },
      ]),
  ],
  ['spec.suggestionsEmpty', (s) => (field(s).suggestions = [])],
  [
    'spec.suggestionsMax',
    (s) => (field(s).suggestions = Array.from({ length: 201 }, (_, i) => `s${i}`)),
  ],
  ['spec.suggestionsBlank', (s) => (field(s).suggestions = [''])],
  ['spec.suggestionsTrim', (s) => (field(s).suggestions = [' a'])],
  ['spec.suggestionsRepeated', (s) => (field(s).suggestions = ['a', 'a'])],
  [
    'spec.suggestionsGroupEmpty',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: {} }),
      (field(s).suggestions = [{ $tokens: 'icon' }])
    ),
  ],
  [
    'spec.suggestionsTokenNotText',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { x: { $value: 1, $group: 'icon' } } }),
      (field(s).suggestions = [{ $tokens: 'icon' }])
    ),
  ],
  // Completion rules (formatVersion 28): the first field takes `{ rules: [rule] }`.
  ['spec.completionRulesShape', completionCase(() => 3, true)],
  [
    'spec.completionRulesMax',
    completionCase(
      () => Array.from({ length: 33 }, () => ({ after: '(a)', items: ['x'] })),
      true,
    ),
  ],
  ['spec.completionItemsShape', completionRule({ after: '(a)', items: 'x' })],
  [
    'spec.completionAfterMax',
    completionRule({ after: `(a)${'b'.repeat(200)}`, items: ['x'] }),
  ],
  ['spec.completionNeedsGroup', completionRule({ after: 'a', items: ['x'] })],
  [
    'spec.completionPatternUnsupported',
    completionRule({ after: '(a)\\1', items: ['x'] }),
  ],
  ['spec.completionPatternInvalid', completionRule({ after: '(a', items: ['x'] })],
  ['spec.completionRepeatMax', completionRule({ after: '(a){101}', items: ['x'] })],
  [
    'spec.completionItemsMapNeedsBy',
    completionRule({ after: '(a)', items: { a: ['x'] } }),
  ],
  [
    'spec.completionItemsByNeedsMap',
    completionRule({ after: '(a)', items: ['x'], itemsBy: 'n' }),
  ],
  [
    'spec.completionItemsByUnknown',
    completionRule({ after: '(a)', items: { a: ['x'] }, itemsBy: 'n' }),
  ],
  [
    'spec.completionInsertUnknown',
    completionRule({ after: '(a)', items: ['x'], insert: '$z' }),
  ],
  [
    'spec.completionInsertZeroMany',
    completionRule({ after: '(a)', items: ['x'], insert: '$0$0' }),
  ],
  [
    'spec.completionInsertBreak',
    completionRule({ after: '(a)', items: ['x'], insert: 'a\nb' }),
  ],
  [
    'spec.columnTypeNotAllowed',
    (s) =>
      (type(s).fields = [
        { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'codeRef' }] },
      ]),
  ],
  [
    'spec.nestingTooDeep',
    (s) => {
      s.formatVersion = 34;
      type(s).fields = [
        {
          key: 'a',
          type: 'table',
          columns: [
            {
              key: 'b',
              type: 'table',
              columns: [
                {
                  key: 'c',
                  type: 'table',
                  columns: [
                    {
                      key: 'd',
                      type: 'table',
                      columns: [
                        {
                          key: 'e',
                          type: 'table',
                          columns: [{ key: 'f', type: 'string' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ];
    },
  ],
  [
    'spec.topLevelOnly',
    (s) => (
      (s.formatVersion = 24),
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'string', codeOnly: true }],
        },
      ])
    ),
  ],
  [
    'spec.onlyPersonField',
    (s) => (
      (s.formatVersion = 39),
      (type(s).fields = [{ key: 'p', type: 'string', multiple: true }])
    ),
  ],
  ['spec.optionsRequired', (s) => (type(s).fields = [{ key: 'e', type: 'enum' }])],
  [
    'spec.optionsBlank',
    (s) => (type(s).fields = [{ key: 'e', type: 'enum', options: [''] }]),
  ],
  [
    'spec.optionsRepeated',
    (s) => (type(s).fields = [{ key: 'e', type: 'enum', options: ['a', 'a'] }]),
  ],
  [
    'spec.onlyStringField',
    (s) => (type(s).fields = [{ key: 'n', type: 'number', mentions: true }]),
  ],
  [
    'spec.onlyStringOrNumberField',
    (s) => (type(s).fields = [{ key: 'd', type: 'date', suggestions: ['a'] }]),
  ],
  ['spec.suggestionsNotText', (s) => (field(s).suggestions = ['a', 1])],
  [
    'spec.suggestionsNotNumber',
    (s) => (
      (s.formatVersion = 48),
      (type(s).fields = [{ key: 'n', type: 'number', suggestions: ['a'] }])
    ),
  ],
  ['spec.notTypeField', (s) => (field(s).linkedRef = 'zz')],
  [
    'spec.linkedRefNotColumn',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'string', linkedRef: 'zz' }],
        },
      ]),
  ],
  ['spec.linkedRefNotRefField', (s) => (field(s).linkedRef = 'k')],
  [
    'spec.linkedRefNotRefColumn',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'string', linkedRef: 'c' }],
        },
      ]),
  ],
  ['spec.onlyTable', (s) => (field(s).rowLabel = 'x')],
  ['spec.onlyRef', (s) => (field(s).accepts = { free: true })],
  ['spec.notAllowedForFieldType', (s) => (field(s).platforms = ['a'])],
  ['spec.acceptsRequired', (s) => (type(s).fields = [{ key: 'r', type: 'ref' }])],
  [
    'spec.refNoTags',
    (s) =>
      (type(s).fields = [
        { key: 'r', type: 'ref', accepts: { free: true }, tags: ['a'] },
      ]),
  ],
  [
    'spec.valuesOnlyEnum',
    (s) => (field(s).sources = [{ system: 'x', name: 'n', values: { a: 'b' } }]),
  ],
  [
    'spec.notInOptions',
    (s) =>
      (type(s).fields = [
        {
          key: 'e',
          type: 'enum',
          options: ['a'],
          sources: [{ system: 'x', name: 'n', values: { q: 'z' } }],
        },
      ]),
  ],
  [
    'spec.columnNoTags',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'string', tags: ['a'] }],
        },
      ]),
  ],
  [
    'spec.keyRepeated',
    (s) =>
      (type(s).fields = [
        { key: 'a', type: 'string' },
        { key: 'a', type: 'string' },
      ]),
  ],
  ['spec.columnsRequired', (s) => (type(s).fields = [{ key: 'tb', type: 'table' }])],
  [
    'spec.rowLabelRequired',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          tags: ['a'],
          columns: [{ key: 'c', type: 'string' }],
        },
      ]),
  ],
  [
    'spec.rowLabelNotStringColumn',
    (s) =>
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          rowLabel: 'zz',
          columns: [{ key: 'c', type: 'string' }],
        },
      ]),
  ],
  [
    'spec.codePathInvalid',
    (s) => (type(s).code = { android: { symbol: 'S', path: '/abs' } }),
  ],
  [
    'spec.notTypeField',
    (s) => (type(s).code = { android: { symbol: 'S', params: { zz: 'x' } } }),
  ],
  [
    'spec.codeFieldNotEnum',
    (s) => (type(s).code = { android: { symbol: 'S', values: { k: { a: 'b' } } } }),
  ],
  ...rowsCases(),
  [
    'spec.notInOptionsOf',
    (s) => (
      (type(s).fields = [{ key: 'e', type: 'enum', options: ['a'] }]),
      (type(s).code = { android: { symbol: 'S', values: { e: { z: 'b' } } } })
    ),
  ],
  [
    'spec.variantsNoCases',
    (s) =>
      (type(s).code = { android: { symbol: 'S', variants: { field: 'k', cases: {} } } }),
  ],
  [
    'spec.variantsEmptyCase',
    (s) => (
      (type(s).fields = [{ key: 'e', type: 'enum', options: ['a'] }]),
      (type(s).code = {
        android: { symbol: 'S', variants: { field: 'e', cases: { a: {} } } },
      })
    ),
  ],
  [
    'spec.exampleValueShape',
    (s) => (type(s).examples = [{ name: 'x', values: { k: true } }]),
  ],
  [
    'spec.exampleNameRepeated',
    (s) =>
      (type(s).examples = [
        { name: 'x', values: {} },
        { name: 'x', values: {} },
      ]),
  ],
  [
    'spec.exampleBothModes',
    (s) => (type(s).examples = [{ name: 'x', values: {}, system: 'a' }]),
  ],
  ['spec.exampleNoMode', (s) => (type(s).examples = [{ name: 'x' }])],
  [
    'spec.exampleNeedsValues',
    (s) => ((s.formatVersion = 22), (type(s).examples = [{ name: 'x' }])),
  ],
  ['spec.requiredWithFile', (s) => (type(s).examples = [{ name: 'x', file: 'a.json' }])],
  ['spec.requiredWithSystem', (s) => (type(s).examples = [{ name: 'x', system: 'a' }])],
  [
    'spec.exampleRefNoValue',
    (s) => (
      (type(s).fields = [{ key: 'r', type: 'ref', accepts: { free: true } }]),
      (type(s).examples = [{ name: 'x', values: { r: 'a' } }])
    ),
  ],
  [
    'spec.exampleTableNeedsRows',
    (s) => (
      (type(s).fields = [
        { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'string' }] },
      ]),
      (type(s).examples = [{ name: 'x', values: { tb: 'a' } }])
    ),
  ],
  [
    'spec.exampleRowNotObject',
    (s) => (
      (type(s).fields = [
        { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'string' }] },
      ]),
      (type(s).examples = [{ name: 'x', values: { tb: [1] } }])
    ),
  ],
  [
    'spec.exampleNotColumn',
    (s) => (
      (type(s).fields = [
        { key: 'tb', type: 'table', columns: [{ key: 'c', type: 'string' }] },
      ]),
      (type(s).examples = [{ name: 'x', values: { tb: [{ zz: 'a' }] } }])
    ),
  ],
  [
    'spec.exampleRefCell',
    (s) => (
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [{ key: 'c', type: 'ref', accepts: { free: true } }],
        },
      ]),
      (type(s).examples = [{ name: 'x', values: { tb: [{ c: 'a' }] } }])
    ),
  ],
  // The `object` field (`formatVersion` 35)
  [
    'spec.objectFieldsRequired',
    (s) => ((s.formatVersion = 35), (type(s).fields = [{ key: 'o', type: 'object' }])),
  ],
  [
    'spec.objectKeyNotAllowed',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        {
          key: 'o',
          type: 'object',
          required: true,
          fields: [{ key: 'a', type: 'string' }],
        },
      ])
    ),
  ],
  [
    'spec.onlyObject',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        { key: 's', type: 'string', fields: [{ key: 'a', type: 'string' }] },
      ])
    ),
  ],
  [
    'spec.topLevelFieldOnly',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        {
          key: 'o',
          type: 'object',
          fields: [{ key: 'a', type: 'string', codeOnly: true }],
        },
      ])
    ),
  ],
  [
    'spec.visibleWhenUnknownSibling',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        {
          key: 'o',
          type: 'object',
          fields: [{ key: 'a', type: 'string', visibleWhen: { zz: 'x' } }],
        },
      ])
    ),
  ],
  [
    'spec.innerNoTags',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          columns: [
            {
              key: 'o',
              type: 'object',
              fields: [{ key: 'a', type: 'string', tags: ['t'] }],
            },
          ],
        },
      ])
    ),
  ],
  [
    'spec.innerTypeNotAllowed',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        { key: 'o', type: 'object', fields: [{ key: 'a', type: 'codeRef' }] },
      ])
    ),
  ],
  [
    'spec.linkedRefNotInnerField',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        {
          key: 'o',
          type: 'object',
          fields: [{ key: 'a', type: 'string', linkedRef: 'zz' }],
        },
      ])
    ),
  ],
  [
    'spec.exampleObjectNeedsObject',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        { key: 'o', type: 'object', fields: [{ key: 'a', type: 'string' }] },
      ]),
      (type(s).examples = [{ name: 'x', values: { o: 'a' } }])
    ),
  ],
  [
    'spec.exampleNotInnerField',
    (s) => (
      (s.formatVersion = 35),
      (type(s).fields = [
        { key: 'o', type: 'object', fields: [{ key: 'a', type: 'string' }] },
      ]),
      (type(s).examples = [{ name: 'x', values: { o: { zz: 'a' } } }])
    ),
  ],
  ['spec.appliesToEmpty', (s) => (type(s).appliesTo = [])],
  ['spec.repeatedValues', (s) => (type(s).appliesTo = ['marking', 'marking'])],
  [
    'spec.arrowOnlyNoComponent',
    (s) => ((type(s).appliesTo = ['arrow']), (type(s).component = 'components/a.json')),
  ],
  [
    'spec.arrowOnlyNoFloating',
    (s) => ((type(s).appliesTo = ['arrow']), (type(s).floating = true)),
  ],
  ['spec.appliesToInvalid', (s) => (type(s).appliesTo = ['x'])],
  ['spec.appliesToShape', (s) => (type(s).appliesTo = [3])],
  ['spec.allowedChildShape', (s) => (type(s).allowedChildren = [3])],
  [
    'spec.slotAcceptShape',
    (s) => ((s.formatVersion = 26), (type(s).slots = [{ id: 'a', accepts: [3] }])),
  ],
  [
    'spec.exceptEmpty',
    (s) => (
      (s.formatVersion = 26),
      (type(s).slots = [{ id: 'a', accepts: [{ layer: 'l', except: [] }] }])
    ),
  ],
  [
    'spec.exceptList',
    (s) => (
      (s.formatVersion = 26),
      (type(s).slots = [{ id: 'a', accepts: [{ layer: 'l', except: 3 }] }])
    ),
  ],
  [
    'spec.exceptNotInClause',
    (s) => (
      (s.formatVersion = 26),
      (type(s).slots = [{ id: 'a', accepts: [{ layer: 'l', except: ['nope'] }] }])
    ),
  ],
  // Field groups and conditional display (formatVersion 26)
  [
    'spec.fieldGroupUnknown',
    fieldDisplay({ fields: [{ key: 'k', type: 'string', group: 'g' }] }),
  ],
  ['spec.fieldGroupEmpty', fieldDisplay({ fieldGroups: [{ id: 'g', name: 'G' }] })],
  [
    'spec.fieldGroupIdInvalid',
    fieldDisplay({
      fields: [{ key: 'k', type: 'string', group: 'G x' }],
      fieldGroups: [{ id: 'G x', name: 'G' }],
    }),
  ],
  [
    'spec.visibleWhenUnknownField',
    fieldDisplay({ fields: [{ key: 'k', type: 'string', visibleWhen: { zz: 'a' } }] }),
  ],
  [
    'spec.visibleWhenSelf',
    fieldDisplay({ fields: [{ key: 'k', type: 'string', visibleWhen: { k: 'a' } }] }),
  ],
  [
    'spec.visibleWhenOwnGroup',
    fieldDisplay({
      fields: [{ key: 'k', type: 'string', group: 'g' }],
      fieldGroups: [{ id: 'g', name: 'G', visibleWhen: { k: 'a' } }],
    }),
  ],
  [
    'spec.visibleWhenFieldType',
    fieldDisplay({
      fields: [
        { key: 'd', type: 'date' },
        { key: 'k', type: 'string', visibleWhen: { d: '2026-01-01' } },
      ],
    }),
  ],
  [
    'spec.visibleWhenRequired',
    fieldDisplay({
      fields: [
        { key: 'a', type: 'string' },
        { key: 'k', type: 'string', required: true, visibleWhen: { a: 'x' } },
      ],
    }),
  ],
  ['spec.groupsEmpty', (s) => (type(s).allowedChildren = [{ layer: 'l', groups: [] }])],
  ['spec.unknownKeys', (s) => (type(s).allowedChildren = [{ layer: 'l', zz: 1 }])],
  ['spec.groupsList', (s) => (type(s).allowedChildren = [{ layer: 'l', groups: 3 }])],
  ['spec.docShape', (s) => (type(s).doc = 3)],
  ['spec.docPathInvalid', (s) => (type(s).doc = { repo: 'r', path: '/abs.md' })],
  ['spec.docAnchor', (s) => (type(s).doc = { repo: 'r', path: 'a.md#x' })],
  ['spec.childRolesLabelNeedsRoles', (s) => (type(s).childRolesLabel = 'Papel')],
  [
    'spec.childRolesNeedsChildren',
    (s) => (type(s).childRoles = [{ id: 'a', name: 'A' }]),
  ],
  [
    'spec.childRolesEmpty',
    (s) => ((type(s).allowedChildren = ['u']), (type(s).childRoles = [])),
  ],
  [
    'spec.idRepeated',
    (s) => (
      (type(s).allowedChildren = ['u']),
      (type(s).childRoles = [
        { id: 'a', name: 'A' },
        { id: 'a', name: 'B' },
      ])
    ),
  ],
  ['spec.groupRepeated', (s) => (type(s).groups = ['a', 'a'])],
  ['spec.mustBeBoolean', (s) => (type(s).structural = 'x')],
  [
    'spec.structuralNoComponent',
    (s) => ((type(s).structural = true), (type(s).component = 'components/a.json')),
  ],
  [
    'spec.decorativeFloating',
    (s) => (
      (s.formatVersion = 25),
      (type(s).decorative = true),
      (type(s).floating = true)
    ),
  ],
  [
    'spec.decorativeStructural',
    (s) => (
      (s.formatVersion = 25),
      (type(s).decorative = true),
      (type(s).structural = true)
    ),
  ],
  [
    'spec.arrowOnlyNoDecorative',
    (s) => (
      (s.formatVersion = 25),
      (type(s).appliesTo = ['arrow']),
      (type(s).decorative = true)
    ),
  ],
  ['spec.arrowsShape', (s) => ((s.formatVersion = 36), (type(s).arrows = 'x'))],
  ['spec.arrowsEmpty', (s) => ((s.formatVersion = 36), (type(s).arrows = {}))],
  [
    'spec.arrowsKeyUnknown',
    (s) => ((s.formatVersion = 36), (type(s).arrows = { zz: 1 })),
  ],
  [
    'spec.arrowsLineInvalid',
    (s) => ((s.formatVersion = 36), (type(s).arrows = { line: 'wavy' })),
  ],
  [
    'spec.arrowsMarkerInvalid',
    (s) => ((s.formatVersion = 36), (type(s).arrows = { end: 'x' })),
  ],
  [
    'spec.arrowsColorInvalid',
    (s) => ((s.formatVersion = 40), (type(s).arrows = { color: 'red' })),
  ],
  [
    'spec.arrowsVariantsShape',
    (s) => ((s.formatVersion = 40), (type(s).arrows = { variants: 'x' })),
  ],
  [
    'spec.variantsNoCases',
    (s) => (
      (s.formatVersion = 40),
      (type(s).fields = [{ key: 'k', label: 'K', type: 'enum', options: ['a'] }]),
      (type(s).arrows = { variants: { field: 'k', cases: {} } })
    ),
  ],
  [
    'spec.arrowsCaseEmpty',
    (s) => (
      (s.formatVersion = 40),
      (type(s).fields = [{ key: 'k', label: 'K', type: 'enum', options: ['a'] }]),
      (type(s).arrows = { variants: { field: 'k', cases: { a: {} } } })
    ),
  ],
  ['spec.inlineFormatsShape', (s) => ((s.formatVersion = 40), (s.inlineFormats = 'x'))],
  [
    'spec.inlineKeyUnknown',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', tags: { b: {} }, mode: 1 }])
    ),
  ],
  [
    'spec.inlineIdInvalid',
    (s) => ((s.formatVersion = 40), (s.inlineFormats = [{ id: 'F', tags: { b: {} } }])),
  ],
  [
    'spec.inlineIdRepeated',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [
        { id: 'f', tags: { b: {} } },
        { id: 'f', tags: { b: {} } },
      ])
    ),
  ],
  [
    'spec.inlineDelimiters',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', delimiters: ['<'], tags: { b: {} } }])
    ),
  ],
  [
    'spec.inlineTagName',
    (s) => ((s.formatVersion = 40), (s.inlineFormats = [{ id: 'f', tags: { B: {} } }])),
  ],
  [
    'spec.inlineIconAlone',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', tags: { i: { icon: { icon: 'x' }, hide: true } } }])
    ),
  ],
  [
    'spec.inlineNotAvailable',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', tags: { b: { before: { $field: '$index' } } } }])
    ),
  ],
  ['spec.labelFieldNotString', (s) => (type(s).labelField = 'zz')],
  ['spec.onlyFormat', (s) => ((s.formatVersion = 14), (type(s).structural = true))],
  [
    'spec.slotIdInvalid',
    (s) => ((s.formatVersion = 17), (type(s).slots = [{ id: 'Bad id' }])),
  ],
  ...accessibilityCases(),
  [
    'spec.onlyFormat',
    (s) => (
      (s.formatVersion = 9),
      (type(s).notices = [{ kind: 'removed', message: 'm' }])
    ),
  ],
  // MB3: repositories, platforms, containers, sources and migrations (file shapes).
  [
    'spec.urlInvalid',
    (s) => (s.platforms = [{ id: 'a', name: 'A', repo: { url: 'x' } }]),
  ],
  [
    'spec.urlTemplateNeedsPath',
    (s) =>
      (s.platforms = [
        {
          id: 'a',
          name: 'A',
          repo: { url: 'https://a.b', urlTemplate: 'https://a.b/x' },
        },
      ]),
  ],
  ['spec.repoIdInvalid', (s) => (s.docRepos = [{ id: 'A b', url: 'https://a.b' }])],
  [
    'spec.documentIdInvalid',
    (s) => (s.documents = [{ id: 'A b', name: 'N', doc: 'docs/a.md' }]),
  ],
  [
    'spec.backgroundInvalid',
    (s) => (s.containers = [container({ background: { $token: 'A b' } })]),
  ],
  [
    'spec.tokenMissing',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: {} }),
      (s.containers = [container({ background: { $token: 'x' } })])
    ),
  ],
  [
    'spec.tokenNumberNotColor',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { x: 8 } }),
      (s.containers = [container({ background: { $token: 'x' } })])
    ),
  ],
  [
    'spec.tokenFamilyNotColor',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { x: 'Inter' } }),
      (s.containers = [container({ background: { $token: 'x' } })])
    ),
  ],
  [
    'spec.tokenCompositeNotColor',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { x: { a: '#ffffff', b: '#000000' } } }),
      (s.containers = [container({ background: { $token: 'x' } })])
    ),
  ],
  ['spec.mustBeNumber', (s) => (s.containers = [container({ width: 'x' })])],
  ['spec.mustBeInteger', (s) => (s.containers = [container({ width: 1.5 })])],
  ['spec.minOne', (s) => (s.containers = [container({ width: 0 })])],
  ['spec.containerSideMax', (s) => (s.containers = [container({ width: 999999 })])],
  ['spec.containerIdInvalid', (s) => (s.containers = [container({ id: 'A b' })])],
  ['spec.fontWeightInvalid', (s) => (s.fonts = [font({ weight: 5 })])],
  ['spec.fontStyleInvalid', (s) => (s.fonts = [font({ style: 'x' })])],
  [
    'spec.mustBeTextOrNumber',
    steps({ op: 'fill-field', type: 't', field: 'k', default: true }),
  ],
  ['spec.migrationModeRemoveType', steps({ op: 'remove-type', type: 'zz', mode: 'x' })],
  [
    'spec.migrationModeRemoveRole',
    steps({ op: 'remove-role', type: 't', role: 'r', mode: 'x' }),
  ],
  ['spec.migrationOpInvalid', steps({ op: 'zz' })],
  [
    'spec.migrationPropertyInvalid',
    steps({ op: 'field-to-marking', type: 't', field: 'k', property: 'zz' }),
  ],
  [
    'spec.notEmptyList',
    (s) => ((s.version = 2), (s.migrations = [{ from: 1, to: 2, steps: [] }])),
  ],
  ['spec.formatInvalid', (s) => (s.format = 'x')],
  ['spec.formatVersionInvalid', (s) => (s.formatVersion = 99)],
  [
    'spec.onlyFormat',
    (s) => ((s.formatVersion = 1), (s.platforms = [{ id: 'a', name: 'A' }])),
  ],
  // External sources and origins
  [
    'spec.sourceOnlyOrigins',
    (s) => (field(s).sources = [{ system: 'figma', name: 'n', path: 'a' }]),
  ],
  [
    'spec.sourceIgnoreOriginsOrSignature',
    (s) => (
      (s.formatVersion = 16),
      (type(s).sources = [{ system: 'figma', name: 'n', ignore: ['a'] }])
    ),
  ],
  [
    'spec.onlyUpToFormat',
    (s) => ((s.formatVersion = 22), (s.origins = [{ system: 'sys' }])),
  ],
  ['spec.sourcePathRequired', (s) => withOrigin(s, { system: 'sys' })],
  ['spec.sourceNameRequired', (s) => (field(s).sources = [{ system: 'figma' }])],
  ['spec.fieldPathEmptySegment', (s) => fieldPath(s, 'a.')],
  ['spec.fieldPathMissingBracket', (s) => fieldPath(s, 'a[')],
  ['spec.fieldPathBadIndex', (s) => fieldPath(s, 'a[x]')],
  ['spec.fieldPathBadChar', (s) => fieldPath(s, 'a]')],
  ['spec.fieldPathWildcard', (s) => fieldPath(s, 'a[*]')],
  [
    'spec.ignoreRepeated',
    (s) => (
      (s.origins = [{ system: 'sys' }]),
      (type(s).sources = [{ system: 'sys', ignore: ['a', 'a'] }])
    ),
  ],
  [
    'spec.exampleSystemUndeclared',
    (s) => (type(s).examples = [{ name: 'x', system: 'zz', file: 'a.json' }]),
  ],
  [
    'spec.sourceNeedsNameOrPath',
    (s) => ((s.formatVersion = 22), (type(s).fields[0].sources = [{ system: 'zz' }])),
  ],
  [
    'spec.fontRepeated',
    (s) => (s.fonts = [font({ weight: 400 }), font({ weight: 400 })]),
  ],
  ['spec.fontRepeatedNoWeight', (s) => (s.fonts = [font({}), font({})])],
  [
    'spec.platformUndeclared',
    (s) => (
      (s.platforms = [{ id: 'a', name: 'A' }]),
      (type(s).code = { zz: { symbol: 'S' } })
    ),
  ],
  ['spec.codeNeedsPlatforms', (s) => (type(s).code = { a: { symbol: 'S' } })],
  [
    'spec.typeIdRepeated',
    (s) => layer(s).annotationTypes.push({ id: 't', name: 'X', fields: [] }),
  ],
  // Migrations
  [
    'spec.migrationFromRepeated',
    (s) => (
      (s.version = 3),
      (s.migrations = [
        { from: 1, to: 2, steps: [{ op: 'remove-type', type: 'zz', mode: 'delete' }] },
        { from: 1, to: 3, steps: [{ op: 'remove-type', type: 'zz', mode: 'delete' }] },
      ])
    ),
  ],
  [
    'spec.migrationToGreater',
    (s) => (
      (s.version = 3),
      (s.migrations = [
        { from: 2, to: 1, steps: [{ op: 'remove-type', type: 'zz', mode: 'delete' }] },
      ])
    ),
  ],
  [
    'spec.migrationToMax',
    (s) => (
      (s.version = 2),
      (s.migrations = [
        { from: 1, to: 5, steps: [{ op: 'remove-type', type: 'zz', mode: 'delete' }] },
      ])
    ),
  ],
  [
    'spec.mapValuesNotIcon',
    (s) => (
      (s.formatVersion = 43),
      (type(s).fields = [{ key: 'i', type: 'icon' }]),
      steps({ op: 'map-values', type: 't', field: 'i', values: { a: 'Not An Icon' } })(s)
    ),
  ],
  [
    'spec.formatHexNotColor',
    (s) => (
      (s.formatVersion = 43),
      (type(s).fields = [{ key: 'k', type: 'string' }]),
      (type(s).code = {
        android: { symbol: 'X', params: { k: 'k' }, formats: { k: '{hex}' } },
      })
    ),
  ],
  [
    'spec.migrationColumnNotEnum',
    (s) => (
      tableOf(s),
      steps({ op: 'map-values', type: 't', field: 'tb.c', values: { a: 'b' } })(s)
    ),
  ],
  [
    'spec.migrationNotCustomColumns',
    (s) => (
      (s.formatVersion = 41),
      tableOf(s),
      steps({ op: 'custom-columns', type: 't', field: 'tb', columns: ['gone'] })(s)
    ),
  ],
  [
    'spec.migrationNotSections',
    (s) => (
      (s.formatVersion = 41),
      tableOf(s),
      steps({
        op: 'section-rows',
        type: 't',
        field: 'tb',
        column: 'c',
        prefix: '## ',
      })(s)
    ),
  ],
  [
    'spec.migrationColumnRepeated',
    (s) => (
      (s.formatVersion = 41),
      (type(s).fields = [
        {
          key: 'tb',
          type: 'table',
          customColumns: true,
          columns: [{ key: 'c', type: 'string' }],
        },
      ]),
      steps({ op: 'custom-columns', type: 't', field: 'tb', columns: ['gone', 'gone'] })(
        s,
      )
    ),
  ],
  [
    'spec.migrationFieldTopLevel',
    (s) => (
      (s.formatVersion = 41),
      tableOf(s),
      steps({ op: 'custom-columns', type: 't', field: 'tb.c', columns: ['gone'] })(s)
    ),
  ],
  [
    'spec.fieldRefTooDeep',
    steps({ op: 'remove-field', type: 't', field: 'a.b.c.d.e.f' }),
  ],
  ['spec.fieldRefEmptyPart', steps({ op: 'remove-field', type: 't', field: 'tb.' })],
  [
    'spec.roleNotOfType',
    (s) => (withRoles(s), steps({ op: 'set-role', type: 't', role: 'zz' })(s)),
  ],
  [
    'spec.roleStillExists',
    (s) => (
      withRoles(s),
      steps({ op: 'remove-role', type: 't', role: 'r1', mode: 'clear' })(s)
    ),
  ],
  ['spec.typeNotInVersion', steps({ op: 'remove-field', type: 'zz', field: 'k' })],
  [
    'spec.typeNoRoles',
    (s) => (withRoles(s), steps({ op: 'set-role', type: 'u', role: 'r1' })(s)),
  ],
  ['spec.typeStillExists', steps({ op: 'remove-type', type: 't', mode: 'delete' })],
  [
    'spec.notFieldOfType',
    steps({ op: 'rename-field', type: 't', from: 'old', to: 'zz' }),
  ],
  [
    'spec.notContainerOfType',
    steps({ op: 'fill-field', type: 't', field: 'k.c', default: 'x' }),
  ],
  [
    'spec.notFieldOfObject',
    (s) => (
      objectOf(s),
      steps({ op: 'fill-field', type: 't', field: 'ob.zz', default: 'x' })(s)
    ),
  ],
  [
    'spec.fieldStillExistsInObject',
    (s) => (objectOf(s), steps({ op: 'remove-field', type: 't', field: 'ob.c' })(s)),
  ],
  [
    'spec.renameFieldAcross',
    (s) => (
      objectOf(s),
      steps({ op: 'rename-field', type: 't', from: 'k', to: 'ob.c' })(s)
    ),
  ],
  [
    'spec.notColumnOfTable',
    (s) => (
      tableOf(s),
      steps({ op: 'fill-field', type: 't', field: 'tb.zz', default: 'x' })(s)
    ),
  ],
  ['spec.fieldStillExists', steps({ op: 'remove-field', type: 't', field: 'k' })],
  [
    'spec.columnStillExists',
    (s) => (tableOf(s), steps({ op: 'remove-field', type: 't', field: 'tb.c' })(s)),
  ],
  // `copy-field` (formatVersion 19)
  [
    'spec.copyFieldWhenValue',
    (s) => (
      (s.formatVersion = 19),
      steps({
        op: 'copy-field',
        type: 't',
        from: 'k',
        to: 'k2',
        when: { k: true },
      })(s)
    ),
  ],
  [
    'spec.copyFieldWhenKind',
    (s) => (
      (s.formatVersion = 19),
      tableOf(s),
      steps({
        op: 'copy-field',
        type: 't',
        from: 'k',
        to: 'tb.c',
        when: { tb: 'x' },
      })(s)
    ),
  ],
  [
    'spec.copyFieldSame',
    (s) => (
      (s.formatVersion = 19),
      steps({ op: 'copy-field', type: 't', from: 'k', to: 'k' })(s)
    ),
  ],
  [
    'spec.copyFieldMixed',
    (s) => (
      (s.formatVersion = 19),
      tableOf(s),
      steps({ op: 'copy-field', type: 't', from: 'k', to: 'tb.c' })(s)
    ),
  ],
  [
    'spec.copyFieldTable',
    (s) => (
      (s.formatVersion = 19),
      tableOf(s),
      steps({ op: 'copy-field', type: 't', from: 'k', to: 'tb' })(s)
    ),
  ],
  [
    'spec.copyFieldObject',
    (s) => (objectOf(s), steps({ op: 'copy-field', type: 't', from: 'k', to: 'ob' })(s)),
  ],
  // Child layout (formatVersion 46, stage #5491, A6)
  [
    'spec.fieldToMarkingValues',
    (s) => (
      (s.formatVersion = 46),
      steps({
        op: 'field-to-marking',
        type: 't',
        field: 'gone',
        property: 'weight',
        values: { a: 'start' },
      })(s)
    ),
  ],
  [
    'spec.fieldToMarkingTarget',
    (s) => (
      (s.formatVersion = 46),
      steps({
        op: 'field-to-marking',
        type: 't',
        field: 'gone',
        property: 'align',
        values: { a: 'zz' },
      })(s)
    ),
  ],
  // Steps that create markings (formatVersion 49, delivery #5493, A1)
  [
    'spec.childTypeNoComponent',
    (s) => (
      (s.formatVersion = 49),
      steps({
        op: 'rows-to-children',
        type: 't',
        field: 'gone',
        slot: 'a',
        childType: 'u',
        columns: {},
      })(s)
    ),
  ],
  [
    'spec.slotNotOfType',
    (s) => (
      (s.formatVersion = 49),
      (type(s).slots = [{ id: 'a' }]),
      (type(s, 1).component = 'components/u.json'),
      steps({
        op: 'rows-to-children',
        type: 't',
        field: 'gone',
        slot: 'zz',
        childType: 'u',
        columns: {},
      })(s)
    ),
  ],
  [
    'spec.slotNotAccepting',
    (s) => (
      (s.formatVersion = 49),
      (type(s).slots = [{ id: 'a', accepts: ['t'] }]),
      (type(s, 1).component = 'components/u.json'),
      steps({
        op: 'rows-to-children',
        type: 't',
        field: 'gone',
        slot: 'a',
        childType: 'u',
        columns: {},
      })(s)
    ),
  ],
  [
    'spec.fieldToMarkingBoolean',
    (s) => (
      (s.formatVersion = 49),
      steps({
        op: 'field-to-marking',
        type: 't',
        field: 'gone',
        property: 'weightFill',
        values: { a: 'zz' },
      })(s)
    ),
  ],
  [
    'spec.layoutWeightFillValue',
    (s) => (
      (s.formatVersion = 49),
      (s.platforms = [
        {
          id: 'a',
          name: 'A',
          layout: { values: { row: { weightFill: { maybe: 'x' } } } },
        },
      ])
    ),
  ],
  [
    'spec.layoutType',
    (s) => (
      (s.formatVersion = 46),
      (s.platforms = [{ id: 'a', name: 'A', layout: { flex: {} } }])
    ),
  ],
  [
    'spec.layoutKey',
    (s) => (
      (s.formatVersion = 46),
      (s.platforms = [{ id: 'a', name: 'A', layout: { row: { gap: 'x' } } }])
    ),
  ],
  [
    'spec.layoutPlaceholder',
    (s) => (
      (s.formatVersion = 46),
      (s.platforms = [{ id: 'a', name: 'A', layout: { row: { weight: '{size}' } } }])
    ),
  ],
  // Allowed children, groups, document repositories and owner
  ['spec.layerNotFound', (s) => (type(s).allowedChildren = [{ layer: 'zz' }])],
  [
    'spec.layerIsOwn',
    (s) => ((s.formatVersion = 12), (type(s).allowedChildren = [{ layer: 'l' }])),
  ],
  [
    'spec.typeSameLayer',
    (s) => ((s.formatVersion = 12), (type(s).allowedChildren = ['u'])),
  ],
  ['spec.typeNotFound', (s) => (type(s).allowedChildren = ['zz'])],
  [
    'spec.groupNotInLayer',
    (s) => (type(s).allowedChildren = [{ layer: 'l', groups: ['g'] }]),
  ],
  ['spec.docRepoUndeclared', (s) => (type(s).doc = { repo: 'zz', path: 'a.md' })],
  ['spec.ownerNoneLists', (s) => (type(s).requiresOwner = true)],
  [
    'spec.ownerOnlySelf',
    (s) => ((type(s).allowedChildren = ['t']), (type(s).requiresOwner = true)),
  ],
  // File formats (formatVersion 20)
  ['spec.fileFormatsShape', (s) => ff(s, 'x')],
  ['spec.fileFormatExamplesShape', (s) => ff(s, [{ ...fmt, examples: 'x' }])],
  ['spec.fileFormatKeyUnknown', (s) => ff(s, [{ ...fmt, zz: 1 }])],
  ['spec.fileFormatIdInvalid', (s) => ff(s, [{ ...fmt, id: 'A b' }])],
  ['spec.fileFormatExtensionInvalid', (s) => ff(s, [{ ...fmt, extension: '.csv' }])],
  ['spec.fileFormatContractInvalid', (s) => ff(s, [{ ...fmt, contract: 2 }])],
  ['spec.fileFormatScopeInvalid', (s) => ff(s, [{ ...fmt, scope: 'layer' }])],
  // Container classes (formatVersion 21)
  ['spec.containerClassSetsShape', (s) => cc(s, 'x')],
  ['spec.containerClassListShape', (s) => withClasses(s, { classes: 'x' })],
  ['spec.containerClassKeyUnknown', (s) => withClasses(s, { zz: 1 })],
  ['spec.containerClassIdInvalid', (s) => withClasses(s, { id: 'A b' })],
  ['spec.containerClassIdReserved', (s) => withClasses(s, { id: 'width' })],
  ['spec.containerClassByInvalid', (s) => withClasses(s, { by: 'depth' })],
  [
    'spec.containerClassBelowInvalid',
    (s) =>
      withClasses(s, {
        classes: [
          { id: 'a', name: 'A', below: 'x' },
          { id: 'b', name: 'B' },
        ],
      }),
  ],
  [
    'spec.containerClassBelowRequired',
    (s) =>
      withClasses(s, {
        classes: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B' },
        ],
      }),
  ],
  [
    'spec.containerClassLastBelow',
    (s) =>
      withClasses(s, {
        classes: [
          { id: 'a', name: 'A', below: 10 },
          { id: 'b', name: 'B', below: 20 },
        ],
      }),
  ],
  [
    'spec.containerClassBelowIncrease',
    (s) =>
      withClasses(s, {
        classes: [
          { id: 'a', name: 'A', below: 10 },
          { id: 'b', name: 'B', below: 5 },
          { id: 'c', name: 'C' },
        ],
      }),
  ],
  [
    'spec.containerClassBelowNotComputed',
    (s) => cc(s, [{ ...pSet, classes: [{ id: 'x', name: 'X', below: 5 }] }]),
  ],
  [
    'spec.containerClassSetMissing',
    (s) => (cc(s, [pSet]), (s.containers = [container({ classes: { zz: 'x' } })])),
  ],
  [
    'spec.containerClassSetComputed',
    (s) => (cc(s, [wSet]), (s.containers = [container({ classes: { w: 'a' } })])),
  ],
  [
    'spec.containerClassNotInSet',
    (s) => (cc(s, [pSet]), (s.containers = [container({ classes: { p: 'zz' } })])),
  ],
  [
    'spec.appliesInNotInContainer',
    (s) => (
      cc(s, [pSet]),
      (type(s).appliesTo = ['arrow']),
      (type(s).appliesIn = { p: ['x'] })
    ),
  ],
  // Tokens and icons
  ['spec.tokensShape', (s) => (s.tokens = 'x')],
  ['spec.tokenKeyUnknown', (s) => (s.tokens = { modes: ['a'], values: {}, zz: 1 })],
  [
    'spec.tokenKeyDtcg',
    (s) => (s.tokens = { color: { brand: { $type: 'color', $value: '#3366cc' } } }),
  ],
  ['spec.tokenModesEmpty', (s) => (s.tokens = { modes: [], values: {} })],
  ['spec.tokenModeInvalid', (s) => (s.tokens = { modes: ['A b'], values: {} })],
  ['spec.tokenModeRepeated', (s) => (s.tokens = { modes: ['a', 'a'], values: {} })],
  ['spec.tokenNameInvalid', (s) => (s.tokens = { modes: ['a'], values: { 'A b': 'x' } })],
  ['spec.tokenValueShape', (s) => (s.tokens = { modes: ['a'], values: { x: true } })],
  ['spec.tokenModeMissing', (s) => (s.tokens = { modes: ['a'], values: { x: {} } })],
  [
    'spec.tokenModeExtra',
    (s) => (s.tokens = { modes: ['a'], values: { x: { a: 'v', b: 'w' } } }),
  ],
  [
    'spec.tokenModeValueShape',
    (s) => (s.tokens = { modes: ['a'], values: { x: { a: true } } }),
  ],
  [
    'spec.tokenModesSameType',
    (s) => (s.tokens = { modes: ['a', 'b'], values: { x: { a: 'v', b: 1 } } }),
  ],
  // Named values (formatVersion 23, `specTokens.ts`)
  [
    'spec.tokenModesAndAxes',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { modes: ['a'], axes: { t: ['a'] }, values: {} })
    ),
  ],
  [
    'spec.tokenAxisUndeclared',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: { $axis: 'q', a: 1 } } })),
  ],
  [
    'spec.tokenAxisReused',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = {
        axes: { t: ['a', 'b'] },
        values: { x: { $axis: 't', a: { $axis: 't', a: 1, b: 2 }, b: 3 } },
      })
    ),
  ],
  [
    'spec.tokenBranchKinds',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = {
        axes: { t: ['a', 'b'] },
        values: { x: { $axis: 't', a: 1, b: '#fff' } },
      })
    ),
  ],
  [
    'spec.tokenBranchFields',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = {
        axes: { t: ['a', 'b'] },
        values: { x: { $axis: 't', a: { p: 1 }, b: { q: 1 } } },
      })
    ),
  ],
  [
    'spec.tokenAliasMissing',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: { $token: 'y' } } })),
  ],
  [
    'spec.tokenCycle',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: { $token: 'x' } } })),
  ],
  [
    'spec.tokenAliasComposite',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: { size: 1 }, x: { $token: 'c' } } })
    ),
  ],
  [
    'spec.tokenAliasNoField',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: 1, x: { $token: 'c.size' } } })
    ),
  ],
  [
    'spec.tokenAlphaOnlyColor',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: 1, x: { $token: 'c', alpha: 0.5 } } })
    ),
  ],
  [
    'spec.tokenOverOnlyColor',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: 1, x: { $token: 'c', over: '#fff' } } })
    ),
  ],
  [
    'spec.tokenAlphaInvalid',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: '#fff', x: { $token: 'c', alpha: 2 } } })
    ),
  ],
  [
    'spec.tokenOverInvalid',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { c: '#fff', x: { $token: 'c', over: 'A b' } } })
    ),
  ],
  [
    'spec.tokenFieldInvalid',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: { Size: 1 } } })),
  ],
  [
    'spec.tokenCompositeEmpty',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: {} } })),
  ],
  [
    'spec.tokenCompositeNested',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: { a: { b: 1 } } } })),
  ],
  [
    'spec.tokenValueForm',
    (s) => ((s.formatVersion = 23), (s.tokens = { values: { x: true } })),
  ],
  [
    'spec.tokenGroupInvalid',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = { values: { x: { $value: 1, $group: 'A b' } } })
    ),
  ],
  [
    'spec.tokenWrapperNested',
    (s) => (
      (s.formatVersion = 23),
      (s.tokens = {
        axes: { t: ['a'] },
        values: { x: { $axis: 't', a: { $value: 1 } } },
      })
    ),
  ],
  ['spec.iconsPathShape', (s) => (s.icons = 3)],
  // formatVersion 16 (`specSignature.ts`)
  [
    'spec.formatNeedsPlaceholder',
    (s) => {
      v16(s);
      type(s).code = { a: { symbol: 'S', formats: { [field(s).key]: 'x' } } };
    },
  ],
  [
    'spec.nullNeedsBaseKey',
    (s) => {
      s.formatVersion = 46;
      s.platforms = [{ id: 'a', name: 'A' }];
      type(s).fields = [{ key: 'e', type: 'enum', options: ['x'] }];
      type(s).code = {
        a: {
          symbol: 'S',
          variants: { field: 'e', cases: { x: { params: { gone: null } } } },
        },
      };
    },
  ],
  [
    'spec.callNotDeclared',
    (s) => {
      v16(s);
      type(s).code = { a: { symbol: 'S', params: { k: 'border.color' } } };
    },
  ],
  [
    'spec.mustBeNonEmptyText',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', name: '', tags: { b: {} } }])
    ),
  ],
  [
    'spec.mustBeTrue',
    (s) => (
      (s.formatVersion = 40),
      (s.inlineFormats = [{ id: 'f', tags: { b: { hide: false } } }])
    ),
  ],
  // The default zod texts, one per code the specialization produces.
  ['spec.zod.invalid_type', (s) => (s.name = 3)],
  ['spec.zod.unrecognized_keys', (s) => (layer(s).zz = 1)],
  ['spec.zod.too_small', (s) => (field(s).label = '')],
  [
    'spec.mustBeObject',
    (s) =>
      (type(s).code = { android: { symbol: 'S', variants: { field: 'k', cases: 3 } } }),
  ],
  // The design section and the document topics (formatVersion 29)
  ['spec.designKeyUnknown', (s) => dz(s, { zz: 1 })],
  ['spec.designShape', (s) => dz(s, { spacing: { scale: 'x' } })],
  ['spec.designListMin', (s) => dz(s, { spacing: { scale: [4] } })],
  ['spec.designGroupEmpty', (s) => dz(s, { spacing: { scale: { $tokens: 'none' } } })],
  [
    'spec.designGroupNotNumber',
    (s) => dz(s, { spacing: { scale: { $tokens: 'colors' } } }),
  ],
  [
    'spec.designGroupNotRole',
    (s) => dz(s, { typography: { roles: { $tokens: 'notes' } } }),
  ],
  [
    'spec.tokenColorNotNumber',
    (s) => dz(s, { spacing: { scale: [4, { $token: 'ink' }] } }),
  ],
  [
    'spec.tokenFamilyNotNumber',
    (s) => dz(s, { spacing: { scale: [4, { $token: 'fam' }] } }),
  ],
  [
    'spec.tokenCompositeNotNumber',
    (s) => dz(s, { spacing: { scale: [4, { $token: 'comp' }] } }),
  ],
  ['spec.designNotRole', (s) => dz(s, { typography: { roles: ['ink'] } })],
  ['spec.designMustBeNonNegative', (s) => dz(s, { spacing: { screenMargin: -1 } })],
  [
    'spec.designClassSetUndeclared',
    (s) => dz(s, { spacing: { screenMargin: { by: 'zz', values: { x: 1 } } } }),
  ],
  [
    'spec.designClassUndeclared',
    (s) => dz(s, { spacing: { screenMargin: { by: 'p', values: { zz: 1 } } } }),
  ],
  ['spec.designTypeMissing', (s) => dz(s, { actions: { primary: [{ type: 'zz' }] } })],
  [
    'spec.designFieldNotEnum',
    (s) => dz(s, { actions: { primary: [{ type: 't', where: { k: 'x' } }] } }),
  ],
  [
    'spec.designOptionMissing',
    (s) => dz(s, { actions: { primary: [{ type: 't', where: { e: 'zz' } }] } }),
  ],
  ['spec.designRuleIdInvalid', rulesOf({ ...own, id: 'x.y' })],
  ['spec.designTopicUnknown', rulesOf({ ...own, topic: 'zz' })],
  [
    'spec.designTopicRepeated',
    (s) => {
      s.formatVersion = 29;
      s.documents = [{ id: 'd', name: 'D', doc: 'd.md', topics: ['forms', 'forms'] }];
    },
  ],
  [
    'spec.designRuleChanged',
    rulesOf({ ...change, off: true }, { ...change, check: false }),
  ],
  ['spec.designChangeNeeds', rulesOf(change)],
  ['spec.designOffExcludes', rulesOf({ ...change, off: true, check: false })],
  ['spec.designMustBeFalse', rulesOf({ ...change, check: true })],
  ['spec.designTextMax', rulesOf({ ...own, text: 'x'.repeat(501) })],
  ['spec.designSeverity', rulesOf({ ...own, severity: 'never' })],
  ['spec.patternsShape', (s) => pz(s, 'x')],
  ['spec.catalogSectionsShape', (s) => cz(s, { sections: 'doc' })],
  ['spec.catalogSectionInvalid', (s) => cz(s, { sections: ['wiki'] })],
  ['spec.catalogSectionRepeated', (s) => cz(s, { sections: ['doc', 'doc'] })],
  ['spec.catalogHeaderShape', (s) => cz(s, { header: 'id' })],
  ['spec.catalogHeaderPartInvalid', (s) => cz(s, { header: ['name'] })],
  ['spec.catalogHeaderPartRepeated', (s) => cz(s, { header: ['id', 'id'] })],
  [
    'spec.patternsMax',
    (s) =>
      pz(
        s,
        Array.from({ length: 51 }, (_v, i) => pat(`p${i}`)),
      ),
  ],
  [
    'spec.patternFileRepeated',
    (s) => pz(s, [pat('a'), { ...pat('b'), file: 'patterns/a.json' }]),
  ],
  ['spec.usageAliasesShape', (s) => uz(s, { aliases: 'x' })],
  ['spec.usageLevelShape', (s) => uz(s, { emphasis: { field: 'e', high: 'one' } })],
  ['spec.usageAliasesMax', (s) => uz(s, { aliases: many(17) })],
  ['spec.usageAliasRepeated', (s) => uz(s, { aliases: ['a', 'A'] })],
  ['spec.usageEmphasisShape', (s) => uz(s, { emphasis: 'urgent' })],
  ['spec.usageEmphasisNeedsLevel', (s) => uz(s, { emphasis: { field: 'e' } })],
  [
    'spec.usageOptionRepeated',
    (s) => uz(s, { emphasis: { field: 'e', high: ['one'], low: ['one'] } }),
  ],
  ['spec.usageRelatedMax', (s) => uz(s, { related: many(13) })],
  ['spec.usageRelatedSelf', (s) => uz(s, { related: [type(s).id] })],
  ['spec.appearanceOnRef', (s) => sz(s, (t) => (t.fields[1].appearance = true))],
  ['spec.styleListShape', (s) => sz(s, (t) => (t.styles = 'x'))],
  [
    'spec.styleNameRepeated',
    (s) =>
      sz(
        s,
        (t) =>
          (t.styles = [
            { name: 'A', values: {} },
            { name: 'a', values: {} },
          ]),
      ),
  ],
  [
    'spec.styleRefValue',
    (s) => sz(s, (t) => (t.styles = [{ name: 'A', values: { r: null } }])),
  ],
];

const ZOD_CODES = [
  'spec.zod.invalid_type',
  'spec.zod.unrecognized_keys',
  'spec.zod.too_small',
];

/** A v16 specialization with the platform `a` declared. */
function v16(s: Raw): void {
  s.formatVersion = 16;
  s.platforms = [{ id: 'a', name: 'A' }];
}

function issuesOf(mutate: (s: Raw) => void): SpecIssue[] {
  const spec = base();
  mutate(spec);
  const parsed = parseSpec(spec);
  if (parsed.ok) throw new Error('a especialização devia ser inválida');
  return parsed.issues;
}

function asModelMessage(issue: SpecIssue) {
  return modelMessage(issue.code ?? 'raw', issue.params ?? {}, issue.message);
}

function shown(issue: SpecIssue): string {
  return messageText(asModelMessage(issue));
}

const PORTUGUESE = /[ãõçáéíóúâêô]/i;

function withoutParams(text: string, issue: SpecIssue): string {
  let out = text;
  for (const value of Object.values(issue.params ?? {}))
    out = out.replace(`${value}`, '');
  return out;
}

describe('specialization messages (up to layerShape)', () => {
  it.each(CASES.map(([code, mutate], i) => [`${i} ${code}`, code, mutate] as const))(
    'produces the code: %s',
    (_name, code, mutate) => {
      const codes = issuesOf(mutate).map((i) => i.code);
      expect(codes).toContain(code);
    },
  );

  it("every code in the `spec` catalog (except zod's) is produced by a case", () => {
    const produced = new Set(CASES.map(([code]) => code));
    const catalog = Object.keys(MODEL_MESSAGE_TEMPLATES).filter(
      (c) => c.startsWith('spec.') && !c.startsWith('spec.zod.'),
    );
    expect(catalog.length).toBeGreaterThan(60);
    for (const code of catalog) expect(produced, code).toContain(code);
  });

  it('each fixed text in the `spec` catalog belongs to a single code (the code is found by the text)', () => {
    const fixed = Object.entries(MODEL_MESSAGE_TEMPLATES).filter(
      ([code, text]) =>
        code.startsWith('spec.') &&
        !code.startsWith('spec.zod.') &&
        !/\{\w+\}/.test(text),
    );
    const texts = fixed.map(([, text]) => text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('the `input` does not leave the model', () => {
    for (const [, mutate] of CASES) {
      for (const issue of issuesOf(mutate)) expect('input' in issue).toBe(false);
    }
  });

  it('pt-BR: the text shown is the pt-BR template filled in (never the English `message`, even for the default zod texts)', () => {
    locale.value = 'pt-BR';
    for (const [, mutate] of CASES) {
      for (const issue of issuesOf(mutate)) {
        if (issue.code === undefined) continue;
        expect(shown(issue), issue.message).toBe(ptBRText(asModelMessage(issue)));
        // The `message` of the zod codes is zod's own English text; the pt-BR is translated (decision 6).
        if (ZOD_CODES.includes(issue.code))
          expect(shown(issue), issue.message).not.toBe(issue.message);
      }
    }
  });

  it('LC1: a v15 `ignore` outside `origins` carries its code and reads in pt-BR', () => {
    const issues = issuesOf(
      (s) => (
        (s.formatVersion = 15),
        (type(s).sources = [{ system: 'figma', name: 'n', ignore: ['a'] }])
      ),
    );
    const issue = issues.find((i) => i.message.includes('only allowed'));
    expect(issue?.code).toBe('spec.sourceOnlyOrigins');
    locale.value = 'pt-BR';
    expect(shown(issue as SpecIssue)).toBe(
      'só é permitido em sistema declarado em origins',
    );
  });

  it('en-US: the text shown is the English `message` itself', () => {
    locale.value = 'en-US';
    for (const [, mutate] of CASES) {
      for (const issue of issuesOf(mutate)) {
        if (issue.code === undefined) continue;
        // The zod codes may differ in the plural ("Unrecognized keys"): the template is the base text.
        if (ZOD_CODES.includes(issue.code)) continue;
        expect(shown(issue), issue.message).toBe(issue.message);
      }
    }
  });

  it('en-US: no Portuguese word outside the parameters', () => {
    locale.value = 'en-US';
    for (const [, mutate] of CASES) {
      for (const issue of issuesOf(mutate)) {
        if (issue.code === undefined) continue;
        expect(withoutParams(shown(issue), issue), issue.message).not.toMatch(PORTUGUESE);
      }
    }
  });

  it('invalid_type carries `expected` and `received` (format names)', () => {
    const hit = issuesOf((s) => (s.name = 3)).find(
      (i) => i.code === 'spec.zod.invalid_type',
    );
    expect(hit?.params).toEqual({ expected: 'string', received: 'number' });
    expect(hit?.message).toMatch(/^Invalid input/);
    const missing = issuesOf((s) => delete s.name).find(
      (i) => i.code === 'spec.zod.invalid_type',
    );
    expect(missing?.params).toEqual({ expected: 'string', received: 'undefined' });
    const list = issuesOf((s) => (s.layers = {})).find(
      (i) => i.code === 'spec.zod.invalid_type',
    );
    expect(list?.params).toEqual({ expected: 'array', received: 'object' });
  });

  it('the library validator passes on the code and translates the specialization line', () => {
    locale.value = 'en-US';
    const spec = base();
    type(spec).fields = [
      { key: 'a', type: 'string' },
      { key: 'a', type: 'string' },
    ];
    const result = validateLibrary({
      files: [{ path: 's.spec.json', text: JSON.stringify(spec) }],
      specPath: 's.spec.json',
    });
    const issue = result.issues.find((i) => i.code === 'spec.keyRepeated');
    expect(issue).toBeDefined();
    expect(issue?.params).toEqual({ key: 'a' });
    expect(issueText(issue!)).toBe('key "a" repeated');
  });
});

// Item 2 of #1530 (decisions 2 and 7): the specialization message code does not come from a regex
// of the pt-BR text, except for the three texts that zod builds with the received value.
describe('specialization message code without false matches', () => {
  it('text that merely resembles a template with a parameter gets no code', () => {
    expect(specCodeForText('must be "a" ou "b"')).toBeUndefined();
    expect(specCodeForText('nome "a" e "b" repeated')).toBeUndefined();
    expect(specCodeForText('only allowed with formatVersion 4')).toBeUndefined();
  });

  it('the pattern applies only to the three enum codes', () => {
    expect(specCodeForText('"x" is invalid; use "marking" or "arrow"')).toEqual({
      code: 'spec.appliesToInvalid',
      params: { value: 'x' },
    });
    expect(
      specCodeForText(
        '"x" is invalid; use "removed", "deprecated", "diverges" or "pending"',
      ),
    ).toEqual({ code: 'spec.noticeKindInvalid', params: { value: 'x' } });
    expect(
      specCodeForText(
        '"x" is invalid; use "string", "number", "date", "enum", "color", "icon", "table" or "ref"',
      ),
    ).toEqual({ code: 'spec.fieldTypeInvalid', params: { value: 'x' } });
  });

  it('the exact text of a template without a parameter still finds the code', () => {
    expect(specCodeForText('required')).toEqual({ code: 'spec.required' });
  });

  // The same `code` and the same `params` as before, one case per group of decision 2.
  const GROUPS: readonly (readonly [
    string,
    (s: Raw) => void,
    string,
    Record<string, string | number> | undefined,
  ])[] = [
    // pattern (the three enums)
    ['padrão', (s) => (field(s).type = 'foo'), 'spec.fieldTypeInvalid', { value: 'foo' }],
    [
      'padrão',
      (s) => (type(s).notices = [{ kind: 'zz', message: 'm' }]),
      'spec.noticeKindInvalid',
      { value: 'zz' },
    ],
    [
      'padrão',
      (s) => (type(s).appliesTo = ['x']),
      'spec.appliesToInvalid',
      { value: 'x' },
    ],
    // `known` (zod messages with constant values)
    ['known', (s) => (s.format = 'x'), 'spec.formatInvalid', { format: 'mapping-spec' }],
    [
      'known',
      (s) => (s.formatVersion = 99),
      'spec.formatVersionInvalid',
      { versions: '@versions', last: '@last' },
    ],
    [
      'known',
      (s) => (s.containers = [container({ width: 999999 })]),
      'spec.containerSideMax',
      { max: '@max' },
    ],
    [
      'known',
      (s) => (s.fonts = [font({ weight: 5 })]),
      'spec.fontWeightInvalid',
      { min: '100', max: '1000' },
    ],
    // emitter
    [
      'emissor',
      (s) => ((s.formatVersion = 1), (s.platforms = [{ id: 'a', name: 'A' }])),
      'spec.onlyFormat',
      { version: '@version' },
    ],
    [
      'emissor',
      (s) => (type(s).component = 'components/a.txt'),
      'spec.invalidExtension',
      { exts: '.json' },
    ],
    [
      'emissor',
      (s) => (type(s).doc = { repo: 'r', path: 'docs/a.txt' }),
      'spec.invalidExtension',
      { exts: '.md' },
    ],
    [
      'emissor',
      (s) =>
        (s.platforms = [
          {
            id: 'a',
            name: 'A',
            repo: { url: 'https://a.b', urlTemplate: 'https://a.b/x' },
          },
        ]),
      'spec.urlTemplateNeedsPath',
      { path: '{path}' },
    ],
    // the code that used to get lost along the way
    [
      'perdido',
      (s) => (s.tokens = { modes: ['a'], values: {}, zz: 1 }),
      'spec.tokenKeyUnknown',
      { key: 'zz' },
    ],
    [
      'perdido',
      (s) =>
        (type(s).examples = [
          { name: 'x', values: {} },
          { name: 'x', values: {} },
        ]),
      'spec.exampleNameRepeated',
      { name: 'x' },
    ],
    [
      'perdido',
      (s) => fieldPath(s, 'a['),
      'spec.fieldPathMissingBracket',
      { path: 'a[' },
    ],
  ];

  it.each(GROUPS.map((g, i) => [`${i} ${g[0]}: ${g[2]}`, g] as const))(
    'parseSpec returns the same code and params as before: %s',
    (_name, [, mutate, code, params]) => {
      const hit = issuesOf(mutate).find((i) => i.code === code);
      expect(hit, code).toBeDefined();
      if (params === undefined) return;
      const got = hit?.params ?? {};
      for (const [key, value] of Object.entries(params)) {
        if (value.toString().startsWith('@')) expect(got[key], key).toBeTypeOf('string');
        else expect(got[key], key).toBe(value);
      }
      expect(Object.keys(got).sort()).toEqual(Object.keys(params).sort());
    },
  );

  it('the nonexistent formatVersion and the container side carry the numbers in the text', () => {
    const version = issuesOf((s) => (s.formatVersion = 99)).find(
      (i) => i.code === 'spec.formatVersionInvalid',
    );
    expect(version?.message).toBe(
      `must be ${version?.params?.versions} or ${version?.params?.last}`,
    );
    const side = issuesOf((s) => (s.containers = [container({ width: 999999 })])).find(
      (i) => i.code === 'spec.containerSideMax',
    );
    expect(side?.message).toBe(`must be <= ${side?.params?.max}`);
    const only = issuesOf(
      (s) => ((s.formatVersion = 1), (s.platforms = [{ id: 'a', name: 'A' }])),
    ).find((i) => i.code === 'spec.onlyFormat');
    expect(only?.message).toBe(
      `only allowed with formatVersion ${only?.params?.version}`,
    );
  });
});

describe('SPEC_PATTERN_CODES contract (decision 6 of #1589)', () => {
  const HOSTILE = 'x" inválido; use "marking';
  const MUTATE: Readonly<Record<string, (s: Raw, value: string) => void>> = {
    'spec.fieldTypeInvalid': (s, value) => (field(s).type = value),
    'spec.noticeKindInvalid': (s, value) =>
      (type(s).notices = [{ kind: value, message: 'm' }]),
    'spec.appliesToInvalid': (s, value) => (type(s).appliesTo = [value]),
  };

  it('each code has a mutator in this test', () => {
    expect(Object.keys(MUTATE).sort()).toEqual([...SPEC_PATTERN_CODES].sort());
  });

  it.each(SPEC_PATTERN_CODES.map((code) => [code]))(
    '%s: the pt-BR template has exactly one {…}',
    (code) => {
      const text = (specMessages as Readonly<Record<string, string>>)[code] ?? '';
      expect(text.match(/\{\w+\}/g)).toHaveLength(1);
    },
  );

  it.each(SPEC_PATTERN_CODES.map((code) => [code]))(
    '%s: the hostile value comes back whole in params.value, with the catalog text',
    (code) => {
      const issue = issuesOf((s) => MUTATE[code]?.(s, HOSTILE)).find(
        (i) => i.code === code,
      );
      expect(issue?.params?.value).toBe(HOSTILE);
      expect(issue?.message).toBe(specMsg(code, { value: HOSTILE }).text);
    },
  );
});
