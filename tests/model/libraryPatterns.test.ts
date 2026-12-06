// The package side of `patterns` (`formatVersion` 32, stage #3591, SP1; decisions 10 and 13): level 1 of
// `validateLibrary` looks for each entry's `file` and `doc` in the package. The pattern file's content
// is not opened here (SP2).
import { describe, expect, it } from 'vitest';
import {
  validateLibrary,
  type LibraryFile,
  type LibraryIssue,
} from '../../src/model/library';
import { parseSpec, usesPackageFiles } from '../../src/model';

const SPEC = 'ui.spec.json';

function specJson(patterns: unknown): string {
  return JSON.stringify({
    format: 'mapping-spec',
    formatVersion: 32,
    id: 'ui',
    name: 'UI',
    version: 1,
    layers: [
      {
        id: 'controls',
        name: 'Controls',
        color: '#112233',
        annotationTypes: [{ id: 'button', name: 'Button', fields: [] }],
      },
    ],
    ...(patterns === undefined ? {} : { patterns }),
  });
}

const PATTERNS = [
  {
    id: 'team-list',
    name: 'Team list',
    file: 'patterns/team-list.json',
    doc: 'patterns/team-list.md',
  },
  { id: 'wide', name: 'Wide', file: 'patterns/wide.json' },
];

function pack(extra: LibraryFile[] = [], patterns: unknown = PATTERNS): LibraryFile[] {
  return [
    { path: SPEC, text: specJson(patterns) },
    { path: 'patterns/team-list.json', text: '{}' },
    { path: 'patterns/team-list.md', text: '# Team list\n' },
    { path: 'patterns/wide.json', text: '{}' },
    ...extra,
  ];
}

const report = (files: LibraryFile[]) =>
  validateLibrary({ files, specPath: SPEC, level: 1 });
const line = (i: LibraryIssue): string =>
  `${i.severity}|${i.file}|${i.path}|${i.message}`;
const lines = (files: LibraryFile[]): string[] => {
  const r = report(files);
  return [...r.errors, ...r.warnings].map(line);
};

describe('usesPackageFiles', () => {
  it('is true for a specialization whose only package citation is patterns', () => {
    const parsed = parseSpec(JSON.parse(specJson(PATTERNS)));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    expect(usesPackageFiles(parsed.spec)).toBe(true);
    const without = parseSpec(JSON.parse(specJson(undefined)));
    if (!without.ok) throw new Error(JSON.stringify(without.issues));
    expect(usesPackageFiles(without.spec)).toBe(false);
  });
});

describe('the files a pattern cites', () => {
  it('a package whose entries cite existing files has no problem and no "not referenced" warning', () => {
    expect(lines(pack())).toEqual([]);
  });

  it('a package without patterns is never an error or a warning', () => {
    expect(lines([{ path: SPEC, text: specJson(undefined) }])).toEqual([]);
  });

  it('a cited file that is not in the package gives file not found at patterns[i].file', () => {
    const files = pack().filter((f) => f.path !== 'patterns/wide.json');
    expect(lines(files)).toEqual([
      `error|${SPEC}|patterns[1].file|file not found: patterns/wide.json`,
    ]);
  });

  it('a cited document that is not in the package gives file not found at patterns[i].doc', () => {
    const files = pack().filter((f) => f.path !== 'patterns/team-list.md');
    expect(lines(files)).toEqual([
      `error|${SPEC}|patterns[0].doc|file not found: patterns/team-list.md`,
    ]);
  });

  it('a file or document that came without its text gives the "not read" text', () => {
    const files = pack().map((f) =>
      f.path === 'patterns/wide.json' ? { path: f.path, binary: true } : f,
    );
    expect(lines(files)).toEqual([
      'error|patterns/wide.json||the file content was not read (expected the text)',
    ]);
  });

  it('an empty document gives empty document at patterns[i].doc', () => {
    const files = pack().map((f) =>
      f.path === 'patterns/team-list.md' ? { path: f.path, text: '  \n' } : f,
    );
    expect(lines(files)).toEqual([`warning|${SPEC}|patterns[0].doc|empty document`]);
  });

  it('a package file nobody cites is still not referenced', () => {
    expect(lines(pack([{ path: 'patterns/extra.json', text: '{}' }]))).toEqual([
      'warning|patterns/extra.json||file not referenced by the specialization',
    ]);
  });
});
