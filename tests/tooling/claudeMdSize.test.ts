// AGENTS.md (and its CLAUDE.md symlink) enters the context of every session and every subagent: it stays lean, and the
// delivery process lives in docs/PROCESS.md (stage #1306; moved to AGENTS.md in stage #3442, H1).
// The limit went from 15,000 to 16,000 characters with the purpose and principles text (#5412).
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(path, 'utf8');
const LIMIT = 16000;

describe('lean AGENTS.md', () => {
  it(`has at most ${LIMIT} characters`, () => {
    expect(read('AGENTS.md').length).toBeLessThanOrEqual(LIMIT);
  });

  it('CLAUDE.md is a relative symlink to AGENTS.md with identical content', () => {
    expect(lstatSync('CLAUDE.md').isSymbolicLink()).toBe(true);
    expect(readlinkSync('CLAUDE.md')).toBe('AGENTS.md');
    expect(read('CLAUDE.md')).toBe(read('AGENTS.md'));
  });

  it('points to docs/PROCESS.md at the top and in the workflow summary', () => {
    const agents = read('AGENTS.md');
    const project = agents.slice(
      agents.indexOf('## Project'),
      agents.indexOf('## Stack'),
    );
    expect(project).toContain('docs/PROCESS.md');
    const summary = agents.slice(agents.indexOf('## Workflow (summary)'));
    expect(summary).toContain('docs/PROCESS.md');
  });

  it('docs/PROCESS.md has the moved sections', () => {
    const process = read('docs/PROCESS.md');
    for (const title of ['## Workflow', '## Model use', '## Stages']) {
      expect(process, title).toContain(title);
    }
  });

  it('docs/PROCESS.md has at most 26 thousand bytes and the moved step by step is in docs/FLOW.md (stage #1306, LC2)', () => {
    expect(Buffer.byteLength(read('docs/PROCESS.md'))).toBeLessThanOrEqual(26000);
    const flow = read('docs/FLOW.md');
    for (const title of [
      '## Orchestrator — step by step',
      '## Bug: duplicate search',
      '## Bug: body and evidence',
      '## Bug evidence',
      '## CI and preview',
    ]) {
      expect(flow, title).toContain(title);
    }
    const process = read('docs/PROCESS.md');
    expect(process).not.toContain('git worktree add');
    expect(process).toContain('docs/FLOW.md');
    // each pointer in PROCESS.md points to a title that exists in FLOW.md
    for (const title of [
      'Orchestrator — step by step',
      'Bug: duplicate search',
      'Bug: body and evidence',
      'Bug evidence',
      'CI and preview',
    ]) {
      expect(process, title).toContain(title);
    }
  });
});
