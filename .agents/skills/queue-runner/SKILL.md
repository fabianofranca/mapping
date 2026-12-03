---
name: queue-runner
description: 'The step by step of a runner session of the fabianofranca/mapping queue: one job (a phase or a fix) driven through the second harness''s headless CLI by the private script, from attaching the repository and the early push to the audit, the gates, the review, the PR, the CI wait, the merge wait (the coordinator merges) and the outcome notice. Use when the session was created by the queue coordinator with a message that starts "Runner job <job-id>" and carries a job hand-off block; never for a session that is not a runner job.'
compatibility: Requires git, gh (REST API via gh api), Node.js (npm ci and the scripts of scripts/ci), and the private script of the second harness (its path is the runner_script line of the job hand-off block). Needs session actions (spawn-subagent, read-session, message-session) and scheduled wake-ups (schedule-wakeup).
---

# Queue runner

This session is **one runner job** of the queue: a `phase` or a `fix` that the coordinator pinned to the second harness. The runner does not write code itself: it prepares the worktree, hands the work to the harness's headless CLI through the private script, checks the result, and does every GitHub write of the job except the merge of its PR, which the coordinator does. The why of each rule is in [`docs/WORKER-PROTOCOL.md`](../../../docs/WORKER-PROTOCOL.md); what is here is the order of the steps, and the protocol is not repeated.

GitHub operations use `gh api` REST (no GraphQL, no porcelain commands). The runner never attaches the queue store and never writes it: the coordinator writes every board record.

### Harness mapping

Portable actions used in this skill (vocabulary and fallbacks in [`docs/HARNESSES.md`](../../../docs/HARNESSES.md#portable-actions)):

| Action            | Claude Code                                                        | Fallback                                                          |
| ----------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------- |
| `spawn-subagent`  | `Agent` (`subagent_type: general-purpose`, `model: sonnet`)        | Run the review in the same session, at the job's effort.          |
| `read-session`    | `get_session` (the `title` and the status of the coordinator id)   | None; required: the notice target is read from it.                |
| `message-session` | `send_message` of `claude-code-remote` (check `status: delivered`) | None; required: the coordinator reads only these notices.         |
| `schedule-wakeup` | `send_later` (`delay_minutes`, `message`)                          | None; required for the CI wait (a session cannot poll by itself). |

## The job hand-off block

The spawn message gives the block, one `key: value` per line, from `painel.py brief`. Read it first; every value below comes from it and nothing is guessed:

- `job`, `kind`, `issue`, `sub_issue`, `epic`, `branch` (`runner/<job-id>`), `attempt`, `tier`, `effort`;
- `model` and `cli_effort`: passed to the private script;
- `lease_ttl_minutes`: the coordinator's concern, not the runner's;
- `budget.<key>`: `max_session_hours`, `phase_soft_minutes`, `max_local_gate_cycles` and `max_ci_fix_commits` are the limits used below;
- `review`: `none`, or `/code-review <level>`;
- `mcp_rc`: `yes` puts the `mcp-rc` label on the PR;
- `runner_script` and `runner_quota` (`q5h=<id>,qweek=<id>`, or `none`): the private script and the quota lines;
- `Direction:` (optional): the diagnosis of the last red CI cycle; follow it in the first prompt;
- `Resume:` (optional): a branch and a handoff link; continue on that branch instead of creating one.

A missing key, or a hand-off block with no `job` line, is not a job: send the coordinator `Runner <job-id>: failed; …` with the note `brief incomplete` and stop.

## Steps

Run them in order, one at a time. The session's **start time** is the `max_session_hours` clock.

### 1. Attach and clone

Attach `fabianofranca/mapping` with push access, as the spawn message says, and clone it (the session's source is the private credentials repository, never this one). Never attach the queue store. If the attach or any later GitHub write is refused, do not retry around it: send `Runner <job-id>: failed; …` with the note `github write refused: <call>` and stop (the runner is **blocked**, and the coordinator tells the owner).

### 2. Read

In the clone, read `docs/WORKER-PROTOCOL.md`, this file and `AGENTS.md`. Nothing else is read in the main thread: the sub-issue body (step 5) is the plan.

### 3. Started

Send the coordinator `Runner <job-id>: started` (`message-session`, to the target of "The milestone notices"; the retry rule of "The milestone notices" covers a denied or undelivered send). It has already claimed the job with this session's id.

### 4. Worktree and early push

```text
git fetch origin <epic> [<resume branch>]
git worktree add /tmp/runner-wt/<job-id> -b <branch> origin/<epic>    # or from the Resume: branch
cd /tmp/runner-wt/<job-id> && npm ci
git push -u origin <branch>
```

The early push checks the push access before any CLI run. `<epic>` is the `epic` line (`epic/<name>`).

### 5. Prompt and allowlist

The job folder is `$HOME/runner-jobs/<job-id>/` (never `/tmp`). Write there:

- `allow.json`: exactly `{"permissions":{"allow":["command(pwd)"]}}` (the private script requires one exact entry);
- `prompt-<n>.txt`, where `<n>` counts the headless runs of the job (1 first). The first prompt embeds the sub-issue body, read with `gh api repos/fabianofranca/mapping/issues/<sub_issue> --jq .body` (the CLI's sandbox has no network), the `Direction:` line when there is one, and states the CLI's scope: it only edits files in the worktree; it never runs checks (its sandbox has no Node.js), git, network commands or package installs, and never asks for a sandbox bypass; it reads `AGENTS.md` and the files the plan names; it writes the test first and keeps the changes inside the plan's "Toca em:" paths and the epic's records.

Later prompts (steps 7, 8 and 10) carry only what went wrong: the summary's `tail`, the confirmed findings or the CI failure, plus the same scope statement.

### 6. Run

Run the mechanical steps of one headless run as a **background command** and wait for its exit; a run plus the gates takes longer than a foreground command may:

```text
node scripts/ci/runnerSteps.mjs --job-dir $HOME/runner-jobs/<job-id> --run <n> --worktree /tmp/runner-wt/<job-id> \
  --script <runner_script> --prompt <prompt file> --allow <allow.json> --touch "<the sub-issue's Toca em:>" \
  --epic <name> --timeout <budget.phase_soft_minutes>m --model <model> --effort <cli_effort> [--quota <runner_quota>]
```

`--epic` is the `<name>` of `epic/<name>`; `--quota` is left out when `runner_quota` is `none`. Never `nohup`, `&` or `setsid`: the harness tracks only a command started in the background by the tool.

### 7. Read the summary

The script prints one JSON line `{"run","step","result","reason","tail","usage"}` and exits 0 on `done`, 1 on a failed step, 2 on a usage error. Act on `step`:

- `audit` failed: **stop**. Push nothing new and send `failed` with the note `audit: <reason>` (a security finding; the coordinator sets the stage `esperando dono`, with no retry).
- `run` failed: when the private script exited 3, or the CLI's error log (`run-<n>/`) shows a sign-in error, send `failed` with the note `sign-in failed` (the coordinator sets `esperando dono`). Any other `run` failure (a timeout, a crash, a non-zero exit) is not retried by the runner: push nothing new and send `failed` with the note `run failed: <reason>`.
- `scope` or `gates` failed: a **gate cycle**. Write the next prompt with the summary's `tail`, increment `<n>` and go back to step 6. At most `budget.max_local_gate_cycles` cycles; after that send `failed` with the note `gate cycles exhausted: <step>`.
- `done`: commit locally what the run left (`git add -A && git commit`, no push, the session's git identity), so the review and the later steps see it as commits, then go on.

After each run, check the clock too: at `budget.max_session_hours` since the start, hand over ("Outcomes") instead of starting another run.

A usage error (exit 2) is the runner's mistake: fix the arguments and run again without counting a gate cycle.

### 8. Review

When `review` is `none`, the review does not apply (`review not applicable` in the PR and the notice). Otherwise, start a Sonnet subagent at the job's `effort` (`spawn-subagent`) that reviews the phase diff **in the worktree**, before the push. No `/code-review` skill call runs in a runner session, in the main thread or in the subagent: a skill call starts in the session's directory, the private credentials repository, and no subagent can move its working directory for good (the reviews of the first runner jobs read that repository's files instead of the diff, #3737).

The subagent first writes the phase diff and checks it (the run's work is already committed locally by step 7):

```text
git -C /tmp/runner-wt/<job-id> diff origin/<epic>...HEAD > $HOME/runner-jobs/<job-id>/review.diff
git -C /tmp/runner-wt/<job-id> rev-parse --show-toplevel    # prints /tmp/runner-wt/<job-id>
git -C /tmp/runner-wt/<job-id> remote get-url origin        # names fabianofranca/mapping
```

`review.diff` must be not empty (an empty diff is the runner's mistake to fix, never a clean review), `rev-parse --show-toplevel` must print the worktree, and `remote get-url origin` must name `fabianofranca/mapping`; a check that fails stops the review until the runner fixes it. Every command it runs names the worktree in the same command (`git -C <worktree> …` or `cd <worktree> && …`), and it reads files only by their absolute path under the worktree, except `review.diff` of the job folder.

It then reviews `review.diff` itself, at the depth of the `review` line's level, with the whole files for context, looking for correctness defects, regressions and broken `AGENTS.md` rules. It returns only the confirmed findings (a defect confirmed by reading the code); a finding on a file outside the diff is discarded. If there are any, they go back to the CLI in **one** run (a gate cycle: step 6 again with a prompt of the findings, then commit locally again), and the gates run again; the cycle counts against `max_local_gate_cycles`. The line for the PR and the notice is `Review /code-review <level>: N findings, X fixed`.

### 9. Commit, push and PR

Commit what is left, if anything, with the session's git identity (no model name in the message) and push the branch. Open the PR with base the epic and title `<code> — <title>` through `gh api repos/fabianofranca/mapping/pulls -X POST`. The body starts with "Parte de #<sub_issue>" and has the usual sections of [`docs/PROCESS.md`](../../../docs/PROCESS.md) (Summary, How to test, Decisions made, DS impact, Agent impact), the review line when it applies, and a **"Runner audit"** section with the audit summary line of the last run (`audit-<n>.txt`) and the `usage` string of the last summary. When `mcp_rc` is `yes`, put the label `mcp-rc` on the PR (`gh api repos/fabianofranca/mapping/issues/<pr>/labels -X POST -f 'labels[]=mcp-rc'`); when it is `no`, put none.

Send the coordinator `Runner <job-id>: pr <n>` (to the target of "The milestone notices", with its retry rule of "The milestone notices").

### 10. CI wait

Never end the turn waiting for CI without a wake-up. Schedule one with `schedule-wakeup` 4 min after the push; while the CI still runs, another every 2 min up to 20 min since the push, and after that every 8 min (never beyond 20 min between wake-ups). Each push, a fix or a merge of the epic, restarts the 20 min count. Each wake-up reads the CI **with the script**, on the PR's most recent commit, never the JSON in the context:

```text
gh api "repos/fabianofranca/mapping/commits/$(gh api repos/fabianofranca/mapping/pulls/<n> --jq .head.sha)/check-runs?per_page=100" > <job-dir>/checks.json && node scripts/ci/ciStatus.mjs --checks <job-dir>/checks.json
```

The line is `ci=<green|red|running|none> sha=… failed=… pending=…`. `green`: send `Runner <job-id>: ci green` (to the target of "The milestone notices", with the retry rule of "The milestone notices") and go to step 11, the merge wait: the coordinator merges the PR. `running`: schedule the next wake-up. `red`: save the tail of each failed job's log (the CLI's sandbox has no network): for each id in `failed=`, `gh api repos/fabianofranca/mapping/actions/jobs/<check run id>/logs | tail -n 80 > <job-dir>/ci-<n>.log` (the check run's `id` in `checks.json` is the job id), and put those tails in the next prompt (step 6, with the scope statement); the review is not repeated; commit, push and restart the wait. At most `budget.max_ci_fix_commits` such commits; after that send `failed` with the note `ci red after <k> fixes`. The commits whose CI was red are counted for the notice (`CI red after PR: <k>`; a rerun that turned green does not count). A run with `ci=none` ~10 min after the push, or a run stuck in the queue, is reported to the coordinator, never worked around: no closing and reopening of the PR, no empty commit.

At every wake-up, also check the clock: at `budget.max_session_hours` since the start, hand over (below) instead of waiting longer, except in the merge wait of step 11.

### 11. Merge wait and sub-issue

The runner never calls the merge endpoint (`pulls/<n>/merge`), for any reason, a conflict included: the coordinator merges the PR into the epic at the `ci green` notice, and the runner waits for it. Schedule a `schedule-wakeup` 4 min later and then every 8 min; each wake-up reads the PR:

```text
gh api repos/fabianofranca/mapping/pulls/<n> --jq '[.merged, .state, .mergeable_state] | @tsv'
```

- `merged` true: tick the sub-issue's checkboxes and close it as completed, then the outcome `done` (step 12). Save the body (`gh api repos/fabianofranca/mapping/issues/<sub_issue> --jq .body > <job-dir>/body.md`), tick only the `## Checklist` section (`sed -i '/^## Checklist/,/^## /{s/^- \[ \]/- [x]/}' <job-dir>/body.md`; untick by hand an item the job did not do), check with `diff` that nothing outside the checkboxes changed (the **Testador** section is the coordinator's and is never edited), then `gh api repos/fabianofranca/mapping/issues/<sub_issue> -X PATCH -F body=@<job-dir>/body.md -f state=closed -f state_reason=completed`.
- `mergeable_state` `dirty` (the epic moved and the PR conflicts): `git fetch origin` and `git merge origin/<epic>` (never rebase), run the gates by step 6, push, and go back to the CI wait of step 10; its next `ci green` starts a new merge wait.
- `state` `closed` with `merged` false (someone closed the PR without merging it): no merge will come, so the runner does not wait for the 90 min: send the outcome `failed` with the note `PR closed without merge: PR <n>`, push nothing new and go to step 12.
- `mergeable_state` `unknown` (GitHub computes it lazily): read the PR again a minute later (a 1 min `schedule-wakeup`), up to 3 times, without restarting the 30 and 90 min counts, before treating it as "otherwise".
- Otherwise wait. 30 min after the `ci green` notice with no merge, re-send `ci green` once: it is a separate notice with its own single retry (the retry rule of "The milestone notices"), and a failed re-send is not commented on the sub-issue (the first `ci green` already was, if it failed). 90 min after it, with no merge, send the outcome `failed` with the note `merge not done: PR <n>`: push nothing new and go to step 12.

The `budget.max_session_hours` clock brings no handoff during the merge wait (no CLI work is left): the 90 min bound it.

### 12. Outcome notice and cleanup

Send the coordinator **one line** (`message-session`, to the target of "The milestone notices", with the retry rule of "The milestone notices"; a second failure comments "Aviso não entregue: <text>" on the sub-issue):

```text
Runner <job-id>: <outcome>; PR <link|none>; audit <ok|failed: <reason>>; review <N> findings, <X> fixed|review not applicable; CI red after PR: <k>; gate cycles: <k>; token <unchanged|re-encrypted>; usage <the --usage string>; context <n>k
```

`<outcome>` is `done`, `failed` or `handoff`; the note of a `failed` goes after the outcome (`failed (<note>)`). The `usage` string is the one the last summary printed (`usage.json` has the sums). `context <n>k` is the `mil=` value of `node scripts/ci/contextUsage.mjs` measured right before (only that value, never its other lines); when the script gives no measure (exit 1), write `context n/a`. `token re-encrypted` is written only when a line of the private script's output (`run-<n>/script.log`) says the token was re-encrypted; otherwise `token unchanged`. Then remove the worktree (`git worktree remove --force /tmp/runner-wt/<job-id>`) and **keep the job folder**: the coordinator reads it before archiving the session.

Every outcome, a `failed` and a `handoff` included, ends through this step: the full notice line (with `PR none`, `audit failed: <reason>` or `review not applicable` where they apply, and the `usage` of `usage.json`) and the worktree cleanup; a bare `failed` line is never sent.

## The milestone notices

The runner sends one-line notices only at these points: `started` (step 3), `pr <n>` (step 9), `ci green` (step 10, and again from the merge wait of step 11) and the outcome (step 12), each as `Runner <job-id>: <text>`. It sends nothing else (no progress, no questions to the owner): a product doubt the plan does not settle is a `failed` with the doubt as its note, and the coordinator decides.

**The notice target.** The id on the `Coordinator: <id>` line of the spawn message is the one the job was born with, and the coordinator is replaced about every hour (bug #2704): at the switch the old coordinator writes ` · replaced by <new id>` at the end of its own session title. So before every notice (`started`, `pr <n>`, `ci green`, the outcome) the runner reads the `title` of the id it holds with `read-session`; a title that ends with `replaced by <id>` sends it to that id, and it repeats the reading there, up to 8 hops; the last id is the target and the one the runner keeps for the next notice. The same reading gives the session's status. A notice to an archived coordinator gets `status: delivered` and is lost, so with the last id archived, no live id after the 8 hops or the reading itself failing (repeat it once), the notice goes through the "Aviso não entregue:" path below (a comment on the sub-issue). The runner reads only the session of the coordinator, never the queue store: it still never attaches it.

**The retry rule.** Every notice (`started`, `pr <n>`, `ci green`, the outcome) is retried once, after the target is read again: a send that is denied (a permission or classifier denial) or does not return `status: delivered` makes the runner read the target again from the id it holds (the same `read-session` reading: the title, a trailing `replaced by <id>`, up to 8 hops), because the first send may have gone to a coordinator that was replaced a moment before, and send **once** more to the target it finds. A second denial or failure goes through the "Aviso não entregue: <the notice line>" comment on the sub-issue. Never a third send. After an undelivered `started`, `pr <n>` or `ci green` the job goes on (the coordinator's hourly check covers it).

## Outcomes

- **`done`**: the PR is merged into the epic by the coordinator and the sub-issue is closed by the runner.
- **`failed`**: the notes above (`audit: <reason>`, `sign-in failed`, `run failed: <reason>`, `gate cycles exhausted: <step>`, `ci red after <k> fixes`, `github write refused: <call>`, `merge not done: PR <n>`, `PR closed without merge: PR <n>`, `brief incomplete`). Push nothing new after the failure is known; whatever is already pushed stays. The coordinator counts the attempt and decides the retry; an audit failure and a sign-in failure stop in `esperando dono`. `merge not done: PR <n>` is 90 min with the green PR still unmerged (step 11): the coordinator merges a green PR, the sub-issue is closed and the outcome becomes `done`, with no attempt counted.
- **`handoff`**: at `budget.max_session_hours` since the start (checked after each run and at each wake-up, except in the merge wait of step 11), stop new work, commit what is done with the message `WIP <code>: passagem por contexto` (even with the gates red), push it, comment on the sub-issue a text that starts with `Handoff of <job-id>:` with the branch, the commit, what is done, what is missing and the next step, and send the notice with the outcome `handoff`. With the PR already open, the commit is pushed to it and the notice names it. The coordinator creates the successor with the `Resume:` line.

## The token rule

The private script re-encrypts the sign-in token when it changed. The runner **only reports** it (`token re-encrypted` in the notice, from the script's output) and **never pushes it**, never commits it and never copies it: the stored file keeps working because the refresh token does not change. A runner that finds the credentials repository's files modified leaves them alone and reports the state; it never runs `git add` on anything outside the worktree.

## What this session never does

- Attach, read or write the queue store, or write any board record (`painel.py` is the coordinator's).
- Run the CLI's checks, git or network commands inside the CLI, or give it a bypass: the audit fails closed on any of them.
- Edit `.github/workflows/`, `.claude/settings.json`, the allowlists or the **Testador** section of the sub-issue; add an `extra_allowed_tools` entry; delete a branch.
- Merge a PR (any `pulls/<n>/merge` call), even on a conflict: the coordinator merges the runner's PR into the epic.
- Rebase, force push, push an empty commit, or close and reopen a PR to run its CI.
- Comment anywhere but its own PR and sub-issue.
