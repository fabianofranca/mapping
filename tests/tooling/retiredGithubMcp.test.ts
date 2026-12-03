// @vitest-environment node
// Stage #3365, phase GH1 (decision 4): the GitHub MCP is retired in cloud sessions, so no workflow text,
// script or hook setting cites it: every GitHub call is its `gh api` REST form. The scan reads the tracked
// files under `docs/`, `.agents/`, `.claude/`, `scripts/` and `examples/workspace/`, plus `AGENTS.md` and
// `README.md`. `changelog/` (history) and `tests/` (where the patterns live) are not scanned.
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ROOTS = ['docs', '.agents', '.claude', 'scripts', 'examples/workspace'];
const FILES = ['AGENTS.md', 'README.md'];

const TOOL_NAMES = [
  'list_issues',
  'issue_read',
  'issue_write',
  'sub_issue_write',
  'get_sub_issues',
  'add_issue_comment',
  'create_pull_request',
  'update_pull_request',
  'merge_pull_request',
  'pull_request_read',
  'actions_list',
  'actions_run_trigger',
  'get_release_by_tag',
];

const PATTERNS: { what: string; re: RegExp }[] = [
  { what: 'the mcp__github__ tool prefix', re: /mcp__github__/ },
  { what: '"GitHub MCP"', re: /GitHub MCP/i },
  ...TOOL_NAMES.map((name) => ({
    what: `the GitHub MCP tool ${name}`,
    re: new RegExp(`\\b${name}\\b`),
  })),
];

function scannedFiles(): string[] {
  const out = spawnSync('git', ['ls-files', '-z', '--', ...ROOTS, ...FILES], {
    maxBuffer: 1 << 28,
  });
  expect(out.status).toBe(0);
  return out.stdout
    .toString('utf8')
    .split('\0')
    .filter((path) => path !== '')
    .filter((path) => {
      try {
        return statSync(path).isFile();
      } catch {
        return false;
      }
    });
}

describe('the retired GitHub MCP (#3365, decision 4)', () => {
  it('scans the workflow files', () => {
    const files = scannedFiles();
    for (const path of [
      'docs/FLOW.md',
      'docs/TESTING-NUVEM.md',
      'scripts/ci/contextGuard.mjs',
      '.claude/settings.json',
      'AGENTS.md',
      'README.md',
    ])
      expect(files, path).toContain(path);
    expect(files).not.toContain('changelog/2026-12-03-portable-flow.md');
  });

  it('no tracked workflow file cites the GitHub MCP server or its tools', () => {
    const found: string[] = [];
    for (const path of scannedFiles()) {
      const lines = readFileSync(path, 'utf8').split('\n');
      lines.forEach((line, index) => {
        for (const { what, re } of PATTERNS)
          if (re.test(line)) found.push(`${path}:${index + 1}: ${what}`);
      });
    }
    expect(found, 'use `gh api` (REST) instead').toEqual([]);
  });
});
