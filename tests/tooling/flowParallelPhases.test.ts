// @vitest-environment node
// Phase PP5 (stage #3536): `docs/FLOW.md` ("Orchestrator — step by step" and item 6 of "For the phase session") carries the rules
// for phases that run in parallel. The generated-file list comes from a real run of `painel.py phase-plan --help`.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SCRIPT = '.agents/skills/implementar-fila/painel/painel.py';
const FLOW = readFileSync('docs/FLOW.md', 'utf8');

/** The text of a `## <title>` section (up to the next `## `). */
function section(doc: string, title: string): string {
  const lines = doc.split('\n');
  const start = lines.findIndex((l) => l === `## ${title}`);
  if (start < 0) throw new Error(`no section "${title}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** Item 6 of "For the phase session" (up to item 7). */
function itemSix(): string {
  const text = section(FLOW, 'For the phase session');
  const start = text.indexOf('\n6. ');
  const end = text.indexOf('\n7. ', start);
  if (start < 0 || end < 0) throw new Error('no item 6');
  return text.slice(start, end);
}

describe('FLOW: orchestrator step by step', () => {
  const orch = section(FLOW, 'Orchestrator — step by step');

  it('creates the epic records in its first commit and opens the epic PR right away', () => {
    expect(orch).toContain('`changelog/<name>.md`');
    expect(orch).toContain('`docs/design-system/<name>.md`');
    expect(orch).toMatch(/first commit on `epic\/<name>`/);
    expect(orch).toMatch(/opens the epic PR to `main` right away/);
  });

  it('runs each phase once its After are merged, up to the phase slots', () => {
    expect(orch).toContain('`**After:**`');
    expect(orch).toMatch(
      /runs each phase once the phases in its `\*\*After:\*\*` line are merged into the epic, up to the phase slots/,
    );
    expect(orch).not.toContain('for each phase, in order');
    expect(orch).not.toContain('only moves on to the next phase after the previous one');
  });

  it('runs the hook sync once per batch of phases', () => {
    expect(orch).toMatch(/once per batch of phases/);
  });

  it('creates the tester only after every phase is merged', () => {
    expect(orch).not.toContain('after the last phase, finds');
    expect(orch).toMatch(
      /after every phase is merged .*finds the "Mapping - testes" environment/,
    );
  });
});

describe('FLOW: item 6 of "For the phase session"', () => {
  const item = itemSix();

  it('checks that the epic is an ancestor before the merge and merges it when it moved (never rebase)', () => {
    expect(item).toContain('git merge-base --is-ancestor origin/epic/<name> HEAD');
    expect(item).toContain('git fetch --depth=500 origin epic/<name>');
    expect(item).toContain('git merge origin/epic/<name>');
    expect(item).toMatch(/never rebase/);
    expect(item).toMatch(/restart the \*\*CI wait\*\*/);
  });

  it('carries the conflict rules between parallel phases', () => {
    expect(item).toMatch(/keep both additions/);
    expect(item).toMatch(/missing After/);
    expect(item).toMatch(/Decisions made/);
  });

  it('lists every REGENERATED path of painel.py with its generator command', () => {
    const help = spawnSync('python3', [SCRIPT, 'phase-plan', '--help'], {
      encoding: 'utf8',
    });
    expect(help.error).toBeUndefined();
    expect(help.status).toBe(0);
    const paths = help.stdout
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^(public|examples)\/\S+$/.test(l));
    expect(paths.length).toBeGreaterThanOrEqual(6);
    for (const p of paths) expect(item).toContain(`\`${p}\``);
    for (const cmd of [
      'npm run build:guide',
      'npm run build:example',
      'npm run build:proposal-components',
      'npm run build:suggestions-kotlin',
      'npm run build:material3-zip',
      'UPDATE_EXAMPLES=1 npx vitest run tests/examples/proposalExample.test.ts',
    ]) {
      expect(item).toContain(cmd);
    }
  });
});
