// B3 of #4300 (workstream B, #4558): the inline formats of the specialization reach every component load, and level 2
// of `validate_library` checks a `markup` item's `format` and a tag's icon. The three loads (`loadSpecComponents`,
// `loadLibrary` plus `withHostTokens`, the Catalog) attach `resolvedInlineFormats` where they attach `resolvedIcons`,
// inner `component` nodes included, so a real `markup` item draws its tags and not the raw text.
import { describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/model/catalog';
import { loadSpecComponents } from '../../src/model/componentCatalog';
import type { ComponentFile } from '../../src/model/components/componentFormat';
import {
  approximateMeasurer,
  instantiate,
  measureComponent,
} from '../../src/model/components/instantiate';
import { loadLibrary, withHostTokens } from '../../src/model/components/library';
import { walk, type TextNode } from '../../src/model/components/scene';
import { validateLibrary } from '../../src/model/library';
import { parseSpecText } from '../../src/model';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const SPEC_PATH = 'lib.spec.json';
const ICONS = {
  format: 'mapping-icons',
  formatVersion: 1,
  viewBox: [24, 24],
  icons: { star: { paths: [{ d: 'M0 0L24 24' }] } },
};

const HTML = {
  id: 'html',
  entities: true,
  tags: {
    b: { style: { weight: 700 } },
    img: { icon: { icon: 'star', size: 16 } },
  },
};

const text = (runs: unknown): Raw => ({
  type: 'text',
  width: 180,
  height: 'hug',
  runs,
  font: { size: 12, lineHeight: 16 },
});

const component = (id: string, children: Raw[]): Raw => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  size: { width: 200, height: 100 },
  template: { type: 'frame', layout: { type: 'column' }, children },
});

const MARKUP = [{ markup: { $field: 'body' }, format: 'html' }];

interface Setup {
  readonly formats?: Raw[];
  readonly icons?: boolean;
  /** The decorated component's runs (default: the `html` markup item). */
  readonly runs?: unknown;
  readonly formatVersion?: number;
  readonly tagIcon?: string;
  /** The `body` field's default, so the proof drawing has markup to expand. */
  readonly bodyDefault?: string;
}

function files(setup: Setup = {}): { path: string; text: string }[] {
  const tag = setup.tagIcon ?? 'star';
  const formats = setup.formats ?? [
    { ...HTML, tags: { ...HTML.tags, img: { icon: { icon: tag, size: 16 } } } },
  ];
  const spec = {
    format: 'mapping-spec',
    formatVersion: setup.formatVersion ?? 40,
    id: 'lib',
    name: 'Lib',
    version: 1,
    ...(setup.icons === false ? {} : { icons: 'icons.json' }),
    inlineFormats: formats,
    layers: [
      {
        id: 'l',
        name: 'L',
        color: '#112233',
        annotationTypes: [
          {
            id: 'decorated-text',
            name: 'Decorated text',
            component: 'components/decorated-text.json',
            fields: [
              {
                key: 'body',
                type: 'string',
                ...(setup.bodyDefault === undefined
                  ? {}
                  : { default: setup.bodyDefault }),
              },
            ],
          },
          {
            id: 'outer',
            name: 'Outer',
            component: 'components/outer.json',
            fields: [{ key: 'body', type: 'string' }],
          },
        ],
      },
    ],
  };
  return [
    { path: SPEC_PATH, text: JSON.stringify(spec) },
    { path: 'icons.json', text: JSON.stringify(ICONS) },
    {
      path: 'components/decorated-text.json',
      text: JSON.stringify(component('decorated-text', [text(setup.runs ?? MARKUP)])),
    },
    {
      path: 'components/outer.json',
      text: JSON.stringify(
        component('outer', [
          {
            type: 'component',
            id: 'decorated-text',
            values: { body: { $field: 'body' } },
          },
        ]),
      ),
    },
  ];
}

/** The runs of the first text node the component draws, with the engine's expansion applied. */
function drawnRuns(component: ComponentFile, body: string): Record<string, unknown>[] {
  const options = { measure: approximateMeasurer };
  const values = { body };
  const { height } = measureComponent(
    component,
    values,
    { width: 200, height: null },
    options,
  );
  const { root } = instantiate(
    component,
    values,
    { x: 0, y: 0, width: 200, height },
    options,
  );
  const nodes = [...walk(root)].filter((n): n is TextNode => n.type === 'text');
  return (nodes[0]?.runs ?? []) as unknown as Record<string, unknown>[];
}

const BODY = 'Read <b>the terms</b> <img>';

function expectTagged(runs: Record<string, unknown>[]): void {
  expect(runs.some((run) => run.text === 'the terms' && run.fontWeight === 700)).toBe(
    true,
  );
  expect(runs.some((run) => 'icon' in run)).toBe(true);
}

describe('the inline formats reach the loaded components', () => {
  const parsedSpec = () => {
    const parsed = parseSpecText(files()[0]!.text);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    return parsed.spec;
  };

  it('loadSpecComponents draws the tagged text, inner component included', () => {
    const texts = new Map(files().map((f) => [`lib/${f.path}`, f.text]));
    const loaded = loadSpecComponents(parsedSpec(), 'lib/lib.spec.json', 1, (path) =>
      texts.get(path),
    );
    const decorated = loaded.byType.get('decorated-text')!;
    expect(decorated.resolvedInlineFormats?.map((f) => f.id)).toEqual(['html']);
    expectTagged(drawnRuns(decorated, BODY));
    const outer = loaded.byType.get('outer')!;
    expectTagged(drawnRuns(outer, BODY));
  });

  it('loadLibrary plus withHostTokens draws the tagged text, inner component included', () => {
    const library = withHostTokens(loadLibrary(files()), {});
    const decorated = library.types.find((t) => t.id === 'decorated-text')!.component!;
    expectTagged(drawnRuns(decorated, BODY));
    const outer = library.types.find((t) => t.id === 'outer')!.component!;
    expectTagged(drawnRuns(outer, BODY));
  });

  it('the Catalog draws the tagged text, inner component included', () => {
    const catalog = buildCatalog(files(), { proofs: false });
    const entries = catalog.layers.flatMap((layer) => layer.entries);
    const decorated = entries.find((e) => e.type.id === 'decorated-text')!.component!;
    expectTagged(drawnRuns(decorated, BODY));
    const outer = entries.find((e) => e.type.id === 'outer')!.component!;
    expectTagged(drawnRuns(outer, BODY));
  });

  it('a specialization with no inlineFormats attaches nothing', () => {
    const raw = files({ formats: [] });
    const library = loadLibrary(raw);
    const decorated = library.types.find((t) => t.id === 'decorated-text')!.component!;
    expect(decorated.resolvedInlineFormats ?? []).toEqual([]);
  });
});

describe('validate_library level 2: inline formats', () => {
  const run = (setup: Setup = {}) =>
    validateLibrary({ specPath: SPEC_PATH, files: files(setup) });

  it('a component citing a declared format passes', () => {
    expect(run().errors).toEqual([]);
  });

  it('the proof drawing carries the formats: a markup item is not an unknown inline format (CL1, P3)', () => {
    const report = run({ bodyDefault: 'a <b>b</b> c' });
    const texts = [...report.errors, ...report.warnings].map((i) => i.message);
    expect(texts.filter((m) => m.includes('unknown inline format'))).toEqual([]);
  });

  it('a format that is not declared is an error at runs[i].format', () => {
    const report = run({ runs: [{ text: 'a ' }, { markup: 'x', format: 'bbcode' }] });
    const at = report.errors.filter((e) => e.file === 'components/decorated-text.json');
    expect(at).toHaveLength(1);
    expect(at[0]!.path).toBe('template.children[0].runs[1].format');
    expect(at[0]!.message).toBe('unknown inline format: bbcode');
  });

  it('a markup item inside a repeat is checked too', () => {
    const raw = files();
    const outer = component('decorated-text', [
      {
        type: 'repeat',
        field: 'rows',
        template: { type: 'frame', children: [text([{ markup: 'x', format: 'nope' }])] },
      },
    ]);
    raw[2] = { path: 'components/decorated-text.json', text: JSON.stringify(outer) };
    const report = validateLibrary({ specPath: SPEC_PATH, files: raw });
    expect(
      report.errors.some(
        (e) =>
          e.path === 'template.children[0].template.children[0].runs[0].format' &&
          e.message === 'unknown inline format: nope',
      ),
    ).toBe(true);
  });

  it('an unknown icon in a tag is an error at inlineFormats[i].tags.<name>.icon.icon', () => {
    const report = run({ tagIcon: 'ghost' });
    const at = report.errors.filter((e) => e.file === SPEC_PATH);
    expect(at.map((e) => e.path)).toEqual(['inlineFormats[0].tags.img.icon.icon']);
  });

  it('a tag icon that is a $field is not checked', () => {
    const report = run({
      formats: [{ id: 'html', tags: { img: { icon: { icon: { $field: 'name' } } } } }],
    });
    expect(report.errors).toEqual([]);
  });
});
