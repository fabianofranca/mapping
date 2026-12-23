// @vitest-environment jsdom
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addAnnotation,
  addContainer,
  addLayer,
  applySpecialization,
  createMarking,
  rawMessage,
  type ComponentDrawing,
  type Project,
} from '../../src/model';
import type { FontStatus } from '../../src/storage/fonts';
import type { LibraryIssues } from '../../src/storage/specPackage';
import {
  clearRemoteImageIssues,
  reportRemoteImageIssue,
} from '../../src/store/diagnostics';
import { locale } from '../../src/store/settings';
import type { EditorContextValue } from '../../src/ui/EditorContext';
import { buildProblemReport } from '../../src/ui/problemReport';
import { clearReportedErrors, reportError } from '../../src/utils/report';
import { createHarness } from '../components/harness';
import { emptyProject } from '../model/fixtures';

// One case per kind of problem line. Every name, path and address below is a unique word.

const CONTAINER = 'c0ffee01-1111-4222-8333-123456789abc';
const MARKING = 'feedbee2-1111-4222-8333-123456789abc';
const NAMES = [
  'Zebrafish',
  'Quokka',
  'Numbat',
  'Wombat',
  'Narwhal',
  'Axolotl',
  'Okapi',
  'Tapir',
  'Pangolin',
  'Lemur',
  'Ibex',
];

const spec = (id: string, name: string) => ({
  format: 'mapping-spec' as const,
  formatVersion: 21 as const,
  id,
  name,
  version: 1,
  layers: [],
});

function namedProject(): Project {
  let p = emptyProject();
  p = addLayer(p, { id: 'L9', name: 'Pangolin', color: '#1E88E5' });
  p = addContainer(p, {
    id: CONTAINER,
    file: 'images/Zebrafish.png',
    width: 400,
    height: 300,
  });
  p = createMarking(p, {
    id: MARKING,
    containerId: CONTAINER,
    rect: { x: 0, y: 0, width: 100, height: 100 },
    name: 'Quokka',
  });
  p = addAnnotation(p, {
    id: 'A1',
    markingId: MARKING,
    layerId: 'L9',
    name: 'Lemur',
    entries: [],
  });
  p = applySpecialization(p, spec('numbat', 'Wombat'));
  p = applySpecialization(p, spec('tapir', 'Ibex'));
  return { ...p, project: { ...p.project, name: 'Zebrafish' } };
}

const issue = (severity: 'error' | 'warning', code?: string) => ({
  file: 'Narwhal.json',
  path: 'Narwhal.path',
  message: 'Narwhal message',
  severity,
  ...(code ? { code: code as 'library.fileNotFound' } : {}),
  params: { path: 'Narwhal' },
});

interface Injected {
  readonly project?: Project;
  readonly libraryIssues?: LibraryIssues;
  readonly fonts?: readonly FontStatus[];
  readonly catalog?: readonly { specId: string; codes: readonly string[] }[];
  readonly warnings?: readonly { markingId: string; codes: readonly string[] }[];
  readonly overflowing?: readonly string[];
}

const message = (code: string) => ({ ...rawMessage('Axolotl text'), code });

function editorWith(injected: Injected = {}): EditorContextValue {
  const { context } = createHarness(
    injected.project ?? namedProject(),
    false,
    injected.libraryIssues ? { libraryIssues: injected.libraryIssues } : {},
  );
  return {
    ...context,
    session: {
      ...context.session,
      components: {
        ...context.session.components,
        fonts: signal(injected.fonts ?? []),
      },
    },
    derived: {
      ...context.derived,
      catalog: signal(
        new Map(
          (injected.catalog ?? []).map((c) => [
            c.specId,
            { specId: c.specId, problemMessages: c.codes.map(message) },
          ]),
        ),
      ) as unknown as EditorContextValue['derived']['catalog'],
      componentWarnings: signal(
        (injected.warnings ?? []).map((w) => ({
          markingId: w.markingId,
          warnings: w.codes.map(message),
        })),
      ),
      componentScenes: signal(
        new Map(
          (injected.overflowing ?? []).map((id) => [
            id,
            { overflow: true, warnings: [] } as unknown as ComponentDrawing,
          ]),
        ),
      ),
    },
  };
}

/** The problem lines of the report, checking that no name of the project is in the text. */
function problemLines(editor: EditorContextValue | null): string[] {
  const text = buildProblemReport(editor);
  for (const name of NAMES) expect(text.toLowerCase()).not.toContain(name.toLowerCase());
  const lines = text.split('\n').filter((line) => line.startsWith('- '));
  expect(text).toContain(`\nproblems: ${lines.length}\n`);
  return lines;
}

const font = (weight: string, style: 'normal' | 'italic') => ({
  family: 'Okapi',
  weight,
  style,
  path: `specs/numbat/fonts/Okapi-${weight}.ttf`,
});

beforeEach(() => {
  locale.value = 'en-US';
  clearReportedErrors();
  clearRemoteImageIssues();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('problem lines', () => {
  it('a project with nothing wrong has none', () => {
    expect(problemLines(editorWith())).toEqual([]);
  });

  it('library: by the position of the specialization, with the codes counted', () => {
    const issues = new Map([
      ['numbat', []],
      [
        'tapir',
        [
          issue('error', 'library.fileNotFound'),
          issue('warning', 'library.fileNotFound'),
          issue('error'),
        ],
      ],
    ]);
    const at = namedProject().specializations.findIndex((s) => s.id === 'tapir') + 1;
    expect(problemLines(editorWith({ libraryIssues: issues }))).toEqual([
      `- library: specialization ${at}: 2 errors, 1 warning (library.fileNotFound ×2, other ×1)`,
    ]);
  });

  it('component: components that did not load', () => {
    const at = namedProject().specializations.findIndex((s) => s.id === 'numbat') + 1;
    expect(
      problemLines(
        editorWith({
          catalog: [
            { specId: 'numbat', codes: ['component.a', 'component.a', 'raw'] },
            { specId: 'tapir', codes: [] },
          ],
        }),
      ),
    ).toEqual([`- component: specialization ${at}: component.a ×2, raw ×1`]);
  });

  it('font: by the position in the declared fonts, with the reason', () => {
    const fonts: FontStatus[] = [
      { font: font('400', 'normal'), status: 'loaded' },
      {
        font: font('500', 'italic'),
        status: 'missing',
        problem: { code: 'missing', path: 'specs/numbat/fonts/Okapi-500.ttf' },
      },
      {
        font: font('600', 'normal'),
        status: 'failed',
        problem: { code: 'no-fontface' },
      },
      {
        font: font('700', 'normal'),
        status: 'failed',
        problem: { code: 'load-failed', message: 'Okapi is corrupted' },
      },
    ];
    expect(problemLines(editorWith({ fonts }))).toEqual([
      '- font: font 2 (weight 500, italic): missing',
      '- font: font 3 (weight 600, normal): no-fontface',
      '- font: font 4 (weight 700, normal): load-failed',
    ]);
  });

  it('drawing: by the code of the marking, with the overflow as a code', () => {
    expect(
      problemLines(
        editorWith({
          warnings: [{ markingId: MARKING, codes: ['engine.a', 'engine.b'] }],
          overflowing: [MARKING, CONTAINER],
        }),
      ),
    ).toEqual([
      '- drawing: marking feedbee2: engine.a, engine.b, overflow',
      '- drawing: marking c0ffee01: overflow',
    ]);
  });

  it('drawing-mode: how many are not declared', () => {
    const project = { ...namedProject(), drawingMode: { Narwhal: 'Axolotl' } };
    expect(problemLines(editorWith({ project }))).toEqual([
      '- drawing-mode: 1 not declared',
    ]);
  });

  it('background-token and container-class: by the code of the container', () => {
    const base = namedProject();
    const project: Project = {
      ...base,
      containers: base.containers.map((c) => ({
        ...c,
        background: { $token: 'Axolotl' },
        classes: { okapi: 'tapir' },
      })),
    };
    expect(problemLines(editorWith({ project }))).toEqual([
      '- background-token: container c0ffee01: not declared',
      '- container-class: container c0ffee01: not declared',
    ]);
  });

  it('remote-image: one line, counted by reason', () => {
    reportRemoteImageIssue('https://Zebrafish.test/a.png', 'failed');
    reportRemoteImageIssue('https://Zebrafish.test/b.png', 'blocked-consent');
    reportRemoteImageIssue('https://Zebrafish.test/c.png', 'failed');
    expect(problemLines(editorWith())).toEqual([
      '- remote-image: 2 failed, 1 blocked-consent',
    ]);
  });
});

describe('the report', () => {
  it('with no project open: the project fields are - and there are no project problems', () => {
    reportError('local.open', new Error('image file missing: Zebrafish.png'));
    const text = buildProblemReport(null);
    expect(text).toContain('\nstorage: -\n');
    expect(text).toContain('\ncontainers: -, markings: -, annotations: -\n');
    expect(text).toContain('\npendingSave: -\nproblems: 0\nerrors: 1\n\n');
    expect(text).toContain('[local.open] image file missing: <name>.png');
    expect(text).not.toContain('Zebrafish');
  });

  it('carries the problems before the errors, in English in pt-BR too', () => {
    locale.value = 'pt-BR';
    reportError('save', new Error('disk full'));
    reportRemoteImageIssue('https://Zebrafish.test/a.png', 'timeout');
    const text = buildProblemReport(editorWith());
    expect(text).toContain('\nproblems: 1\nerrors: 1\n\n- remote-image: 1 timeout\n\n');
    expect(text).toContain('language: pt-BR');
  });
});
