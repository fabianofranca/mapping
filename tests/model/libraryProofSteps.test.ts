// The level-3 proofs as resumable steps (stage #4339, phase CK1). The first block records today's
// level-3 reports of fixture libraries as literal expectations (decision 2): they were written
// against `validateLibrary` before the steps existed and must keep holding once it drains them.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawingIssueSteps, type DrawingContext } from '../../src/model/libraryDrawing';
import { buildCatalog } from '../../src/model/catalog';
import {
  libraryProofSteps,
  validateLibrary,
  type LibraryFile,
  type LibraryIssue,
  type LibraryReport,
} from '../../src/model/library';
import { files as material3Files } from '../support/material3Library';
import { largeLibrary } from '../support/largeLibrary';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

interface Recorded {
  readonly severity: 'error' | 'warning';
  readonly file: string;
  readonly path: string;
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** The facts of each issue that the recorded reports pin down, in order. */
const recordedOf = (issues: readonly LibraryIssue[]): Recorded[] =>
  issues.map((i) => ({
    severity: i.severity,
    file: i.file,
    path: i.path,
    code: i.code as string,
    ...(i.params === undefined ? {} : { params: i.params }),
  }));

const json = (value: unknown): string => JSON.stringify(value, null, 2);

function readFolder(root: string): LibraryFile[] {
  const list = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? list(join(dir, e.name)) : [join(dir, e.name)],
    );
  return list(root)
    .sort()
    .map((p) => ({
      path: relative(root, p).split('\\').join('/'),
      text: readFileSync(p, 'utf8'),
    }));
}

// ---------------------------------------------------------------------------------------
// A package with a level-3 issue of each kind, built in memory: a sizing field, the drawing
// cases, a package image that is missing, the external-system examples and the origin screens.
// ---------------------------------------------------------------------------------------

const FONT = { family: 'Roboto', size: 14, weight: 500, lineHeight: 20 };

const component = (id: string, extra: Raw = {}, children: Raw[] = []): Raw => ({
  format: 'mapping-component',
  formatVersion: 4,
  id,
  name: id,
  size: { width: 120, height: 40 },
  preview: { label: 'Save' },
  ...extra,
  template: {
    type: 'frame',
    name: id,
    layout: { type: 'row', padding: [0, 16], align: 'center' },
    fill: '#FFFFFF',
    children: [
      {
        type: 'text',
        name: 'label',
        text: { $field: 'label', default: 'Button' },
        font: FONT,
        color: '#000000',
      },
      ...children,
    ],
  },
});

const LONG =
  'A very very very very very very long label that cannot fit in the box at all';

const KITCHEN_SPEC: Raw = {
  format: 'mapping-spec',
  formatVersion: 7,
  id: 'sink',
  name: 'Sink',
  version: 1,
  origins: [
    {
      system: 'sdui',
      node: { type: 'type', props: 'props', children: 'children' },
      screen: {
        width: { path: 'screen.width' },
        height: { path: 'screen.height' },
        roots: [{ path: 'content' }],
      },
      examples: [
        { name: 'Home', file: 'examples/home.json' },
        { name: 'Bad', file: 'examples/bad.json' },
        { name: 'Empty', file: 'examples/empty.json' },
      ],
    },
  ],
  layers: [
    {
      id: 'ui',
      name: 'UI',
      color: '#6750A4',
      annotationTypes: [
        {
          id: 'button',
          name: 'Button',
          labelField: 'label',
          component: 'components/button.json',
          examples: [
            { name: 'Primary', values: { label: 'Save' } },
            { name: 'Long', values: { label: LONG } },
            { name: 'Node ok', system: 'sdui', file: 'examples/button.json' },
            { name: 'Node other', system: 'sdui', file: 'examples/card-node.json' },
            { name: 'Node unknown', system: 'sdui', file: 'examples/unknown-node.json' },
            { name: 'Node missing file', system: 'sdui', file: 'examples/missing.json' },
          ],
          sources: [{ system: 'sdui', name: 'Button' }],
          fields: [
            { key: 'label', type: 'string', sources: [{ system: 'sdui', path: 'text' }] },
          ],
        },
        {
          id: 'card',
          name: 'Card',
          component: 'components/card.json',
          sources: [{ system: 'sdui', name: 'Card' }],
          fields: [
            { key: 'label', type: 'string' },
            { key: 'w', type: 'number' },
          ],
        },
        {
          id: 'plain',
          name: 'Plain',
          component: 'components/plain.json',
          fields: [{ key: 'label', type: 'string' }],
          examples: [{ name: 'Pic', values: { label: 'img/missing.png' } }],
        },
      ],
    },
  ],
};

const kitchenSink = (): LibraryFile[] => [
  { path: 's.spec.json', text: json(KITCHEN_SPEC) },
  {
    path: 'components/button.json',
    text: json(component('button', { sizing: { width: { $field: 'label' } } })),
  },
  {
    path: 'components/card.json',
    text: json(component('card', { sizing: { width: { $field: 'w' } } })),
  },
  {
    path: 'components/plain.json',
    text: json(
      component('plain', {}, [
        { type: 'image', src: { $field: 'label' }, width: 10, height: 10 },
      ]),
    ),
  },
  {
    path: 'examples/home.json',
    text: json({
      screen: { width: 360, height: 640 },
      content: { type: 'Button', props: { text: 'Go' } },
    }),
  },
  {
    path: 'examples/bad.json',
    text: json({
      screen: { width: 360, height: 640 },
      content: { type: 'Nope', props: {} },
    }),
  },
  { path: 'examples/empty.json', text: json({ screen: { width: 360, height: 640 } }) },
  {
    path: 'examples/button.json',
    text: json({ type: 'Button', props: { text: 'Save' } }),
  },
  { path: 'examples/card-node.json', text: json({ type: 'Card', props: {} }) },
  { path: 'examples/unknown-node.json', text: json({ type: 'Nope', props: {} }) },
];

const KITCHEN_SINK_REPORT: readonly Recorded[] = [
  {
    severity: 'error',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[5].file',
    code: 'library.fileNotFound',
    params: { path: 'examples/missing.json' },
  },
  {
    severity: 'warning',
    file: 'components/button.json',
    path: 'sizing.width',
    code: 'library.sizingField',
    params: { typeId: 'button', axis: 'width', key: 'label' },
  },
  {
    severity: 'warning',
    file: 'components/button.json',
    path: 'preview',
    code: 'library.draw.preview',
    params: { typeId: 'button', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[0]',
    code: 'library.draw.example',
    params: { typeId: 'button', name: 'Primary', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[1]',
    code: 'library.draw.example',
    params: { typeId: 'button', name: 'Long', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[1]',
    code: 'library.draw.example',
    params: { typeId: 'button', name: 'Long', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[2].file',
    code: 'library.systemExample',
    params: { name: 'Node ok', system: 'sdui' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[3].file',
    code: 'library.systemExampleType',
    params: { name: 'Node other', system: 'sdui', found: 'card', typeId: 'button' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[0].examples[4].file',
    code: 'library.systemExample',
    params: { name: 'Node unknown', system: 'sdui' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[2].examples[0]',
    code: 'library.draw.example',
    params: { typeId: 'plain', name: 'Pic', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[2].examples[0]',
    code: 'library.draw.example',
    params: { typeId: 'plain', name: 'Pic', size: '120×40' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'layers[0].annotationTypes[2].examples[0].values.label',
    code: 'library.imageValueMissing',
    params: { path: 'img/missing.png' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'origins[0].examples[0].file',
    code: 'library.originScreen',
    params: { name: 'Home', system: 'sdui' },
  },
  {
    severity: 'warning',
    file: 's.spec.json',
    path: 'origins[0].examples[1].file',
    code: 'library.originScreen',
    params: { name: 'Bad', system: 'sdui' },
  },
];

const PREVIEW_FONTS_REPORT: readonly Recorded[] = [
  {
    severity: 'warning',
    file: 'preview-fonts.spec.json',
    path: 'fonts[0].file',
    code: 'library.fontMissing',
    params: { family: 'Roboto', path: 'fonts/Roboto-Medium.woff' },
  },
  {
    severity: 'warning',
    file: 'components/tag.json',
    path: '',
    code: 'library.draw.defaults',
    params: { typeId: 'tag', size: '43×32' },
  },
];

const TOUCH_TARGETS_REPORT: readonly Recorded[] = [
  {
    severity: 'warning',
    file: 'components/top-bar.json',
    path: 'preview',
    code: 'library.draw.preview',
    params: { typeId: 'top-bar', size: '360×44' },
  },
  {
    severity: 'warning',
    file: 'touch-targets.spec.json',
    path: 'layers[0].annotationTypes[0].examples[0]',
    code: 'library.draw.example',
    params: { typeId: 'top-bar', name: 'Default', size: '360×44' },
  },
  {
    severity: 'warning',
    file: 'components/list-item.json',
    path: 'preview',
    code: 'library.draw.preview',
    params: { typeId: 'list-item', size: '360×72' },
  },
  {
    severity: 'warning',
    file: 'touch-targets.spec.json',
    path: 'layers[0].annotationTypes[1].examples[0]',
    code: 'library.draw.example',
    params: { typeId: 'list-item', name: 'Default', size: '360×72' },
  },
];

/** The icons fixture with an enum option outside the icon set (`iconOptionChecks`, the last proof). */
function iconsWithMissingOption(): LibraryFile[] {
  const root = 'tests/fixtures/icons';
  return readFolder(root).map((file) => {
    if (file.path !== 'icons.spec.json' || file.text === undefined) return file;
    const spec: Raw = JSON.parse(file.text);
    spec.layers[0].annotationTypes[0].fields[0].options = ['check', 'cloud'];
    return { path: file.path, text: JSON.stringify(spec) };
  });
}

const ICONS_REPORT: readonly Recorded[] = [
  {
    severity: 'warning',
    file: 'icons.spec.json',
    path: 'layers[0].annotationTypes[0].fields[0].options[1]',
    code: 'library.iconOptionMissing',
    params: { key: 'icon', option: 'cloud' },
  },
];

/** The icons fixture with an enum option a `$switch` case of the icon node maps into the set. */
function iconsWithMappedOption(): LibraryFile[] {
  return readFolder('tests/fixtures/icons').map((file) => {
    if (file.text === undefined) return file;
    if (file.path === 'icons.spec.json') {
      const spec: Raw = JSON.parse(file.text);
      spec.layers[0].annotationTypes[0].fields[0].options = ['check', 'Home'];
      return { path: file.path, text: JSON.stringify(spec) };
    }
    if (file.path === 'components/badge.json') {
      const component: Raw = JSON.parse(file.text);
      component.template.children[0].name = {
        $switch: 'icon',
        cases: { Home: 'check' },
        default: { $field: 'icon' },
      };
      return { path: file.path, text: JSON.stringify(component) };
    }
    return file;
  });
}

describe('an enum option mapped by a `$switch` case', () => {
  it('into the icon set gives no library.iconOptionMissing', () => {
    const issues = validateLibrary({ files: iconsWithMappedOption(), level: 3 }).issues;
    expect(issues.filter((i) => i.code === 'library.iconOptionMissing')).toEqual([]);
  });
});

describe('the recorded level-3 reports', () => {
  it('a package with an issue of each kind (the sizing field, the cases, the images, the system examples, the origins)', () => {
    expect(
      recordedOf(validateLibrary({ files: kitchenSink(), level: 3 }).issues),
    ).toEqual(KITCHEN_SINK_REPORT);
  });

  it('the preview-fonts fixture', () => {
    const files = readFolder('tests/fixtures/preview-fonts');
    expect(recordedOf(validateLibrary({ files, level: 3 }).issues)).toEqual(
      PREVIEW_FONTS_REPORT,
    );
  });

  it('the touch-targets library', () => {
    const files = readFolder('examples/libraries/touch-targets');
    expect(recordedOf(validateLibrary({ files, level: 3 }).issues)).toEqual(
      TOUCH_TARGETS_REPORT,
    );
  });

  it('an enum option outside the icon set (the last proof)', () => {
    expect(
      recordedOf(validateLibrary({ files: iconsWithMissingOption(), level: 3 }).issues),
    ).toEqual(ICONS_REPORT);
  });
});

// ---------------------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------------------

/** Runs every step; the number of `next()` calls that gave `true` and the final report. */
function drain(files: readonly LibraryFile[]): { count: number; report: LibraryReport } {
  const steps = libraryProofSteps({ files });
  let count = 0;
  while (steps.next()) count += 1;
  return { count, report: steps.report() };
}

const memo = <T>(make: () => T): (() => T) => {
  let value: T | undefined;
  return () => (value ??= make());
};

const MATERIAL3_REPORT = memo(() => validateLibrary({ files: material3Files }));

const SAME_REPORT: readonly (readonly [string, () => LibraryFile[]])[] = [
  ['the large library', () => largeLibrary()],
  ['the large library at 20 components', () => largeLibrary({ components: 20 })],
  [
    'the large library with no examples',
    () => largeLibrary({ components: 6, examples: 0 }),
  ],
  ['sdui-backend', () => readFolder('examples/libraries/sdui-backend')],
  ['touch-targets', () => readFolder('examples/libraries/touch-targets')],
  ['preview-fonts', () => readFolder('tests/fixtures/preview-fonts')],
  ['the package with an issue of each kind', kitchenSink],
  ['the icons fixture with an option outside the set', iconsWithMissingOption],
  ['no specialization at all', () => [{ path: 'readme.md', text: 'nothing here' }]],
  ['a specialization that does not parse', () => [{ path: 'a.spec.json', text: '{' }]],
];

describe('draining libraryProofSteps gives the report of validateLibrary', () => {
  for (const [name, make] of SAME_REPORT) {
    it(name, () => {
      const files = make();
      expect(drain(files).report).toEqual(validateLibrary({ files, level: 3 }));
    });
  }

  it('Material 3 (Compose)', () => {
    expect(drain(material3Files).report).toEqual(MATERIAL3_REPORT());
  }, 120_000);
});

describe('the steps', () => {
  it('total is the number of next() calls that give true, and it is exact once the first one ran', () => {
    for (const [, make] of SAME_REPORT) {
      const steps = libraryProofSteps({ files: make() });
      expect(steps.total).toBe(1);
      let count = 0;
      let afterFirst = 0;
      while (steps.next()) {
        count += 1;
        if (count === 1) afterFirst = steps.total;
      }
      expect(afterFirst).toBe(count);
      expect(steps.total).toBe(count);
      expect(steps.next()).toBe(false);
    }
  });

  it('there is one step for each case of each type, one for its images and examples, and the two ends', () => {
    // 20 types: the structural step, 20 × (the preview + 4 examples + 1), the icon options.
    const steps = libraryProofSteps({ files: largeLibrary({ components: 20 }) });
    steps.next();
    expect(steps.total).toBe(1 + 20 * (5 + 1) + 1);
  });

  it('the first next() runs levels 1 and 2 (the report is the level-2 one) and the last gives level 3', () => {
    const files = largeLibrary({ components: 8 });
    const steps = libraryProofSteps({ files });
    expect(steps.report().issues).toEqual([]);
    expect(steps.next()).toBe(true);
    expect(steps.report()).toEqual(validateLibrary({ files, level: 2 }));
    const levels: number[] = [];
    while (steps.next()) levels.push(steps.report().summary.level);
    expect(levels.slice(0, -1).every((level) => level === 2)).toBe(true);
    expect(levels.at(-1)).toBe(3);
  });

  it('the issues known so far are a prefix of the final report', () => {
    const files = kitchenSink();
    const final = validateLibrary({ files, level: 3 }).issues;
    const steps = libraryProofSteps({ files });
    let previous = 0;
    while (steps.next()) {
      const known = steps.report().issues;
      expect(known).toEqual(final.slice(0, known.length));
      expect(known.length).toBeGreaterThanOrEqual(previous);
      previous = known.length;
    }
    expect(previous).toBe(final.length);
  });

  it('two libraries stepped interleaved give the same reports as alone', () => {
    const a = kitchenSink();
    const b = largeLibrary({ components: 12 });
    const alone = [validateLibrary({ files: a }), validateLibrary({ files: b })];
    const stepsA = libraryProofSteps({ files: a });
    const stepsB = libraryProofSteps({ files: b });
    let more = true;
    while (more) {
      const movedA = stepsA.next();
      const movedB = stepsB.next();
      more = movedA || movedB;
    }
    expect([stepsA.report(), stepsB.report()]).toEqual(alone);
  });

  it('level 1 and 2 alone stay as they are', () => {
    const files = kitchenSink();
    for (const level of [1, 2] as const) {
      const report = validateLibrary({ files, level });
      expect(report.summary.level).toBe(level);
    }
    expect(validateLibrary({ files, level: 2 }).issues).toEqual(
      validateLibrary({ files, level: 3 }).issues.slice(
        0,
        validateLibrary({ files, level: 2 }).issues.length,
      ),
    );
  });
});

/** The value as text, with the maps as lists and every function as a marker (the entries carry token tables). */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v === 'function') return '[function]';
    return v instanceof Map ? [...v] : v;
  });

describe('buildCatalog with proofs: false', () => {
  const sameCatalog = (files: readonly LibraryFile[]) => {
    const full = buildCatalog(files);
    const structural = buildCatalog(files, { proofs: false });
    expect(canonical(structural.layers)).toBe(canonical(full.layers));
    expect(canonical(structural.documents)).toBe(canonical(full.documents));
    expect(canonical(structural.formats)).toBe(canonical(full.formats));
    expect(canonical(structural.library)).toBe(canonical(full.library));
    expect(structural.spec).toEqual(full.spec);
    expect(structural.report).toEqual(validateLibrary({ files, level: 2 }));
    expect(structural.report.summary.level).toBe(2);
    expect(full.report.summary.level).toBe(3);
    return { full, structural };
  };

  it('has the layers, entries, documents and formats of the full build, with the level-2 report', () => {
    const { structural } = sameCatalog(largeLibrary({ components: 20 }));
    expect(structural.layers.flatMap((l) => l.entries)).toHaveLength(20);
  });

  it('holds on the libraries of the repository', () => {
    sameCatalog(readFolder('examples/libraries/sdui-backend'));
    sameCatalog(readFolder('tests/fixtures/pinned-mode'));
    sameCatalog(kitchenSink());
  });

  it('a package with no specialization gives the same empty catalog', () => {
    const files = [{ path: 'readme.md', text: 'nothing' }];
    expect(canonical(buildCatalog(files, { proofs: false }))).toBe(
      canonical(buildCatalog(files)),
    );
  });

  it('proofs: true is the default', () => {
    const files = largeLibrary({ components: 4 });
    expect(canonical(buildCatalog(files, { proofs: true }))).toBe(
      canonical(buildCatalog(files)),
    );
  });
});

describe('a step that throws (CL1: F4, F5)', () => {
  it('F4: a throw in the first next() leaves the proof not started, never done', () => {
    const files = largeLibrary({ components: 4 });
    let reads = 0;
    const input = {
      get files() {
        reads += 1;
        if (reads === 1) throw new Error('boom');
        return files;
      },
    };
    const steps = libraryProofSteps(input);
    expect(() => steps.next()).toThrow('boom');
    // Not started: the next call runs the first step again and the proof goes through.
    expect(steps.next()).toBe(true);
    expect(steps.report()).toEqual(validateLibrary({ files, level: 2 }));
    while (steps.next());
    expect(steps.report()).toEqual(validateLibrary({ files }));
  });

  it('F5: a drawing step that throws is not skipped: the same step throws again, then goes on', () => {
    let calls = 0;
    const ctx = {
      spec: {
        layers: [],
        origins: [{ system: 'x', examples: [{ name: 'a', file: 'f.json' }] }],
      },
      specPath: 's.json',
      resolve: (ref: string) => ref,
      components: new Map(),
      jsonOf: () => {
        calls += 1;
        if (calls < 3) throw new Error('step failed');
        return undefined;
      },
      textFiles: [],
    } as unknown as DrawingContext;
    const steps = drawingIssueSteps(ctx);
    expect(steps.total).toBe(1);
    expect(() => steps.next()).toThrow('step failed');
    expect(() => steps.next()).toThrow('step failed');
    expect(steps.next()).toEqual([]);
    expect(steps.next()).toBeUndefined();
  });
});

describe('report() is cached until a step changes the issues (CL1: F6)', () => {
  it('F6: asking twice between steps gives the same object; a step that adds issues gives a new one', () => {
    const steps = libraryProofSteps({ files: kitchenSink() });
    steps.next();
    const first = steps.report();
    expect(steps.report()).toBe(first);
    while (steps.next()) {
      const before = steps.report();
      expect(steps.report()).toBe(before);
    }
    const last = steps.report();
    expect(steps.report()).toBe(last);
    expect(last.summary.level).toBe(3);
  });
});
