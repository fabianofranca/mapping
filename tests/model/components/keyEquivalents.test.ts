// FD1 (#3817, decisions 1 to 3 of #3088): the equivalents module, the parser and the doc section
// "Equivalents in other vocabularies" cannot diverge: the section equals the module cell by cell, every
// key is accepted by the parser where the row says it goes, no foreign name is a key at the same place,
// and a name that belongs to two rows says both.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  KEY_EQUIVALENTS,
  VALUE_EQUIVALENTS,
  keyUse,
  valueUse,
  type KeyEquivalent,
  type KeyPlace,
  type ValuePlace,
} from '../../../src/model/components/keyEquivalents';
import { parseComponent } from '../../../src/model/components/parseComponent';

type Raw = Record<string, unknown>;

const DOC = readFileSync('docs/COMPONENT-FORMAT.md', 'utf8');
const MODULE = readFileSync('src/model/components/keyEquivalents.ts', 'utf8');

// --- the doc section -----------------------------------------------------------------------

function sectionOf(heading: string): string {
  const start = DOC.indexOf(`\n### ${heading}\n`);
  expect(start, `section "${heading}" in docs/COMPONENT-FORMAT.md`).toBeGreaterThan(-1);
  const next = DOC.indexOf('\n### ', start + 1);
  return DOC.slice(start, next === -1 ? undefined : next);
}

const SECTION = sectionOf('Equivalents in other vocabularies');

/** The rows of the section's table, each as its trimmed cells (prettier pads them). */
function docRows(): readonly (readonly string[])[] {
  return SECTION.split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .slice(1, line.lastIndexOf('|'))
        .split(' | ')
        .map((cell) =>
          cell
            .trim()
            .replace(/^\||\|$/g, '')
            .trim(),
        ),
    )
    .slice(2);
}

const cell = (text: string | null): string => (text === null ? '—' : text);

/** What the section's row of this entry must say. */
function expectedRow(entry: KeyEquivalent): readonly string[] {
  const key = entry.value === undefined ? entry.key : `${entry.key}: "${entry.value}"`;
  return [
    `\`${key}\``,
    `\`${entry.at}\``,
    cell(entry.css),
    cell(entry.compose),
    cell(entry.swiftui),
    cell(entry.flutter),
    cell(entry.autoLayout),
  ];
}

describe('the doc section', () => {
  it('sits in "Template nodes", after the table of the base keys', () => {
    const nodes = DOC.indexOf('\n## Template nodes\n');
    const section = DOC.indexOf('\n### Equivalents in other vocabularies\n');
    const frame = DOC.indexOf('\n### `frame`\n');
    expect(nodes).toBeGreaterThan(-1);
    expect(section).toBeGreaterThan(nodes);
    expect(section).toBeLessThan(frame);
  });

  it('has the module rows, cell by cell and in the same order', () => {
    const rows = docRows();
    expect(rows.length).toBe(KEY_EQUIVALENTS.length);
    KEY_EQUIVALENTS.forEach((entry, i) => {
      expect(rows[i], `row ${i + 1}: ${entry.key}`).toEqual(expectedRow(entry));
    });
  });

  it('has no other table of equivalents: the concept map of "Layouts" points here', () => {
    expect(DOC).not.toMatch(/\| Concept\s+\| Format/);
    const layouts = sectionOf('Layouts: `none`, `row`, `column` and `grid`');
    expect(layouts).toContain('Equivalents in other vocabularies');
  });

  it('names no design tool, in the section or in the module', () => {
    const tools = /figma|sketch|penpot|adobe|zeplin|framer|canva|invision/i;
    expect(SECTION).not.toMatch(tools);
    expect(MODULE).not.toMatch(tools);
  });
});

// --- the parser ------------------------------------------------------------------------

function component(template: Raw, root: Raw = {}): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: 4,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template,
    ...root,
  };
}

const frame = (extra: Raw): Raw => ({ type: 'frame', children: [], ...extra });

const NODE_TYPES = [
  'frame',
  'rect',
  'ellipse',
  'text',
  'path',
  'slot',
  'repeat',
  'image',
  'icon',
  'polyline',
  'component',
];

/** The problems at `path` of the component built from `input`. */
function problemsAt(input: unknown, path: string): readonly string[] {
  const result = parseComponent(input);
  return result.ok
    ? []
    : result.issues.filter((i) => i.path === path).map((i) => i.message);
}

const isUnknown = (message: string): boolean => /^unknown (key|operator)/.test(message);

/** Is `key` accepted (not an unknown key) in an object of this place, in some node type? */
function accepted(at: KeyPlace, key: string, value: unknown = 1): boolean {
  switch (at) {
    case 'node':
      return NODE_TYPES.some((type) => {
        const child = { type, [key]: value };
        return !problemsAt(
          component(frame({ children: [child] })),
          `template.children[0].${key}`,
        ).some(isUnknown);
      });
    case 'layout':
      return ['row', 'grid', 'none'].some(
        (type) =>
          !problemsAt(
            component(frame({ layout: { type, [key]: value } })),
            `template.layout.${key}`,
          ).some(isUnknown),
      );
    case 'font':
      return !problemsAt(
        component(
          frame({ children: [{ type: 'text', text: 'a', font: { [key]: value } }] }),
        ),
        `template.children[0].font.${key}`,
      ).some(isUnknown);
    case 'stroke':
      return !problemsAt(
        component(frame({ stroke: { color: '#000', [key]: value } })),
        `template.stroke.${key}`,
      ).some(isUnknown);
    case 'shadow':
      return !problemsAt(
        component(frame({ shadow: { color: '#000', [key]: value } })),
        `template.shadow.${key}`,
      ).some(isUnknown);
    case 'repeat':
      return !problemsAt(
        component(frame({ children: [{ type: 'repeat', field: 'rows', [key]: value }] })),
        `template.children[0].${key}`,
      ).some(isUnknown);
    case 'instance':
      return !problemsAt(component(frame({}), { [key]: value }), key).some(isUnknown);
    case 'expression':
      return !problemsAt(
        component(frame({ opacity: { [key]: 'msg' } })),
        'template.opacity',
      ).some(isUnknown);
  }
}

describe('the module against the parser', () => {
  it.each(KEY_EQUIVALENTS.map((entry) => [`${entry.at}: ${entry.key}`, entry] as const))(
    'every key is accepted at its place (%s)',
    (_name, entry) => {
      expect(accepted(entry.at, entry.key, entry.value ?? 1)).toBe(true);
    },
  );

  it('no foreign name is a valid key at the row place (the hint would never fire)', () => {
    for (const entry of KEY_EQUIVALENTS)
      for (const name of entry.foreign) {
        // Where CSS and this format spell a key the same way (`lineHeight`), the hint comes from the
        // objects that do not have it (a text node); inside the object itself the key is the format's.
        if (name === entry.key) continue;
        expect(accepted(entry.at, name), `${entry.at}: ${name} (row ${entry.key})`).toBe(
          false,
        );
      }
  });

  it('a name from two rows of the same place says both rows', () => {
    const places: readonly KeyPlace[] = [
      'layout',
      'font',
      'stroke',
      'shadow',
      'repeat',
      'instance',
    ];
    const seen = new Set<string>();
    for (const place of places) {
      const rows = KEY_EQUIVALENTS.filter((e) => e.at === place);
      for (const name of new Set(rows.flatMap((e) => e.foreign))) {
        const keys = [
          ...new Set(rows.filter((e) => e.foreign.includes(name)).map((e) => e.key)),
        ];
        const expected = keys.filter((key) => !(key === name));
        if (expected.length === 0) continue;
        expect(keyUse(place, name), `${place}: ${name}`).toBe(expected.join(' or '));
        if (keys.length > 1) seen.add(`${place}:${name}`);
      }
    }
    // `rowGap` belongs to `gap` and `lineGap` of `layout`.
    expect(seen.has('layout:rowGap')).toBe(true);
    expect(keyUse('layout', 'rowGap')).toBe('gap or lineGap');
  });

  it('from a node, the path is relative to the node', () => {
    expect(keyUse('node', 'justifyContent', 'frame')).toBe('layout.justify');
    expect(keyUse('node', 'justifyContent', 'rect')).toBeUndefined();
    expect(keyUse('node', 'fontSize', 'text')).toBe('font.size');
    expect(keyUse('node', 'fontSize', 'frame')).toBeUndefined();
    expect(keyUse('node', 'rowGap', 'frame')).toBe('layout.gap or layout.lineGap');
    expect(keyUse('node', 'transform', 'rect')).toBe('rotation or scale');
    expect(keyUse('node', 'maxLines', 'text')).toBe('font.maxLines');
    expect(keyUse('node', 'maxLines', 'frame')).toBe('layout.maxLines');
    expect(keyUse('node', 'clipContent', 'frame')).toBe('clip');
  });

  it('covers the rows of decision 2', () => {
    const keys = (at: KeyPlace): string[] =>
      KEY_EQUIVALENTS.filter((e) => e.at === at).map((e) => e.key);
    expect(keys('layout')).toEqual(
      expect.arrayContaining([
        'type',
        'gap',
        'padding',
        'align',
        'justify',
        'reverse',
        'wrap',
        'lineGap',
        'maxPerLine',
        'maxLines',
        'columns',
        'minColumnWidth',
        'rows',
        'minRowHeight',
      ]),
    );
    expect(keys('node')).toEqual(
      expect.arrayContaining([
        'clip',
        'width',
        'height',
        'minWidth',
        'maxWidth',
        'minHeight',
        'maxHeight',
        'span',
        'weight',
        'position',
        'anchors',
        'ignorePadding',
        'overflow',
        'fill',
        'stroke',
        'cornerRadius',
        'shadow',
        'opacity',
        'blendMode',
        'backdropBlur',
        'rotation',
        'scale',
        'baselinePadding',
      ]),
    );
    expect(keys('stroke')).toEqual(expect.arrayContaining(['align', 'sides']));
    expect(keys('shadow')).toEqual(expect.arrayContaining(['inner', 'spread']));
    expect(keys('font')).toEqual(
      expect.arrayContaining([
        'family',
        'size',
        'weight',
        'italic',
        'lineHeight',
        'letterSpacing',
        'align',
        'verticalAlign',
        'decoration',
        'wrap',
        'ellipsis',
        'maxLines',
      ]),
    );
    expect(keys('instance')).toEqual(['size', 'minSize', 'sizing']);
    expect(keys('repeat')).toEqual(['distribute']);
    expect(keys('expression')).toEqual(['$lines']);
    const values = KEY_EQUIVALENTS.filter((e) => e.value !== undefined).map(
      (e) => `${e.key}: ${e.value}`,
    );
    expect(values).toEqual(
      expect.arrayContaining([
        'verticalAlign: cap-middle',
        'width: hug',
        'width: fill',
        'width: min-content',
        'width: max-content',
        'height: hug',
      ]),
    );
  });
});

// --- the values ------------------------------------------------------------------------------

function valueTemplate(place: ValuePlace, value: string): readonly [unknown, string] {
  switch (place) {
    case 'layout.type':
      return [component(frame({ layout: { type: value } })), 'template.layout.type'];
    case 'layout.justify':
    case 'layout.align': {
      const key = place === 'layout.justify' ? 'justify' : 'align';
      return [
        component(frame({ layout: { type: 'row', [key]: value } })),
        `template.layout.${key}`,
      ];
    }
    case 'width':
    case 'height':
      return [component(frame({ [place]: value })), `template.${place}`];
    case 'sizing.width':
    case 'sizing.height':
      return [component(frame({}), { sizing: { [place.slice(7)]: value } }), place];
    case 'direction':
      return [component(frame({ direction: value })), 'template.direction'];
    case 'repeat.direction':
      return [
        component(
          frame({ children: [{ type: 'repeat', field: 'rows', direction: value }] }),
        ),
        'template.children[0].direction',
      ];
  }
}

describe('the values', () => {
  it.each(VALUE_EQUIVALENTS.map((row) => [`${row.place}: ${row.value}`, row] as const))(
    'a foreign value is refused with the hint (%s)',
    (_name, row) => {
      const [input, path] = valueTemplate(row.place, row.value);
      const problems = problemsAt(input, path);
      expect(problems.length, `${path} ${row.value}`).toBe(1);
      expect(problems[0]).toContain(`; this format writes "${row.value}" as ${row.use}`);
      expect(valueUse(row.place, row.value)).toBe(row.use);
    },
  );

  it('what the format writes in place is accepted at the place', () => {
    for (const row of VALUE_EQUIVALENTS) {
      if (row.use === 'a number (px)') continue;
      const own = row.use.replace(/^layout\.type: /, '');
      const place: ValuePlace = row.use.startsWith('layout.type: ')
        ? 'layout.type'
        : row.place;
      const [input, path] = valueTemplate(place, own);
      expect(problemsAt(input, path), `${row.place}: ${row.value} → ${own}`).toEqual([]);
    }
  });

  it('a value that is already valid is no foreign value', () => {
    for (const row of VALUE_EQUIVALENTS) {
      const [input, path] = valueTemplate(row.place, row.value);
      // `100%` is valid in a node's `width`, so the table lists it only where it is refused.
      expect(
        problemsAt(input, path).length,
        `${row.place}: ${row.value}`,
      ).toBeGreaterThan(0);
    }
  });
});
