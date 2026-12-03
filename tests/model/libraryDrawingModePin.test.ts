// PM1 (decisions 2 and 4 of #3438): level 2 of `drawingMode` on a `component` node — the three errors at
// `<node>.drawingMode.<axis>`: `library.drawingModeAxis`, `library.drawingModeEntry` (once per bad candidate)
// and `library.drawingModeOpen`. The candidate collector is the one of the instance swap `id`.
import { describe, expect, it } from 'vitest';
import { templatePtBR } from '../../src/i18n/modelMessagesTemplatesPtBR';
import { validateLibrary, type LibraryIssue } from '../../src/model/library';
import { fillTemplate } from '../../src/model/messages';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'lib.spec.json';
const OUTER = 'components/outer.json';
const DOT = 'components/dot.json';
const NODE = 'template.children[0]';

const component = (id: string, children: Raw[]): Raw => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  size: { width: 120, height: 40 },
  template: { type: 'frame', layout: { type: 'column' }, children },
});

const AXES_TOKENS: Raw = {
  axes: { theme: ['light', 'dark'], contrast: ['standard', 'high'] },
  values: { surface: { $axis: 'theme', light: '#ffffff', dark: '#111111' } },
};
const MODES_TOKENS: Raw = {
  modes: ['light', 'dark'],
  values: { surface: { light: '#ffffff', dark: '#111111' } },
};

/** An outer type that draws `dot` with the node `drawingMode`, in a library with `tokens` (axes at 23, modes at 15). */
function build(drawingMode: unknown, tokens: Raw | null = AXES_TOKENS, version?: number) {
  const dot = component('dot', [
    { type: 'rect', fill: tokens === null ? '#ffffff' : { $token: 'surface' } },
  ]);
  const outer = component('outer', [
    { type: 'component', id: 'dot', drawingMode, values: {} },
  ]);
  const types = [
    {
      id: 'outer',
      name: 'Outer',
      component: OUTER,
      fields: [
        { key: 'mode', type: 'enum', options: ['light', 'dark'], default: 'light' },
        { key: 'tone', type: 'enum', options: ['dark', 'sepia'] },
        { key: 'label', type: 'string' },
      ],
    },
    { id: 'dot', name: 'Dot', component: DOT, fields: [] },
  ];
  const spec = {
    format: 'mapping-spec',
    formatVersion: version ?? (tokens?.axes === undefined ? 15 : 23),
    id: 'lib',
    name: 'Lib',
    version: 1,
    ...(tokens === null ? {} : { tokens }),
    layers: [{ id: 'l', name: 'L', color: '#112233', annotationTypes: types }],
  };
  return validateLibrary({
    specPath: SPEC_PATH,
    files: [
      { path: SPEC_PATH, text: JSON.stringify(spec) },
      { path: OUTER, text: JSON.stringify(outer) },
      { path: DOT, text: JSON.stringify(dot) },
    ],
  });
}

const brief = (i: LibraryIssue) => [i.file, i.path, i.message];
const errorsOf = (report: ReturnType<typeof build>) =>
  report.errors.filter((e) => e.file === OUTER);

describe('drawingMode: level 2, valid pins', () => {
  it('a literal entry of a declared axis', () => {
    expect(build({ theme: 'dark' }).errors).toEqual([]);
    expect(build({ theme: 'dark', contrast: 'high' }).errors).toEqual([]);
  });

  it('a $field of an enum whose options are all entries of the axis', () => {
    expect(build({ theme: { $field: 'mode' } }).errors).toEqual([]);
    expect(build({ theme: { $field: 'mode', default: 'dark' } }).errors).toEqual([]);
  });

  it('a $switch and a $if with literal results', () => {
    expect(
      build({
        theme: {
          $switch: 'mode',
          cases: { light: 'dark', dark: 'light' },
          default: 'dark',
        },
      }).errors,
    ).toEqual([]);
    expect(
      build({ theme: { $if: { $has: 'label' }, then: 'dark', else: null } }).errors,
    ).toEqual([]);
  });

  it('a modes library accepts the axis `mode`', () => {
    expect(build({ mode: 'dark' }, MODES_TOKENS).errors).toEqual([]);
    expect(build({ mode: { $field: 'mode' } }, MODES_TOKENS).errors).toEqual([]);
  });

  it('a component node without drawingMode has no new issue', () => {
    expect(build(undefined).errors).toEqual([]);
    expect(build(undefined, null).errors).toEqual([]);
  });
});

describe('drawingMode: level 2, the three errors of decision 4', () => {
  it('an axis the specialization tokens do not declare, at <node>.drawingMode.<axis>', () => {
    const report = build({ shade: 'dark' });
    expect(errorsOf(report).map(brief)).toEqual([
      [
        OUTER,
        `${NODE}.drawingMode.shade`,
        'the axis "shade" is not declared in the specialization tokens',
      ],
    ]);
    expect(errorsOf(report)[0]?.code).toBe('library.drawingModeAxis');
  });

  it('a modes library has no axis `theme`', () => {
    expect(errorsOf(build({ theme: 'dark' }, MODES_TOKENS)).map((e) => e.code)).toEqual([
      'library.drawingModeAxis',
    ]);
  });

  it('a library without tokens declares no axis', () => {
    const report = build({ mode: 'dark' }, null);
    expect(errorsOf(report).map(brief)).toEqual([
      [
        OUTER,
        `${NODE}.drawingMode.mode`,
        'the axis "mode" is not declared in the specialization tokens',
      ],
    ]);
  });

  it('an entry the axis does not have, at <node>.drawingMode.<axis>', () => {
    const report = build({ theme: 'sepia' });
    expect(errorsOf(report).map(brief)).toEqual([
      [OUTER, `${NODE}.drawingMode.theme`, 'the axis "theme" has no entry "sepia"'],
    ]);
    expect(errorsOf(report)[0]?.code).toBe('library.drawingModeEntry');
  });

  it('one entry error for each bad candidate: an enum with an option outside the axis', () => {
    const report = build({ theme: { $field: 'tone' } });
    expect(errorsOf(report).map(brief)).toEqual([
      [OUTER, `${NODE}.drawingMode.theme`, 'the axis "theme" has no entry "sepia"'],
    ]);
    const two = build({
      theme: { $switch: 'mode', cases: { light: 'sepia', dark: 'ink' } },
    });
    expect(errorsOf(two).map((e) => e.message)).toEqual([
      'the axis "theme" has no entry "sepia"',
      'the axis "theme" has no entry "ink"',
    ]);
  });

  it('an open expression: the drawing mode must resolve to a known list of entries', () => {
    const report = build({ theme: { $field: 'label' } });
    expect(errorsOf(report).map(brief)).toEqual([
      [
        OUTER,
        `${NODE}.drawingMode.theme`,
        'the drawing mode of a component node must resolve to a known list of entries: a literal, $field of an enum field, or $switch/$if with literal results',
      ],
    ]);
    expect(errorsOf(report)[0]?.code).toBe('library.drawingModeOpen');
    expect(
      errorsOf(build({ theme: { $concat: ['da', 'rk'] } })).map((e) => e.code),
    ).toEqual(['library.drawingModeOpen']);
  });

  it('every axis is checked, each with its own error', () => {
    const report = build({
      shade: 'dark',
      theme: 'sepia',
      contrast: { $field: 'label' },
    });
    expect(errorsOf(report).map((e) => [e.path, e.code])).toEqual([
      [`${NODE}.drawingMode.shade`, 'library.drawingModeAxis'],
      [`${NODE}.drawingMode.theme`, 'library.drawingModeEntry'],
      [`${NODE}.drawingMode.contrast`, 'library.drawingModeOpen'],
    ]);
  });

  it('the pt-BR templates exist for the three codes and fill with the same parameters', () => {
    const report = build({
      shade: 'dark',
      theme: 'sepia',
      contrast: { $field: 'label' },
    });
    expect(errorsOf(report)).toHaveLength(3);
    for (const issue of errorsOf(report)) {
      const template = (templatePtBR as Record<string, string>)[`model.${issue.code}`];
      expect(template).toBeTypeOf('string');
      const filled = fillTemplate(template as string, issue.params ?? {});
      expect(filled).not.toMatch(/\{/);
      expect(filled).not.toBe(issue.message);
    }
  });
});

describe('drawingMode: the candidate collector is the one of the instance swap id', () => {
  it('a pin inside a repeat reads the enum column, as the id does', () => {
    const dot = component('dot', [{ type: 'rect', fill: { $token: 'surface' } }]);
    const outer = component('outer', [
      {
        type: 'repeat',
        field: 'rows',
        template: {
          type: 'frame',
          children: [
            { type: 'component', id: 'dot', drawingMode: { theme: { $field: 'look' } } },
          ],
        },
      },
    ]);
    const types = (options: string[]) => [
      {
        id: 'outer',
        name: 'Outer',
        component: OUTER,
        fields: [
          {
            key: 'rows',
            type: 'table',
            columns: [{ key: 'look', type: 'enum', options }],
          },
        ],
      },
      { id: 'dot', name: 'Dot', component: DOT, fields: [] },
    ];
    const run = (options: string[]) =>
      validateLibrary({
        specPath: SPEC_PATH,
        files: [
          {
            path: SPEC_PATH,
            text: JSON.stringify({
              format: 'mapping-spec',
              formatVersion: 23,
              id: 'lib',
              name: 'Lib',
              version: 1,
              tokens: AXES_TOKENS,
              layers: [
                { id: 'l', name: 'L', color: '#112233', annotationTypes: types(options) },
              ],
            }),
          },
          { path: OUTER, text: JSON.stringify(outer) },
          { path: DOT, text: JSON.stringify(dot) },
        ],
      });
    expect(run(['light', 'dark']).errors).toEqual([]);
    const bad = run(['light', 'ink']).errors;
    expect(bad.map((e) => e.message)).toEqual(['the axis "theme" has no entry "ink"']);
    expect(bad[0]?.path).toBe(
      'template.children[0].template.children[0].drawingMode.theme',
    );
  });
});

// PM2 (decision 4 of #3438): the same level 2 checks on a `frame`'s literal pin, at `<node>.drawingMode.<axis>`.
describe('drawingMode on a frame: level 2', () => {
  /** An outer type whose root frame, a child frame, a repeat's template frame and a slot's fallback frame pin. */
  function buildFrames(pins: {
    root?: unknown;
    child?: unknown;
    repeat?: unknown;
    fallback?: unknown;
  }) {
    const withPin = (pin: unknown): Raw =>
      pin === undefined ? {} : { drawingMode: pin };
    const outer: Raw = {
      format: 'mapping-component',
      formatVersion: 4,
      id: 'outer',
      name: 'outer',
      size: { width: 120, height: 40 },
      template: {
        type: 'frame',
        layout: { type: 'column' },
        ...withPin(pins.root),
        children: [
          {
            type: 'frame',
            layout: { type: 'none' },
            ...withPin(pins.child),
            children: [],
          },
          {
            type: 'repeat',
            count: 2,
            direction: 'row',
            template: {
              type: 'frame',
              layout: { type: 'none' },
              ...withPin(pins.repeat),
              children: [],
            },
          },
          {
            type: 'slot',
            id: 'content',
            layout: { type: 'column' },
            fallback: {
              type: 'frame',
              layout: { type: 'none' },
              ...withPin(pins.fallback),
              children: [],
            },
          },
        ],
      },
    };
    const spec = {
      format: 'mapping-spec',
      formatVersion: 28,
      id: 'lib',
      name: 'Lib',
      version: 1,
      tokens: AXES_TOKENS,
      layers: [
        {
          id: 'l',
          name: 'L',
          color: '#112233',
          annotationTypes: [
            {
              id: 'outer',
              name: 'Outer',
              component: OUTER,
              fields: [],
              slots: [{ id: 'content', name: 'Content', accepts: ['outer'] }],
            },
          ],
        },
      ],
    };
    return validateLibrary({
      specPath: SPEC_PATH,
      files: [
        { path: SPEC_PATH, text: JSON.stringify(spec) },
        { path: OUTER, text: JSON.stringify(outer) },
      ],
    });
  }

  it('a literal entry of a declared axis, on every kind of frame, gives no error', () => {
    const pin = { theme: 'dark', contrast: 'high' };
    expect(
      buildFrames({ root: pin, child: pin, repeat: pin, fallback: pin }).errors,
    ).toEqual([]);
  });

  it('an axis the tokens do not declare, at <node>.drawingMode.<axis>', () => {
    const report = buildFrames({
      root: { shade: 'dark' },
      child: { shade: 'dark' },
      repeat: { shade: 'dark' },
      fallback: { shade: 'dark' },
    });
    expect(errorsOf(report).map((e) => [e.path, e.code, e.message])).toEqual([
      ['template.drawingMode.shade', 'library.drawingModeAxis', expect.any(String)],
      [
        'template.children[0].drawingMode.shade',
        'library.drawingModeAxis',
        expect.any(String),
      ],
      [
        'template.children[1].template.drawingMode.shade',
        'library.drawingModeAxis',
        expect.any(String),
      ],
      [
        'template.children[2].fallback.drawingMode.shade',
        'library.drawingModeAxis',
        expect.any(String),
      ],
    ]);
    expect(errorsOf(report)[0]?.message).toBe(
      'the axis "shade" is not declared in the specialization tokens',
    );
  });

  it('an entry the axis does not have, once for each frame', () => {
    const report = buildFrames({ root: { theme: 'sepia' }, child: { contrast: 'low' } });
    expect(errorsOf(report).map(brief)).toEqual([
      [OUTER, 'template.drawingMode.theme', 'the axis "theme" has no entry "sepia"'],
      [
        OUTER,
        'template.children[0].drawingMode.contrast',
        'the axis "contrast" has no entry "low"',
      ],
    ]);
    expect(errorsOf(report).map((e) => e.code)).toEqual([
      'library.drawingModeEntry',
      'library.drawingModeEntry',
    ]);
  });

  it('a library without tokens declares no axis for a frame either', () => {
    const outer = {
      format: 'mapping-component',
      formatVersion: 4,
      id: 'outer',
      name: 'outer',
      size: { width: 20, height: 20 },
      template: {
        type: 'frame',
        layout: { type: 'none' },
        drawingMode: { mode: 'dark' },
      },
    };
    const spec = {
      format: 'mapping-spec',
      formatVersion: 15,
      id: 'lib',
      name: 'Lib',
      version: 1,
      layers: [
        {
          id: 'l',
          name: 'L',
          color: '#112233',
          annotationTypes: [{ id: 'outer', name: 'Outer', component: OUTER, fields: [] }],
        },
      ],
    };
    const report = validateLibrary({
      specPath: SPEC_PATH,
      files: [
        { path: SPEC_PATH, text: JSON.stringify(spec) },
        { path: OUTER, text: JSON.stringify(outer) },
      ],
    });
    expect(errorsOf(report).map((e) => [e.path, e.code])).toEqual([
      ['template.drawingMode.mode', 'library.drawingModeAxis'],
    ]);
  });
});
