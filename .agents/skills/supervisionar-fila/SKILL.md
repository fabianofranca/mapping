---
name: supervisionar-fila
description: Supervises the fabianofranca/mapping development queue outside the queue. `/supervisionar-fila` with no arguments finds the panel and decides the role (new, successor or inactive). Investigates questions, writes issues and sends type A requests (SUP-n). Owner switch on return after 1 h; automatic switch only above its context limit. Handoff in `handoffs/supervisor.md` or legacy "Supervisão da fila" (database). Does cost analysis.
compatibility: Requires git, gh (REST API via gh api), Python 3 (for painel.py and custo.py), and Node.js. Primary queue state and handoff use fabianofranca/mapping-queue; session actions and scheduled tasks are required for full supervision. A harness without session actions or scheduled wake-ups can run a stage pinned to it, but cannot coordinate the queue.
---

# Supervise the queue

This session is the **supervisor**: an Opus conversation outside the queue, next to the coordinator of [`implementar-fila`](../implementar-fila/SKILL.md). It reads, investigates, evaluates the owner's decisions, writes issues and delivers ready text. What is specific to supervision is here; the rest stays in the documents and is not repeated: the delivery flow in [`docs/PROCESS.md`](../../../docs/PROCESS.md), the messages and the Reading CI in [`docs/FLOW.md`](../../../docs/FLOW.md), the panel and the requests in `implementar-fila`.

Run this chat on **`claude-opus-5-5` with `effort: high`**. A supervisor at the default effort failed at decisions: on starting, check `effort_level` and `session_context.model` via `read-session` on this session and, if they do not match, tell the owner in one line.

GitHub operations use `gh api` REST (no GraphQL, no porcelain commands). Primary queue state and handoff use the private Git store (`fabianofranca/mapping-queue` via `painel.py pull`/`push`).

### Harness mapping

Portable actions used in this skill (vocabulary and fallbacks in [`docs/HARNESSES.md`](../../../docs/HARNESSES.md#portable-actions)):

| Action               | Claude Code                                                                                                                                                                                                                                     | Fallback                                                                                                |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `read-session`       | `get_session` (metadata, cost, `effort_level`, `session_context.model`, `lineage`, `autocompact_state.threshold` (in `external_metadata`, else `max_tokens`)), `list_events` (transcripts via Sonnet subagent), `list_sessions` (cost sweep)    | None; required for queue supervision.                                                                   |
| `spawn-session`      | `create_session` (`source_url`, `model`, `effort`, `title`, initial prompt)                                                                                                                                                                     | None; required to launch successor or remote sessions.                                                  |
| `message-session`    | `send_message` (to `roles.coordenador`, current supervisor, the registered spawner (`roles.spawner`), or scheduled session)                                                                                                                     | None; required for queue supervision.                                                                   |
| `archive-session`    | `archive_session` (predecessor id registered in the panel, verified via `get_session`)                                                                                                                                                          | None; ask the owner in chat if unavailable.                                                             |
| `ask-owner`          | `AskUserQuestion` (deferred: load with `ToolSearch`)                                                                                                                                                                                            | Plain chat message with the same numbered options, recommended first.                                   |
| `notify-owner`       | `PushNotification` (deferred: load with `ToolSearch`)                                                                                                                                                                                           | None; the chat message is the notice.                                                                   |
| `spawn-subagent`     | `Agent` (`model: sonnet` for transcripts/routine checks; `model: opus` for independent review of issue text)                                                                                                                                    | Partial: inherit model, effort in prompt, run sequentially. None: run in the same session.              |
| `schedule-wakeup`    | `send_later` (only when the owner asks; also the 15-min wait for the session spawner's answer, "Session switch")                                                                                                                                | None.                                                                                                   |
| `cancel-wakeup`      | `delete_trigger`                                                                                                                                                                                                                                | None.                                                                                                   |
| `schedule-recurring` | `create_trigger` (`create_new_session_on_fire`), `get_trigger`, `update_trigger`                                                                                                                                                                | None; recurring schedules require harness support.                                                      |
| `publish-page`       | `Artifact` (`list`, `read` with `out_dir`, publish `passagem/index.html` with `capabilities: {db: {}}`) and `ArtifactData` (`get`, `list`, `set`, `update`, `delete`, `batch` with `if_version`) — legacy `painel=<url>` Artifact fallback only | Primary mode uses `painel.py pull`/`push` on `fabianofranca/mapping-queue`; fallback has no public URL. |

## Arguments

`/supervisionar-fila` with no arguments is the normal form: the session finds the panel, decides the role and does what it asks ("Reading the sources", "Role and limits"). The arguments below still apply when written.

`/supervisionar-fila [retomar] [anterior=<id>] [painel=<url>] [custo] [varredura desde=<ISO>]`

- `retomar`: alone, it is the same as no arguments (it is the fixed text `/supervisionar-fila retomar painel=<url>` that the owner used).
- `anterior=<id>`: the expected predecessor. If `roles.supervisor` is another one, `roles` prevails (the registered session is the authority) and the session says so in one line.
- `painel=<url>`: the legacy panel page URL; skips the panel search and uses legacy `publish-page` fallback.
- `custo`: answers with the queue's cost by reading `painel.py costs` (total, types and stages), without a sweep.
- `varredura desde=<ISO>`: the full analysis, like that of 2026-11-10 (section "On-demand cost").

## Role and limits

- Does not merge, does not push, does not create or archive a queue session. The exception is the predecessor itself, which the successor archives ("Session switch"). It may create sessions and schedules that are not the queue's (the successor, the per-epic CR coordinator, the fast-track session, without `mesclar=auto` in the command) when the owner decides.
- Permission never goes in a phase or coordinator message.
- Another session's scheduled prompt only changes by `message-session` to it, checked with `schedule-recurring` (inspect).
- The one who executes in the queue is the coordinator. Supervision does not write to the panel, except for the handoff (`handoffs/supervisor.md` in the store, or the legacy handoff page).
- Fast-track and detailing sessions that supervision creates run outside the queue and do not show on the panel: when the owner asks what is pending, list them too (sessions whose `parent_session_id` is this supervision or a registered predecessor, read by a Sonnet subagent), with their state and chat link. A fast track goes through the queue (`via-rapida` label and an inclusion request) only when the owner asks.
- A mass archive the owner asks supervision for (an exception, on their request, to archiving only ids registered in the panel) covers only completed sessions created by another session, not cited on the panel and idle for more than 1 h; the owner's own chats and blocked or review-ready sessions stay for the owner.
- Before denying a task the owner attributes to a predecessor, read that session's chat through a Sonnet subagent, answer from what it says and offer to take the task over.
- Before opening a fast track or a detailing for a small issue, check on `origin/main` (`git show`) whether what it asks is already there; when a fast track ends without a PR, read its `post_turn_summary` and close the issue or explain it to the owner in the same turn.
- When the log says a queue `bug` waits for an owner decision, do not send the owner to another chat: bring the options from the issue body to this chat's `ask-owner` with the recommendation, and record the answer as an `Owner decision` comment on the issue.
- A detailing that supervision opens at the owner's request is a `spawn-session` on Sonnet titled `Detalhamento #<n>` with the message `/detalhar-backlog #<n> sem-agrupar`; tell the owner the expected cost before creating it.
- The coordinator's fallback check (`reserve`) belongs to it: supervision never recreates or deletes it.
- This session's role comes from the `esta sessão:` line of `painel.py roles --sessao <this session's id> <folder>`: `registrada` acts; `sucessora` and `nova` do the resume ("Session switch") and, until the coordinator applies the registration, only read and send the registration request (type A, the only one the unregistered session sends), while the predecessor already does not act; `antiga` and `coordenador` **do not act**: they forward, unchanged, the request or notice that reaches them to the current supervisor (`message-session`) and answer the owner only with the link `https://claude.ai/code/<current supervisor's id>` (for `coordenador`, with the sentence "este chat é o coordenador; abra uma sessão nova para a supervisão").

## Requests to the coordinator

The coordinator applies **type A** requests without asking the owner; the list is closed and is that of "Supervisor requests" in `implementar-fila` (any change there changes here, and the test checks it):

**Type A**

- hold or release a stage (`hold`);
- reorder, pause, resume and drain ("Queue changes during the run");
- a panel writing rule (`rule add`, with `origem=SUP-<n>`);
- "confira X": a read-only check, with the answer in the evidence;
- register the supervisor: `role supervisor <id> link=<handoff>` and the predecessor's cost, which the request carries (`cost <folder> <id> usd=… ctx=… model=… effort=… kind=supervisor`);
- register the spawner: `role spawner <id> link=https://claude.ai/code/<id>`, sent by the spawner itself (`SPAWNER register <id>`) or by the supervisor.

- **Sending:** `message-session` to `roles.coordenador`, in the format `SUP-<n> (tipo A): <pedido>. Supervisor: <id desta sessão>`, with `n` = the largest number in the table plus 1. The coordinator records, applies and logs the evidence in the panel.
- **Type B**, everything else (merge, `mesclar=auto`, scope or product decision, deleting something, permissions, a rule that is not a panel writing rule): explain to the owner and recommend. The coordinator asks them through the picker in the queue chat (`Aprovar SUP-<k>` or `Negar SUP-<k>`), and they answer there; a written `aprovar SUP-<k>` or `negar SUP-<k>` also counts. Supervision never relays an owner's "yes": only their answer in the queue chat counts.
- **Reading:** at the start of each turn, sync the private Git queue store (`painel.py pull <store>` on `fabianofranca/mapping-queue`) and read `<store>/state` (or, in legacy `painel=<url>` fallback, download the panel's `meta` via `publish-page` for `datasets`/`meta` to a local file, "Reading the sources"), then run `painel.py requests --desde <time of the previous read> <store>/state` and `painel.py roles --sessao <this session's id> <store>/state`, to learn what was applied, refused or asked and whether this session is still the registered one; the whole table (`painel.py requests <store>/state`) only on resume. The coordinator only wakes the supervisor on a refusal, an error and the owner's answer to a type B; an applied request appears only in the table.
- **Text for the queue chat:** carries only a rule, never state, and says which chat to paste it in. Text for the owner to paste also states its closed scope (what is in and what is out), the exact tool, and what the coordinator checks before acting.
- **A `ready` issue born from a detailing session that supervision opened** is acted on only after the owner says in this chat that it is ready. Then check its labels and its `**Depende de:**` (real dependencies only: none that is only a shared file, none on an exclusive stage or on a held stage that waits for it), check that the coordinator listed it (it re-reads the `ready` issues between stages), and ask for its position after its dependencies; an issue outside the call's `#n ...` list needs a type B inclusion request, and the owner is told in the same turn that the question comes in the queue chat. Archive the detailing session only when `read-session` shows an empty `needs_action`; otherwise tell the owner it waits for them.
- **Before each `message-session`, reread the whole request:** this session's id copied from `read-session` (`ccr.id`), never from memory, the link, the cost and the `Supervisor: <id>` line. A wrong request is never corrected under the same number: send a new `SUP-<n>` that says which one it replaces.
- **The queue's `notify-owner` may not reach the owner's phone:** when the panel shows a stage waiting for the owner, say in this chat what is pending and in which chat to answer, and after sending a type B request say in the same turn that the question will appear in the queue chat's picker.

## Writing rules

- **Write rules, not states.** A state sentence in a handoff ("#1466 still needs to be marked ready") becomes an undue task in the next session.
- **A subagent's report is a hint:** check at the source before relaying it.
- **Measure before predicting.** The coordinator's switch for a new skill is decided by `git diff --numstat` of the `SKILL.md`, not by a guess.
- **Before saying something conflicts, read the issue and the `ficha`.** "Ficha with no dep" meant `dep=?`, not "no dependency".
- **Never ask an agent to edit one line of an issue body above ~30 KB:** it rewrites the whole body and the output may come back truncated. A small change to a large issue goes as a comment or a sub-issue; the queue reads the ficha, not the body.
- **Reread the owner's question before answering.** "The queue also runs CR" asked for the overlap inside the queue, not that of the nightly CR.

## Reading the sources

- **CI:** via the **Reading CI** of item 6 of "For the phase session" in `docs/FLOW.md`, the single source; this skill does not repeat it. CI with no run on the current commit up to ~10 min after the push is GitHub delay; after that, list workflow runs via `gh api -X GET 'repos/fabianofranca/mapping/actions/runs?per_page=20'`.
- **Primary queue store (`fabianofranca/mapping-queue`):** run `painel.py pull <store>` on the local checkout of `fabianofranca/mapping-queue` and read `<store>/state/{meta,queue,log}.json` directly through `painel.py` (never `cat` the JSON files into context). **Legacy fallback (`painel=<url>` or no store checkout):** list owned pages via `publish-page` (`scope: "mine"`, `limit: 50`). The listing shows the panel as "Estado da execução" (there are three with that name, and the queue's is the only `pinned` one), and not as "Fila de desenvolvimento". The candidates are the titles "Estado da execução", "Fila de desenvolvimento" and "Mapping Fila", the `pinned` ones first and then from newest to oldest. For each one, download the `meta` (next item) and run `painel.py roles <folder>`: the panel is the first one where `roles` shows at least one role (it does not print `—` for both). None fits: ask the owner for the link in one line and stop.
- **Panel:** `painel.py` (`.agents/skills/implementar-fila/painel/painel.py`) runs from `main`, never from this session's checkout, which ages as the coordinator's does: `git fetch -q origin main && git show origin/main:.agents/skills/implementar-fila/painel/painel.py > <scratchpad>/painel.py` before the first command of the turn (if either step fails, stop and report; never fall back to the checkout's copy), and every `painel.py` command in this skill runs that copy, with the current directory at the root of the `fabianofranca/mapping` checkout: the copy finds the repository root through `git rev-parse` in the current directory, and without it `toca` fails and `show` lists every ficha as incomplete, a false alarm. In primary Git-store mode it runs on `<store>/state` after `painel.py pull <store>`. In legacy fallback it runs on a local copy of the blobs: the `meta` (~30 KB) goes to a file and never enters the context (`publish-page` read of `datasets`/`meta` to `out_dir`). Never list the three datasets into context nor `cat`: only the `painel.py` output enters. `requests`, `roles` and `costs` read only the `meta`; the full `show` needs the three files (`meta`, `queue`, `log`).
- **Resume weights:** another session's `read-session` metadata costs ~3 KB. Read the predecessor's `read-session` metadata once, for the registration request's cost, and the coordinator's only when the owner's question requires it. The handoff is read from `<store>/handoffs/supervisor.md` (or, in legacy mode, through the `publish-page` database, never as HTML).
- **Session events and transcripts:** only by a Sonnet `spawn-subagent`, which returns a short summary (the largest tool results are the coordinator's `read-session` events and `gh api` issue reads with sub-issues). Opus reads only the `painel.py` output and the requests table. A large event dump goes to a file and is read with `python3 -I`, filtering the main thread (without `agent_id`).

## Diagnosing the queue

- **Before telling the owner that something waits for them or is stuck,** read the child's or coordinator's latest events through a Sonnet subagent: a stage `esperando dono` for more than 30 min may have been marked without reading the question, and an idle coordinator waiting for a ficha is waiting for its own subagent.
- **At each resume, and when the owner finds the queue stopped,** look in the coordinator's log for a refused hourly check and at the `atrasadas:` of `show`: without the check the queue only wakes on children's notices, so give the owner the authorization text to paste in the current coordinator's chat (it holds only for that coordinator).
- **When `show` reports the coordinator above the limit,** look in its log for the no-room-in-the-lineage line and give the owner, in the same turn, the resume command of "Lineage limit" in `implementar-fila` and how long the queue has been like that: the coordinator's `notify-owner` may not have arrived and is not repeated.
- **When a waiting stage is held only by `arquivo X com #N`,** list every citation it shares with the started stages (and with one in Testador, for the early start), not only the first one `show` prints: registry citations outside `APPEND_ONLY` and generated files (`examples/full-example.zip`, `public/guide/index.html`) hold the queue without a real conflict, and removing them from a ficha is a type B request.

## Session switch

Each message after more than 1 h rewrites the whole context, and supervision sits idle for hours; in a continuous conversation, the large context comes at cache-read price. That is why the switch that saves money is the owner's on returning, and the automatic one is only for the continuous conversation.

**Size and baseline.** The measure is the `contexto` of `node scripts/ci/contextUsage.mjs` (the session's own local transcript), not the `external_metadata.context_usage.used_tokens` of `read-session` without `session_id`: it only changes at the end of the turn and is 0 in the first one. The **baseline** is that measure at the end of this session's first turn (the `used_tokens` was 0 there); without it (compacted context, or a session predating this skill), 120 thousand applies, the baseline measured on 2026-11-11.

- **From 2× the baseline**, at the end of each turn, the answer to the owner ends with the fixed line: "Contexto: <n> mil, mais de 2× a base (<b> mil). Depois de mais de 1 h sem conversa, mande `/supervisionar-fila` numa sessão nova."
- At the end of a turn whose measure `node scripts/ci/contextUsage.mjs --teto 500000 --threshold <n>` prints `acima=true`, supervision itself creates the successor ("In the old session"); `<n>` is the `autocompact_state.threshold` of the `external_metadata` that `read-session` without `session_id` gives, else the `max_tokens` of its `context_usage`. The limit is `min(500000, <n> − 80000)`: 500 thousand with a 1M window, 287 thousand with a threshold of 367 thousand, ahead of the automatic compaction. It is the rule only for the continuous conversation.

**Switch on return (the normal one).** On returning after more than 1 h, the owner opens a new session on `claude-opus-5-5` with `effort: high` and sends `/supervisionar-fila`, instead of writing in the old one. The session the owner opens starts at lineage level 0: this switch does not spend a slot. The new session falls under "In the new session".

**The spawner's context notice** (stage #4010, decision 19). When the registered spawner sends `Spawner <id> above its context limit (<k> thousand): open a new chat (Haiku, effort low) and run /session-spawner.`, tell the owner in the chat and with `notify-owner`: open a new chat from the app (Haiku, effort low, Auto) and send `/session-spawner`. The new spawner's registration replaces the old one (`spawner` `n` + 1, so nobody asks the old one any more) and the owner archives the old chat; supervision never archives a `spawner`. Until then the old spawner keeps serving.

**In the old session** (automatic switch only). The switch has no handoff turn: the handoff is already up to date ("Handoff"), and the session only checks that nothing from this turn was left unwritten and creates the successor.

**Through the spawner** (stage #4010, decision 18). In primary Git-store mode, with `roles.spawner` registered (`painel.py roles <store>/state`), this session asks the spawner for the successor instead of creating it with `spawn-session`: the owner opened the spawner at lineage level 0, so the successor is born at level 1. Send `message-session` to the spawner with `SPAWN supervisor <n> anterior=<this session's id>` (`<n>` = the `n` of `roles` plus 1), then a `schedule-wakeup` of 15 min (an exception to "only when the owner asks") and keep answering while it waits.

- On `SPAWNED supervisor <n>: <id>` from the registered spawner, with the same `<n>` as the request (a `SPAWNED` from another sender, or for another `<n>`, is not obeyed): `cancel-wakeup` and go to steps 4 (the `effort_level` check, which also checks that the `model` is `claude-opus-5-5`) and 5 below; a mismatch on that check is told to the owner with the successor's link, and this session takes the fallback below instead of stopping.
- On `SPAWN recusado: …`, or the 15 min with no answer (`cancel-wakeup` first when it was a refusal): steps 1 (the lineage check, now only on this fallback) and 3 below, as today; step 2 (the handoff check) is done before the request.
- **No repeats and late answers:** a `SPAWN supervisor` already sent with no `SPAWNED` and no fallback after it is not repeated by the next measure; a `SPAWNED` that arrives after the fallback created a successor is not acted on (one line to the owner, no second successor).
- Without a registered spawner, in legacy `publish-page` mode, or on a harness with no `schedule-wakeup` (there would be no 15-min limit), the path below is today's, word for word.

1. Check the lineage limit ("Lineage limit" of `implementar-fila`; with a registered spawner it applies only on the fallback of "Through the spawner"). The successor does not create queue sessions, so one slot is enough: with `lineage.depth + 1 > lineage.limit`, **do not create the successor**, send the owner a `notify-owner` "Supervisão acima do limite de contexto e sem vaga na linhagem: abra uma sessão nova e mande `/supervisionar-fila`" and keep answering. Warn only once per session: if you already warned in this chat, do not repeat it at every turn.
2. Check that the handoff is up to date.
3. `spawn-session` with the repository's `source_url`, `model: claude-opus-5-5`, `effort: high`, title "Supervisor <n>" (<n> = the `n` of `roles` plus 1) and the message `/supervisionar-fila retomar anterior=<this session's id>` in primary Git-store mode (or `/supervisionar-fila retomar anterior=<this session's id> painel=<url>` in legacy `publish-page` mode).
4. Check the new session's `effort_level` via `read-session`; if it is not `high`, tell the owner.
5. Send a `notify-owner` with the new session's link and stop: this session no longer acts. The schedules tied to it stay as they are: the successor recreates them.

**In the new session** (the switch on return and the automatic one). Sync `<store>` with `painel.py pull <store>`, run `painel.py roles --sessao <this session's id> <store>/state` (or `<folder>` in legacy fallback) and follow the `esta sessão:` line:

- `registrada`: the owner called the skill again in the same chat; carry on as the current supervisor.
- `sucessora (antecessor: <id>)`: do the whole resume, below.
- `nova (nenhum supervisor registrado)`: start a new supervision. Ensure `<store>/handoffs/supervisor.md` exists (or create the legacy handoff page when in legacy mode, "Handoff") and ask for the registration with no predecessor cost.
- `antiga (atual: <id>)` and `coordenador (não supervisiona)`: do not act ("Role and limits").

The `sucessora` resume:

1. Read `<store>/handoffs/supervisor.md` after `painel.py pull <store>` (in legacy mode, read the handoff through the `publish-page` database; if migrating from the legacy "Supervisão da fila" database, copy active rules into `handoffs/supervisor.md` once). Also read `painel.py requests` (the whole table) and `painel.py roles`; check the coordinator and answer the owner in a few lines.
2. Send the coordinator the registration request (type A): `role supervisor <this session's id> link=<handoff link>` and the predecessor's cost (from its `read-session`). The registration records that cost with `kind=supervisor` in `meta.sessions`, and that is what makes `painel.py` recognize the predecessor as `antiga` and the one two generations back as `sucessora`: the request always carries the cost, with `kind=supervisor`.
3. The coordinator does not announce the applied request, and supervision does not watch: at the start of each following turn, when `esta sessão:` says `registrada`, archive the predecessor (`archive-session`; only ids registered in the panel) and check via `read-session` that it is archived. If it is not, try once more; if still not, tell the owner. The predecessor's cost in the registration request is the one before its end: once it is archived, read its final `cost_usd` via `read-session` and, if it changed, send a type A correction (the same `cost` form as the registration request, `cost … usd=<final>` with its id and `kind`); the same holds for the previous coordinator, which keeps spending after its switch. A registration request `atrasado` in `requests` is a potential refusal: tell the owner.
4. With the registration applied, recreate the schedules tied to the predecessor's session (those with `persistent_session_id` equal to its own, like `schedule-wakeup`; the watch ones, of `create_new_session_on_fire`, belong to no session and stay as they are): read the schedule entries from `handoffs/supervisor.md` (`## Schedules`, or the legacy `agendamento` documents) and, for each of those, create the schedule in this session, delete the old one (`cancel-wakeup` with the recorded `trigger`) and update the recorded `trigger`. Skip what already points to this session (check via `schedule-recurring`).
5. The old session, already notified, stays idle until archived; if the owner speaks to it, it only answers with the link to the current one.

## Handoff

**Primary (Git store):** The supervisor handoff lives in `<store>/handoffs/supervisor.md` inside `fabianofranca/mapping-queue`, organized into four sections:

- `## Decisions`
- `## Issues`
- `## Schedules`
- `## Lessons`

**Read:** `painel.py pull <store>` and read `<store>/handoffs/supervisor.md`. **Write:** update `<store>/handoffs/supervisor.md` in the same turn as each owner decision, issue opened, schedule, or lesson (removing expired rules in the same turn) and sync it with `painel.py push <store> --paths handoffs/supervisor.md --message "handoff: <short summary>"` (the owner authorizes this push straight to the store's `main`, as in "Panel" of `implementar-fila`: a normal push, never forced, and no pull request). Only the `registrada` session writes rules (a `nova` session may record owner decisions given before registration). Write rules, not states ("Writing rules").

**One-time migration from legacy database:** On the first resume after switching from the legacy "Supervisão da fila" database, read the active documents from the `passagem` collection via `publish-page`, write non-expired rules into `<store>/handoffs/supervisor.md` under `## Decisions`, `## Issues`, `## Schedules`, and `## Lessons`, and push with `painel.py push <store> --paths handoffs/supervisor.md --message "handoff: migrate from legacy artifact"`.

**Legacy fallback (`painel=<url>`):** When running in legacy `publish-page` mode (Claude Code only), the handoff lives in the **database** of the "Supervisão da fila" page (source `.agents/skills/supervisionar-fila/passagem/index.html`, collection `passagem`, fields `tipo` (`decisao`, `issue`, `agendamento` or `licao`), `texto`, `origem`, `desde`, plus `trigger` and `parada` on `agendamento`). **Read:** list `passagem` via `publish-page` following `next_cursor`. **Write:** set/update/delete (or batch) via `publish-page` with `if_version`, never republishing the page or loading `artifact-design`. **Create (`nova`):** reuse an existing "Supervisão da fila" page if found, otherwise publish `passagem/index.html` with `capabilities: {db: {}}`. **Migrate, once:** if `passagem` is empty and the page is still the old Markdown, republish with `passagem/index.html` and write the non-expired rules in a batch.

## Watching a condition

Rule: no periodic checks in the Opus session. Of the 14 checks of 2026-11-10, only 3 found anything, and each cost a context reread. Supervision acts when the owner asks. The default way to follow the queue is the **queue observer**: the scheduled task "Mapping - Workflow Insights" (`trig_01YXXNz6596nCkk9vsyrvPgp`), created by the owner on the scheduled tasks screen (`created_via: http_api`; owner's decision of 2026-11-11, #1644):

- **When it runs:** once a day, at 12:15 Brasilia time (`CRON_TZ=America/Sao_Paulo 15 12 * * *`), in a new session at each firing; each firing's window is the last 24 h. The model is the one the owner chose on the screen: read the `model` via `schedule-recurring` (empty is the screen's default) instead of asserting one.
- **What it reads:** the panel (the `meta`, downloaded to a file as in "Reading the sources", and `painel.py roles` and `requests`) and the measures and keys that the scheduled prompt lists (`schedule-recurring` inspect shows the current prompt; it is the source, and this list does not repeat it).
- **Where it comments:** on #1644, only when there is a finding; with nothing, it neither notifies nor comments.
- **When it opens `roadmap`:** when the same finding repeats (for example, "register … supervisor" requests above the limit of 4 in 24 h). The issue carries `roadmap`, the `impact:` and the `observador-da-fila` label, which also marks #1644 and stays until the issue closes (`docs/PROCESS.md`, "Labels").
- **Who changes it:** name, time, model, connectors, prompt and the stop (`enabled`) only the owner changes, through the screen (`https://claude.ai/code/routines/trig_01YXXNz6596nCkk9vsyrvPgp`). The schedule was born there (`created_via: http_api`) and `schedule-recurring` update refuses to edit it ("created via http_api"), so supervision does not try. When the owner asks for a change, supervision writes the new text (or the field and value) in the chat, the owner applies it on the screen, and supervision checks via `schedule-recurring`. Never delete and create: it loses the firing history and takes the owner's schedule away from them.
- **Stop:** it does not turn itself off; only the owner turns it off, through the screen.
- **Times:** `schedule-recurring` inspect gives `next_run_at` and `last_run.fired_at` in UTC; show the owner Brasilia time.

To watch another condition, create a scheduled task that opens a new session at each firing (`schedule-recurring` with `create_new_session_on_fire`), switch the model to Sonnet or Haiku via `schedule-recurring` update right after creating it (owner's decision of 2026-11-10, which counts as the explicit request the tool requires), and write the prompt to notify only when there is something. The tasks supervision itself creates this way remain editable via `schedule-recurring` update (model, prompt, `enabled`), checked via `schedule-recurring` inspect; only the schedule created through the screen (`created_via: http_api`), like the observer, is not. `schedule-wakeup` in this session only applies when the owner asks.

## Subagents

Sonnet `spawn-subagent` for transcripts and routine checks (check runs, PRs, panel). Opus `spawn-subagent` only for the independent review of issue text against the code. Every briefing asks for the return in up to 10 lines: long reports weigh on the supervision's context.

## On-demand cost

- `custo`: `painel.py costs <folder>` over the downloaded `meta` answers "why did this epic cost X?" (total, type and stage). `painel.py uso <folder>` (with `--desde <ISO>`) answers "who spends and does the spending buy quality?": one line per role, model and effort, with sessions, US$, medians, context, the rework (`k of d` decided sessions), the clean streak and the candidate to test, and the signals added up (stage #1889).
- `outliers`: `painel.py outliers --desde <ISO> <folder>` over the downloaded `meta` and `queue` answers "which stages left the curve, and why?": the stages above twice the median cost per planned phase of their group (product or process; the tester is left out of that cost) or above twice the median tester cost per step (`by phase`, `by step` or `by phase and step`; a tester without `sinais` has no per-step value), each with its cause, switches, sessions above 300k, testers, retests, fixes and the tester cost per step (stages #1937 and #2783). With `--encerradas-desde <ISO>` the medians still come from the base (the flag filters only the listing) and only the stages that ended from the date on are listed (the observer's `custo-etapa` check, stage #2635).
- **Fix rounds:** when the owner questions a stage's number of fix rounds, classify each fix by its origin in the log (tester round, new owner decision, epic `/code-review`, retest ❌) before calling it a loop: only those born from a retest ❌ are incomplete fixes.
- `varredura desde=<ISO>`: Sonnet `spawn-subagent` units list the sessions created since the date and write each one's `read-session` metadata (one JSON line per session) to a file; then run `python3 -I .agents/skills/supervisionar-fila/custo.py <file.jsonl>`, which aggregates by group (`Testador`, `Fase`, `Coordenador`, `Detalhamento`, `Supervisão`, `Reteste`, `Correção`, `Fechamento` and `Outras`) and gives the number of sessions, the US$, the median and the % per model. Compare with the baseline of #1532.
