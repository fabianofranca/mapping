// @vitest-environment node
// Stage #3737, phase QR1 (decision 2): the runner's review reads the phase diff in the worktree. A
// skill call from the runner session would run in the private credentials repository, so the review
// subagent writes `review.diff` with `git -C <worktree>` and reviews that file itself. Text-only test.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { between } from '../support/textSlice';

const skill = readFileSync('.agents/skills/queue-runner/SKILL.md', 'utf8');
const protocol = readFileSync('docs/WORKER-PROTOCOL.md', 'utf8');

const review = between(skill, '### 8. Review', '### 9. ');
const protocolReview = between(protocol, '**Review.**', '\n\n');

const WORKTREE = '/tmp/runner-wt/<job-id>';

describe('stage #3737 — queue-runner step 8 reviews the worktree diff', () => {
  it('writes the phase diff to review.diff in the job folder with git -C on the worktree', () => {
    expect(review).toContain(
      `git -C ${WORKTREE} diff origin/<epic>...HEAD > $HOME/runner-jobs/<job-id>/review.diff`,
    );
    expect(review).toContain('`review.diff`');
  });

  it('checks the file is not empty, the toplevel is the worktree and the origin is the repository', () => {
    expect(review).toMatch(/not empty/);
    expect(review).toMatch(/never a clean review/);
    expect(review).toContain(`git -C ${WORKTREE} rev-parse --show-toplevel`);
    expect(review).toContain(`git -C ${WORKTREE} remote get-url origin`);
    expect(review).toContain('fabianofranca/mapping');
  });

  it('every command names the worktree and files are read by absolute path under it', () => {
    expect(review).toMatch(/Every command it runs names the worktree/);
    expect(review).toContain('`git -C <worktree> …`');
    expect(review).toContain('`cd <worktree> && …`');
    expect(review).toMatch(/absolute path under the worktree/);
    const gitLines = review.split('\n').filter((l) => /^git /.test(l));
    expect(gitLines.length).toBeGreaterThanOrEqual(3);
    for (const line of gitLines) {
      expect(line, line).toMatch(new RegExp(`^git -C ${WORKTREE} `));
    }
  });

  it('the job folder review.diff is the one file read outside the worktree', () => {
    expect(review).toMatch(/except `review\.diff` of the job folder/);
  });

  it('no /code-review skill call runs in a runner session, in the main thread or in the subagent', () => {
    expect(review).toMatch(/No `\/code-review` skill call runs in a runner session/);
    expect(review).toContain('main thread');
    expect(review).toContain('subagent');
    expect(review).toContain('private credentials repository');
    expect(review).not.toMatch(/runs `\/code-review <level>` on `git diff/);
  });

  it('returns only confirmed findings, discards one outside the diff and keeps the review line', () => {
    expect(review).toMatch(/only the confirmed findings/);
    expect(review).toMatch(/finding on a file outside the diff is discarded/);
    expect(review).toContain('Review /code-review <level>: N findings, X fixed');
    expect(review).toContain('`max_local_gate_cycles`');
  });

  it('keeps the review off the notice target path: the notice line format is unchanged', () => {
    expect(skill).toContain('review <N> findings, <X> fixed|review not applicable');
  });
});

describe('stage #3737 — the worker protocol says the same in its "Review." paragraph', () => {
  it('names the diff command, review.diff and the three checks', () => {
    expect(protocolReview).toContain(`git -C ${WORKTREE} diff origin/epic/<name>...HEAD`);
    expect(protocolReview).toContain('`review.diff`');
    expect(protocolReview).toMatch(/not empty/);
    expect(protocolReview).toContain('rev-parse --show-toplevel');
    expect(protocolReview).toContain('remote get-url origin');
    expect(protocolReview).toContain('fabianofranca/mapping');
  });

  it('has no /code-review skill call, names the worktree in every command and keeps the findings rule', () => {
    expect(protocolReview).toMatch(
      /No `\/code-review` skill call runs in a runner session/,
    );
    expect(protocolReview).toMatch(/names the worktree/);
    expect(protocolReview).toMatch(/only the confirmed findings/);
    expect(protocolReview).toMatch(/outside the diff/);
    expect(protocolReview).toContain('Review /code-review <level>: N findings, X fixed');
  });
});
