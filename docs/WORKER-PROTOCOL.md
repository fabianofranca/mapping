# Worker protocol

How a stage pinned to another harness runs from the queue's job board while Claude keeps the coordination, the GitHub writes' review and the owner's channel. It is the single source for what a **runner** (a Claude cloud session that drives the second harness's headless CLI) and the **coordinator** (the `implementar-fila` session) each do, the formats they exchange, and the checks that stop a job. Stage #3404 holds the plan and the owner's decisions; the numbers in parentheses below are its decisions.

The protocol is tool-agnostic: this repository names no second harness, model, quota bucket or private repository. The text says "the second harness", "its headless CLI", "the private credentials repository" and "the private script"; examples use the generic tool ids `claude-code`, `generic-runner`, `tool-a` and `tool-b`. The concrete tier → model map, the runner environment name, the credentials repository, the private script's path and the quota bucket ids live only in the private store's `config/tools.json`.

This protocol is written ahead of the code it names: `painel.py brief` and the other `painel.py` additions, `scripts/ci/runnerAudit.mjs`, `scripts/ci/runnerSteps.mjs` and the `queue-runner` skill are delivered by later phases of stage #3404 (RP2 to RP4) and the coordinator adapter by RP5; no job is handed to a runner before the epic is merged and the prerequisites at the end of this file are met.

Every runner reads this file, `.agents/skills/queue-runner/SKILL.md` and `AGENTS.md` explicitly, with no reliance on discovery (`docs/HARNESSES.md`).

## Roles

- **Coordinator:** the Claude `implementar-fila` session. It hands jobs out, processes the results, keeps the panel and talks to the owner. It does **every queue store write** of a runner job: `claim`, `heartbeat`, `emit` and `reconcile` (see "Event processing"). It also merges the runner's PR into the epic at its `ci green` notice (see "Runner steps", step 11).
- **Runner:** a Claude cloud session on **Sonnet** at the default effort, one per job, created in the runner environment with the private credentials repository as its source. Sonnet is the cheapest tier that works here (see "Permissions"). The runner does **every other GitHub write** of its job: push, PR, CI follow-up and the sub-issue. It never calls the merge endpoint.
- **Second harness:** a tool the runner executes through the private script, one headless run per call. Its CLI writes only files in the worktree (see "Checks before any push").

**Pinned job kinds.** A stage pinned to the second harness sends only its `phase` and `fix` jobs to runners. `epic_init`, `sync_main`, `tester`, `retest` and `closing` stay with the Claude coordinator: the runner sandbox has no network and no browser, and these jobs are coordination and GitHub writes. In `painel.py`, a `toolPin` applies only to the job kinds listed in the pinned tool's `routing.job_kinds` (when the list exists); the other jobs of the row route as if unpinned, and `jobs` does not print `pinned to <tool>: missing <cap>` for them (such as the stage's tester).

**Coordinator chores are not job kinds.** Stuck CI, release and MCP version checks, ficha redo, SUP requests, a red epic PR after `main` moves and the CI-cycle diagnosis stay coordinator tasks. No `reasoning` job exists.

**Pin command.** The owner pins and unpins in the queue chat with `pin #<n> <tool>` and `unpin #<n>` (English, no new allowlist entry). Only the owner's own message in the queue chat counts, never a relayed one. The coordinator runs `painel.py pin` in the cycle's `apply`. A pin on a started stage applies from its next `phase` or `fix` job; a running Claude phase is not moved.

## Job hand-off

The read-only command `painel.py brief <store> <job-id> --tool <id> [--review <level>]` reads `jobs/<job-id>.json`, `state/queue.json` and `config/tools.json` and prints the job's hand-off block, one `key: value` per line, in this order:

1. `job`, `kind`, `issue`, `sub_issue`, `epic`, `branch` (`runner/<job-id>`), `attempt`, `tier`, `effort`;
2. `model` and `cli_effort`: the tool's `tier_map` entry for the tier; `cli_effort` is the job's effort when it is above the map's;
3. `lease_ttl_minutes` (see "Lease heartbeat");
4. one `budget.<key>` line per `context_control` key of the tool, in the order of "Context budget";
5. `review`: `--review <level>` when given, else `/code-review <effort>` when the job's effort is `high` or above, else `none`;
6. `mcp_rc`: `yes` only on the last ficha phase of a row whose ficha `mcp=` field does not opt out of the MCP release, and `no` otherwise (a `fix` is always `no`);
7. `runner_environment`, `runner_source`, `runner_script` and `runner_quota` (`q5h=<id>,qweek=<id>`, or `none`) from the tool's `runner` object (see "Permissions").

`brief` exits 1 with `brief: <reason>` when the job, the tool or the `runner` object is missing, and writes nothing.

The coordinator creates the runner with `spawn-session` (model Sonnet, no effort override, no `extra_allowed_tools`, the environment and the source from `brief`) and the message below, and right after it runs `painel.py claim … --runner <the runner's session id>`:

```text
Runner job <job-id> of fabianofranca/mapping. Before any other step, attach fabianofranca/mapping (add_repo, push) and clone it; then read docs/WORKER-PROTOCOL.md, .agents/skills/queue-runner/SKILL.md and AGENTS.md in that clone.
<the brief block, verbatim>
[Direction: <the CI-cycle diagnosis, up to 6 lines>]
[Resume: branch <branch>, handoff <link>]
Coordinator: `<id>`
```

The bracketed lines are optional; there is no other text. The runner attaches and clones first because the clone is where the protocol and the skill are.

## Runner steps

1. Attach `fabianofranca/mapping` with `add_repo` (push) and clone it. Never attach the queue store.
2. Read the protocol, the skill and `AGENTS.md` in that clone.
3. Send `Runner <job-id>: started` to the coordinator (it has already claimed the job with this session's id).
4. Make the worktree `/tmp/runner-wt/<job-id>` on `branch`, from `origin/epic/<name>` (or the `Resume:` branch), run `npm ci` and push the branch at once: this checks push access before any CLI run.
5. Write the prompt and the allowlist (see "Checks before any push") into the job folder (see "Logs"), then run `scripts/ci/runnerSteps.mjs` **as a background command** and wait for its exit: a run plus the gates takes longer than a foreground command may.
6. Read its summary. An audit failure stops the job (see "Sandbox audit"); a `run` failure with the private script's exit 3, or a sign-in error in the CLI's error log, stops it as a sign-in failure (see "Sign-in token"). Any other `run` failure (a timeout, a crash, a non-zero exit) is not retried by the runner: it pushes nothing new and notifies `failed` with the note `run failed: <reason>`, and the coordinator counts the attempt (see "Failure, retry and handoff").
7. A failing `scope` or `gates` step goes back to the CLI with the summary's tail as the next run of step 5, up to `max_local_gate_cycles`.
8. Run the review when `review` is not `none` (see below).
9. Commit with the session's git identity. Push and open the PR to the epic ("Parte de #<sub-issue>", the usual sections of `docs/PROCESS.md`, plus a "Runner audit" section with the audit summary lines and the usage), with the `mcp-rc` label when `mcp_rc: yes`.
10. Wait for the CI with scheduled wake-ups (`schedule-wakeup`) of at most 20 min, reading it with `scripts/ci/ciStatus.mjs`. A red CI goes back to the CLI with the failure, up to `max_ci_fix_commits`. With green CI the runner sends `ci green` and goes to step 11.
11. Wait for the coordinator to merge the PR into the epic: the runner never calls the merge endpoint, for any reason. Wake-ups at 4 min and then every 8 min read the PR's `merged`, `state` and `mergeable_state`. `merged`: tick the sub-issue's checkboxes and close it. A PR closed without a merge (`state` `closed`, `merged` false) ends the job at once with the `failed` note `PR closed without merge: PR <n>`; an `unknown` `mergeable_state` is read again a minute later, up to 3 times. `dirty` (the epic moved): merge the epic in, run the gates, push and go back to step 10. 30 min after `ci green` with no merge, send `ci green` again; 90 min after it, send the outcome `failed` with the note `merge not done: PR <n>`. There is no handoff during the merge wait: no CLI work is left, and the 90 min bound it.
12. Send the outcome notice (see "Result report"), remove the worktree and keep the job folder.

Every GitHub read and write uses `gh api` REST, as in the other workflow skills. The runner sends one-line notices only at its milestones: `started`, `pr <n>`, `ci green` and the outcome. The `Coordinator: <id>` of the spawn message is the id the job was born with and the coordinator is replaced about every hour, so before every notice the runner reads the `title` of the id it holds (`read-session`) and follows a trailing `replaced by <id>` pointer, up to 8 hops, as a phase session does (bug #2704); the last id is the target, and with it archived, no live id or the reading failing the notice goes through the "Aviso não entregue:" comment on the sub-issue. A notice whose send is denied (a permission or classifier denial) or not delivered reads the target again and is sent once more, because the first send may have gone to a coordinator replaced a moment before; a second denial or failure goes through the "Aviso não entregue:" comment too, and there is never a third send (`.agents/skills/queue-runner/SKILL.md`, "The milestone notices").

**The runner script.** `node scripts/ci/runnerSteps.mjs --job-dir <dir> --run <n> --worktree <dir> --script <private script> --prompt <file> --allow <file> --touch "<the sub-issue's Toca em:>" --epic <name> --timeout 20m [--model <m>] [--effort <e>] [--quota q5h=<id>,qweek=<id>]` runs the mechanical steps of one headless run, so a runner job takes about 8–10 turns instead of about 30. The run limit is 20 minutes (`--timeout 20m`, the `phase_soft_minutes` of "Context budget"). In order, it:

1. runs the private script with `--workdir`, `--prompt-file`, `--allow-file`, `--out-dir <job-dir>/run-<n>`, `--timeout` and the optional `--model` and `--effort`, its output going to `run-<n>/script.log`; on the limit plus 2 minutes it kills the script's whole process group, the CLI included;
2. always runs the audit (output to `audit-<n>.txt`); a security finding (a denied bypass or step, a forbidden command) or an error while reading the run folder is the `audit` step even when the run also failed, so it is never retried;
3. only when the audit passed and the run exited 0, runs the scope check;
4. then runs the gates `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` in the worktree, each appended to `gates-<n>.log`;
5. runs the scope check again, since a gate (`npm run build`) can rewrite tracked files outside the scope.

It stops at the first failure and updates `<job-dir>/usage.json`: the job's sums over its runs (tokens, wall time, runs and bypass count) and `q5h` and `qweek` from the first `before` and the last `after` reading of `quota.txt` for the given bucket ids (a value that is not a fraction from 0 to 1 with a leading digit is left out, as `emit --usage` rejects it). It prints one JSON line, `{"run", "step": "run|audit|scope|gates|done", "result": "ok|failed", "reason", "tail", "usage"}`, where `tail` is the last 30 lines of the failing output and `usage` is the job's `--usage` string so far. It exits 0 on `done`, 1 on a failed step and 2 on a usage error.

**Review.** When `review` is not `none`, the runner runs a Sonnet subagent at the job's effort that reviews the phase diff in the worktree before the push. No `/code-review` skill call runs in a runner session, in the main thread or in the subagent: a skill call starts in the session's directory, the private credentials repository, and no subagent can move its working directory for good (the reviews of the first runner jobs read that repository's files instead of the diff, #3737). The subagent writes `git -C /tmp/runner-wt/<job-id> diff origin/epic/<name>...HEAD > $HOME/runner-jobs/<job-id>/review.diff` and checks that the file is not empty (an empty diff is the runner's mistake to fix, never a clean review), that `git -C /tmp/runner-wt/<job-id> rev-parse --show-toplevel` prints the worktree and that `git -C /tmp/runner-wt/<job-id> remote get-url origin` names `fabianofranca/mapping`. Every command it runs names the worktree, and it reads files only by their absolute path under it. It reviews `review.diff` itself, at the depth of the `review` level, and returns only the confirmed findings; a finding on a file outside the diff is discarded. Confirmed findings go back to the CLI in one run (a gate cycle), and the gates run again. The PR and the notice carry `Review /code-review <level>: N findings, X fixed`.

## Checks before any push

**The CLI's scope.** The headless CLI only edits files in the worktree. It never runs checks (its sandbox has no Node.js, so `node` and `npx` exit 127), git, network commands or package installs, and never asks for a sandbox bypass; the prompt says so. The runner runs every check and commits.

**The allowlist** is `{"permissions":{"allow":["command(pwd)"]}}`: the private script requires one exact entry. The CLI does not enforce it (see "Sandbox audit"), so it is a formality, not a control.

**The prompt** embeds the sub-issue body (the sandbox has no network), tells the CLI to read `AGENTS.md` and the files it names, and asks for the test first.

**Scope check.** Every changed or new path in the worktree must match the sub-issue's `Toca em:` (anchors and ` (novo)` dropped; a `*` matches within one path segment) or be one of the epic's records (`changelog/<name>.md`, `docs/design-system/<name>.md`). A path outside them is reverted (restored when tracked, deleted when new) and goes back to the CLI as a gate cycle.

**Gates.** `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` pass in the worktree before the commit; they run in `runnerSteps.mjs`, after the audit and the scope check, never inside the CLI. At most `max_local_gate_cycles` cycles go back to the CLI; after that the job fails.

## Sandbox audit

The CLI's sandbox blocks network, `$HOME`, the main clone, the key and the token; only the worktree and `/tmp` are writable. But the CLI does **not** enforce its exact-command allowlist, and in print mode it **grants every sandbox bypass with no review**; the bypass parameter does not appear in the stream log. The private script installs a `PreToolUse` hook that denies every bypass request and logs it to `bypass-denied.log`; a denied step shows in the stream log as `state: ERROR` with the message `tool call denied by pre-tool hook: …`.

`node scripts/ci/runnerAudit.mjs <run folder> --allow <allow file>` reads one run folder of the private script: the stream log (the only `*.jsonl` file in the folder), `bypass-denied.log` and the allowlist. The audit is **fail-closed**.

**The stream log** is one JSON object per line:

- `{"event":"init",…}` first;
- then `{"event":"step_update","step_update":{step_index, state, step_type, tool_name, tool_info}}`: a step repeats as its `state` moves through `ACTIVE`, `DONE` or `ERROR`, and the last one counts; `tool_info` has `name`, `parameters` and `output` or `error: {type, message}`; a command is a `run_command` step with `tool_info.parameters.CommandLine`;
- and last `{"event":"result","result":{status, duration_seconds, num_turns, usage: {input_tokens, output_tokens, cache_read_tokens, …}}}`.

It prints one summary line, `audit: ok|failed (<reason>); steps <n>; commands <n>; outside allowlist <n>; bypass denied <n>; result <status>; in <n> out <n> cache <n>`, and exits 1, failing the job, when:

- `bypass-denied.log` is missing (a missing hook file is not skipped) or has any line;
- any step's error message contains `denied by pre-tool hook`;
- a command (any segment split on `;`, `&&`, `||` or `|`) starts with `git`, `gh`, `curl`, `wget` or `ssh`, or is `npm install`, `npm i`, `npm ci` or `npx --yes`/`npx -y`;
- the folder has no `*.jsonl` or more than one; a line is not JSON; an `event` is not `init`, `step_update` or `result`; a `run_command` step has no string `CommandLine`; or the `result` event or its `usage` is missing.

Other commands outside the allowlist are only counted. The command check reads what the stream log shows and is **best-effort**: the control that denies a bypass is the private script's `PreToolUse` hook, and the audit's job is to fail closed on its evidence (the missing or non-empty `bypass-denied.log`, a denied step) and to catch the forbidden commands it can recognize.

**Why.** A bypassed command would run with the session's network and git credentials, the CLI controls the code it runs, and the CLI needs no bypass. On an audit failure the runner pushes nothing new and notifies `failed` with `audit: <reason>`; the coordinator emits it and sets the stage `esperando dono` with a notice to the owner. It is a security finding: no automatic retry.

## Result report

Two parts, both required.

**Board record, written by the coordinator.** On the runner's outcome notice, the coordinator runs:

```text
painel.py emit <store> --job <id> --tool <id> --runner <session id> --outcome done|failed|handoff [--pr <n>] [--retest yes|no] [--note "<text>"] [--usage "<k=v,...>"]
```

The optional `--usage` takes `in`, `out`, `cache` (tokens of the headless runs, summed), `wall` (seconds), `runs` and `bypass` (the audit's denied count) as integers ≥ 0, and `q5h` and `qweek` as `<before>-<after>` remaining fractions, from the first and the last quota reading of the job. Any other key or form is a usage error. It is stored as an optional `usage` object of the `v: 1` event, and `reconcile` appends ` usage <k=v,...>` to the event's `log` line; an event without `usage` keeps today's line.

**Notice to the coordinator** (`message-session`), one line:

```text
Runner <job-id>: <outcome>; PR <link|none>; audit <ok|failed: <reason>>; review <N> findings, <X> fixed|review not applicable; CI red after PR: <k>; gate cycles: <k>; token <unchanged|re-encrypted>; usage <the --usage string>; context <n>k
```

**Sessions and costs.** The coordinator registers each runner as `painel.py session … kind=fase label=<code>` (`kind=correção` for a fix), writes its `sinal` from the notice (`ci`, `cr`, `crFix`), and reads its Claude cost when it archives it, as for a phase. The second harness's usage stays in the `usage` part of the event's `log` line.

## Lease heartbeat

The runner cannot write the store, so the coordinator keeps the lease. A tool entry may set `lease_ttl_minutes` (integer ≥ 1); `claim` and `heartbeat` use it for that tool's leases and fall back to `default_lease_ttl_minutes` and `tester_lease_ttl_minutes` without it. The runner tool sets 200, which covers `max_session_hours: 3`.

At each hourly check the coordinator renews (`painel.py heartbeat … --runner <the runner's session id>`) the lease of every runner whose `read-session` status is `working` or `blocked`. A blocked runner waits for the owner (see "Permissions") and does not fall into the dead-runner path. A runner whose session ended or failed without an outcome notice is a dead runner (see "Failure, retry and handoff").

A runner stopped by the usage limit is paused, not dead. At the hourly check, before the dead-runner path, the coordinator detects it from the events it already reads: a `rate_limit_event` with a status other than `allowed` or `allowed_warning` at its top level or in any `unifiedWindows` entry, or a last `result` error naming a usage or rate limit. It marks the row `wait="quota: until <ISO>" waitChild=<the runner's session id>`; the stage keeps its slot and `show` lists it under `quota pauses:` until its reset (`(resume now)` after).

While the pause lasts the coordinator cannot renew the lease of a stopped runner. `reconcile` marks a lease that expires during the pause (the row has a `quota:` wait whose `waitChild` is the lease's runner) stale without counting the expiry: `expiries` is unchanged and the log line is `<job>: lease expired during a quota pause (not counted)`. At the resume the coordinator first re-claims the job for the same runner (`painel.py claim … --runner <the same runner id>`), which accepts a job whose only lease is stale and keeps its attempt. A `claim lost` changes nothing else: the runner goes on and its outcome is emitted late on the stale lease (`emit` writes `late: true`).

## Failure, retry and handoff

- **`failed`**, emitted by the coordinator from the runner's notice: `reconcile` counts the attempt (the effort rises, the tier never) and the coordinator creates a new runner for the next attempt. When the failure is a red CI cycle, the coordinator first runs the Opus diagnosis subagent and passes its `Direction:` line. After `max_attempts`, the stage becomes `falhou`.
- **`handoff`**, at `max_session_hours`: the runner pushes a `WIP <código>: passagem por contexto` commit, comments the handoff on the sub-issue and notifies `handoff`; the coordinator emits it and creates the successor runner with the `Resume:` line.
- **A dead runner:** the hourly `reconcile` makes its lease stale at expiry and counts the expiry, which does not fail the attempt. The coordinator then creates a new runner once; the second expiry puts the stage `esperando dono`. This path applies only to a runner not paused by the usage limit: a runner paused by the limit is not dead, its expiry is not counted and it does not use the "create a new runner once" step (see "Lease heartbeat"). A resumed runner that stops again with no limit sign goes through this path from its first step.
- **A sign-in failure** (the private script exits 3 because it cannot decrypt, or the CLI fails to sign in after a good decrypt): `failed` with the note `sign-in failed`. The coordinator sets the stage `esperando dono` and notifies the owner, who signs in again by link and code in a runner session.
- **`merge not done: PR <n>`**: the runner's `failed` after 90 min without the merge of its green PR. The coordinator reads the PR by `scripts/ci/ciStatus.mjs` and its `mergeable_state`; green and mergeable, it merges the PR, ticks its `## Checklist` and closes the sub-issue, and emits `done` with the note `merged by the coordinator after the runner's merge wait`, so no attempt is counted. Otherwise it emits the `failed` as any other (the attempt is counted).
- **`PR closed without merge: PR <n>`**: the runner's `failed` when its PR was closed without a merge during the merge wait. The coordinator emits the `failed` as any other (the attempt is counted) and creates a new runner by the usual order.

## Context budget

Runner sessions use the `budget` mode of their tool's `context_control` (private `config/tools.json`), with these keys, in this order:

1. `max_jobs_per_session: 1`: one runner session per job, so each starts with a fresh context;
2. `max_session_hours: 3`: then a handoff, except in the merge wait ("Runner steps", step 11);
3. `phase_soft_minutes: 20`: the longest headless run (`runnerSteps.mjs --timeout 20m`);
4. `max_local_gate_cycles: 3`;
5. `max_ci_fix_commits: 2`;
6. `tester_batch_steps`: validated but unused, because no tester job is pinned.

`painel.py config-check` validates `context_control` when present: `mode` is `tokens` or `budget`; in `budget` mode the keys above are integers ≥ 1; in `tokens` mode `coordinator_pct_limit`, `phase_soft_tokens`, `phase_hard_tokens` and `tester_soft_tokens` are integers ≥ 1; no key is required besides `mode`; any other key is an `invalid:` line. The coordinator keeps the `tokens` mode with the absolute limit of "Session switch" in `implementar-fila` (350 thousand tokens, or the session's autocompact threshold minus 80 thousand when that is lower); `coordinator_pct_limit` is validated but read by nothing, and the runner reads no other budget.

## Logs

Each job keeps `$HOME/runner-jobs/<job-id>/`, outside `/tmp`, with:

- `prompt-<n>.txt` and `allow.json`;
- one `run-<n>/` folder per headless run (the private script's `--out-dir`): the stream log, the error log, `quota.txt`, `bypass-denied.log`, plus `script.log` with the private script's own output;
- `audit-<n>.txt`, `gates-<n>.log` and `usage.json`.

The CLI cannot write there: its sandbox writes only the worktree and `/tmp`. The logs live until the coordinator archives the runner, which it does only after reading its outcome notice. The durable record is the PR's "Runner audit" section and the event's `usage` and `note`.

## Sign-in token

The second harness's sign-in token lives encrypted (gpg AES-256) in the private credentials repository, which only runner sessions attach (the runner session is created with it as its source); the key is a variable of the runner environment. The private script decrypts the token, installs the bypass-denying hook, runs one job with the key removed from the CLI's environment, deletes the plaintext and re-encrypts it if the token changed.

A re-encrypted token is only reported (`token re-encrypted` in the notice) and **never pushed**, by the runner or the coordinator: the stored file keeps working because the refresh token does not change. A sign-in failure follows "Failure, retry and handoff" (`sign-in failed`).

## Permissions

- **The runner never attaches the queue store.** The coordinator writes every board record of a runner job.
- **No prompts.** A Sonnet runner whose source is the private credentials repository attaches `fabianofranca/mapping` with push access with no prompt and no rule. A Haiku runner is held for the owner by the session service, `add_repo` of the queue store is denied to runners by the classifier, and `add_repo` of the credentials repository is always denied, so it stays the runner's source. Therefore: Sonnet runners, no `extra_allowed_tools`, no change to `permissions.allow` of this repository's `.claude/settings.json`, and the coordinator writes the board. A runner can create a branch on the repository but not delete one (HTTP 403).
- **A blocked runner.** A runner that still stops on a prompt, or whose GitHub write is refused (it then notifies `failed` with the note `github write refused: <call>`), is **blocked**: the coordinator notifies the owner with the runner's link and sets the stage `esperando dono`. Nothing is retried around it.
- **Private config fields.** A tool entry of `config/tools.json` may have `runner`:

  ```json
  {
    "environment": "<cloud environment name>",
    "source_repo": "<owner/repo>",
    "script": "<path of the private script, relative to the source checkout>",
    "quota_buckets": { "q5h": "<bucket id>", "qweek": "<bucket id>" }
  }
  ```

  `config-check` validates `environment`, `source_repo` (`owner/repo`) and `script` (relative, no `..`) as non-empty strings, and the optional `quota_buckets` as an object with only `q5h` and `qweek`, each a non-empty string; each problem is one `invalid:` line. `brief` prints them, so the coordinator finds the environment with `read-session` (`environments`) and passes `source_url`, and the runner finds the private script and the quota lines, without any of these names in this repository. The public example gives `generic-runner` a `runner` object with placeholder values that `config-check` accepts.

## Event processing

The board is turned on (`job_board: "on"`), and `reconcile` runs only in the coordinator's session: after each runner outcome notice and at each hourly check, as `painel.py reconcile <store> --mapping-dir <clone>` and then `painel.py push <store> --paths state,jobs,leases,events,README.md`. On a push conflict (exit 1), the coordinator runs `git -C <store> fetch` and `git -C <store> reset --hard origin/main`, then runs `reconcile` again, up to 3 times; if it still fails, it notifies the owner. The coordinator keeps rendering `README.md`, so one process writes `state/` and `README.md`.

- **Only runner jobs go through the board.** The coordinator runs its own Claude jobs as today (direct `row` and `phase` writes, no `claim` or `emit`); for a runner job it writes only `claim`, `heartbeat` and `emit`, and `reconcile` applies the event to `state/` (it never also writes `phase` for that job).
- **Order for a new runner job:** `reconcile` and `push` (so `jobs/<job-id>.json` is current), `brief`, `spawn-session`, then `claim`. `claim`, `heartbeat` and `emit` need a clean, pushed store checkout, so the coordinator pushes its own writes first.
- **The owner disables the store's `reconcile.yml` before `job_board` goes on**; a later stage decides whether the workflow comes back.
- **No runner comments anywhere but its own PR and sub-issue**, and owner commands are read only in the queue chat. Notifications are posted by the reconciler, never by runners.

**`code_review` jobs.** The queue's row has the field `review`, which the coordinator writes: at the closing, `review=pending` when `scripts/ci/riskTriggers.mjs` gave `nenhum gatilho`, and `review=closing` when the closing ran `/code-review high`; `review=done` on the reviewer's notice; `reconcile` writes `review=failed` when the job fails `max_attempts` times or its lease expires twice, so it is not derived again. `jobs` derives `<issue digits>-code_review` (tier `standard`, effort `high`, requires `code`) for each `concluída` row with `review=pending`, and none for the other values. A pin never applies to it, and no second-harness tool lists `code_review` in its routing. Right after the epic's merge, the coordinator creates one Sonnet reviewer session with the message of `docs/FLOW.md` › "For the per-epic CR reviewer", whose last step names the queue coordinator's id instead of the nightly one, and archives it on its notice. The nightly per-epic review keeps reviewing the epics merged outside the queue and skips these by the round issue's `cr-epic` marker.

## Pilot measurement

The pilot stage is **#3396** (`compareProposals` pairs a change twice): one `src/model/` fix with its failing test already described, MCP patch, so it also exercises `mcp_rc` through a runner. It is detailed to `ready` by `/detalhar-backlog` and pinned with `pin #3396 <tool>` before the window.

- **Window:** 2026-12-08 09:26 UTC to 2026-12-15 09:26 UTC. The owner avoids other use of the second harness in that week, or notes it in the pilot issue.
- **Review:** while the pilot issue is open, every pinned job gets `brief --review high`, so every runner PR has a `/code-review high` count.
- **Cost per job:** the 5 h quota points (`q5h` of `usage`), the headless tokens, wall time and runs from `usage`, the runner's US$ (Sonnet) and the reviewer subagent's share from the session cost.
- **Cost per week:** the `qweek` reading of the first job against the last reading of the window. Before the window, check in the first run's `quota.txt` whether the weekly bucket is a rolling window.
- **Quality:** CI red after the PR, gate cycles, review findings (N, X), attempts and handoffs, audit failures, the stage's tester findings by severity and fix rounds, and the findings of the `code_review` job. They are compared with the Sonnet phases of a similar size in `meta.sessions` (`painel.py uso`).
- **Report:** the stage's closing creates the `roadmap` issue "Pilot of the second harness on #3396: cost and quality report" (`impact: medium`) with this method. The coordinator or the supervisor posts the report there after the window and the pilot's merge. The decisions on the Control Tower, the per-tool metrics and the English vocabulary follow it.

## Prerequisites

Outside this repository, after the epic's merge and the coordinator's session switch, before `job_board` goes on:

1. The owner disables `reconcile.yml` in the queue store.
2. The private `config/tools.json` gets the second harness's runner tool in place of its current second-harness entries (they list job kinds that "Roles" keeps on Claude). It has `capabilities: ["code"]`, `tiers: ["standard"]` (with its `tier_map`), `routing` `only` with `job_kinds: ["phase", "fix"]`, the `context_control` budget of "Context budget", `lease_ttl_minutes: 200`, `runner` and `max_slots: 1`. No second-harness tool lists `code_review`, and `config-check` prints `config ok`.
3. One throwaway runner job (no PR, a throwaway branch) runs through `runnerSteps.mjs` and confirms that `runnerAudit.mjs` reads a real run folder; a mismatch is fixed by a fast track before the pilot.
4. `config/queue.json` gets `job_board: "on"`.

The coordinator writes steps 2 to 4 only with the owner's explicit go in the queue chat (`config/` only on an owner decision). Optionally, the private credentials repository's runner instructions point to this file; that is an owner commit, because a phase session cannot attach that repository.
