// @vitest-environment node
// Guard against design-tool names (decision 8 of stage #3816): the core, the docs and the
// examples say "a design tool" and use neutral example values. This test walks the versioned
// text files and fails, with `path:line` and the fix, on a line that names a design tool, unless
// the file, the folder or the line is in `tests/tooling/designToolAllowlist.ts` (only the
// signature extractor's reader is an exception, decision 2).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DESIGN_TOOL_LINES,
  DESIGN_TOOL_PATHS,
  DESIGN_TOOL_SKIPPED,
  type LineException,
  type PathException,
} from './designToolAllowlist';

const ROOT = resolve(__dirname, '../..');

/** The text kinds the repository versions (its own copy of the Portuguese guard's list). */
const TEXT_FILE =
  /\.(ts|tsx|mts|cts|js|mjs|cjs|md|json|html|yml|yaml|sh|py|css|txt|kt|swift|svg|toml)$/;

/** Names that count anywhere in a word (`extractFigma`, `checkout-figma`). */
const SUBSTRING_NAMES = /figma|penpot|zeplin|invision/i;
/** Names that count as whole words only (`frame` and `canvas` are not names). */
const WHOLE_WORD_NAMES = /(?<![\p{L}\p{N}])(?:framer|canva|adobe xd)(?![\p{L}\p{N}])/iu;

const FIX =
  "write 'a design tool' or a neutral value (`design-tool`); for the signature extractor's " +
  'reader, add an exception with the reason in tests/tooling/designToolAllowlist.ts';

export interface GuardFile {
  readonly path: string;
  readonly content: string;
}

export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

export interface ScanOptions {
  readonly paths: readonly PathException[];
  readonly lines: readonly LineException[];
}

export interface ScanResult {
  readonly findings: readonly Finding[];
  readonly usedPaths: ReadonlySet<PathException>;
  readonly usedLines: ReadonlySet<LineException>;
}

export function namesDesignTool(line: string): boolean {
  return SUBSTRING_NAMES.test(line) || WHOLE_WORD_NAMES.test(line);
}

const matchesPath = (path: string, rule: string): boolean =>
  rule.endsWith('/') ? path.startsWith(rule) : path === rule;

export function scanDesignTools(
  files: readonly GuardFile[],
  options: ScanOptions,
): ScanResult {
  const findings: Finding[] = [];
  const usedPaths = new Set<PathException>();
  const usedLines = new Set<LineException>();
  for (const file of files) {
    const whole = options.paths.find((e) => matchesPath(file.path, e.path));
    if (whole) {
      if (file.content.split('\n').some(namesDesignTool)) usedPaths.add(whole);
      continue;
    }
    const rules = options.lines.filter((l) => matchesPath(file.path, l.path));
    file.content.split('\n').forEach((text, i) => {
      if (!namesDesignTool(text)) return;
      const rule = rules.find((l) => l.pattern.test(text));
      if (rule) usedLines.add(rule);
      else
        findings.push({ path: file.path, line: i + 1, text: text.trim().slice(0, 120) });
    });
  }
  return { findings, usedPaths, usedLines };
}

const isSkipped = (path: string): boolean =>
  DESIGN_TOOL_SKIPPED.some((s) => matchesPath(path, s.path));

function trackedFiles(): string[] {
  const out = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 28 });
  return out.stdout
    .toString('utf8')
    .split('\0')
    .filter((p) => p !== '' && TEXT_FILE.test(p) && !isSkipped(p));
}

function readTracked(): GuardFile[] {
  const files: GuardFile[] = [];
  for (const path of trackedFiles()) {
    try {
      files.push({ path, content: readFileSync(resolve(ROOT, path), 'utf8') });
    } catch {
      // a deleted file or a symlink to a folder: nothing to scan
    }
  }
  return files;
}

describe('design-tool guard (decision 8 of stage #3816)', () => {
  const files = readTracked();
  const result = scanDesignTools(files, {
    paths: DESIGN_TOOL_PATHS,
    lines: DESIGN_TOOL_LINES,
  });

  it('no versioned text file names a design tool outside the exception list', () => {
    const shown = result.findings.map((f) => `${f.path}:${f.line}: ${f.text}`).join('\n');
    expect(
      shown === '' ? '' : `${result.findings.length} line(s); ${FIX}.\n${shown}`,
    ).toBe('');
  });

  it('every exception has a reason, a scanned file and exempts something', () => {
    const tracked = new Set(files.map((f) => f.path));
    const problems: string[] = [];
    for (const e of [
      ...DESIGN_TOOL_SKIPPED,
      ...DESIGN_TOOL_PATHS,
      ...DESIGN_TOOL_LINES,
    ]) {
      if (e.reason.trim().length < 15) problems.push(`${e.path}: reason too short`);
    }
    for (const e of DESIGN_TOOL_SKIPPED) {
      if (!spawnSync('git', ['ls-files', '--', e.path], { cwd: ROOT }).stdout.length)
        problems.push(`skipped ${e.path}: no versioned file`);
    }
    for (const e of DESIGN_TOOL_PATHS) {
      if (!result.usedPaths.has(e)) problems.push(`path ${e.path}: exempts nothing`);
    }
    for (const e of DESIGN_TOOL_LINES) {
      if (![...tracked].some((p) => matchesPath(p, e.path)))
        problems.push(`line ${e.path}: no scanned file`);
      else if (!result.usedLines.has(e))
        problems.push(`line ${e.path} ${e.pattern}: exempts nothing`);
    }
    expect(problems).toEqual([]);
  });
});

describe('scanDesignTools', () => {
  const none: ScanOptions = { paths: [], lines: [] };
  const file = (path: string, content: string): GuardFile => ({ path, content });

  it('reports a mention with path and line', () => {
    const r = scanDesignTools([file('docs/a.md', 'ok\nexport from Figma\nok')], none);
    expect(r.findings).toEqual([
      { path: 'docs/a.md', line: 2, text: 'export from Figma' },
    ]);
  });

  it('counts a substring name inside a word, case-insensitively', () => {
    const r = scanDesignTools(
      [file('src/a.ts', 'extractFigma(); const id = "checkout-PENPOT"; zeplin invision')],
      none,
    );
    expect(r.findings).toHaveLength(1);
    expect(namesDesignTool('extractFigma')).toBe(true);
    expect(namesDesignTool('ZEPLIN')).toBe(true);
    expect(namesDesignTool('invisionapp')).toBe(true);
  });

  it('counts framer, canva and adobe xd as whole words only', () => {
    expect(namesDesignTool('Framer export')).toBe(true);
    expect(namesDesignTool('open Canva')).toBe(true);
    expect(namesDesignTool('an Adobe XD file')).toBe(true);
    expect(namesDesignTool('the canvas and a frame')).toBe(false);
    expect(namesDesignTool('canvases, framers')).toBe(false);
  });

  it('lets a line exception exempt only the lines it matches', () => {
    const rule: LineException = {
      path: 'docs/a.md',
      pattern: /^node tools\/x figma /,
      reason: 'the extractor reader command',
    };
    const r = scanDesignTools(
      [file('docs/a.md', 'node tools/x figma --file a\nfigma again')],
      { paths: [], lines: [rule] },
    );
    expect(r.findings.map((f) => f.line)).toEqual([2]);
    expect(r.usedLines.has(rule)).toBe(true);
  });

  it('lets a path exception exempt a whole folder', () => {
    const rule: PathException = { path: 'signature/', reason: 'the extractor folder' };
    const r = scanDesignTools(
      [file('signature/figma/reader.ts', 'figma'), file('mcp/a.ts', 'ok')],
      { paths: [rule], lines: [] },
    );
    expect(r.findings).toEqual([]);
    expect(r.usedPaths.has(rule)).toBe(true);
  });

  it('leaves an exception that exempts nothing unused', () => {
    const path: PathException = { path: 'signature/', reason: 'the extractor folder' };
    const line: LineException = {
      path: 'docs/a.md',
      pattern: /figma/,
      reason: 'the extractor line',
    };
    const r = scanDesignTools([file('signature/a.ts', 'ok'), file('docs/a.md', 'ok')], {
      paths: [path],
      lines: [line],
    });
    expect(r.usedPaths.has(path)).toBe(false);
    expect(r.usedLines.has(line)).toBe(false);
  });
});
