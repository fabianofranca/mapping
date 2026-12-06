// @vitest-environment node
// Stage #1390, phase DS2: the closing writes to the DS artifact, and without this rule the Auto
// mode classifier denies `Artifact` and the queue stops. It must not vanish in a cleanup.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('.claude/settings.json', () => {
  it('permissions.allow allows the Artifact tool', () => {
    const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
      permissions?: { allow?: string[] };
    };
    expect(settings.permissions?.allow).toContain('Artifact');
  });

  it('permissions.allow allows archive_session (the successor archives the previous coordinator; FM4)', () => {
    const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
      permissions?: { allow?: string[] };
    };
    expect(settings.permissions?.allow).toContain(
      'mcp__claude-code-remote__archive_session',
    );
  });

  // Via-rapida #3897: the unattended sessions stalled on the Auto-mode classifier for the tester
  // scripts and for the delivery flow's `gh api` writes.
  const allow = (): string[] => {
    const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
      permissions?: { allow?: string[] };
    };
    return settings.permissions?.allow ?? [];
  };

  it('permissions.allow allows the tester scripts and the delivery `gh api` writes, never the PR merge', () => {
    const repo = 'gh api -X %s repos/fabianofranca/mapping/';
    const entries = [
      'node scripts/testing/cloud.mjs:*',
      'node scripts/testing/round-guide.mjs:*',
      'node scripts/testing/fiel.mjs:*',
      'scripts/testing/cloud-up.sh:*',
      `${repo.replace('%s', 'POST')}issues:*`,
      `${repo.replace('%s', 'PUT')}issues/:*`,
      `${repo.replace('%s', 'PATCH')}issues/:*`,
      `${repo.replace('%s', 'POST')}pulls -f:*`,
      `${repo.replace('%s', 'PATCH')}pulls/:*`,
      `${repo.replace('%s', 'POST')}actions/runs/*/rerun-failed-jobs`,
      `${repo.replace('%s', 'POST')}actions/workflows/tester-api.yml/dispatches:*`,
    ].map((e) => `Bash(${e})`);
    expect(allow()).toEqual(expect.arrayContaining(entries));
    const merge =
      'gh api -X PUT repos/fabianofranca/mapping/pulls/12/merge -f merge_method=merge';
    for (const e of allow().filter((x) => x.startsWith('Bash(gh '))) {
      const rule = e.slice('Bash('.length, -1).replace(/:\*$/, '').replace(/\*/g, '.*');
      expect(merge, e).not.toMatch(new RegExp(`^${rule}`));
    }
  });

  // Bug #4454: the Auto mode classifier denied the tester dispatch (rule R23) as it was not allowed.
  it('permissions.allow allows the tester-api.yml dispatch, and no `actions` write beyond it and the rerun', () => {
    const actions = allow().filter((e) => e.includes('/actions/'));
    expect(actions).toContain(
      'Bash(gh api -X POST repos/fabianofranca/mapping/actions/workflows/tester-api.yml/dispatches:*)',
    );
    for (const e of actions)
      expect(e).toMatch(
        /\/actions\/(runs\/\*\/rerun-failed-jobs|workflows\/tester-api\.yml\/dispatches)/,
      );
  });

  it('the tester docs never put `APOIO=` before the command (the allow rule would not match); FLOW "Limits" lists the entries', () => {
    const docs = [
      'docs/TESTING.md',
      'docs/TESTING-NUVEM.md',
      'docs/TESTING-NUVEM-CONSULTA.md',
    ]
      .map((f) => readFileSync(f, 'utf8'))
      .join('\n');
    expect(docs).not.toMatch(/APOIO=\S+ (?:node|bash|\S*scripts\/testing\/)/);
    const flow = readFileSync('docs/FLOW.md', 'utf8');
    const limits = flow.slice(flow.indexOf('**Limits:**')).split('\n')[0] ?? '';
    for (const s of ['scripts/testing/', 'gh api', 'merge endpoint'])
      expect(limits).toContain(s);
  });
});
