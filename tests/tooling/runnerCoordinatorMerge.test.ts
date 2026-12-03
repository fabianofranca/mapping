// @vitest-environment node
// Stage #3737, phases QR1 and QR2 (decisions 4 to 8): the runner never calls the merge endpoint;
// the coordinator merges its PR into the epic at the `ci green` notice (QR2, `implementar-fila`),
// and the runner waits for it (step 11, QR1) and ends with `merge not done: PR <n>` after 90 min.
// Text-only test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between, section } from '../support/textSlice';

const skill = readFileSync('.agents/skills/queue-runner/SKILL.md', 'utf8');
const protocol = readFileSync('docs/WORKER-PROTOCOL.md', 'utf8');

const step10 = between(skill, '### 10. CI wait', '### 11. ');
const step11 = between(skill, '### 11. ', '### 12. ');
const outcomes = section(skill, '## Outcomes');
const never = section(skill, '## What this session never does');
const description = skill.match(/^description: (.*)$/m)?.[1] ?? '';

/** The body of one `##` section of the protocol, up to the next `##` heading. */
function protocolSection(name: string): string {
  return section(protocol, `## ${name}`);
}

const roles = protocolSection('Roles');
const runnerSteps = protocolSection('Runner steps');
const failure = protocolSection('Failure, retry and handoff');
const step11Protocol = runnerSteps.split('\n').find((l) => /^11\. /.test(l)) ?? '';
const step10Protocol = runnerSteps.split('\n').find((l) => /^10\. /.test(l)) ?? '';

describe('stage #3737 — the queue-runner skill has no merge call', () => {
  it('has no merge endpoint call or merge_method anywhere', () => {
    expect(skill).not.toMatch(/\/merge -X PUT/);
    expect(skill).not.toContain('merge_method');
  });

  it('the description says the merge wait (the coordinator merges), not the merge', () => {
    expect(description).toContain(
      'the CI wait, the merge wait (the coordinator merges) and the outcome notice',
    );
    expect(description).not.toMatch(/the CI wait, the merge and/);
  });

  it('"What this session never does" lists the merge of a PR, even on a conflict', () => {
    expect(never).toMatch(/Merge a PR/);
    expect(never).toContain('`pulls/<n>/merge`');
    expect(never).toMatch(/even on a conflict/);
  });
});

describe('stage #3737 — step 11 is the merge wait', () => {
  it('step 10 sends ci green and goes to step 11', () => {
    expect(step10).toContain('go to step 11');
  });

  it('is headed "Merge wait and sub-issue" and says the runner never calls the merge endpoint', () => {
    expect(step11).toContain('### 11. Merge wait and sub-issue');
    expect(step11).toMatch(/The runner never calls the merge endpoint/);
    expect(step11).toContain('the coordinator merges');
  });

  it('wakes at 4 min then every 8 min and reads merged and mergeable_state', () => {
    expect(step11).toContain('`schedule-wakeup`');
    expect(step11).toMatch(/4 min later/);
    expect(step11).toMatch(/every 8 min/);
    expect(step11).toContain(
      "gh api repos/fabianofranca/mapping/pulls/<n> --jq '[.merged, .state, .mergeable_state] | @tsv'",
    );
    expect(step11).toContain('`merged`');
    expect(step11).toContain('`mergeable_state`');
  });

  it('a PR closed without merge ends failed at once; an unknown state is read again', () => {
    expect(step11).toMatch(/`state` `closed` with `merged` false/);
    expect(step11).toContain('`PR closed without merge: PR <n>`');
    expect(step11).toMatch(/does not wait for the 90 min/);
    expect(step11).toMatch(/`unknown`[^\n]*(again|re-?read)[^\n]*(minute|up to 3)/);
  });

  it('merged ticks and closes the sub-issue, then the outcome done', () => {
    expect(step11).toContain('`## Checklist`');
    expect(step11).toContain('state_reason=completed');
    expect(step11).toContain('**Testador**');
    expect(step11).toMatch(/outcome `done`/);
  });

  it('dirty brings the epic in and goes back to the CI wait', () => {
    expect(step11).toContain('`dirty`');
    expect(step11).toContain('git merge origin/<epic>');
    expect(step11).toMatch(/never rebase/);
    expect(step11).toMatch(/back to the CI wait of step 10/);
  });

  it('re-sends ci green at 30 min and ends failed with merge not done at 90 min', () => {
    expect(step11).toMatch(/30 min after the `ci green` notice/);
    expect(step11).toMatch(/re-send `ci green` once/);
    expect(step11).toMatch(/90 min after it/);
    expect(step11).toContain('`failed`');
    expect(step11).toContain('`merge not done: PR <n>`');
    expect(step11).toMatch(/push nothing new/);
  });

  it('brings no handoff during the merge wait', () => {
    expect(step11).toMatch(/no handoff/);
    expect(step11).toContain('`budget.max_session_hours`');
  });
});

describe('stage #3737 — review findings: the clock and the re-send stay consistent with the merge wait', () => {
  it('the step 10 clock line and the handoff outcome exclude the merge wait', () => {
    const clockLine = step10.split('\n').find((l) => /max_session_hours/.test(l)) ?? '';
    expect(clockLine).toContain('except in the merge wait of step 11');
    const handoff = outcomes.split('\n').find((l) => /\*\*`handoff`\*\*/.test(l)) ?? '';
    expect(handoff).toContain('except in the merge wait of step 11');
  });

  it('the protocol context budget excludes the merge wait from the handoff', () => {
    expect(protocolSection('Context budget')).toMatch(
      /`max_session_hours: 3`: then a handoff, except in the merge wait/,
    );
  });

  it('the 30 min re-send of ci green is its own notice with a single retry and no sub-issue comment', () => {
    expect(step11).toMatch(/separate notice with its own single retry/);
    expect(step11).toMatch(/not commented on the sub-issue/);
  });
});

describe('stage #3737 — outcomes name the coordinator merge', () => {
  it('the failed notes gain PR closed without merge: PR <n>', () => {
    expect(outcomes).toContain('`PR closed without merge: PR <n>`');
  });

  it('done is merged into the epic by the coordinator, the sub-issue closed by the runner', () => {
    expect(outcomes).toMatch(/merged into the epic by the coordinator/);
    expect(outcomes).toMatch(/sub-issue (is )?closed by the runner/);
  });

  it('the failed notes gain merge not done: PR <n>', () => {
    expect(outcomes).toContain('`merge not done: PR <n>`');
  });
});

describe('stage #3737 — the worker protocol says the same', () => {
  it('Roles: the coordinator merges the runner PR at ci green; the runner does every other GitHub write', () => {
    expect(roles).toMatch(
      /merges the runner's PR into the epic at its `ci green` notice/,
    );
    expect(roles).toMatch(/every other GitHub write/);
    expect(roles).not.toMatch(/merge into the epic and the sub-issue/);
  });

  it('Runner steps 10 and 11: ci green leads to the merge wait; the runner never merges', () => {
    expect(step10Protocol).toContain('`ci green`');
    expect(step11Protocol).toMatch(/never calls the merge endpoint/);
    expect(step11Protocol).toContain('coordinator');
    expect(step11Protocol).toContain('`merged`');
    expect(step11Protocol).toContain('`mergeable_state`');
    expect(step11Protocol).toMatch(/90 min/);
    expect(step11Protocol).toContain('`merge not done: PR <n>`');
    expect(step11Protocol).toMatch(/no handoff/);
  });

  it('Runner step 11: a closed, unmerged PR ends failed at once', () => {
    expect(step11Protocol).toMatch(/closed without a merge/);
    expect(step11Protocol).toContain('`PR closed without merge: PR <n>`');
  });

  it('Failure, retry and handoff: the merge not done path (decision 6)', () => {
    expect(failure).toContain('`merge not done: PR <n>`');
    expect(failure).toMatch(/merges (it|the PR)/);
    expect(failure).toMatch(/closes the sub-issue/);
    expect(failure).toMatch(/emits `done`/);
    expect(failure).toMatch(/no attempt is counted/);
  });
});

// Phase QR2 (decisions 4, 6, 7 and 8, coordinator side): `implementar-fila` › "3. Per stage".
const queueSkill = readFileSync('.agents/skills/implementar-fila/SKILL.md', 'utf8');
const processDoc = readFileSync('docs/PROCESS.md', 'utf8');
const perStage = section(queueSkill, '## 3. Per stage');
const step2c = between(perStage, '2c. **Runner jobs**', '\n3. ');
const bullet = (name: string): string =>
  step2c.split('\n').find((l) => l.startsWith(`- **${name}`)) ?? '';
const notices = bullet('Notices');
const failedBullet = bullet('`failed`');
const fallback =
  queueSkill
    .split('\n')
    .find((l) => l.startsWith('- **Green runner PR of an overdue runner')) ?? '';

describe('stage #3737 QR2 — step 2c Notices: the coordinator merges at ci green (decision 4)', () => {
  it('reads the PR by the Reading CI and its mergeable_state on the head commit', () => {
    expect(notices).toContain('`ci green`');
    expect(notices).toContain('**Reading CI**');
    expect(notices).toContain('`mergeable_state`');
    expect(notices).toMatch(/head commit/);
  });

  it('merges green and mergeable in the same turn, merge or squash after a fetch, with the log line and ciWait', () => {
    expect(notices).toMatch(/merges it in the same turn/);
    expect(notices).toContain('merge_method=merge');
    expect(notices).toContain('squash');
    expect(notices).toContain('WIP <código>: passagem por contexto');
    expect(notices).toContain('git fetch origin <runner branch>');
    expect(notices).toContain('<code>: PR #<n> merged (runner job <job-id>)');
    expect(notices).toContain("row '#n' childAt=now ciWait=");
  });

  it('still running goes to the PR that waits for the coordinator; red or dirty leaves the PR to the runner', () => {
    expect(notices).toContain('PR that waits for the coordinator');
    expect(notices).toMatch(/red or `dirty`[^.]*no merge/i);
    expect(notices).toMatch(/stays the runner's/);
  });

  it('started and pr <n> stay only row childAt=now, and no phase, pr or stage is written', () => {
    expect(notices).toMatch(/`started` and `pr <n>`[^.]*only `row '#n' childAt=now`/);
    expect(notices).toMatch(/no `phase`, `pr` or `stage`/);
  });

  it('refers to the squash rule of step 2 by name instead of copying it', () => {
    expect(notices).toMatch(/When the phase notifies/);
    expect(notices).not.toContain('git log --format=%s origin/epic');
  });
});

describe('stage #3737 QR2 — transition (decision 8)', () => {
  it('merges at ci green only a runner created after the epic merged into main', () => {
    expect(notices).toMatch(/created after[^.]*merge[^.]*into `main`/);
    expect(notices).toContain('`created_at`');
    expect(notices).toMatch(/older runner[^.]*merges its own PR/);
  });
});

describe('stage #3737 QR2 — merge not done at the coordinator (decision 6)', () => {
  it('merges a green and mergeable PR, ticks and closes the sub-issue, emits done with the note', () => {
    expect(failedBullet).toContain('`merge not done: PR <n>`');
    expect(failedBullet).toContain('**Reading CI**');
    expect(failedBullet).toContain('`## Checklist`');
    expect(failedBullet).toMatch(/closes (it|the sub-issue)/);
    expect(failedBullet).toContain('--outcome done --pr <n>');
    expect(failedBullet).toContain(
      "merged by the coordinator after the runner's merge wait",
    );
    expect(failedBullet).toMatch(/no attempt is counted/);
  });

  it('otherwise the usual failed, and a PR closed without merge is the usual failed too', () => {
    expect(failedBullet).toMatch(/otherwise[^.]*usual `failed`/i);
    expect(failedBullet).toContain('`PR closed without merge: PR <n>`');
  });
});

describe('stage #3737 QR2 — the hourly check (decision 7)', () => {
  it("finds an overdue runner's open PR by head runner/<job-id> and merges it when green and mergeable", () => {
    expect(fallback).not.toBe('');
    expect(fallback).toContain('overdue');
    expect(fallback).toContain(
      "gh api -X GET 'repos/fabianofranca/mapping/pulls?state=open&head=fabianofranca:runner/<job-id>'",
    );
    expect(fallback).toContain('**Reading CI**');
    expect(fallback).toContain('`mergeable_state`');
    expect(fallback).toMatch(/merges it as (in|there)/);
    expect(fallback).toContain('Aviso não entregue:');
  });

  it('sits right after the runner leases item and leaves the lease renewal alone', () => {
    const lines = queueSkill.split('\n');
    const leases = lines.findIndex((l) =>
      l.startsWith('- **Runner leases and the local `reconcile`**'),
    );
    const ours = lines.findIndex((l) =>
      l.startsWith('- **Green runner PR of an overdue runner'),
    );
    expect(leases).toBeGreaterThan(0);
    expect(ours).toBe(leases + 1);
    expect(fallback).toMatch(
      /lease renewal and the dead-runner path (do not change|stay)/,
    );
  });
});

describe('stage #3737 QR2 — docs/PROCESS.md names who merges a runner PR', () => {
  const pinned =
    processDoc
      .split('\n')
      .find((l) => l.includes('A stage pinned to the second harness')) ?? '';

  it('the pinned-stage bullet says the coordinator merges each runner PR at its ci green notice', () => {
    expect(pinned).toMatch(
      /the coordinator merges each runner PR into the epic at its `ci green` notice/,
    );
  });

  it('still says Claude keeps coordination, GitHub writes and review', () => {
    expect(pinned).toMatch(/Claude keeps coordination, GitHub writes and review/);
  });
});

describe('stage #3737 QR2 — review findings: edge cases of the coordinator merge', () => {
  it('the transition names the epic that delivers #3737, not "this stage"', () => {
    expect(notices).toContain('`epic/runner-review-merge`');
    expect(notices).not.toMatch(/this stage's epic/);
  });

  it('a rejected merge call (405 or 409) logs nothing and leaves the PR to the runner', () => {
    expect(notices).toMatch(/405 or 409/);
    expect(notices).toMatch(/only when the call returns merged/);
  });

  it('merge not done on a PR that is already merged ticks, closes and emits done', () => {
    expect(failedBullet).toMatch(/already merged/);
  });

  it('the hourly check closes the job of a dead runner after the merge and needs the merge wait and the guard', () => {
    expect(fallback).toMatch(/reached the merge wait/);
    expect(fallback).toMatch(/transition/i);
    expect(fallback).toMatch(/ended without an outcome notice/);
    expect(fallback).toContain('--outcome done --pr <n>');
  });

  it('the runner re-reads an unknown state with a 1 min schedule-wakeup that does not restart the clocks', () => {
    expect(step11).toMatch(/1 min `schedule-wakeup`/);
    expect(step11).toMatch(/without restarting the 30 and 90 min counts/);
  });
});
