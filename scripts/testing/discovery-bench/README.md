# Discovery measurement

Stage #3088 (decisions 28 to 36). The measurement answers one question: **how far does an agent get on its own when it
brings a component from a design into a Mapping library, with only the two servers' tools, instructions and
resources?** Four fixed cases are each given to a fresh agent in an empty folder; a fresh reviewer scores how faithful
the library's drawing is to the reference. A change to the format's pages, hints or tools is measured by running it
again and comparing.

It is run **on demand by an agent session**, when the owner asks or when a stage's plan lists a measurement. Never by
CI and never by the cloud tester, except for `--dry-run` (`docs/TESTING.md`, "Discovery measurement (on demand)"). A
measurement **never blocks a merge**: its numbers go as a comment on the stage issue.

## What it measures

Per case, three parts:

- **valid** (scored, 0 to 2): `validate_library` of the agent's `library/`: 2 valid with no warning, 1 valid with
  warnings, 0 invalid or missing.
- **fidelity** (scored, 0 to 2 per criterion): the harness draws the agent's library with the case's instances in both
  modes (`light` and `dark`) and a fresh reviewer compares it with the reference on `rubric.json`: size, layout and
  spacing, color and tokens, text, variants. Its JSON is validated, with one retry. A case with no library, or one
  that cannot be drawn, scores 0 and skips the reviewer.
- **where it got stuck** (reported, not scored, read from the logs by `metrics.mjs`): the resources read and their
  order, whether `mapping-docs://MODEL.md` was read first, the `validate_library` rounds, each path that kept the same
  problem (file, path and code) for three rounds in a row, the hints received (the codes `component.unknownKeyUse`,
  `component.unknownKeyUseEither`, `component.expectedOneOfUse`, `component.expectedLayoutFlowUse`,
  `component.expectedSizeUse`, `component.expectedSizingUse` and `spec.tokenKeyDtcg`, and the texts `; this format uses`, `; this format writes` and
  `looks like a DTCG document`), the tool errors by code, whether `plan_tokens_import` was used, the time and the cost.

## The cases

`cases.json` holds four cases; each gives the component's node id, the type id the prompt asks for, the instances the
drawing uses and the format keys it exercises:

| Case | Component  | What it exercises                                                                         |
| ---- | ---------- | ----------------------------------------------------------------------------------------- |
| `c1` | Tag        | `hug` on both axes, padding, a minimum height, a corner radius, two color variants        |
| `c2` | List row   | a fixed leading box, a text column that fills, two lines, a trailing value, centered text |
| `c3` | Toolbar    | space between, an absolutely positioned badge, clipped content, a weighted spacer         |
| `c4` | Chip group | wrapping with a line gap and a maximum per line                                           |

None is a subject the screen benchmark reserves. The design is in `export/` in a neutral vocabulary of auto-layout
nodes (`case-<n>.json`) and DTCG variables (`variables-light.json`, `variables-dark.json`); it names no design tool.
`answer-key/` is a valid library with the four expected components: it draws the references at `prepare`, and the
scripted agent of `--dry-run` writes it.

`--work` must be outside the repository (the harness refuses otherwise): the agent starts there and would read the
repository's `CLAUDE.md` and skills. Run it from an account whose user-level memory (`~/.claude/CLAUDE.md`) holds nothing
about the format, or the agent reads that too. A `--dry-run` writes its results into `<work>/results`, never into the
committed folder.

## The two servers

The agent's `.mcp.json` has only these, each behind `../screen-bench/recorder.mjs` (the logs stay outside the agent's
folder):

- `mapping`: the Mapping server under test, with the agent's folder as its root (`--mcp <file>`, or the commit's
  `dist-mcp/mapping-mcp.js`, built by `prepare`).
- `design`: `design-server.mjs`, a small stdio server with three read-only tools: `get_node_tree`, `get_variables`
  and `get_node_image`.

The agent's folder holds nothing else: no `AGENTS.md`, no skill, no recipe. `prompt-agent.md` gives the component's node
id, the type id, the folder `library/` and asks to keep the design's property names as the field keys; it says nothing
about method.

## A measurement from start to finish

From a clean clone, on the commit to measure:

```bash
B="node scripts/testing/discovery-bench/bench.mjs"
$B prepare                      # builds the Mapping server (or takes --mcp), draws the references
$B run                          # one fresh agent per case (20 minutes each at most)
$B collect                      # reads both logs, validates the library, draws it in both modes
$B review                       # one fresh reviewer per case; its JSON is validated, with one retry
$B report --label baseline      # writes results/run-<nn>-baseline.json and prints the table
$B compare baseline after       # the difference per part, with the process side by side
```

`--help` lists the commands and options. Options: `--work <dir>` (default `<tmp>/discovery-bench`), `--results <dir>`,
`--case <id>` to run one case (a partial run cannot be compared with a full one: `compare` refuses it), `--parallel <n>` (agents and reviewers at once, default 2), `--timeout-minutes <n>`,
`--agent-cmd` and `--reviewer-cmd` (templates, below), `--mcp <file>` and `--dry-run`.

To measure a server from another commit (the baseline of a stage), build it there and pass it with `--mcp`; the
harness, the cases and the answer key stay those of the working tree.

### The agent commands

Both are templates; the prompt always arrives on stdin and `{mcpConfig}` is the case's `.mcp.json`. The defaults need
the `claude` CLI:

- Agent: `claude -p --model sonnet --effort medium`, tools limited to the two servers and file reads and writes (no
  shell), started in the case's empty folder.
- Reviewer: `claude -p --model opus --effort high`, only `Read`, started in the case's `review/` folder.

Another client is another template.

### Resume

Every command skips what is already done: `run` skips a case with a `run.json`, `collect` one with a `collect.json`,
`review` one with a `review.json`. An interrupted measurement is resumed by running the same commands again with the
same `--work`; to redo a case, delete its folder (or the one file) under `<work>/runs/<case>/`.

**`report` refuses to write while a case has no valid review**: it never writes made-up results. A session that cannot
run the agent or the reviewer reports to the orchestrator, who calls the owner.

### `--dry-run`

`dry-run.mjs` holds a scripted agent, a scripted reviewer and a Mapping stand-in (the design server is the real one), so
`tests/tooling/discoveryBench.test.ts` runs the whole pipeline in `npm test` without a model and without the built
server. Its numbers mean nothing; a result written with `--dry-run` carries `dryRun: true`.

## Where the results go

- `results/run-<nn>-<label>.json` is committed: date, commit, the Mapping server measured, the two commands, the
  totals per part and criterion, each case's grade, reasons and process metrics, and the cost. Logs, transcripts and
  images are not committed.
- The table goes as a **comment on the stage issue being measured**, with the drawings in the `evidencias` branch
  (`docs/FLOW.md`, "Bug evidence"). Each gap found becomes a `roadmap` issue with the measurement's numbers.

## Index of the measurements

| File                                   | Label              | Commit                                                                      | What it measured                                                                                                                                                            |
| -------------------------------------- | ------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `results/run-01-baseline.json`         | `baseline`         | `84cd79bf` (server built from `f06e410`, the epic's merge base with `main`) | First measurement, stage #3088 (FD6): valid 8/8, fidelity 0/40 because no case could be drawn (`drawing mode not declared`: no agent declared the `light` and `dark` modes) |
| `results/run-02-format-discovery.json` | `format-discovery` | `84cd79bf` (the epic with FD1 to FD5)                                       | Same cases on the epic's build: valid 8/8, fidelity 0/40 for the same reason; the model page was read first in 4 of 4 cases (0 of 4 in the baseline)                        |
