// @vitest-environment node
// Stage #3737, phase QR1 (decisions 4 to 6, runner side): the runner never calls the merge endpoint;
// the coordinator merges its PR into the epic at the `ci green` notice, and the runner waits for it
// (step 11) and ends with `merge not done: PR <n>` after 90 min. Text-only test.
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
      "gh api repos/fabianofranca/mapping/pulls/<n> --jq '[.merged, .mergeable_state] | @tsv'",
    );
    expect(step11).toContain('`merged`');
    expect(step11).toContain('`mergeable_state`');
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

  it('Failure, retry and handoff: the merge not done path (decision 6)', () => {
    expect(failure).toContain('`merge not done: PR <n>`');
    expect(failure).toMatch(/merges (it|the PR)/);
    expect(failure).toMatch(/closes the sub-issue/);
    expect(failure).toMatch(/emits `done`/);
    expect(failure).toMatch(/no attempt is counted/);
  });
});
