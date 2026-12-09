import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Stage #4525 (AT1, decision 7): the `**Automated:**` mark of a step row of docs/TESTING.md never points at
// nothing. Every mark sits at the start of the Expected cell of a main script's row other than R0; every cited
// file exists and is one CI runs; every quoted title occurs in that file.

interface Marks {
  automatedMark: (line: string) => { file: string; title: string }[] | null;
}
const { automatedMark } =
  (await import('../../scripts/testing/round-guide.mjs')) as Marks;

interface Files {
  exists: (file: string) => boolean;
  read: (file: string) => string;
}

const CI_FILE = /^tests\/(?!scale\/)(?:.+\.test\.tsx?|e2e\/[^/]+\.spec\.ts)$/;

/** Every failure of the guard over a guide text; `files` answers for the cited test files. */
export function markFailures(markdown: string, files: Files): string[] {
  const failures: string[] = [];
  let fence = false;
  let script = '';
  let onDemand = false;
  markdown.split('\n').forEach((line, i) => {
    const at = `line ${i + 1}`;
    if (/^\s*(`{3,}|~{3,})/.test(line)) fence = !fence;
    if (fence) return;
    const heading = /^### (.*)$/.exec(line);
    if (heading) {
      script = /^(R\d+)\b/.exec(heading[1] as string)?.[1] ?? '';
      onDemand = /^On-demand scripts/.test(heading[1] as string);
    }
    if (!line.startsWith('|') || !line.includes('**Automated:**')) return;
    const row = /^\|\s*(?:\*\*)?(R\d+)\.\d+[a-z]?(?:\*\*)?[^|]*\|/.exec(line)?.[1];
    if (!row) return failures.push(`${at}: a mark outside a step row`);
    if (onDemand || row !== script)
      return failures.push(`${at}: a mark in an on-demand script (${row})`);
    if (row === 'R0') return failures.push(`${at}: R0 is never marked`);
    const refs = automatedMark(line);
    if (!refs)
      return failures.push(`${at}: a mark outside the Expected cell or malformed`);
    for (const { file, title } of refs) {
      if (!CI_FILE.test(file)) failures.push(`${at}: ${file} is not a file CI runs`);
      else if (!files.exists(file)) failures.push(`${at}: ${file} does not exist`);
      else if (!files.read(file).includes(title))
        failures.push(`${at}: "${title}" is not in ${file}`);
    }
  });
  return failures;
}

const real: Files = {
  exists: (file) => existsSync(file),
  read: (file) => readFileSync(file, 'utf8'),
};
const fake = (content: Record<string, string>): Files => ({
  exists: (file) => file in content,
  read: (file) => content[file] ?? '',
});

const guide = (rows: string[], heading = '### R1 — One'): string =>
  [heading, '', '| Step | Action | Expected |', '| --- | --- | --- |', ...rows].join(
    '\n',
  );

describe('the guard of the `**Automated:**` mark (decision 7)', () => {
  const files = fake({
    'tests/a.test.ts': "it('does x', () => {})",
    'tests/e2e/b.spec.ts': "test('does y', () => {})",
    'tests/scale/c.test.ts': "it('does z', () => {})",
  });

  it('accepts a good mark, several marks and a title that is a substring', () => {
    const rows = [
      '| R1.1 | a | **Automated:** `tests/a.test.ts` › "does x". e |',
      '| R1.2 | a | **Automated:** `tests/a.test.ts` › "does"; `tests/e2e/b.spec.ts` › "does y". e |',
    ];
    expect(markFailures(guide(rows), files)).toEqual([]);
  });

  it('fails on a mark that cites a missing file', () => {
    const rows = ['| R1.1 | a | **Automated:** `tests/gone.test.ts` › "x". e |'];
    expect(markFailures(guide(rows), files)).toEqual([
      'line 5: tests/gone.test.ts does not exist',
    ]);
  });

  it('fails on a file CI does not run', () => {
    const rows = [
      '| R1.1 | a | **Automated:** `tests/scale/c.test.ts` › "does z". e |',
      '| R1.2 | a | **Automated:** `scripts/x.mjs` › "x". e |',
    ];
    expect(markFailures(guide(rows), files)).toHaveLength(2);
  });

  it('fails on a title the file does not contain', () => {
    const rows = ['| R1.1 | a | **Automated:** `tests/a.test.ts` › "renamed". e |'];
    expect(markFailures(guide(rows), files)).toEqual([
      'line 5: "renamed" is not in tests/a.test.ts',
    ]);
  });

  it('fails on a mark outside the Expected cell', () => {
    const rows = ['| R1.1 | **Automated:** `tests/a.test.ts` › "does x". | e |'];
    expect(markFailures(guide(rows), files)).toHaveLength(1);
  });

  it('fails on a mark in R0 and in an on-demand script', () => {
    const row = ['| R0.1 | a | **Automated:** `tests/a.test.ts` › "does x". e |'];
    expect(markFailures(guide(row, '### R0 — Smoke'), files)).toHaveLength(1);
    const demand = ['| R1.1 | a | **Automated:** `tests/a.test.ts` › "does x". e |'];
    expect(
      markFailures(guide(demand, '### On-demand scripts (manual)'), files),
    ).toHaveLength(1);
  });

  it('fails on a mark in a row that is not a step row', () => {
    const rows = ['| Notes | a | **Automated:** `tests/a.test.ts` › "does x". e |'];
    expect(markFailures(guide(rows), files)).toHaveLength(1);
  });

  it('docs/TESTING.md: every mark is good', () => {
    expect(markFailures(readFileSync('docs/TESTING.md', 'utf8'), real)).toEqual([]);
  });
});
