# Screen-quality benchmark

Stage #3584 (decisions 20 to 26). The benchmark answers one question: **how good are the screens an agent builds with
the Mapping MCP, on a library it has never seen?** Ten fixed cases are each built on both shared test libraries
(`ui`, rich, and `blocks`, bare) by a fresh builder agent, and a fresh reviewer agent scores each result against a
rubric. A change to the workflow (a skill, a rule, a tool) is measured by running it again and comparing.

It is run **on demand by an agent session**, when the owner asks or when a stage's plan lists a measurement. Never by
CI, never by the cloud tester (`docs/TESTING.md`, "Screen-quality benchmark (on demand)"). A measurement **never blocks
a merge**: its numbers go into the notice and the merge request.

## What it measures

- **Nine criteria**, 0, 1 or 2 points each (`rubric.json`): right component, hierarchy, spacing and proximity,
  alignment, contrast, states, content fidelity, overflow and rationale. `overflow` is computed from the recorded
  session (the proposal's own plan); the reviewer scores the other eight. `states` is left out of a case that
  expects no state.
- **Process metrics**, reported and not scored: planned before proposing, drew before proposing, rounds (`plan_changes`
  calls), library reads, tool errors, proposals, duration and cost (when the client reports it).
- **Design audit counts**, reported and never scored (`design` in `collect.json` and in the result): `collect` calls
  `audit_container` with `proposal` on each container the proposal created and records `{ must, should, checks }`
  summed over the containers of the pair; `report` sums them per library next to the process metrics and `compare`
  shows the two measurements side by side, with "—" for one that predates the metric. A failed audit call counts
  nothing and never stops `collect`; a pair with no proposal has `design: null`. The criteria, points, cases and
  reviewer do not change.
- **Wrong-component share** on the references drawn in the same library as the target: the share of regions whose type
  the build did not use. Above 20% it is flagged (the revisit criterion of the roadmap's image similarity search).

## The cases (reserved subjects)

`cases.json` holds ten cases, each built on both libraries (20 builds per measurement):

- Written requests: `w1` order list with search and a filter, `w2` sign in, `w3` profile settings, `w4` an empty cart,
  `w5` a form with a validation error.
- References (images of our own, drawn at `prepare` time by the commit's server from `references/ref-*.operations.json`,
  which are also the answer key): `r1` Notification settings and `r2` Product details with `ui`, `r3` Inbox and
  `r4` New contact with `blocks`, `r5` Dashboard with the notes library.

These ten subjects, and the **Team** screen of `tests/fixtures/screen-libraries/`, are **reserved**: they are what
the benchmark measures, so no skill, guide, rule or example may use them as a worked example. The measurement would
stop measuring.

## A measurement from start to finish

From a clean clone, on the commit to measure:

```bash
B="node scripts/testing/screen-bench/bench.mjs"
$B prepare                      # builds the throwaway workspace from the commit's local release
$B run                          # one fresh builder per case and library (20 pairs, 20 minutes each at most)
$B collect                      # reads each log and proposal, draws the proposals
$B review                       # one fresh reviewer per pair; its JSON is validated, with one retry
$B report --label baseline      # writes results/run-<nn>-baseline.json and prints the table
$B compare baseline after       # the difference per library and criterion
```

`--help` lists the commands and options. Options: `--work <dir>` (default `<tmp>/screen-bench`), `--results <dir>`,
`--case <id>` and `--library <id>` to run a part, `--parallel <n>` (builders and reviewers at once, default 3),
`--timeout-minutes <n>`, `--builder-cmd` and `--reviewer-cmd` (templates, below) and `--dry-run`.

`prepare` runs `npm run build:mcp` and `scripts/release/workspaceAssets.mjs`, then `setup.sh` of `examples/workspace/`
with `MAPPING_RELEASE_BASE=file://…` (the recipe of R40). What the builder finds (the `AGENTS.md` block, the installed
skills, the guide inside the server) is exactly what the commit ships. **Take a baseline on a commit without the
change being measured.**

### The agent commands

Both are templates; the prompt always arrives on stdin and `{mcpConfig}` is the pair's MCP configuration (the recorder
sits in front of the server). The defaults need the `claude` CLI:

- Builder: `claude -p --model sonnet --effort medium`, tools limited to the `mapping` server and file reads and writes
  (no shell), started in the workspace.
- Reviewer: `claude -p --model opus --effort high`, only `Read`, started in the pair's `review/` folder.

Another client is another template. The builder's prompt (`prompt-builder.md`) says nothing about method, skills or
checks; the reviewer's (`prompt-reviewer.md`) never names the measurement.

### Resume

Every command skips what is already done: `run` skips a pair with a `run.json`, `collect` one with a `collect.json`,
`review` one with a `review.json`. An interrupted measurement is resumed by running the same commands again with the
same `--work`; to redo a pair, delete its folder (or the one file) under `<work>/runs/<case>-<library>/`.

A pair whose builder cannot run (no CLI, no credit, a limit) is a `builder-error`. **`report` refuses to write while a
pair has no valid review**: it never writes made-up results. A session that cannot run the builder or the reviewer
reports to the orchestrator, who calls the owner.

### `--dry-run`

`dry-run.mjs` holds a scripted builder, a scripted reviewer and a server stand-in, so `tests/tooling/screenBench.test.ts`
runs the whole pipeline in `npm test` without a model and without the built server. Its numbers mean nothing; a result
written with `--dry-run` carries `dryRun: true`.

## Where the results go

- `results/run-<nn>-<label>.json` is committed: date, commit, MCP version, the two commands, per library and criterion
  the score and the maximum, the scores per case, the process metrics, the design audit counts per library, the wrong-component share and the cost. Logs,
  transcripts and images are not committed.
- The table goes as a **comment on the stage issue being measured**. The drawings go to the `evidencias` branch at
  `<phase sub-issue>/<case>-<library>.png`, in one commit (`docs/FLOW.md`, "Bug evidence"), and the comment links them.
- `compare <a> <b>` marks a criterion **moved** when it changed by 3 points or more, **uneven** when it moved on one
  library and not on the other (the change depends on metadata or names) and lists the **drops**.

## Index of the measurements

| File                                   | Label            | Commit | What it measured                                                                                                                      |
| -------------------------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `results/run-01-baseline.json`         | baseline         | SB3    | the epic before the `screen-builder` skill                                                                                            |
| `results/run-02-screen-builder.json`   | screen-builder   | SB6    | the epic with the `screen-builder` skill installed                                                                                    |
| `results/run-03-design-guidance.json`  | design-guidance  | DG6    | the epic with `get_design_guidance` and the design guide                                                                              |
| `results/run-04-intent-tree.json`      | intent-tree      | IT4    | the epic with `create_tree`, `get_tree` and the tree playbook (measured on the IT4 working tree before its commit: `dirty: true`)     |
| `results/run-05-component-search.json` | component-search | FC5    | the epic with `usage`, `search_components` and `render_catalog`                                                                       |
| `results/run-06-screen-patterns.json`  | screen-patterns  | SP5    | the epic with `list_patterns`, `get_pattern` and `translate_roles` (SP1 to SP5 merged; the builders called none of the three on `ui`) |
