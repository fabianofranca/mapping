// RT5 of #2916: runs from a `table` field. A `runs` item `{ "field", "template": { …run… } }` gives
// one run per row, between the fixed ones: parse, expansion (`expandRepeats`) and layout.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkSchema } from '../../support/jsonSchema';
import type {
  ComponentFile,
  FieldValues,
} from '../../../src/model/components/componentFormat';
import type { IconSet } from '../../../src/model/components/icons';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../../src/model/components/instantiate';
import {
  collectFieldKeys,
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';
import { referencedFields } from '../../../src/model/components/expressions';
import { expandRepeats, hasRepeat } from '../../../src/model/components/repeat';
import { walk, type TextNode } from '../../../src/model/components/scene';

const V4 = 'only allowed with formatVersion 4';

type Raw = Record<string, unknown>;

function component(runs: unknown, version = 4, extra: Raw = {}): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 60 },
    template: {
      type: 'frame',
      layout: { type: 'none' },
      children: [
        {
          type: 'text',
          anchors: { left: 0, top: 0 },
          width: 100,
          height: 'hug',
          runs,
          font: { size: 14, lineHeight: 16.8 },
          ...extra,
        },
      ],
    },
  };
}

const TABLE = { field: 'pieces', template: { text: { $field: 'text' } } };

const errors = (runs: unknown, version = 4): string[] =>
  validateComponent(component(runs, version));

describe('parse of a runs table item', () => {
  it('{ field, template } is valid between fixed runs', () => {
    expect(errors([{ text: 'Hello ' }, TABLE, { text: ' end' }])).toEqual([]);
    expect(parseComponent(component([TABLE])).ok).toBe(true);
  });

  it('the template is a text run with expressions or an icon run', () => {
    const style = { text: { $field: 'text' }, weight: { $field: 'weight' } };
    expect(errors([{ field: 'pieces', template: style }])).toEqual([]);
    expect(errors([{ field: 'pieces', template: { icon: 'check' } }])).toEqual([]);
  });

  it('the template is checked like a run (an unknown key is an error inside it)', () => {
    expect(errors([{ field: 'pieces', template: { text: 'a', bold: true } }])).toEqual([
      'template.children[0].runs[0].template.bold: unknown key: bold',
    ]);
  });

  it('a key other than field and template is an unknown key', () => {
    expect(errors([{ ...TABLE, count: 3 }])).toEqual([
      'template.children[0].runs[0].count: unknown key: count',
    ]);
  });

  it('field must be text', () => {
    expect(errors([{ field: 3, template: { text: 'a' } }])).toEqual([
      'template.children[0].runs[0].field: expected text',
    ]);
  });

  it('template is required', () => {
    expect(errors([{ field: 'pieces' }])).toEqual([
      'template.children[0].runs[0].template: required field',
    ]);
  });

  it('field is required next to template', () => {
    expect(errors([{ template: { text: 'a' } }])).toEqual([
      'template.children[0].runs[0].field: required field',
    ]);
  });

  it('a runs table inside the template of a repeat is accepted (stage #4134)', () => {
    const raw = component([{ text: 'x' }]);
    raw.template = {
      type: 'frame',
      children: [
        {
          type: 'repeat',
          field: 'rows',
          template: {
            type: 'frame',
            children: [{ type: 'text', runs: [TABLE] }],
          },
        },
      ],
    };
    expect(validateComponent(raw)).toEqual([]);
  });

  it('formatVersion 3 refuses the item, at its path', () => {
    const found = errors([TABLE], 3);
    expect(found).toContain(`template.children[0].runs: ${V4}`);
  });

  it('collectFieldKeys counts the table field, not the template columns', () => {
    const raw = component([TABLE, { text: { $field: 'suffix' } }]);
    const parsed = parseComponent(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect([...collectFieldKeys(parsed.component)].sort()).toEqual(['pieces', 'suffix']);
  });

  it('$index is valid in the template of a runs table, and outside one it is not', () => {
    const inside = [{ field: 'pieces', template: { text: { $field: '$index' } } }];
    expect(errors(inside)).toEqual([]);
    expect(errors([{ text: { $field: '$index' } }])).toEqual([
      'template.children[0].runs[0].text.$field: $index is only valid inside a repeat',
    ]);
  });

  it('the color and family warnings read the template of the item', () => {
    const raw = component([
      {
        field: 'pieces',
        template: { text: 'a', color: '#12', family: 'Inter, "aberta' },
      },
    ]);
    const parsed = parseComponent(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const paths = parsed.warnings.map((w) => w.path);
    expect(paths).toContain('template.children[0].runs[0].template.color');
    expect(paths).toContain('template.children[0].runs[0].template.family');
  });

  it('the JSON schema accepts the item and refuses an unknown key in it', () => {
    const schema = JSON.parse(readFileSync('docs/component.schema.json', 'utf8'));
    const ok = component([{ text: 'a' }, TABLE]);
    const bad = component([{ ...TABLE, count: 2 }]);
    expect(checkSchema(schema, ok)).toEqual([]);
    expect(checkSchema(schema, bad).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------
// Expansion
// ---------------------------------------------------------------------------------------

const asFile = (raw: Raw): ComponentFile => raw as unknown as ComponentFile;

const ROWS = [{ text: 'one' }, { text: 'two' }, { text: 'three' }];

/** The runs of the first text node of the expanded component. */
function expandedRuns(
  runs: unknown,
  values: FieldValues,
  extra: Raw = {},
): { runs: Record<string, unknown>[]; values: FieldValues; warnings: readonly string[] } {
  const out = expandRepeats(asFile(component(runs, 4, extra)), values);
  const frame = out.component.template as unknown as { children: Raw[] };
  return {
    runs: frame.children[0]!.runs as Record<string, unknown>[],
    values: out.values,
    warnings: out.warnings,
  };
}

describe('expandRepeats: runs table', () => {
  it('without a runs table it returns the same objects', () => {
    const file = asFile(component([{ text: 'a' }, { text: 'b' }]));
    const values: FieldValues = { x: 1 };
    const out = expandRepeats(file, values);
    expect(out.component).toBe(file);
    expect(out.values).toBe(values);
    expect(out.warnings).toEqual([]);
  });

  it('hasRepeat sees a text node with a runs table item', () => {
    const file = asFile(component([TABLE]));
    expect(hasRepeat(file.template)).toBe(true);
  });

  it('3 rows give 3 runs in order, between the fixed ones', () => {
    const out = expandedRuns([{ text: 'A ' }, TABLE, { text: ' Z' }], {
      pieces: ROWS,
    });
    expect(out.runs).toHaveLength(5);
    expect(out.runs[0]).toEqual({ text: 'A ' });
    expect(out.runs[4]).toEqual({ text: ' Z' });
    expect(out.runs.slice(1, 4).map((r) => r.text)).toEqual([
      { $field: '$r0_0:text' },
      { $field: '$r0_1:text' },
      { $field: '$r0_2:text' },
    ]);
    expect(out.values['$r0_0:text']).toBe('one');
    expect(out.values['$r0_2:text']).toBe('three');
  });

  it('a column shadows a type field of the same name', () => {
    const out = expandedRuns([TABLE, { text: { $field: 'text' } }], {
      pieces: ROWS.slice(0, 1),
      text: 'type field',
    });
    expect(out.runs).toEqual([
      { text: { $field: '$r0_0:text' } },
      { text: { $field: 'text' } },
    ]);
    expect(out.values['$r0_0:text']).toBe('one');
    expect(out.values.text).toBe('type field');
  });

  it('$index is the index of the row', () => {
    const out = expandedRuns(
      [{ field: 'pieces', template: { text: { $field: '$index' } } }],
      { pieces: ROWS },
    );
    expect(out.runs).toHaveLength(3);
    expect([0, 1, 2].map((i) => out.values[`$r0_${i}:$index`])).toEqual([0, 1, 2]);
  });

  it('an empty table gives no run', () => {
    const out = expandedRuns([{ text: 'A' }, TABLE, { text: 'Z' }], { pieces: [] });
    expect(out.runs).toEqual([{ text: 'A' }, { text: 'Z' }]);
    expect(out.warnings).toEqual([]);
  });

  it('a table that is the only item and has no rows leaves an empty text', () => {
    const raw = component([TABLE]);
    const nodes = textNodes(raw, { pieces: [] }, 100);
    expect(nodes[0]!.text).toBe('');
  });

  it('a field not provided gives engine.fieldMissing and no run', () => {
    const file = asFile(component([{ text: 'A' }, TABLE]));
    const out = expandRepeats(file, {});
    expect(out.messages.map((m) => m.code)).toEqual(['engine.fieldMissing']);
    const frame = out.component.template as unknown as { children: Raw[] };
    expect(frame.children[0]!.runs).toEqual([{ text: 'A' }]);
  });

  it('two runs tables get their own rows', () => {
    const out = expandedRuns(
      [TABLE, { field: 'other', template: { text: { $field: 'text' } } }],
      { pieces: [{ text: 'p' }], other: [{ text: 'o' }] },
    );
    expect(out.runs).toEqual([
      { text: { $field: '$r0_0:text' } },
      { text: { $field: '$r1_0:text' } },
    ]);
    expect(out.values['$r0_0:text']).toBe('p');
    expect(out.values['$r1_0:text']).toBe('o');
  });

  it('operations inside the template read the row (the same scoping as a repeat)', () => {
    const template = {
      text: { $field: 'text' },
      weight: { $switch: 'style', cases: { b: 700 }, default: 400 },
    };
    const out = expandedRuns([{ field: 'pieces', template }], {
      pieces: [
        { text: 'a', style: 'b' },
        { text: 'c', style: 'n' },
      ],
    });
    expect(out.runs[0]!.weight).toMatchObject({ $switch: '$r0_0:style' });
    expect(out.runs[1]!.weight).toMatchObject({ $switch: '$r0_1:style' });
  });
});

// ---------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------

const ICONS: IconSet = {
  viewBox: [24, 24],
  icons: {
    check: { paths: [{ d: 'M5 12l5 5L20 7', stroke: true, width: 2, cap: 'round' }] },
  },
};

function textNodes(raw: Raw, values: FieldValues, width: number): TextNode[] {
  const options = { measure: approximateMeasurer, icons: ICONS };
  const { height } = measureComponent(
    asFile(raw),
    values,
    { width, height: null },
    options,
  );
  const { root } = instantiate(
    asFile(raw),
    values,
    { x: 0, y: 0, width, height },
    options,
  );
  return [...walk(root)].filter((n): n is TextNode => n.type === 'text');
}

const lineTexts = (node: TextNode): string[] =>
  (node.runLayout?.lines ?? []).map((l) => l.pieces.map((p) => p.text).join(''));

describe('layout of a runs table', () => {
  const rows = [{ text: 'alpha beta ' }, { text: 'gamma delta epsilon ' }];

  it('the rows wrap as ONE text, by word, with the fixed runs', () => {
    const viaTable = textNodes(
      component([{ text: 'start ' }, TABLE, { text: 'end' }]),
      { pieces: rows },
      100,
    )[0]!;
    const literal = textNodes(
      component([
        { text: 'start ' },
        { text: rows[0]!.text },
        { text: rows[1]!.text },
        { text: 'end' },
      ]),
      {},
      100,
    )[0]!;
    expect(lineTexts(viaTable)).toEqual(lineTexts(literal));
    // A long row breaks in the middle: no row jumps whole to the next line.
    const lines = lineTexts(viaTable);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.some((l) => l.includes('delta') && l.includes('gamma'))).toBe(false);
    expect(lines.join(' ').replace(/\s+/g, ' ').trim()).toBe(
      'start alpha beta gamma delta epsilon end',
    );
  });

  it('a row that does not fit in the rest of the line starts there and goes on in the next', () => {
    const node = textNodes(
      component([
        { text: 'start ' },
        { field: 'pieces', template: { text: { $field: 'text' } } },
      ]),
      { pieces: [{ text: 'one two three four five' }] },
      100,
    )[0]!;
    const lines = lineTexts(node);
    expect(lines[0]!.startsWith('start one')).toBe(true);
    expect(lines.length).toBeGreaterThan(1);
  });

  it('an icon run template gives one icon per row', () => {
    const node = textNodes(
      component([{ text: 'ok ' }, { field: 'pieces', template: { icon: 'check' } }]),
      { pieces: [{}, {}, {}] },
      300,
    )[0]!;
    const pieces = (node.runLayout?.lines ?? []).flatMap((l) => l.pieces);
    expect(pieces.filter((p) => p.inline === true)).toHaveLength(3);
  });

  it('a style column picks the weight per row', () => {
    const template = {
      text: { $field: 'text' },
      weight: { $switch: 'style', cases: { b: 700 }, default: 400 },
    };
    const node = textNodes(
      component([{ field: 'pieces', template }]),
      {
        pieces: [
          { text: 'plain ', style: 'n' },
          { text: 'bold', style: 'b' },
        ],
      },
      300,
    )[0]!;
    const pieces = (node.runLayout?.lines ?? []).flatMap((l) => l.pieces);
    expect(pieces.length).toBeGreaterThan(1);
    expect(node.runs?.map((r) => [r.text, r.fontWeight])).toEqual([
      ['plain ', 400],
      ['bold', 700],
    ]);
  });
});

describe('a runs table out of the `runs` list', () => {
  it('a `let` object with field and template is not read as a runs table', () => {
    const letNode = { let: { field: 'title', template: { $field: 'x' } } };
    expect(
      [...referencedFields({ type: 'frame', ...letNode, children: [] })].sort(),
    ).toEqual(['x']);
  });
});

// ---------------------------------------------------------------------------------------
// FB3 of #3131 (#3161): the `template` chooses its run per row (`$switch` / `$if`)
// ---------------------------------------------------------------------------------------

const KIND_ROWS = [
  { kind: 'text', text: 'Paid ' },
  { kind: 'icon', name: 'check' },
  { kind: 'text', text: ' today' },
];

const KIND_SWITCH = {
  $switch: 'kind',
  cases: { text: { text: { $field: 'text' } }, icon: { icon: { $field: 'name' } } },
};

const branching = (template: unknown): unknown[] => [{ field: 'pieces', template }];

describe('parse of a branching runs table template', () => {
  it('a $switch of runs and a $if of runs are valid', () => {
    expect(errors(branching(KIND_SWITCH))).toEqual([]);
    expect(
      errors(
        branching({
          ...KIND_SWITCH,
          default: { text: 'fallback', color: { $field: 'color' } },
        }),
      ),
    ).toEqual([]);
    expect(
      errors(
        branching({
          $if: { $has: 'name' },
          then: { icon: { $field: 'name' } },
          else: { text: { $field: 'text' } },
        }),
      ),
    ).toEqual([]);
    expect(errors(branching({ $if: { $has: 'name' }, then: { icon: 'check' } }))).toEqual(
      [],
    );
  });

  it('each branch is checked like a run, at its own path', () => {
    const at = 'template.children[0].runs[0].template';
    expect(
      errors(
        branching({
          $switch: 'kind',
          cases: {
            text: { text: 'a', bold: true },
            icon: { icon: 'check', weight: 400 },
          },
          default: { text: 'b', color: 5 },
        }),
      ),
    ).toEqual([
      `${at}.cases.text.bold: unknown key: bold`,
      `${at}.cases.icon.weight: unknown key: weight`,
      `${at}.default.color: expected a color (non-empty text)`,
    ]);
    expect(
      errors(
        branching({
          $if: { $has: 'name' },
          then: { text: 'a', bold: true },
          else: { icon: 'check', weight: 400 },
        }),
      ),
    ).toEqual([
      `${at}.then.bold: unknown key: bold`,
      `${at}.else.weight: unknown key: weight`,
    ]);
  });

  it('a branch that is not a run object is `expected an object (run)`', () => {
    const at = 'template.children[0].runs[0].template';
    expect(errors(branching({ $switch: 'kind', cases: { text: 'plain' } }))).toEqual([
      `${at}.cases.text: expected an object (run)`,
    ]);
    expect(errors(branching({ $switch: 'kind', cases: {}, default: 3 }))).toEqual([
      `${at}.default: expected an object (run)`,
    ]);
    expect(errors(branching({ $if: { $has: 'a' }, then: [{ text: 'x' }] }))).toEqual([
      `${at}.then: expected an object (run)`,
    ]);
    expect(
      errors(branching({ $if: { $has: 'a' }, then: { text: 'x' }, else: null })),
    ).toEqual([`${at}.else: expected an object (run)`]);
  });

  it('a nested $switch or $if as a branch is refused the same way', () => {
    const at = 'template.children[0].runs[0].template';
    expect(errors(branching({ $switch: 'kind', cases: { text: KIND_SWITCH } }))).toEqual([
      `${at}.cases.text: expected an object (run)`,
    ]);
    expect(
      errors(
        branching({
          $if: { $has: 'a' },
          then: { text: 'x' },
          else: { $if: { $has: 'b' }, then: { text: 'y' } },
        }),
      ),
    ).toEqual([`${at}.else: expected an object (run)`]);
  });

  it('the selector, the cases and the condition are checked', () => {
    const at = 'template.children[0].runs[0].template';
    expect(errors(branching({ $switch: '', cases: {} }))).toEqual([
      `${at}.$switch: expected a field key (non-empty text)`,
    ]);
    expect(errors(branching({ $switch: 'kind' }))).toEqual([
      `${at}.cases: expected an object of cases`,
    ]);
    expect(errors(branching({ $switch: 'kind', cases: {}, other: 1 }))).toEqual([
      `${at}.other: unknown key: other`,
    ]);
    expect(errors(branching({ $if: { $has: 'a' } }))).toEqual([
      `${at}.then: required field`,
    ]);
    expect(errors(branching({ $if: { bogus: 1 }, then: { text: 'x' } }))).toHaveLength(1);
    expect(
      errors(branching({ $if: { $has: 'a' }, then: { text: 'x' }, extra: 1 })),
    ).toEqual([`${at}.extra: unknown key: extra`]);
  });

  it('$switch and $if together are refused', () => {
    expect(
      errors(branching({ ...KIND_SWITCH, $if: { $has: 'a' }, then: { text: 'x' } }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('$index is valid as the selector and in a condition, and the branches warn like runs', () => {
    expect(
      errors(branching({ $switch: '$index', cases: { '0': { text: 'first' } } })),
    ).toEqual([]);
    const parsed = parseComponent(
      component(
        branching({
          $switch: 'kind',
          cases: { text: { text: 'a', color: '#12', family: 'Inter, "aberta' } },
        }),
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const paths = parsed.warnings.map((w) => w.path);
    expect(paths).toContain('template.children[0].runs[0].template.cases.text.color');
    expect(paths).toContain('template.children[0].runs[0].template.cases.text.family');
  });

  it('collectFieldKeys counts the table field and the selector of a type-level read', () => {
    const parsed = parseComponent(component(branching(KIND_SWITCH)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect([...collectFieldKeys(parsed.component)]).toEqual(['pieces']);
  });

  it('referencedFields reaches the selector and the branches of the template', () => {
    const raw = component([
      {
        field: 'pieces',
        template: {
          $switch: 'kind',
          cases: { text: { text: { $field: 'text' } } },
          default: { text: { $field: 'fallback' } },
        },
      },
    ]);
    expect([...referencedFields(raw.template)].sort()).toEqual(['pieces']);
    const inner = [
      {
        field: 'pieces',
        template: {
          $if: { $has: 'a' },
          then: { icon: { $field: 'b' } },
          else: { text: { $field: 'c' } },
        },
      },
    ];
    expect([...referencedFields(inner[0]!.template)].sort()).toEqual(['a', 'b', 'c']);
  });

  it('the JSON schema accepts the branching template and refuses a bad branch', () => {
    const schema = JSON.parse(readFileSync('docs/component.schema.json', 'utf8'));
    expect(checkSchema(schema, component(branching(KIND_SWITCH)))).toEqual([]);
    expect(
      checkSchema(
        schema,
        component(
          branching({
            $if: { $has: 'a' },
            then: { text: 'x' },
            else: { icon: 'check' },
          }),
        ),
      ),
    ).toEqual([]);
    expect(
      checkSchema(
        schema,
        component(
          branching({ $switch: 'kind', cases: { text: { text: 'a', bold: 1 } } }),
        ),
      ).length,
    ).toBeGreaterThan(0);
    expect(
      checkSchema(
        schema,
        component(branching({ $switch: 'kind', cases: { text: KIND_SWITCH } })),
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe('expandRepeats: branching runs table template', () => {
  it('each row keeps the run of its branch, in order, scoped to the row', () => {
    const out = expandedRuns(branching(KIND_SWITCH), { pieces: KIND_ROWS });
    expect(out.runs).toEqual([
      { text: { $field: '$r0_0:text' } },
      { icon: { $field: '$r0_1:name' } },
      { text: { $field: '$r0_2:text' } },
    ]);
    expect(out.values['$r0_1:name']).toBe('check');
  });

  it('a row with no matching case and no default gives no run, with no warning', () => {
    const out = expandedRuns(branching(KIND_SWITCH), {
      pieces: [
        { kind: 'text', text: 'a' },
        { kind: 'other' },
        {},
        { kind: 'icon', name: 'check' },
      ],
    });
    expect(out.runs).toHaveLength(2);
    expect(out.warnings).toEqual([]);
  });

  it('the default catches the rows no case matches', () => {
    const out = expandedRuns(
      branching({ ...KIND_SWITCH, default: { text: 'unknown' } }),
      { pieces: [{ kind: 'x' }, { kind: 'text', text: 'a' }] },
    );
    expect(out.runs).toEqual([{ text: 'unknown' }, { text: { $field: '$r0_1:text' } }]);
  });

  it('$if reads a column of the row', () => {
    const template = {
      $if: { $has: 'name' },
      then: { icon: { $field: 'name' } },
      else: { text: { $field: 'text' } },
    };
    const out = expandedRuns(branching(template), {
      pieces: [{ text: 'a' }, { name: 'check' }],
    });
    expect(out.runs).toEqual([
      { text: { $field: '$r0_0:text' } },
      { icon: { $field: '$r0_1:name' } },
    ]);
  });

  it('a false $if with no else gives no run', () => {
    const out = expandedRuns(
      branching({ $if: { $has: 'name' }, then: { icon: { $field: 'name' } } }),
      { pieces: [{ text: 'a' }, { name: 'check' }, { text: 'b' }] },
    );
    expect(out.runs).toEqual([{ icon: { $field: '$r0_1:name' } }]);
  });

  it('$index works in the selector and in a condition', () => {
    const bySwitch = expandedRuns(
      branching({
        $switch: '$index',
        cases: { '0': { text: 'first' }, '2': { text: 'third' } },
      }),
      { pieces: [{}, {}, {}] },
    );
    expect(bySwitch.runs).toEqual([{ text: 'first' }, { text: 'third' }]);
    const byIf = expandedRuns(
      branching({
        $if: { $eq: ['$index', 1] },
        then: { text: 'one' },
        else: { text: 'other' },
      }),
      { pieces: [{}, {}, {}] },
    );
    expect(byIf.runs).toEqual([{ text: 'other' }, { text: 'one' }, { text: 'other' }]);
  });

  it('a column shadows a type field that the selector names', () => {
    const out = expandedRuns(branching(KIND_SWITCH), {
      pieces: [{ kind: 'icon', name: 'check' }],
      kind: 'text',
    });
    expect(out.runs).toEqual([{ icon: { $field: '$r0_0:name' } }]);
  });

  it('a selector that is no column reads the type field', () => {
    const template = {
      $switch: 'mode',
      cases: { a: { text: { $field: 'text' } }, b: { text: 'B' } },
    };
    const a = expandedRuns(branching(template), { pieces: [{ text: 'x' }], mode: 'a' });
    expect(a.runs).toEqual([{ text: { $field: '$r0_0:text' } }]);
    const b = expandedRuns(branching(template), { pieces: [{ text: 'x' }], mode: 'b' });
    expect(b.runs).toEqual([{ text: 'B' }]);
  });

  it('expressions in the chosen branch keep reading the row', () => {
    const out = expandedRuns(
      branching({
        $switch: 'kind',
        cases: {
          text: {
            text: { $field: 'text' },
            weight: { $switch: 'style', cases: { b: 700 } },
          },
        },
      }),
      { pieces: [{ kind: 'text', text: 'a', style: 'b' }] },
    );
    expect(out.runs[0]!.weight).toMatchObject({ $switch: '$r0_0:style' });
  });

  it('a long table expands in linear time (no copy of the earlier rows per row)', () => {
    const pieces = Array.from({ length: 2000 }, (_, i) => ({
      kind: i % 2 === 0 ? 'text' : 'icon',
      text: `t${i}`,
      name: 'check',
    }));
    const started = performance.now();
    const out = expandedRuns(branching(KIND_SWITCH), { pieces });
    expect(out.runs).toHaveLength(2000);
    // The quadratic version took seconds here; a linear one, a few milliseconds.
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('the runs of a top-level table count toward the total cap (stage #4134)', () => {
    const pieces = Array.from({ length: 2500 }, () => ({ kind: 'text', text: 't' }));
    const expanded = expandedRuns(branching(KIND_SWITCH), { pieces });
    expect(expanded.warnings).toEqual(['repeats limited to 2000 rows in all: text']);
  });

  it('rows that pick no branch at all leave an empty text, like an empty table', () => {
    const nodes = textNodes(
      component(branching(KIND_SWITCH)),
      { pieces: [{ kind: 'note' }, {}] },
      100,
    );
    expect(nodes[0]!.text).toBe('');
  });

  it('a single-run template expands exactly as before', () => {
    const out = expandedRuns([TABLE], { pieces: ROWS });
    expect(out.runs).toHaveLength(3);
  });
});

describe('layout of a branching runs table', () => {
  const pieceTexts = (node: TextNode): string[] =>
    (node.runLayout?.lines ?? []).flatMap((l) =>
      l.pieces.map((p) => (p.inline === true ? '[icon]' : p.text)),
    );

  it('text, icon and text rows draw in order and wrap as one text', () => {
    const node = textNodes(
      component(branching(KIND_SWITCH)),
      { pieces: KIND_ROWS },
      300,
    )[0]!;
    expect(pieceTexts(node)).toEqual(['Paid ', '[icon]', ' today']);
    const narrow = textNodes(
      component([{ text: 'start ' }, ...branching(KIND_SWITCH), { text: ' end' }]),
      { pieces: KIND_ROWS },
      60,
    )[0]!;
    expect((narrow.runLayout?.lines ?? []).length).toBeGreaterThan(1);
    expect(pieceTexts(narrow).join('').replace(/\s+/g, '')).toBe(
      'startPaid[icon]todayend',
    );
  });

  it('a row with no branch draws nothing between its neighbors', () => {
    const node = textNodes(
      component(branching(KIND_SWITCH)),
      {
        pieces: [
          { kind: 'text', text: 'a' },
          { kind: 'none' },
          { kind: 'text', text: 'b' },
        ],
      },
      300,
    )[0]!;
    expect(pieceTexts(node).join('')).toBe('ab');
  });
});
