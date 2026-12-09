---
name: detalhar-backlog
description: Coordinates Opus subagents (at high or medium effort by the skill's criteria) that detail, as `ready` stages, every open `roadmap` and `bug` issue of fabianofranca/mapping that is not yet `ready` or `in-progress`. Before detailing, a grouping subagent proposes merging issues into a single epic (fewer small MCP versions, one tester round for several) and the owner decides. The subagents' questions always reach the owner through the question picker, with a recommended option. Use when the owner asks to detail the backlog, the roadmap issues, the pending bugs or "everything that is not ready", or runs /detalhar-backlog.
compatibility: Requires git and gh (REST API). Uses subagents and a question picker when the harness provides them; runs sequentially in the current session with plain chat questions otherwise.
---

# Detail the backlog

This session is the **coordinator**. It details nothing on its own: it delegates to Opus subagents (`spawn-subagent`), takes their questions to the owner (`ask-owner`), hands the answers back (`message-subagent`) and checks the result. Whoever details follows `docs/PROCESS.md` ("Detailing a stage", "Impact", "Bugs and visual evidence", "Model use" and "Automated flow", item 2).

Run this chat in **Auto** mode: a subagent that asks for permission stays stuck, because nobody is watching (`docs/PROCESS.md`, "Limitations"). The coordinator may run on Sonnet; the judgment stays with the subagents, which run on Opus.

**This skill is the explicit effort request:** every subagent runs at an explicit `effort`, `medium` for the grouping and `high` or `medium` per unit, by the criteria in "Detailing effort". Each subagent does the whole unit (reads, drafts, checks, asks through the coordinator and writes the issues), so all the judgment runs at the requested effort. No manual prompt for the owner to open a session. All GitHub reads and writes use `gh api` REST (no GraphQL, no `gh issue` porcelain).

### Harness mapping

Vocabulary and full contracts live in [`docs/HARNESSES.md`](../../../docs/HARNESSES.md) › "Portable actions".

| Action             | Claude Code tool and parameters                                                                                                                  | Fallback when absent                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spawn-subagent`   | `Agent` with `subagent_type: general-purpose`, `model: opus`, `run_in_background: true`, `effort: high` or `medium` (of the unit), `description` | Partial (shared folder, no model/effort choice): inherit model, state effort in the prompt, run units one at a time. None: run each unit sequentially in the current session. |
| `message-subagent` | `SendMessage` with `to` = the subagent id                                                                                                        | Start a new unit with the original prompt plus `RESPOSTAS #n` appended.                                                                                                       |
| `ask-owner`        | `AskUserQuestion` (loaded with `ToolSearch` when deferred)                                                                                       | Plain chat message with the same numbered questions and options, recommended first.                                                                                           |
| `notify-owner`     | `PushNotification` (loaded with `ToolSearch` when deferred)                                                                                      | None; the chat message is the notice.                                                                                                                                         |
| `load-tool`        | `ToolSearch`                                                                                                                                     | None (no-op).                                                                                                                                                                 |
| `schedule-wakeup`  | `send_later` (60 min)                                                                                                                            | None; check progress on demand.                                                                                                                                               |
| `cancel-wakeup`    | `delete_trigger`                                                                                                                                 | None (no-op).                                                                                                                                                                 |
| `archive-session`  | `archive_session` (only when a remote session id was returned; a background `Agent` subagent has nothing to archive)                             | None (no-op).                                                                                                                                                                 |

In a shared-board swarm harness, see [`docs/HARNESSES.md`](../../../docs/HARNESSES.md#shared-board-swarm-harnesses) for running the grouping and detailing units as tier-pinned swarm workers while the main chat coordinates questions and validation.

## Arguments

`/detalhar-backlog [#n ...] [paralelo=N] [sem-agrupar] [alto=#a,#b|nenhum]`

- `#n ...`: details only these issues. Without the list, it details all the candidates. 2 or more `#n` are a delivery candidate: step 2 proposes them as one integrated delivery (workstreams that N agents build in parallel on one integration branch, tested together and merged once), and the owner is asked per group whether it is one delivery or separate stages.
- `paralelo=N`: how many detailing subagents run at the same time. The default is **3**.
- `sem-agrupar`: skips the grouping, and each issue becomes its own stage, without asking about a delivery.
- `alto=#a,#b`: these issues (or the groups that contain them) call for high effort, on top of those the criteria point to. `alto=nenhum`: no unit is treated as high, and all of them run at `effort: medium`.

## Rule for questions to the owner

Every question to the owner goes through `ask-owner`, **never** through loose text in the chat (except when the harness falls back to plain chat):

- each question stands on its own, because the owner may see only the dialog: it starts with `#<n> — ` and cites what it needs from the issue;
- it has 2 to 4 options, and the **recommended** one comes first, with " (Recomendado)" at the end of the label;
- the header has at most 12 characters;
- at most 4 questions go in each call. If there are more, make another call, one issue (or group) per call whenever possible;
- the answer in "Other" and the owner's notes go to the subagent **without changing a single word**.

Before each call, run `notify-owner` with a short message, for example "Detalhamento: 2 perguntas da #896". The owner uses a phone and may not be looking at the chat. Use `load-tool` first if `notify-owner` or `ask-owner` is deferred in the current harness.

## Detailing effort

The detailing of a unit runs at `effort: high` when the plan depends on fine judgment, and a mistake in it is costly in the implementation. A unit calls for high when it:

- touches a schema, a format (`docs/FORMAT.md`, `docs/SPEC-FORMAT.md`, `docs/COMMENT-FORMAT.md`) or a migration;
- touches the saving or the integrity of `mapping.json` (`src/store/session.ts`, revision, conflict), data loss or security (CSP, Trusted Types);
- touches a cross-cutting architecture rule: the hierarchy settling (`src/model/hierarchySettle.ts`), the store and undo, the `projectIndex`, the `CanvasController`, the contract of the MCP tools;
- should go past about 5 phases, or merges 4 or more issues;
- includes a `ready` whose plan changes (replanning), or is a `code-review` round with many findings to plan.

As for the **phases** of the models and effort table (decision 11 of #1324): a phase that touches the flow infrastructure or something critical gets a **high** coordinator **with `/code-review high`**, whatever its size. Risk triggers:

- the skills `implementar-fila`, `detalhar-backlog`, `supervisionar-fila`, `via-rapida`, `queue-runner` and `session-spawner`, the `painel.py`, or a rule (not just the text) of `docs/FLOW.md` or `docs/PROCESS.md`;
- the runner protocol and its security checks: `docs/WORKER-PROTOCOL.md`, `scripts/ci/runnerAudit.mjs` and `scripts/ci/runnerSteps.mjs`;
- `.github/workflows/`, `scripts/release/`, `scripts/ci/distBudget.mjs` (the ceiling guards; `scripts/ci/dist-budget.json`, which the raise writes, does not count) or `mcp/version.ts`;
- the schema or format version (`formatVersion`);
- the saving of `mapping.json` (`src/store/session.ts`) or the CSP (`pwa/csp.ts`).

At the epic closing, `scripts/ci/riskTriggers.mjs` checks the same triggers on the diff; whoever changes this list changes the script in the same PR.

The phase line says which trigger made it high (for example, "Sonnet high, with `/code-review high` (trigger: skill implementar-fila)"). Whoever adds a decision to a stage in progress **reclassifies** the effort of the phases that are not finished yet; if one becomes high, the phase is told that `/code-review high` now applies.

Everything else runs at `effort: medium`. When in doubt, recommend high (`docs/PROCESS.md`: when in doubt, the higher one wins), with the reason. The `alto=` argument adds units or turns the rule off.

## 1. Candidates

1. List open issues via `gh api` REST (filtering out pull requests and keeping only `number`, `title`, and `labels` so the body of all of them does not exceed context limits): once with `gh api -X GET 'repos/fabianofranca/mapping/issues?state=open&labels=roadmap&per_page=100' --jq '[.[] | select(.pull_request == null) | {number, title, labels: [.labels[].name]}]'` and once with `labels=bug` (repeat with `page=2`, … if a page returns 100 items).
2. Keep only those that have **neither** `ready`, `in-progress`, `via-rapida` nor `step`, and leave out the issues whose title starts with "Teto do dist/index.html acima dos limites" (the `bug` of the ceiling raise, stage #1802: it is a review request for the owner, not a defect to plan, and stays with their review in the supervisor's chat; say so when listing what was left out). With the `#n ...` list, use its intersection with the candidates and say which numbers were left out and why.
3. Order: `severity: high` and `impact: high` first, then `medium`, then `low`; on a tie, the lower number comes first. The order of the Project "Mapping - Backlog" is the owner's, and the tools cannot reach the Project.
4. With no candidates, say so and finish.

**Code reviewer issues** (label `code-review`, `docs/PROCESS.md` "Code review"): the round's issue (`roadmap`, title "CR base …" or "CR épico …") lists many findings, and each high or medium defect in it already has its own `bug` issue, cited in the body. The detailing of the round covers only the findings that do **not** point to a `bug`. Pass this on to the grouping subagent, so it merges each `bug` with the round or with other candidates of the same area, or splits the round by area, without detailing the same finding twice.

## 2. Grouping (one Opus subagent)

Skip this step with `sem-agrupar` or with a single candidate.

Create **one** grouping subagent with `spawn-subagent`:

- model `opus`, effort `medium`, background execution;
- description: "Agrupamento do backlog".

Message:

<!-- portuguese-guard:begin frozen report format that the coordinator parses -->

```text
You are a subagent of the coordinator: do not ask the owner anything, and your final report is the message to the coordinator. You are the backlog grouping agent of `fabianofranca/mapping`. Do not edit any issue, do not create a branch or a PR. Read GitHub issues and comments through `gh api` REST (`GET repos/fabianofranca/mapping/issues/<n>`, `GET repos/fabianofranca/mapping/issues/<n>/comments`, `GET repos/fabianofranca/mapping/issues?state=open&labels=ready&per_page=100`).

1. Read `AGENTS.md`, `docs/PROCESS.md`, the candidates <list #n — title — labels> (body and comments) and the open `ready` issues (body; the `step` sub-issues only when you need them). Do not propose touching the `in-progress` ones.
2. Propose groups: candidates that are worth more in a single epic than in separate epics. In the `code-review` issues, a finding of the round that points to a `bug` belongs to that `bug`; the round, which is a long list, may be split by area among several groups (say which items go to each). Weigh:
   - MCP version: several stages that would each raise the MCP (minor or patch) become a single version;
   - tester round: equal or close scripts run in a single round (`docs/TESTING-NUVEM.md`);
   - same area, same files or same proposed order: fewer conflicts and fewer merges of `main` into the epic;
   - same format or schema: a single version raise and a single migration;
   - the cost of merging: the big epic takes longer to reach `main` and one failure holds everyone back. Recommend at most about 8 phases per epic for a stage and do not merge anything with an unmet entry condition.
   - integrated delivery (stage #4639): a group of 2 or more issues is proposed as one **integrated delivery**, in which each issue is a workstream that N agents build in parallel on one integration branch (one epic, one tester round, one merge into `main`, one version raise per format, schema and MCP), instead of separate stages that the queue would run in series. A delivery has at most 6 issues and 16 phases (the integration phase included): a larger group is split into as many deliveries as needed (each at most 6 issues, by area; say which issues go to each), and a leftover single issue stays a standalone stage. Propose `ready` issues that fit a delivery, never `in-progress` ones. The issues the owner named with 2 or more `#n` are proposed as one group, split as above when they are more than 6.
   - group with any `bug`: the main one is the `bug` of the highest severity (on a tie, the lowest number), because the stage becomes a `bug` with the group's highest severity.
3. Also say which `ready` issues (not `in-progress`) would fit well in a group or delivery. Merging a `ready` changes an already closed plan, and that is the owner's call: propose, do not decide.
4. Mark as blocked the candidate with an unmet entry condition (external dependency, earlier pending decision), with the reason.
5. For each group and each standalone one, say whether the detailing calls for high effort, by the criteria in "Detailing effort" of the skill `.agents/skills/detalhar-backlog/SKILL.md`, with the reason in one line. Evaluate the group as it would be if the owner approved it.
6. End with the proposal as the final report, exactly in this format:

AGRUPAMENTO
G1. <short name> — #a, #b, #c<, + ready #d>
  Por quê: <versions and round it saves, common area, risks>
  Principal: #a (the one that becomes the stage; the others close as duplicates of it; in a group with a `bug`, the `bug` of the highest severity and, on a tie, the lowest number)
  Pergunta: #a, #b, #c — <self-contained question: one integrated delivery or separate stages> | Cabeçalho: <up to 12 characters>
    - Entrega integrada (Recomendado): <what the delivery saves: parallel workstreams, one version, one round, one merge>
    - Etapas separadas: <what separate stages keep: each ships as soon as it is ready>
SOZINHAS: #e, #f (each becomes its own stage)
BLOQUEADAS: #g — <reason>
ESFORÇO HIGH: G1 — <reason>; #e — <reason>   (or "ESFORÇO HIGH: nenhuma")
ORDEM: <suggested implementation order of the groups and standalone ones, with the why in one line each>
```

<!-- portuguese-guard:end -->

With the `AGRUPAMENTO`:

- one question per group via `ask-owner`, with the options the subagent gave (`Entrega integrada (Recomendado)` / `Etapas separadas`, the delivery first), and at the end a question for the blocked ones, with the options "Pular (Recomendado)" and "Detalhar mesmo assim";
- the owner's answer closes the groups. `Entrega integrada (Recomendado)` makes the group one integrated delivery (step 3, "Integrated delivery"); `Etapas separadas` keeps the group's issues as they are (each issue its own stage, no merge into one issue); a plain group merged into one serial stage is no longer offered and only an "Other" that asks for it brings it back. A dismissed question, or an "Other" without a choice, counts as the integrated delivery (the owner's standing default, which stands even for a group with a `ready` issue and replaces the "owner's call" of step 3 of the grouping message), and the decision comment records "default: integrated delivery" (pass it to the detailing subagent as the owner's decision). An "Other" option that changes a group stands as it was written. If it is ambiguous, ask one more question;
- keep the `ORDEM` for the final summary and the `ESFORÇO HIGH` for step 3. If the owner undid or changed a group, reassess the effort of the resulting units, by the criteria.

A group the owner keeps as `Etapas separadas` is not a group: each of its issues is its own stage, as without grouping.

Without grouping (`sem-agrupar` or a single candidate), read the body of each candidate (`gh api -X GET repos/fabianofranca/mapping/issues/<n>`) and apply the criteria of "Detailing effort" yourself.

The subagent finishing wakes the coordinator, which reads the report in the notification. The fallback check of "4. During" applies. If the grouping goes 3 h without news, ask the owner via `ask-owner` whether to continue without grouping ("Seguir sem agrupar (Recomendado)" / "Recriar o subagente").

## 3. Detailing (Opus subagents, `paralelo` at a time)

Each **unit** is an approved group or a standalone issue. All of them run in subagents; the effort of each (`high` or `medium`) comes from the grouping's `ESFORÇO HIGH`, the criteria and `alto=` (if the owner undid or changed a group, reassess).

### Subagents

Follow the `ORDEM`. Dependency does not hold back the detailing: the `Depende de` orders the implementation, and two units that depend on each other may be detailed at the same time. Only wait for the other one to be ready when the plan of one needs the plan of the other (for example, to use a helper that the other creates). Create up to `paralelo` subagents with `spawn-subagent` (model `opus`, background execution, `effort: high` or `medium` of the unit, description "Detalhamento — #<main> <short title>"). When one finishes, the next one starts. Keep the id of each subagent: the `RESPOSTAS` go back through `message-subagent`.

Message:

<!-- portuguese-guard:begin frozen report format that the coordinator parses -->

```text
You are a subagent of the coordinator: do not ask the owner anything, and your final report is the message to the coordinator. You are the detailing agent <of issue #n | of group #a (main), #b, #c> of `fabianofranca/mapping` (docs/PROCESS.md, "Detailing a stage" and "Automated flow", item 2). Do not use the questions tool. Do not create a branch, a commit or a PR: the detailing only touches issues ("No PR exists just to touch a plan"). Do all GitHub reads and writes through `gh api` REST (never GraphQL or `gh issue` porcelain).

1. Read `AGENTS.md`, `docs/PROCESS.md`, the unit's issues with their comments, the ones they cite and the titles of the open `ready` and `in-progress` issues, to find overlap. Read the code and docs that the plan will touch: the "Toca em:" of each phase cites files that exist.
<Group only: 2. The group was approved by the owner: <decision, in the owner's words if they wrote it>. #a becomes the stage. The content of each other goes into the body as a numbered item, with the origin, the label and the severity or impact. The others close as duplicates of #a (`PATCH repos/fabianofranca/mapping/issues/<n>` with `state=closed`, `state_reason=duplicate`), each with a comment starting with the line `Duplicate of #<a>` (which GitHub recognizes to link the issues) followed by where it went. Group with any `bug`: the stage is a `bug`, with the group's highest severity and without `impact:`; if an absorbed one has a higher severity than the main one's, change its `severity:` and say why in the comment; the impact of each absorbed `roadmap` stays in "Absorvidas". Group without a `bug`: the stage keeps the type and label of #a. In "Absorvidas", the body lists the severity or impact of each. An absorbed `bug` keeps the steps to reproduce and the evidence. <If the group brings a `ready`: its plan changes; say so in a comment on it, with the why and the owner's decision. Open `step` sub-issues: (a) of an absorbed `ready`, the phase that continues in the new plan moves to the main one (`POST repos/fabianofranca/mapping/issues/<main>/sub_issues` with `sub_issue_id=<id>` and `replace_parent=true`) and has its body updated, and the one that drops out closes `not_planned` with a comment that points to the main one; (b) of a main `ready` whose plan changes, the phase that continues has its body updated, the one that drops out closes `not_planned` with the comment, and the new ones are created and put in order (`PATCH repos/fabianofranca/mapping/issues/<main>/sub_issues/priority`). In the end, no open `step` is left hanging on a closed issue.>>
3. Draft the whole plan before creating anything: goal, what stays out, numbered decisions, epic (`epic/<name>`), versions (schema, formats and MCP: **one** MCP version for the whole stage, written as the type of the raise — `MCP: minor`, `MCP: patch` or `MCP: sem mudança` — and never as a number, because other stages detailed in parallel would pick the same one; the number is chosen at the epic closing, at the next free version of `origin/main`), records (changelog and DS), the `Impacto:` line (or the severity) and the models and effort table (an **Orquestrador** row, one row per phase and a Tester column). For each phase: the table row, the "Toca em:" (files, or a pattern with a prefix such as `tests/storage/folder*.test.ts`, and sections, **never a folder or a whole document with sections**; name every new file the phase creates, with "(novo)" after it, such as `src/model/direction.ts (novo)`; cite `docs/TESTING.md` by script, `docs/TESTING.md#R12`, and the rest of it by the `##`, such as `docs/TESTING.md#7-how-to-report-a-problem`; every `docs/*.md`, the root `.md` files and the `.agents/skills/*/SKILL.md` by `##` section, `docs/ARCHITECTURE.md#performance`, `AGENTS.md#architecture-rules` and `.agents/skills/implementar-fila/SKILL.md#<slug>` (slug: title in lowercase, without accents, `-` between the sequences, such as `for-the-owner-in-the-three-chats`; a `###` counts as the `##` that contains it; the text before the first `##` is `#inicio`); and the blocks table as `docs/TESTING-NUVEM.md#full-round-in-blocks`; the other files, including the `.md` files of other folders, without an anchor), the `**After:**` line (below), the checkboxes and the acceptance. Before writing, run `python3 .agents/skills/implementar-fila/painel/painel.py toca "<the Toca em: of each phase, comma-separated>"`: it only counts with `ok`, and the citation it calls invalid (`inválida: <citation> — <reason>`) gets fixed.
   **The `(append)` note (stage #4097).** Write `(append)` right after a citation's path, separated by a space, as with `(novo)` (`tests/tooling/queueConflict.test.ts (append)`, `docs/FLOW.md#fix-phase (append)`), when in that file or `##` section the phase only adds new lines (a new list entry or table row, new test cases, a new CSS rule block, a new function or export) and edits, moves or deletes no existing line: the queue then does not hold the stage apart from another one that cites the same file or section (except for a pair whose `formato=` is unknown or shares a format family, or that both change the schema: there the marker is ignored). Never mark: a new file (it is `(novo)`); a citation where the phase changes an existing function, component, rule block, test case or shared helper; one that carries a schema, format or MCP protocol change (a version line or list, a migration, a format rule, a tool's contract or error code); a file the phase rewrites or moves. In doubt, no marker. At the stage level a citation counts as an addition only when every occurrence of it in the ficha's `toca=` carries the marker (one phase marked and another not: not an addition), so write the marker on the ficha only under that rule.
   **The phase graph (stage #3536).** Each `step` sub-issue carries, right after its "Toca em:", the line `**After:** <code>, <code>` (the phases of this stage that must be merged into the epic before it starts) or `**After:** none`, written on every phase. A phase is after another when it uses its code, a helper or a decision of it (a real dependency), or when the two share a counted citation (the comparison of step 4, `APPEND_ONLY` and the ignored records left out). It names only earlier phases of the plan order, so the order of the sub-issues stays a valid order and none depends on a later one. The epic's records (`changelog/<name>.md` and `docs/design-system/<name>.md`) already exist when the first phase starts (the coordinator creates them with the epic), so no phase is after another only to create them. Two phases may run at the same time while they share only the generated files of `REGENERATED` (`public/guide/index.html` and the `examples/*.zip` that `painel.py phase-plan --help` lists): each is resolved by its generator, so neither needs the other in its After. The last phase of the plan order is after every other phase (directly or through the others): it is the last to merge, so it keeps the `**Testador**` section and the `mcp-rc` label, and "the last phase" keeps its meaning. Before writing, also run `python3 .agents/skills/implementar-fila/painel/painel.py phase-plan -` (or a file) with one line per phase, in plan order, `<code> | sub=#<n> | effort=<effort> | after=<codes, comma-separated, or none> | toca=<Toca em>` (the `sub` of a phase not created yet is `#0`, and the `fases=` line it prints is then only a check: the ficha's own `fases=` uses the real sub-issue numbers; `toca` is the phase's "Toca em:", comma-separated; `effort` is `low`, `medium`, `high`, `xhigh` or `max`): it checks the codes, the efforts, that each After names only earlier phases, the join rule, each phase's `toca` and that two phases with no After path between them share no counted citation. It prints `ok` and the line `fases=<P1:#10:high:-,P2:#11:medium:P1,...>` (the ficha value, each item with its fourth part, the After codes joined with `+`), or one `invalid: <reason>` line per problem: fix every `invalid:` line (put one phase in the other's After, or split the shared citation) and run it again until it prints `ok`, before creating anything. A stage without the `**After:**` line on its phases (detailed before this rule) runs one phase at a time, as before. The last phase carries the **Tester** section (`Testador`), with the scripts, the line "Passos: <n>" (the `Total:` of `node scripts/testing/round-guide.mjs --grupos <list>`) and the line "Passada visual: <list>" (or "nenhuma"). A script above 40 steps of which the stage changes only part comes in through the step ranges it changes (`R25.81-R25.100`; `passo` brings their preparations, and R0 stays whole); one above 40 steps that comes in whole carries one line with the reason. With several issues, merge the scripts into a single round.
   **Integrated delivery (stage #4639; only when the owner chose `Entrega integrada (Recomendado)` or the default applied).** The unit is one delivery: #a (main) is the stage and every issue of the group is a workstream, one letter each (`A` for the main one, then `B`, `C`, ... in order, letters `A` to `H` as `painel.py` accepts them; at most 6 workstreams and 16 phases, the integration phase included). Write in the body the line `**Workstreams:** A #a, B #b` (after `**Depende de:**`); each absorbed issue closes as a duplicate and becomes a workstream section of the body, as in a group. The phases are `<letter><n>` (`A1`, `A2`, `B1`), each one after the previous phase of its workstream, and the last phase is `INT`, after every other phase. Between workstreams, an `**After:**` only for a real dependency (a code, helper or decision that the other workstream's phase uses): a shared counted citation between phases of different workstreams with no After path is allowed (the phase PRs merge back into the integration branch), but two phases of the same workstream never share one. Check the plan with `python3 .agents/skills/implementar-fila/painel/painel.py phase-plan --streams A:#<issue>,B:#<issue> -` (the real issue numbers; the `sub` of a phase not created yet is `#0`) instead of the plain `phase-plan`, until it prints `ok`; the ficha's `streams=A:#a,B:#b` is the same list, written by the queue, and its `fases=` is the line the script prints. **One bump phase per format family and schema** (and one MCP raise for the whole delivery): the one phase that raises a format family or the schema is its bump phase, and every other phase that writes under that version is after the bump phase (`**After:**`). Write each format raise as the family plus "provisional" (`formato: spec (provisional)`), never as a number, and every gate of the new version through one named constant (`formatVersion >= SPEC_STYLES_FORMAT_VERSION`), never a bare number (`formatVersion >= 35`): the closing renumbers it. The schema is not provisional. `INT` runs the full gates (`npm run lint && npm run typecheck && npm test && npm run build`, and `npm run test:e2e` on the build), consolidates the version mentions and keeps the `mcp-rc` label. `INT` also carries the **Testador** section, with the scripts per workstream (`A: R111; B: R97, R108`): their union is the round, and its "Passos" line is the `Total:` of `round-guide.mjs --grupos` on that union (decision 24 of #4639).
   Before moving on, check the draft against the `main` code (Grep and Read), item by item, and fix whatever does not match:
   - every file, function, test, `docs/TESTING.md` step and version cited exists and says what the plan claims (the current values of schema, `formatVersion`, MCP and the libraries' `version`, read in the code);
   - no decision admits two different reasonable implementations; whatever admits them becomes a numbered decision or a question to the owner;
   - each phase fits in one session (one reviewable PR) and none depends on a later one;
   - a new script is "the next free number", goes into a block of the full round (`docs/TESTING-NUVEM.md`) and the cloud tester can run it on its own;
   - the "Sobreposição" cites the `ready` and `in-progress` issues that touch the same files, scripts or versions, with their current state (not the state from when they were cited).
4. Add to the body the line `**Depende de:** #x, #y` (or `**Depende de:** nenhuma`): only what must be on `main` before the stage starts for a reason other than sharing a file (a real dependency): code, behavior, a helper or a decision the plan uses, or the owner's order. The skill that implements the stages in sequence reads this line, and `dep=` is a hard wait: it cancels the queue's early start. A file in common with an open `ready` or `in-progress` whose "Toca em:" overlaps the new plan's is **not a dependency**: it goes only in the plan's "Sobreposição" section ("Overlap with other stages"), with the files and sections, and the queue's `toca=` comparison holds the two stages apart and opens the early start. Keep the semantic-neighbor note in that section ("If X changes that structure, it must keep Y working"). "File in common" follows the `painel.py` comparison (decisions 4 to 6 of #1440): `docs/TESTING.md` is compared by script (`docs/TESTING.md#R12` does not conflict with `docs/TESTING.md#R6`; without an anchor it conflicts with any citation of the file, and the old citation of the other `ready` issues (folder, whole document) counts as it does today: it covers what is under it and conflicts with every section), and every `docs/*.md`, the root `.md` files (`AGENTS.md`, `README.md`) and the `.agents/skills/*/SKILL.md`, by `##` section in the same way (`docs/ARCHITECTURE.md#performance` does not conflict with `docs/ARCHITECTURE.md#session-and-saving`, nor `AGENTS.md#architecture-rules` with `AGENTS.md#workflow-summary`; the other files, including the `.md` files of other folders, count whole), and do not count `docs/TESTING-NUVEM.md#full-round-in-blocks`, each epic's records (`changelog/<name>.md`, `docs/design-system/<name>.md`), `mcp/version.ts` or the append-only index citations that every stage appends to (`docs/MCP.md#tools`, `docs/AGENT-GUIDE.md#changing-a-project-proposals-for-review`, `.agents/skills/spec-author/SKILL.md#method`, `docs/ARCHITECTURE.md#where-everything-lives`, `docs/TESTING.md#start-here`, `docs/TESTING.md#8-test-scripts`, `tests/tooling/roundBlocks.test.ts`, `src/i18n/en-US.ts`, `src/i18n/pt-BR.ts`, `docs/TESTING-NUVEM.md#inicio`, `docs/TESTING-NUVEM.md#what-to-run`, `tests/tooling/testingGuide.test.ts`, `tests/examples/featureCoverage.test.ts`, `tests/examples/featureCoverage.ts`, `src/i18n/modelMessagesTemplatesPtBR.ts`, `docs/TESTING.md#appendix-a-for-the-tester-agent`, `docs/MCP.md#installation` and `docs/MCP.md#publishing-a-version-maintainers`; the list is `APPEND_ONLY` in `painel.py`, and the stage skill's "Parallel" prints the same one). Those citations stay in the phase's "Toca em:" (the phase's scope and the ficha use them): only the comparison leaves them out. If the owner's order is different, ask the owner (step 5); do not edit the other issue.
   Every issue you create (what you split off into `roadmap` or `bug`) carries in its body the line `Origem: etapa #<n>` (the stage you are detailing).
5. Product decision (docs/PROCESS.md: the expected behavior is not in an issue, doc or spec; there is more than one reasonable reading; it changes a decision already made; it touches a schema or format): do not decide alone. Gather the questions in a final report, in this format, and finish. The answer arrives later, as a message "RESPOSTAS #<main>", and you resume from there, with the context you already have.

PERGUNTAS #<main>
P1. #<main> — <self-contained question, with the context the owner needs> | Cabeçalho: <up to 12 characters>
  - <recommended option> (Recomendado): <consequence>
  - <other option>: <consequence>
(2 to 4 options, the recommended one first; up to 4 questions per message; with more, send them in rounds)

   A small decision you make yourself, move on and record as a numbered decision. Create nothing on GitHub before the answers.
6. Before creating, check whether a previous attempt already created `step` sub-issues or swapped labels on this unit; complete what is missing, without duplicating. With the answers: edit the main issue's body with the plan (`PATCH repos/fabianofranca/mapping/issues/<main>`), create each phase as a `step` sub-issue (`POST repos/fabianofranca/mapping/issues` with `labels[]=step` and then `POST repos/fabianofranca/mapping/issues/<main>/sub_issues` with `sub_issue_id=<id>`), in order, swap `roadmap` for `ready` (`PUT repos/fabianofranca/mapping/issues/<main>/labels` replaces all the issue's labels: read the current ones and send the full list, without `roadmap` and with `ready`, and then check that `bug`, `severity:`, `impact:`, `code-review` and `observador-da-fila` are still there; `bug` and `severity:` stay; `impact:` stays on a `roadmap` without a `bug` in the group, and the stage that is a `bug` does not carry it; a `ready` that is not a `bug` carries the `impact:`) and record the owner's decisions in a comment (`POST repos/fabianofranca/mapping/issues/<main>/comments`), with the date and the why.
7. Every text you write on GitHub ends with the attribution footer. Never write the number of a PR or an issue that does not exist yet (the epic's PR, for example): say "the epic's PR", and whoever opens it puts the number.
8. When done, end with one of these messages as the final report:

PRONTA #<main> — <link>
  Épico: epic/<name> · Fases: <n> · MCP: <minor, patch or "sem mudança"> · Schema: <v or "sem mudança">
  Entrega: <streams=A:#a,B:#b of a delivery, or "nenhuma">
  Modelos: Orchestrator <model>; <phase: model/effort>; Tester <model/effort>
  Depende de: <#x or nenhuma>
  Absorvidas: <#b, #c or nenhuma>
  Decisões do dono aplicadas: <short list or nenhuma>
  Sobreposição: <files or scripts in common with other ready issues, or nenhuma>
  Conferência: <what the check of step 3 fixed, or "nada a corrigir">
  Issues novas: <what you split off into roadmap or bug, or nenhuma>

BLOQUEADA #<main> — <reason>   (entry condition not met; do not comment on the issue)
FALHOU #<main> — <what got stuck and what was done>

<In parallel with you: #x, #y. If your plan touches the same things as theirs, say so in "Sobreposição"; do not coordinate with them on your own.>
```

<!-- portuguese-guard:end -->

## 4. During

A subagent finishing wakes the coordinator, which reads the report in the notification. For each report:

- **`PERGUNTAS #n`**: `notify-owner`, then `ask-owner` with the questions as they came. Answer the **same** subagent through `message-subagent` (targeting its id) with `RESPOSTAS #n` and, for each `Pk`, the chosen label and the owner's notes, or their text in "Other". If questions from two subagents arrive together, make one call per issue.
- **`PRONTA #n`**: check via `gh api -X GET repos/fabianofranca/mapping/issues/<n>` that the issue has `ready` and does not have `roadmap` (and that `bug`, `severity:`, `impact:`, `code-review` and `observador-da-fila` from before are still there; `PUT …/labels` replaces all the labels, so the swap carries the full list), that the `step` sub-issues exist (`gh api -X GET repos/fabianofranca/mapping/issues/<n>/sub_issues`) and, in a group, that the absorbed ones closed as duplicates and have no open `step` (not even those of an absorbed `ready`), and that the report carries the `Conferência:` line. A delivery (`Entrega:` with `streams=`) also passes the delivery check: the `**Workstreams:**` line of the body says the same letters and issues as `streams=`; each issue of `streams=` other than the main one is closed as a duplicate of it (absorbed issues closed as duplicates, with no open `step`); and `streams=` is consistent with the sub-issues: the `step` sub-issues carry the codes `<letter><n>` of exactly the declared letters (each declared letter has a phase) and `INT` last, with the **Testador** section on `INT`, and the `fases=` of their After lines passes `phase-plan --streams` with `ok` (run it again on the real sub-issue numbers). If anything is missing, send the subagent what is missing through `message-subagent` and wait again. With everything right, compare the "Sobreposição" with the ready reports already received in the round (which the subagent does not see): a file in common (same rule as step 4 of the message) is not a dependency: do not add `Depende de` between ready stages of the round for it; the queue's `toca=` comparison holds them apart. Still read the two plans: if the later one uses code, a helper or a decision that the earlier one creates (the subagents do not see each other's plans), that is a real dependency, so add `Depende de` to the later one. Keep the cycle check for the real dependencies (direct or transitive, reading the `Depende de` of both and of the ones they cite): if one closes a cycle, do not edit and ask the owner (edited body and a comment with the why, ending with the attribution footer). Then **archive the detailing subagent's session** (`archive-session`, with the id returned if it is a remote session; a local background subagent has nothing to archive) and note this for the final summary. Then start the next unit.
- **`PERGUNTAS #n` answered and decision recorded:** the same goes for the grouping: after the owner decides the groups, archive the grouping subagent's session (`archive-session`) and note it in the final summary.
- **`BLOQUEADA #n`** or **`FALHOU #n`**: note it and start the next one. A failure goes into the final summary; do not try again without asking the owner.

**If `message-subagent` does not reach the subagent** (session restarted, subagent lost), create a new subagent via `spawn-subagent` with the same unit message and, at the end of it, the `RESPOSTAS` already given. It is safe: step 5 of the message forbids creating anything on GitHub before the answers, and step 6 says to complete what a previous attempt left behind.

**Fallback check:** a single one, of 60 min (`schedule-wakeup`), while there is a subagent running without a report. When it fires:

- subagent with no news: schedule again. On the third time without news from the same subagent (3 h), ask the owner via `ask-owner`: "Seguir sem a #n (Recomendado)" / "Recriar o subagente" (the recreate follows the paragraph above);
- a subagent waiting for `RESPOSTAS` that the owner has not given yet is not a failure: `notify-owner` ("N unidades esperando suas respostas: #a, #b") and schedule again.

Cancel (`cancel-wakeup`) the check when there is no subagent left without a report.

## 5. Final summary

When all the subagents have finished:

1. Answer in the chat with a table: unit, issue with link, result (ready, blocked or failed), effort (`medium` or `high`), epic, phases, MCP version and "Depende de". Then, the overlaps among the ready stages, the new issues the subagents created (they were **not** detailed in this round), the units still waiting for the owner's answer and the suggested implementation order (the grouping's `ORDEM`, adjusted by the "Depende de" lines).
2. In the summary, also say which detailing and grouping sessions were archived.
3. Send a `notify-owner` with the total ("Backlog detalhado: 5 prontas, 1 bloqueada").
