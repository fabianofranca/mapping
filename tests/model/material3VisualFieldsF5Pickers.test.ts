// F5 (stage #5492, decisions 45 to 48): the visual fields of Material 3's `date-picker` and `time-picker` change the
// drawing like Compose's `DatePickerColors` and `TimePickerColors`, and an empty field draws exactly what the
// component drew before. The fields the drawing cannot show (the year picker and the disabled days are not drawn)
// are `codeOnly`.
import { describe, expect, it } from 'vitest';
import { GitUnavailableError, gitShowAtHead } from '../support/gitBaseline';
import { buildCatalog, findEntry } from '../../src/model/catalog';
import type { SceneNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';
import { resolveTokens } from '../../src/model/components/tokens';
import { SPEC_FILE, drawIn, files, solid, typeOf } from '../support/material3Library';

const catalog = buildCatalog(files);
type Mode = 'light' | 'dark';
type Values = Record<string, unknown>;
const IDS = ['date-picker', 'time-picker'];

const draw = (id: string, values: Values, mode: Mode = 'light') =>
  drawIn(catalog, findEntry(catalog, id)!, values as never, mode);
const tokens = (mode: Mode = 'light') => resolveTokens(catalog.library!.tokens, {}, mode);
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** The catalog of the library as the component files were before F5 (`git show HEAD:`), or null without git. */
function beforeCatalog() {
  try {
    return buildCatalog(
      files.map((f) => {
        const id = IDS.find((x) => f.path === `components/${x}.json`);
        if (id === undefined) return f;
        const text = gitShowAtHead(`libraries/material3-compose/components/${id}.json`);
        return { ...f, text };
      }),
    );
  } catch (error) {
    if (error instanceof GitUnavailableError) return null;
    throw error;
  }
}
const before = beforeCatalog();

function all(node: SceneNode, out: SceneNode[] = []): SceneNode[] {
  out.push(node);
  if ('children' in node) for (const c of node.children) all(c, out);
  return out;
}
type Kind = 'fill' | 'stroke' | 'text' | 'icon';
/** The colors of the visible nodes with that name: their fill, their stroke or the color of their (first) text. */
function colors(root: SceneNode, name: string, kind: Kind): (string | undefined)[] {
  return all(root)
    .filter((n) => n.name === name && n.visible)
    .map((n) => {
      if (kind === 'stroke')
        return solid((n as { stroke?: { paints: never[] } }).stroke?.paints ?? []);
      const inner = kind === 'icon' ? 'path' : 'text';
      const holder =
        kind === 'fill' ? n : (all(n).find((c) => c.type === inner && c.visible) ?? n);
      return solid((holder as unknown as { fills: never[] }).fills ?? []);
    });
}

/** Drops the invisible nodes and the positional `id`s. */
function visibleOnly(n: unknown): unknown {
  if (Array.isArray(n)) return n.filter((c) => c.visible !== false).map(visibleOnly);
  if (n !== null && typeof n === 'object')
    return Object.fromEntries(
      Object.entries(n as Record<string, unknown>)
        .filter(([k]) => k !== 'id')
        .map(([k, v]) => [k, visibleOnly(v)]),
    );
  return n;
}
function expectSameAsBefore(id: string, values: Values, mode: Mode = 'light') {
  if (before === null) return;
  const old = drawIn(before, findEntry(before, id)!, values as never, mode);
  const now = draw(id, values, mode);
  expect(visibleOnly(now.root), JSON.stringify(values)).toEqual(visibleOnly(old.root));
  expect(now.provides).toEqual(old.provides);
}

const DATE_SINGLE: Values = {
  title: 'Select date',
  headline: 'Wed, Oct 15',
  displayedMonth: 'October 2025',
  month: 10,
  year: 2025,
  composable: 'DatePicker',
  selectedDay: 15,
};
const DATE_TODAY: Values = { ...DATE_SINGLE, today: 22 };
const DATE_RANGE: Values = {
  ...DATE_SINGLE,
  composable: 'DateRangePicker',
  rangeStartDay: 10,
  rangeEndDay: 20,
};
const DATE_PLAIN: Values = { ...DATE_SINGLE, selectedDay: undefined };
const TIME_24: Values = {
  title: 'Select time',
  composable: 'TimePicker',
  initialHour: 14,
  initialMinute: 30,
  is24Hour: 'true',
  selection: 'hour',
};
const TIME_12: Values = { ...TIME_24, is24Hour: 'false' };

interface Probe {
  name: string;
  kind: Kind;
  /** How many of the probed colors take the field's color (all of them when omitted). */
  count?: number;
}
interface Case {
  id: string;
  field: string;
  values: Values;
  probes: Probe[];
}
const P = (name: string, kind: Kind, count?: number): Probe => ({
  name,
  kind,
  ...(count === undefined ? {} : { count }),
});

const CASES: Case[] = [
  {
    id: 'date-picker',
    field: 'containerColor',
    values: DATE_SINGLE,
    probes: [P('date picker', 'fill')],
  },
  {
    id: 'date-picker',
    field: 'titleContentColor',
    values: DATE_SINGLE,
    probes: [P('title', 'text')],
  },
  {
    id: 'date-picker',
    field: 'headlineContentColor',
    values: DATE_SINGLE,
    probes: [P('headline', 'text'), P('mode button', 'icon')],
  },
  {
    id: 'date-picker',
    field: 'weekdayContentColor',
    values: DATE_SINGLE,
    probes: ['1', '2', '3', '4', '5', '6', '7'].map((d) => P(`weekday ${d}`, 'text')),
  },
  {
    id: 'date-picker',
    field: 'subheadContentColor',
    values: DATE_RANGE,
    probes: [P('range month', 'text')],
  },
  {
    id: 'date-picker',
    field: 'navigationContentColor',
    values: DATE_SINGLE,
    probes: [
      P('displayed month', 'text'),
      P('year button', 'icon'),
      P('previous arrow', 'icon'),
      P('next arrow', 'icon'),
    ],
  },
  {
    id: 'date-picker',
    field: 'dayContentColor',
    values: DATE_PLAIN,
    probes: [P('day', 'text')],
  },
  {
    id: 'date-picker',
    field: 'selectedDayContainerColor',
    values: DATE_SINGLE,
    probes: [P('marked', 'fill')],
  },
  {
    id: 'date-picker',
    field: 'selectedDayContentColor',
    values: DATE_SINGLE,
    probes: [P('number', 'text')],
  },
  {
    id: 'date-picker',
    field: 'todayContentColor',
    values: DATE_TODAY,
    probes: [P('day', 'text', 1)],
  },
  {
    id: 'date-picker',
    field: 'todayDateBorderColor',
    values: DATE_TODAY,
    probes: [P('today outline', 'stroke')],
  },
  {
    id: 'date-picker',
    field: 'dayInSelectionRangeContentColor',
    values: DATE_RANGE,
    probes: [P('day', 'text', 11)],
  },
  {
    id: 'date-picker',
    field: 'dayInSelectionRangeContainerColor',
    values: DATE_RANGE,
    probes: [P('band', 'fill')],
  },
  {
    id: 'date-picker',
    field: 'dividerColor',
    values: DATE_SINGLE,
    probes: [P('divider', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'containerColor',
    values: TIME_24,
    probes: [P('time picker', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'clockDialColor',
    values: TIME_24,
    probes: [P('clock', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'clockDialSelectedContentColor',
    values: TIME_24,
    probes: [P('number under the handle', 'text')],
  },
  {
    id: 'time-picker',
    field: 'clockDialUnselectedContentColor',
    values: TIME_24,
    probes: [P('number', 'text')],
  },
  {
    id: 'time-picker',
    field: 'selectorColor',
    values: TIME_24,
    probes: [P('track', 'stroke'), P('handle', 'fill'), P('center', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'periodSelectorBorderColor',
    values: TIME_12,
    probes: [P('AM and PM', 'stroke'), P('divider', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'periodSelectorSelectedContainerColor',
    values: TIME_12,
    probes: [P('PM', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'periodSelectorUnselectedContainerColor',
    values: TIME_12,
    probes: [P('AM', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'periodSelectorSelectedContentColor',
    values: TIME_12,
    probes: [P('PM', 'text')],
  },
  {
    id: 'time-picker',
    field: 'periodSelectorUnselectedContentColor',
    values: TIME_12,
    probes: [P('AM', 'text')],
  },
  {
    id: 'time-picker',
    field: 'timeSelectorSelectedContainerColor',
    values: TIME_24,
    probes: [P('hour', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'timeSelectorUnselectedContainerColor',
    values: TIME_24,
    probes: [P('minute', 'fill')],
  },
  {
    id: 'time-picker',
    field: 'timeSelectorSelectedContentColor',
    values: TIME_24,
    probes: [P('hour', 'text')],
  },
  {
    id: 'time-picker',
    field: 'timeSelectorUnselectedContentColor',
    values: TIME_24,
    probes: [P('minute', 'text')],
  },
];

for (const c of CASES)
  describe(`${c.id} ${c.field}`, () => {
    for (const [mode, role] of [
      ['light', 'error'],
      ['dark', 'inversePrimary'],
    ] as const)
      it(`${role} colors what Compose colors, in ${mode}`, () => {
        const root = draw(c.id, { ...c.values, [c.field]: role }, mode).root;
        const want = tokens(mode)[kebab(role)];
        for (const p of c.probes) {
          const got = colors(root, p.name, p.kind);
          expect(got.length, `${p.name} is drawn`).toBeGreaterThan(0);
          const hits = got.filter((x) => x === want).length;
          expect(hits, `${p.name} (${p.kind})`).toBe(p.count ?? got.length);
        }
      });
    it('empty draws what it drew before', () => {
      expectSameAsBefore(c.id, c.values);
    });
  });

describe('empty fields draw what they drew before', () => {
  const scenes: [string, Values][] = [
    ['date-picker', DATE_SINGLE],
    ['date-picker', DATE_TODAY],
    ['date-picker', DATE_RANGE],
    ['date-picker', { ...DATE_RANGE, today: 12 }],
    ['date-picker', {}],
    ['time-picker', TIME_24],
    ['time-picker', TIME_12],
    ['time-picker', { ...TIME_24, selection: 'minute' }],
    ['time-picker', { ...TIME_12, selection: 'minute', initialHour: 3 }],
    ['time-picker', { ...TIME_24, composable: 'TimeInput' }],
    ['time-picker', {}],
  ];
  for (const [id, values] of scenes)
    for (const mode of ['light', 'dark'] as const)
      for (const interaction of ['none', 'hovered', 'pressed'])
        it(`${id} ${mode} ${interaction} ${JSON.stringify(values).slice(0, 60)}`, () => {
          expectSameAsBefore(id, { ...values, interaction }, mode);
        });
});

describe('the fields the drawing cannot show are codeOnly', () => {
  const CODE_ONLY = [
    'yearContentColor',
    'disabledYearContentColor',
    'currentYearContentColor',
    'selectedYearContentColor',
    'disabledSelectedYearContentColor',
    'selectedYearContainerColor',
    'disabledSelectedYearContainerColor',
    'disabledDayContentColor',
    'disabledSelectedDayContentColor',
    'disabledSelectedDayContainerColor',
  ];
  it('lists exactly those fields on the date-picker', () => {
    const flagged = typeOf('date-picker')
      .fields.filter((f) => (f as unknown as { codeOnly?: boolean }).codeOnly === true)
      .map((f) => f.key);
    for (const k of CODE_ONLY) expect(flagged).toContain(k);
  });
  it('validate_library reports no field only in the code for the pickers', () => {
    const report = validateLibrary({ files, specPath: SPEC_FILE });
    const left = report.warnings.filter(
      (w) =>
        w.code === 'library.fieldOnlyInCode' &&
        ['date-picker', 'time-picker'].includes(String(w.params?.typeId)),
    );
    expect(left).toEqual([]);
    expect(report.warnings.filter((w) => w.code === 'library.codeOnlyDrawn')).toEqual([]);
  }, 60000);
});
