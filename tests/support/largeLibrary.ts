// The synthetic large library of stage #4339 (the Catalog on a library with many components): a
// valid package built from the four components of `tests/fixtures/pinned-mode` repeated with
// distinct ids. Pure: no browser API, no disk (the components are imported JSON), so the model's
// Vitest project, the e2e (Node) and the perf scripts (esbuild) all use it.
import type { LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';
import carousel from '../fixtures/pinned-mode/components/carousel.json' with { type: 'json' };
import label from '../fixtures/pinned-mode/components/label.json' with { type: 'json' };
import pageIndicator from '../fixtures/pinned-mode/components/page-indicator.json' with { type: 'json' };
import panel from '../fixtures/pinned-mode/components/panel.json' with { type: 'json' };

export interface LargeLibraryOptions {
  /** How many components (and types). Default 80. */
  readonly components?: number;
  /** How many values examples each type has, besides the preview. Default 4. */
  readonly examples?: number;
}

export const LARGE_LIBRARY_SPEC_PATH = 'large-library.spec.json';

/** Components in the default library. */
export const LARGE_LIBRARY_COMPONENTS = 80;
/** Examples of each type in the default library. */
export const LARGE_LIBRARY_EXAMPLES = 4;

/** Entries of the axes: `theme` has 4 and `contrast` 2, so each case is proved in 6 modes. */
const THEMES = ['light', 'dark', 'brand-light', 'brand-dark'] as const;
const CONTRASTS = ['standard', 'high'] as const;

const TOKENS = {
  axes: { theme: [...THEMES], contrast: [...CONTRASTS] },
  values: {
    surface: {
      $axis: 'theme',
      light: '#FFFFFF',
      dark: '#1F2937',
      'brand-light': '#FEF3C7',
      'brand-dark': '#78350F',
    },
    'on-surface': {
      $axis: 'theme',
      light: '#111827',
      dark: '#F9FAFB',
      'brand-light': '#451A03',
      'brand-dark': '#FEF3C7',
    },
    accent: {
      $axis: 'theme',
      light: { $axis: 'contrast', standard: '#2563EB', high: '#1E3A8A' },
      dark: { $axis: 'contrast', standard: '#93C5FD', high: '#DBEAFE' },
      'brand-light': { $axis: 'contrast', standard: '#D97706', high: '#92400E' },
      'brand-dark': { $axis: 'contrast', standard: '#FCD34D', high: '#FDE68A' },
    },
  },
};

type Json = Record<string, unknown>;

/** A group is a label, a page indicator, a panel that accepts the label and a carousel that nests the indicator. */
const KINDS = ['label', 'indicator', 'panel', 'carousel'] as const;
type Kind = (typeof KINDS)[number];

const KIND_NAMES: Record<Kind, string> = {
  label: 'Label',
  indicator: 'Page indicator',
  panel: 'Panel',
  carousel: 'Carousel',
};

const BASE: Record<Kind, Json> = {
  label,
  indicator: pageIndicator,
  panel,
  carousel,
};

const pad = (n: number): string => String(n).padStart(2, '0');

/** The component of a type: the fixture's with its own id; the carousel nests the indicator of its group. */
function componentOf(kind: Kind, id: string, group: number): Json {
  const base = JSON.parse(JSON.stringify(BASE[kind])) as Json;
  base.id = id;
  base.name = `${KIND_NAMES[kind]} ${pad(group)}`;
  if (kind === 'carousel') {
    const template = base.template as { children: Json[] };
    const node = template.children.find((child) => child.type === 'component');
    if (node !== undefined) node.id = `indicator-${pad(group)}`;
  }
  return base;
}

/** The type's `values` examples: the carousel alternates the theme its indicator is pinned to. */
function examplesOf(kind: Kind, count: number): Json[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `Example ${index + 1}`,
    values:
      kind === 'carousel' ? { indicatorMode: index % 2 === 0 ? 'light' : 'dark' } : {},
  }));
}

function typeOf(kind: Kind, id: string, group: number, examples: number): Json {
  const name = `${KIND_NAMES[kind]} ${pad(group)}`;
  return {
    id,
    name,
    component: `components/${id}.json`,
    doc: `docs/${id}.md`,
    fields:
      kind === 'carousel'
        ? [
            {
              key: 'indicatorMode',
              type: 'enum',
              options: ['light', 'dark'],
              default: 'light',
            },
          ]
        : [],
    ...(kind === 'panel'
      ? { slots: [{ id: 'content', name: 'Content', accepts: [`label-${pad(group)}`] }] }
      : {}),
    examples: examplesOf(kind, examples),
  };
}

/**
 * A valid package of `components` types (default 80) in the current specialization format, each with
 * `examples` values examples (default 4) plus its preview, one document, and the two token axes. The
 * components come in groups of four (label, indicator, panel, carousel); every fourth one, the
 * carousel, nests the indicator of its group through a `component` node.
 */
export function largeLibrary(options: LargeLibraryOptions = {}): LibraryFile[] {
  const total = options.components ?? LARGE_LIBRARY_COMPONENTS;
  const examples = options.examples ?? LARGE_LIBRARY_EXAMPLES;
  const files: LibraryFile[] = [];
  const types: Record<Kind, Json[]> = {
    label: [],
    indicator: [],
    panel: [],
    carousel: [],
  };
  for (let index = 0; index < total; index++) {
    const kind = KINDS[index % KINDS.length] as Kind;
    const group = Math.floor(index / KINDS.length) + 1;
    const id = `${kind}-${pad(group)}`;
    types[kind].push(typeOf(kind, id, group, examples));
    files.push({
      path: `components/${id}.json`,
      text: JSON.stringify(componentOf(kind, id, group)),
    });
    files.push({
      path: `docs/${id}.md`,
      text: `# ${KIND_NAMES[kind]} ${pad(group)}\n\nThe ${KIND_NAMES[kind].toLowerCase()} of group ${group}.\n`,
    });
  }
  const layers = KINDS.filter((kind) => types[kind].length > 0).map((kind) => ({
    id: `${kind}s`,
    name: `${KIND_NAMES[kind]}s`,
    color: '#2563EB',
    annotationTypes: types[kind],
  }));
  const spec = {
    format: 'mapping-spec',
    formatVersion: SPEC_FORMAT_VERSION,
    id: 'large-library',
    name: 'Large library',
    version: 1,
    description: 'Synthetic large library for the Catalog speed tests (stage #4339).',
    tokens: TOKENS,
    layers,
  };
  return [
    { path: LARGE_LIBRARY_SPEC_PATH, text: JSON.stringify(spec, null, 2) },
    ...files,
  ];
}
