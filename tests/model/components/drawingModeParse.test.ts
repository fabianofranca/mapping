// PM1 & PM2 (decisions 1 to 3 of #3438): `drawingMode` on the `component` node and on a `frame` — level 1:
// the key, its value forms, the texts of the checks, the version gate and the nodes that do not accept it.
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT } from '../../../src/model/components/componentFormat';
import {
  parseComponent,
  validateComponent,
} from '../../../src/model/components/parseComponent';

const V4 = 'only allowed with formatVersion 4';
const AT = 'template.children[0]';
const FRAME_LITERAL =
  'a frame pins a literal entry; choose the entry by a field on a component node';

function withTemplate(template: Record<string, unknown>, version = 4): unknown {
  return {
    format: COMPONENT_FORMAT,
    formatVersion: version,
    id: 'c',
    name: 'C',
    size: { width: 100, height: 40 },
    template,
  };
}

function withChild(child: Record<string, unknown>, version = 4): unknown {
  return withTemplate({ type: 'frame', children: [child] }, version);
}

const node = (drawingMode: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'component',
  id: 'dot',
  ...(drawingMode === undefined ? {} : { drawingMode }),
  ...extra,
});

/** `[path, message]` of each issue (`validateComponent` gives `path: message`). */
const parseIssues = (input: unknown): [string, string][] =>
  validateComponent(input).map((line) => {
    const cut = line.indexOf(': ');
    return [line.slice(0, cut), line.slice(cut + 2)];
  });

const issues = (child: Record<string, unknown>, version = 4): [string, string][] =>
  parseIssues(withChild(child, version));

const templateIssues = (
  template: Record<string, unknown>,
  version = 4,
): [string, string][] => parseIssues(withTemplate(template, version));

describe('drawingMode on a component node: accepted forms', () => {
  it('accepts a literal entry, per axis', () => {
    expect(issues(node({ mode: 'dark' }))).toEqual([]);
    expect(issues(node({ theme: 'dark', contrast: 'high' }))).toEqual([]);
  });

  it('accepts the expression forms of the instance swap id', () => {
    expect(issues(node({ theme: { $field: 'indicatorMode' } }))).toEqual([]);
    expect(
      issues(node({ theme: { $field: 'indicatorMode', default: 'light' } })),
    ).toEqual([]);
    expect(
      issues(
        node({
          theme: { $switch: 'tone', cases: { a: 'dark', b: 'light' }, default: 'light' },
        }),
      ),
    ).toEqual([]);
    expect(
      issues(node({ theme: { $if: { $has: 'on' }, then: 'dark', else: 'light' } })),
    ).toEqual([]);
  });

  it('accepts an empty result (null or the empty text) inside an expression', () => {
    expect(
      issues(node({ theme: { $if: { $has: 'on' }, then: 'dark', else: null } })),
    ).toEqual([]);
    expect(
      issues(node({ theme: { $switch: 'tone', cases: { a: '' }, default: 'dark' } })),
    ).toEqual([]);
  });

  it('parses into a component node that keeps the key', () => {
    const result = parseComponent(withChild(node({ theme: 'dark' })));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const child = (result.component.template as unknown as { children: unknown[] })
      .children[0];
    expect(child).toMatchObject({ type: 'component', drawingMode: { theme: 'dark' } });
  });

  it('does not change a node without it', () => {
    expect(issues(node(undefined))).toEqual([]);
  });
});

describe('drawingMode on a component node: the checks of decision 3', () => {
  it('not an object', () => {
    for (const bad of ['dark', 3, true, null, ['dark']])
      expect(issues(node(bad))).toEqual([
        [`${AT}.drawingMode`, 'drawingMode: expected an object of axis names to entries'],
      ]);
  });

  it('an empty object', () => {
    expect(issues(node({}))).toEqual([
      [`${AT}.drawingMode`, 'drawingMode: expected at least one axis'],
    ]);
  });

  it('an axis name outside the pattern', () => {
    expect(issues(node({ Theme: 'dark' }))).toEqual([
      [`${AT}.drawingMode.Theme`, 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
    ]);
    expect(issues(node({ '-x': 'dark' }))).toEqual([
      [`${AT}.drawingMode.-x`, 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
    ]);
  });

  it('a literal entry that is not text matching the pattern', () => {
    for (const bad of ['Dark', 'a b', 3, true, '-x'])
      expect(issues(node({ theme: bad }))).toEqual([
        [`${AT}.drawingMode.theme`, 'invalid entry name; use [a-z0-9][a-z0-9-]*'],
      ]);
  });

  it('the empty text and null mean "pins nothing" only inside an expression, not as a literal', () => {
    for (const bad of ['', null])
      expect(issues(node({ theme: bad }))).toEqual([
        [`${AT}.drawingMode.theme`, 'invalid entry name; use [a-z0-9][a-z0-9-]*'],
      ]);
  });

  it('a literal result of an expression that is not an entry name', () => {
    expect(
      issues(node({ theme: { $if: { $has: 'on' }, then: 'Dark', else: 'light' } })).map(
        ([, message]) => message,
      ),
    ).toEqual(['invalid entry name; use [a-z0-9][a-z0-9-]*']);
  });

  it('every axis is checked, in document order', () => {
    expect(issues(node({ Bad: 'dark', ok: 'Nope' }))).toEqual([
      [`${AT}.drawingMode.Bad`, 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
      [`${AT}.drawingMode.ok`, 'invalid entry name; use [a-z0-9][a-z0-9-]*'],
    ]);
  });
});

describe('drawingMode: versions and the nodes that do not accept it', () => {
  it('formatVersion 1 to 3: only allowed with formatVersion 4, at the key', () => {
    for (const version of [1, 2, 3])
      expect(issues(node({ theme: 'dark' }), version)).toContainEqual([
        `${AT}.drawingMode`,
        V4,
      ]);
  });

  it('a slot, a repeat and a shape node: unknown key', () => {
    const shapes: Record<string, unknown>[] = [
      { type: 'rect', drawingMode: { theme: 'dark' } },
      { type: 'ellipse', drawingMode: { theme: 'dark' } },
      { type: 'text', text: 'x', drawingMode: { theme: 'dark' } },
      { type: 'slot', drawingMode: { theme: 'dark' } },
      {
        type: 'repeat',
        field: 'rows',
        template: { type: 'frame' },
        drawingMode: { theme: 'dark' },
      },
    ];
    for (const shape of shapes)
      expect(
        issues(shape)
          .filter(([path]) => path.endsWith('drawingMode'))
          .map(([, message]) => message),
      ).toEqual(['unknown key: drawingMode']);
    expect(issues({ type: 'rect', drawingMode: { theme: 'dark' } }, 3)).toEqual([
      [`${AT}.drawingMode`, 'unknown key: drawingMode'],
    ]);
  });
});

const frame = (drawingMode: unknown, extra: Record<string, unknown> = {}) => ({
  type: 'frame',
  ...(drawingMode === undefined ? {} : { drawingMode }),
  ...extra,
});

const repeatRowFrame = (drawingMode: unknown): Record<string, unknown> => ({
  type: 'repeat',
  field: 'rows',
  template: frame(drawingMode),
});

describe('drawingMode on a frame: accepted forms', () => {
  it('accepts a literal entry per axis on the root, a child frame and a repeat template', () => {
    expect(templateIssues(frame({ mode: 'dark' }))).toEqual([]);
    expect(templateIssues(frame({ theme: 'dark', contrast: 'high' }))).toEqual([]);
    expect(issues(frame({ theme: 'dark' }))).toEqual([]);
    expect(issues(repeatRowFrame({ theme: 'dark' }))).toEqual([]);
  });

  it('parses into a frame that keeps drawingMode on root, child and repeat template', () => {
    const root = parseComponent(withTemplate(frame({ theme: 'dark' })));
    expect(root.ok).toBe(true);
    if (root.ok) expect(root.component.template.drawingMode).toEqual({ theme: 'dark' });

    const child = parseComponent(withChild(frame({ theme: 'dark' })));
    expect(child.ok).toBe(true);
    if (child.ok)
      expect(child.component.template.children?.[0]).toMatchObject({
        type: 'frame',
        drawingMode: { theme: 'dark' },
      });

    const row = parseComponent(withChild(repeatRowFrame({ theme: 'dark' })));
    expect(row.ok).toBe(true);
    if (row.ok)
      expect(row.component.template.children?.[0]).toMatchObject({
        type: 'repeat',
        template: { type: 'frame', drawingMode: { theme: 'dark' } },
      });
  });

  it('does not change a frame without drawingMode', () => {
    expect(templateIssues(frame(undefined))).toEqual([]);
    expect(issues(frame(undefined))).toEqual([]);
  });
});

describe('drawingMode on a frame: level 1 checks', () => {
  it('not an object', () => {
    for (const bad of ['dark', 3, true, null, ['dark'], { $field: 'mode' }])
      expect(templateIssues(frame(bad))).toEqual([
        [
          'template.drawingMode',
          'drawingMode: expected an object of axis names to entries',
        ],
      ]);
    expect(issues(frame('dark'))).toEqual([
      [`${AT}.drawingMode`, 'drawingMode: expected an object of axis names to entries'],
    ]);
    expect(issues(repeatRowFrame('dark'))).toEqual([
      [
        `${AT}.template.drawingMode`,
        'drawingMode: expected an object of axis names to entries',
      ],
    ]);
  });

  it('an empty object', () => {
    expect(templateIssues(frame({}))).toEqual([
      ['template.drawingMode', 'drawingMode: expected at least one axis'],
    ]);
    expect(issues(frame({}))).toEqual([
      [`${AT}.drawingMode`, 'drawingMode: expected at least one axis'],
    ]);
  });

  it('an axis name outside the pattern', () => {
    expect(templateIssues(frame({ Theme: 'dark' }))).toEqual([
      ['template.drawingMode.Theme', 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
    ]);
    expect(issues(frame({ '-x': 'dark' }))).toEqual([
      [`${AT}.drawingMode.-x`, 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
    ]);
  });

  it('a literal entry that is not text matching the pattern', () => {
    for (const bad of ['Dark', 'a b', 3, true, '-x', '', null])
      expect(templateIssues(frame({ theme: bad }))).toEqual([
        ['template.drawingMode.theme', 'invalid entry name; use [a-z0-9][a-z0-9-]*'],
      ]);
  });

  it('an expression entry ($field, $switch, $if) on a frame is refused with the frame literal message', () => {
    const exprs: unknown[] = [
      { $field: 'mode' },
      { $field: 'mode', default: 'light' },
      { $switch: 'tone', cases: { a: 'dark' }, default: 'light' },
      { $if: { $has: 'on' }, then: 'dark', else: 'light' },
    ];
    for (const expr of exprs) {
      expect(templateIssues(frame({ theme: expr }))).toEqual([
        ['template.drawingMode.theme', FRAME_LITERAL],
      ]);
      expect(issues(frame({ theme: expr }))).toEqual([
        [`${AT}.drawingMode.theme`, FRAME_LITERAL],
      ]);
      expect(issues(repeatRowFrame({ theme: expr }))).toEqual([
        [`${AT}.template.drawingMode.theme`, FRAME_LITERAL],
      ]);
    }
    const parsed = parseComponent(withTemplate(frame({ theme: { $field: 'mode' } })));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.issues).toEqual([
        {
          path: 'template.drawingMode.theme',
          message: FRAME_LITERAL,
          code: 'component.drawingModeFrameLiteral',
        },
      ]);
    }
  });

  it('every axis is checked, in document order', () => {
    expect(
      templateIssues(frame({ Bad: 'dark', ok: 'Nope', dyn: { $field: 'm' } })),
    ).toEqual([
      ['template.drawingMode.Bad', 'invalid axis name; use [a-z0-9][a-z0-9-]*'],
      ['template.drawingMode.ok', 'invalid entry name; use [a-z0-9][a-z0-9-]*'],
      ['template.drawingMode.dyn', FRAME_LITERAL],
    ]);
  });

  it('formatVersion 1 to 3: only allowed with formatVersion 4, on root, child and repeat template', () => {
    for (const version of [1, 2, 3]) {
      expect(templateIssues(frame({ theme: 'dark' }), version)).toEqual([
        ['template.drawingMode', V4],
      ]);
      expect(issues(frame({ theme: 'dark' }), version)).toEqual([
        [`${AT}.drawingMode`, V4],
      ]);
      expect(issues(repeatRowFrame({ theme: 'dark' }), version)).toContainEqual([
        `${AT}.template.drawingMode`,
        V4,
      ]);
    }
  });
});
