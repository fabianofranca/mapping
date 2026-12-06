// The level-3 proofs as resumable steps (stage #4339, phase CK1). The first block records today's
// level-3 reports of fixture libraries as literal expectations (decision 2): they were written
// against `validateLibrary` before the steps existed and must keep holding once it drains them.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  validateLibrary,
  type LibraryFile,
  type LibraryIssue,
} from '../../src/model/library';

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

const LONG = 'A very very very very very very long label that cannot fit in the box at all';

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

describe('the recorded level-3 reports', () => {
  it('a package with an issue of each kind (the sizing field, the cases, the images, the system examples, the origins)', () => {
    expect(recordedOf(validateLibrary({ files: kitchenSink(), level: 3 }).issues)).toEqual(
      KITCHEN_SINK_REPORT,
    );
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
