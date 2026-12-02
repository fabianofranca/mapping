// Phase RP5 (stage #3404, sub-issue #3529): the `implementar-fila` adapter for
// runner jobs. Checks that the coordinator skill, `docs/FLOW.md` and
// `docs/PROCESS.md` state the rules of decisions 2-6, 8, 9, 14-16, 19, 22 and 23
// of #3404: the runner path for a pinned row's `phase`/`fix`, the board writes
// the coordinator does for runners, the notice handling, the pin command, the
// local reconcile and the reviewer after the merge.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

const SKILL = '.agents/skills/implementar-fila/SKILL.md';

/** The text of a `## <heading>` section, up to the next `## `. */
function section(md: string, heading: string): string {
  const marker = `\n## ${heading}\n`;
  const idx = md.indexOf(marker);
  if (idx === -1) return '';
  const start = idx + marker.length;
  const next = md.indexOf('\n## ', start);
  return next === -1 ? md.slice(start) : md.slice(start, next);
}

/** The text of a `### <heading>` subsection, up to the next `## ` or `### `. */
function subsection(md: string, heading: string): string {
  const marker = `\n### ${heading}\n`;
  const idx = md.indexOf(marker);
  if (idx === -1) return '';
  const start = idx + marker.length;
  const rest = md.slice(start);
  const next = rest.search(/\n##+ /);
  return next === -1 ? rest : rest.slice(0, next);
}

/** The runner-jobs step of "3. Per stage": from its marker to the tester step. */
function runnerStep(md: string): string {
  const perStage = section(md, '3. Per stage');
  const start = perStage.indexOf('2c. **Runner jobs');
  if (start === -1) return '';
  const end = perStage.indexOf('\n3. **Tester.**', start);
  return end === -1 ? perStage.slice(start) : perStage.slice(start, end);
}

/** True when every needle appears in the text, in the given order. */
function inOrder(text: string, needles: string[]): boolean {
  let from = 0;
  for (const needle of needles) {
    const at = text.indexOf(needle, from);
    if (at === -1) return false;
    from = at + needle.length;
  }
  return true;
}

describe('RP5 (#3529): runner path of the implementar-fila skill', () => {
  const md = read(SKILL);
  const step = runnerStep(md);

  it('has a runner-jobs step in "3. Per stage"', () => {
    expect(step).not.toBe('');
  });

  it('sends only the phase and fix jobs of a pinned row to runners and keeps every other job on Claude', () => {
    expect(step).toContain('toolPin');
    expect(step).toContain('routing.job_kinds');
    expect(step).toMatch(/only (its|the) `phase` and `fix` jobs/);
    for (const kind of ['epic_init', 'sync_main', 'tester', 'retest', 'closing']) {
      expect(step).toContain(`\`${kind}\``);
    }
    expect(step).toMatch(/stay (on|with) Claude/);
  });

  it('follows the order of decision 15: reconcile and push, brief, spawn-session, claim', () => {
    expect(
      inOrder(step, [
        'painel.py reconcile',
        'painel.py push',
        'painel.py brief',
        '`spawn-session`',
        'painel.py claim',
      ]),
    ).toBe(true);
    expect(step).toContain('--mapping-dir');
    expect(step).toContain('--runner <the runner');
  });

  it('creates the runner on Sonnet with no effort override, the brief environment and source and no extra_allowed_tools', () => {
    expect(step).toMatch(/Sonnet/);
    expect(step).toMatch(/no `effort`/);
    expect(step).toContain('runner_environment');
    expect(step).toContain('runner_source');
    expect(step).toContain('environment_id');
    expect(step).toContain('source_url');
    expect(step).toMatch(/no `extra_allowed_tools`/);
    expect(step).toContain('docs/WORKER-PROTOCOL.md');
    expect(step).toContain('`Direction:`');
    expect(step).toContain('`Resume:`');
  });

  it('claims with the runner session id and never lets the runner attach the queue store', () => {
    expect(step).toMatch(/runner'?s session id/);
    expect(step).toMatch(/never attaches? the queue store/);
  });

  it('names environment_id and source_url in the spawn-session row of the harness mapping', () => {
    const row = md.split('\n').find((l) => l.startsWith('| `spawn-session`')) ?? '';
    expect(row).toContain('environment_id');
    expect(row).toContain('source_url');
    expect(row).toMatch(/runner/);
  });

  it('writes claim, heartbeat and emit for a runner job and lets reconcile apply the event', () => {
    expect(step).toContain('painel.py emit');
    expect(step).toContain('painel.py heartbeat');
    expect(step).toMatch(/only runner jobs go through the board/i);
    expect(step).toMatch(/does not write `phase`/);
    expect(step).toMatch(/clean,? pushed store/);
  });

  it('processes the outcome notice in order: push pending writes, emit, reconcile and push, sinal, then archive', () => {
    const notice = step.slice(step.indexOf('On the outcome notice'));
    expect(
      inOrder(notice, [
        'painel.py push',
        'painel.py emit',
        '`reconcile` and `push`',
        '`sinal',
        '`archive-session`',
      ]),
    ).toBe(true);
    expect(notice).toMatch(/clean, pushed store checkout/);
  });

  it('archives a runner whose claim failed after the spawn', () => {
    expect(step).toMatch(
      /`claim` that fails after the spawn[^.]*archives that just-created runner/,
    );
  });

  it('handles the outcome notice: emit, sessions, sinal, cost and archive', () => {
    expect(step).toContain('Runner <job-id>:');
    expect(step).toContain('--outcome done|failed|handoff');
    expect(step).toContain('--usage');
    expect(step).toContain('kind=fase');
    expect(step).toContain('kind=correção');
    for (const key of ['ci', 'cr', 'crFix']) {
      expect(step).toContain(key);
    }
    expect(step).toMatch(/archive/);
    expect(step).toMatch(/after (it )?read(s|ing) (its|the) outcome notice/);
  });

  it('retries a failed runner with the Direction line and hands off with the Resume line', () => {
    expect(step).toMatch(/`failed`/);
    expect(step).toMatch(/max_attempts/);
    expect(step).toContain('`falhou`');
    expect(step).toMatch(/Opus diagnosis/);
    expect(step).toMatch(/`handoff`/);
    expect(step).toMatch(/successor runner/);
  });

  it('treats a dead runner like a dead phase: one new runner, the second expiry is esperando dono', () => {
    expect(step).toMatch(/dead runner/i);
    expect(step).toMatch(/without an outcome notice/);
    expect(step).toMatch(/second expiry/);
    expect(step).toContain('`esperando dono`');
  });

  it('holds a blocked runner for the owner and retries nothing around it', () => {
    expect(step).toMatch(/blocked runner/i);
    expect(step).toContain('github write refused');
    expect(step).toMatch(/nothing is retried/);
    expect(step).toContain('notify-owner');
  });

  it('turns an audit failure into esperando dono with no automatic retry, and a sign-in failure too', () => {
    expect(step).toMatch(/audit: <reason>|audit failed/);
    expect(step).toMatch(/no automatic retry/);
    expect(step).toContain('sign-in failed');
  });

  it('reports a re-encrypted token without pushing it', () => {
    expect(step).toMatch(/token re-encrypted/);
    expect(step).toMatch(/never (pushed|pushes)|never push/);
  });
});

describe('RP5 (#3529): closing, hourly check and merge', () => {
  const md = read(SKILL);

  it('writes review=pending or review=closing at the closing from the risk triggers', () => {
    const closing = section(md, '3. Per stage');
    expect(closing).toContain('review=pending');
    expect(closing).toContain('review=closing');
    expect(closing).toContain('`nenhum gatilho`');
  });

  it('renews the lease of working and blocked runners and runs the local reconcile at the hourly check', () => {
    const checks = md.slice(md.indexOf('**Fallback checks:**'));
    expect(checks).toMatch(/painel\.py heartbeat/);
    expect(checks).toMatch(/`working` or `blocked`/);
    expect(checks).toMatch(/painel\.py reconcile/);
  });

  it('creates the per-epic reviewer after the merge for review=pending and archives it on its notice', () => {
    const merge = section(md, 'Merge');
    expect(merge).toContain('review=pending');
    expect(merge).toContain('docs/FLOW.md');
    expect(merge).toContain('For the per-epic CR reviewer');
    expect(merge).toMatch(/Sonnet/);
    expect(merge).toMatch(/queue coordinator'?s (own )?id/);
    expect(merge).toContain('step 8');
    expect(merge).toContain('review=done');
    expect(merge).toMatch(/archive/);
    expect(merge).toContain('cr-epic');
    expect(merge).toMatch(/code_review` job is never claimed or emitted/);
  });
});

describe('RP5 (#3529): pin command', () => {
  const md = read(SKILL);
  const changes = section(md, 'Queue changes during the run');

  it('parses pin #<n> <tool> and unpin #<n> from the owner own message only', () => {
    expect(changes).toContain('pin #<n> <tool>');
    expect(changes).toContain('unpin #<n>');
    expect(changes).toMatch(/owner'?s own message/);
    expect(changes).toMatch(/never a (message )?relayed/);
  });

  it('runs painel.py pin in the cycle apply and applies it from the next phase or fix job', () => {
    expect(changes).toContain('painel.py pin');
    expect(changes).toContain('apply');
    expect(changes).toMatch(/next `phase` or `fix` job/);
    expect(changes).toMatch(/running Claude phase is not moved/);
    expect(changes).toMatch(/--clear/);
  });
});

describe('RP5 (#3529): Panel › Job board (multi-tool)', () => {
  const md = read(SKILL);
  const board = subsection(md, 'Job board (multi-tool)');

  it('has the subsection', () => {
    expect(board).not.toBe('');
  });

  it('turns the board on only for runner jobs and keeps every Claude job on direct writes', () => {
    expect(board).toContain('job_board: "on"');
    expect(board).toMatch(/only runner jobs go through the board/i);
    expect(board).toMatch(/runner never attaches the queue store/);
  });

  it('runs reconcile only in the coordinator, with the push paths and the reset loop of decision 15', () => {
    expect(board).toContain('painel.py reconcile');
    expect(board).toContain('--mapping-dir');
    expect(board).toContain('--paths state,jobs,leases,events,README.md');
    expect(board).toContain('git -C <store> fetch');
    expect(board).toContain('reset --hard origin/main');
    expect(board).toMatch(/up to 3 times/);
    expect(board).toMatch(/notifies the owner/);
  });

  it('documents brief and emit --usage', () => {
    expect(board).toContain('painel.py brief');
    expect(board).toContain('emit --usage');
    expect(board).toContain('--review high');
  });

  it('lists the prerequisites of decision 23 and the owner go', () => {
    expect(board).toContain('reconcile.yml');
    expect(board).toContain('lease_ttl_minutes: 200');
    expect(board).toMatch(/throwaway runner job/);
    expect(board).toMatch(/config-check/);
    expect(board).toMatch(/owner'?s explicit go/);
  });

  it('states the pilot rules of decision 22', () => {
    expect(board).toContain('#3396');
    expect(board).toContain('--review high');
    expect(board).toMatch(/pilot issue/);
  });
});

describe('RP5 (#3529): docs/FLOW.md and docs/PROCESS.md', () => {
  it('FLOW "Code review": the queue reviews its own epics right after the merge and the nightly run skips them', () => {
    const flow = section(read('docs/FLOW.md'), 'Code review');
    expect(flow).toContain('review=pending');
    expect(flow).toContain('`nenhum gatilho`');
    expect(flow).toMatch(/right after the merge/);
    expect(flow).toContain('cr-epic');
    expect(flow).toMatch(/nightly/);
    expect(flow).toMatch(
      /replaces the nightly coordinator's session id in `session_id` and in the `Coordinator:` line/,
    );
  });

  it('FLOW: the reviewer block and the schedule prompt do not change (still the single copy)', () => {
    const flow = read('docs/FLOW.md');
    const blocks = flow.match(
      /You are the per-epic CR reviewer of the fabianofranca\/mapping repository/g,
    );
    expect(blocks).toHaveLength(1);
  });

  it('PROCESS "Automated flow": a stage pinned to the second harness sends its phase and fix jobs to runners', () => {
    const process = read('docs/PROCESS.md');
    expect(process).toContain('docs/WORKER-PROTOCOL.md');
    expect(process).toMatch(/second harness/);
    expect(process).toMatch(/`phase` and `fix` jobs/);
    expect(process).toMatch(/Claude keeps coordination, GitHub writes and review/);
  });

  it('PROCESS "Code review": the queue reviews its own epics after the merge', () => {
    const process = read('docs/PROCESS.md');
    const at = process.indexOf('- **Code review**');
    expect(at).toBeGreaterThan(-1);
    const bullet = process.slice(at, process.indexOf('\n', at));
    expect(bullet).toMatch(/queue reviews its own epics after the merge/);
  });

  it('adds the RP5 item to the changelog', () => {
    const log = read('changelog/2026-12-02-runner-protocol.md');
    expect(log).toMatch(/\(RP5\)/);
    expect(log).toContain('implementar-fila');
  });
});
