#!/usr/bin/env python3
"""Maintains the 3 data sets of the "Fila de desenvolvimento" panel.

Files in one folder: queue.json, meta.json, log.json (JSON lists).
Each command prints, at the end, `alterados: <files written>`; `apply`, a lone `row` that writes `stage` or `status` and `merged` then print, after `alterados:`, the
`começar agora:` line of `show` (stage #2480, computed on the state just written), only when it is not `nenhuma`.
The note "Vagas k/N" (meta.vagas) is recalculated on every write, from the fichas (`plan`),
from `meta.paralelo` (`start --paralelo N`) and from `meta.merged` (`merged`); `k` counts the rows that `takes_slot`: `em andamento`,
and `esperando dono` while a phase item is still `open` (decision 6 of #3015); `context` keeps the coordinator's
context in tokens (#3635): `context --medir --threshold <n>` measures it with `scripts/ci/contextUsage.mjs` and writes the tokens and
the limit `min(COORDINATOR_CEILING, n - AUTOCOMPACT_MARGIN)` with the source (`sessao`/`recente`); `<n>` is the autocompact threshold
of `read-session`, or its `max_tokens` when it has none (`--max <n>` is the same value, kept for old calls);
`context <tokens> (--threshold <n> | --max <n>) [--fonte get_session]` is the number given by hand (source `manual`, or `get_session`).
`quota <folder> '<json>'` (stage #4470) records a usage-limit reading, the `rate_limit_info` of `get_session` or of a `rate_limit_event`, in `meta.quota`
(`types`: per `rateLimitType` `status`, `resetsAt` as ISO UTC, `utilization` when given, `at` and `by`, the registered coordinator; `overage`; `wakeup`: `{id, at, by}`). `unifiedWindows` records each window
under its own type and the top-level type then adds nothing; other fields stay only in the raw text of the log line. One `log` line `quota: <the object as compact JSON>` is
written only for a new type, a changed `status` or `resetsAt`, or a changed `isUsingOverage`. A reading prints `quota wake-up: schedule at <earliest future resetsAt + 2 min> (in <n> min)`
(`; cancel <id>` when one is recorded) unless the recorded wake-up is at that time and by the registered coordinator; `quota <folder> --wakeup <trig_id> --at <ISO>` records the
wake-up and `--wakeup none` clears it. A malformed reading exits 2 and writes nothing. Allowed in `apply`. `show` prints, right after `contexto:`,
`quota: five_hour allowed until 13:10 (GMT-3); seven_day allowed until 2026-12-13 13:00 (GMT-3) (read 12:04 GMT-3)` (`quota: —` with none; `<type> reset at <time>` once passed; `; usage credits in use`
at the end with overage; a type read by an earlier coordinator keeps its entry as `… (stale: read <time> GMT-3)` and the closing `(read …)` is the newest of the others) and `quota wake-up: <id> at <time>` (or `none`). Every quota time is GMT-3 (decision 1 of #4514): `HH:MM` when it is today in GMT-3, `YYYY-MM-DD HH:MM` otherwise, then ` (GMT-3)`
(` GMT-3` inside a parenthesis); the `quota wake-up: schedule at <ISO>` line, the `log` and `--at` stay ISO UTC.
Quota holds (decisions 7 to 12 of #4470; `quota_holds` is the one reader, a hold ends by itself when its `resetsAt` passes): `five_hour allowed_warning`, a `rejected` or an unknown status
and `isUsingOverage` without credits are a **session hold** (no new stage, no new phase, no sync); a type other than `five_hour` with `allowed_warning` is a **stage hold** (no new stage;
phases and sync go on), only with `quota_stage_hold: true` (decisions 3 to 6 of #4514: an optional boolean in `config/queue.json`, default off, checked by `config-check`; only the owner's own
message in the queue chat sets it, next to `use credits`; off, that window holds nothing and sends no `notify owner:`); `allowed` holds nothing. A type is **stale** when its `by` (absent counts as empty) is not the registered coordinator and the registered coordinator has read some type (decisions 11 to 13 of #4514, bug #4635: a usage limit belongs to the account that reads it): it holds nothing, sends no `notify owner:`, serves no wake-up, and needs no command after an account switch. `show` prints `quota hold: none` or the holds joined by `; ` (after `quota wake-up:`, and after `sessions:` with `max_sessions`), each as `no new stage until <time> (<type> <status>)`,
`no new session until <time> (<type> <status>)`, `no new session until usage credits are off (isUsingOverage)` or `no new session while sessions <k> of <M>`; `slots_plan` gives a candidate
that would start the reason `quota hold until <time>` (the latest end; an untimed hold gives `quota hold until usage credits are off` or `quota hold while sessions <k> of <M>`), so `começar agora:`
is `nenhuma`; under a session hold `phases to start:` is `none` and `pode sincronizar:` is `nenhuma`; `render-md` adds a `- **Quota hold:**` bullet to Needs Owner Attention, and, under the title, `> ⏳ **Waiting for the 5-hour window** — resumes at <time>[; N sessions paused]` while a `five_hour` hold
or a quota pause ending within 5 hours is in force (decision 8 of #4514).
`quota` prints `notify owner: … until <YYYY-MM-DD HH:MM> (GMT-3) …` (always dated) after the wake-up line, once per `<type>@<resetsAt>` (`<type>:session@<resetsAt>` for a session hold, so an escalation notifies again; kept in `meta.quota.notified`; the key `overage` goes when the overage ends) for a type other than `five_hour`
that holds a stage (`allowed_warning`) or a session (`rejected` or unknown), and for the start of an overage. `quota <folder> --credits-ok` (no reading; refused unless an overage is recorded) sets `meta.quota.creditsOk`, which lifts the
overage hold (log `quota credits: OK by owner`); a reading with `isUsingOverage: false` clears it (log `quota credits: cleared`).
`max_sessions` (optional integer >= 1 in `<state folder>/../config/queue.json`, checked by `config-check`; a missing or broken file is no ceiling): `show` prints `sessions: <k> of <M>` (k = the distinct
ids in the `child` fields of every row) after `quota wake-up:` and before `quota hold:`, `phases to start:` is capped at `M - k` phases, and `k >= M` is the session hold `no new session while sessions <k> of <M>`.
`show` prints `vagas:`, `começar agora:`, `contexto: <tokens> of <limit> tokens (<when>, <source>)`, with the alert above the
limit and the notices for a hand-given measure and for a stale measure (older than CONTEXT_STALE_MINUTES).
Incomplete ficha (decision 11 of #1532): `dep`, `toca` or `fases` set to `?` (or `dep` and `toca` without the field) gives the reason
`ficha incompleta (<fields>)` and goes into `fichas a refazer:` of `show`; a stage started with `toca=?` keeps conflicting
with every candidate (`arquivo ? com #N`). The `toca=` lists files and sections (#1812): a file, a file pattern
(`*` only in the last segment, which does not start with `*`, and never in `docs/`, in `.claude/`, in `.agents/` or in a root `.md`), a section of a
document with sections (`docs/TESTING.md#R9`, `AGENTS.md#architecture-rules`) or a document with sections that does not
exist yet, cited whole. A folder (ends in `/` or `/**`, or exists at the repository root), `**`, a pattern outside that form,
an existing document with sections but no anchor, and an anchor outside the form (in `docs/TESTING.md`, `R<n>`, `RP`, `RF`, `RA`, `RB`, a
slug or `inicio`; in the others, a slug or `inicio`) give `ficha incompleta (toca: <first invalid citation>)` and go into
`fichas a refazer:`, including on the already started stage, whose old citations stay in the comparison as today until the ficha is
redone; the `exclusive=sim` line does not go through this validation (only the `?` makes it incomplete). A non-empty `toca=` whose citations are all ignored (`IGNORED_PREFIXES`, `IGNORED_EXACT`) normalizes to `?` (decision 8 of #2562): it is incomplete (the exclusive line too), a started one conflicts with every candidate, and `toca` and `conflito` print `inválida: <the list> — only ignored citations` (codes 1 and 2); an append-only citation is not ignored. `toca "<citations separated by commas>"` checks a list: `ok` (code 0) or one `inválida: <citation> — <reason>` line per citation (code 1).
`conflito "<toca>" [--pasta <dir>] [--com "#N=<toca>"]…` (decision 9 of #1864, read-only, outside `apply`) checks a `toca` against
the started and not merged stages of the folder, the ones `show` lists in `começar agora:` and each `--com`, with the same calculation as the queue:
`livre` (code 0, also without `--pasta` and without `--com`), one `conflito: <citation> com #N (<status>|começa agora|fora do painel)` line
per conflicting stage (code 1) or `inválida: <citation> — <reason>` (code 2).
Append-only citations (decisions 1 to 5 of #2314): `APPEND_ONLY` is the fixed list of index sections and key files that every stage appends to
(`docs/MCP.md#tools`, `src/i18n/en-US.ts`, …); `first_conflict` drops them from **both** sides before comparing, so two stages that share only
those start together (`vagas:`, `começar agora:`, `conflito` and the graph's waves all read `first_conflict`). Only the comparison changes:
`toca` still validates them, the ficha keeps them, and `toca=?` still conflicts with every started stage, including a candidate whose
citations are all append-only or ignored. An old whole-document citation (`docs/MCP.md`) is not append-only.
The `(append)` marker (decisions 1 to 6 of #4097): a note after a citation's path, as `(novo)` (`tests/x.test.ts (append)`, `docs/FLOW.md#fix-phase (append)`;
`(new, append)` also counts, any letter case), says the phase only adds new lines there. At the stage level a citation is an addition only when **every**
occurrence of it in the `toca=` carries the marker (`append_cites`, read by the same `split_toca_marked` as the citations). Two stages that share a
citation are not held by it when **either** side marks it (`side_conflict`, built on `first_conflict`: both add, or one adds to what the other changes);
a second, unmarked shared citation still holds and the reason names it. The markers are ignored for a pair whose formats are unknown (no `formato=`,
`?`) or share a family (`format_pair_excluded`) and for a pair that both change the schema, and `toca=?` still conflicts with everything. Every
stage reader goes through `side_conflict` (`vagas:`, `começar agora:`, the early start, the graph's waves and arrows, `conflito`): in `conflito` the
checked `toca` counts as raising no format family and no schema change, and a `--com` stage as unknown. `toca` accepts the marker as a note; `phase-plan` does not
read it (two phases that share a marked citation still need an `**After:**` path) and a standalone `(append)` item is a loose note, listed in
`fichas a refazer:`.
The pair verdict (decisions 7 and 8 of #4097): `pair <folder> '#E' '#N' (free=<citations> | real=<citations> | --checking) [evidence="..."]` (allowed in
`apply`) records, in `meta.conflictPairs` (a dict keyed `#lo #hi`, one entry per unordered pair: `free`, `real`, `checkingAt`, `at`, `evidence`), whether a
citation that the two stages share is a real conflict. A `free` citation (either side, normalized) is skipped by `side_conflict` for **that pair only**, so
every reader of decision 6 honors it (`vagas:`, `começar agora:`, the early start, the graph's waves and arrows; `conflito --pasta` through the stages that
now start) while a third stage that shares the citation still holds; `real` changes nothing in the comparison and the latest verdict on a citation wins
(`free` and `real` take it from each other, `free` accumulates); `--checking` stamps `checkingAt` and a verdict clears it. One `log` line per write
(`pair #E #N free: <citations> — <evidence>`, `pair #E #N real: ...`, `pair #E #N checking`). Refused with exit 2 and nothing written: a stage that is not
a row, a `concluída` or `recusada` row, the same stage twice, a citation `toca` calls invalid, none or more than one of `free=`, `real=`, `--checking`.
A `row '#X' plan=` whose `toca=` changes drops every entry of `#X` (log `pairs of #X dropped: ficha changed`; another field changed keeps them); every
write prunes the entries with a `concluída` or `recusada` row, one in `meta.merged` or one that left the queue; `import` carries the entries whose two rows
it imports. A verdict does not hold what the schema rule (`schema com #N`) or the exclusive stage hold.
`check conflicts:` (decisions 9 and 12 of #4097): `show` prints, right after `drenando para a exclusiva:`, `check conflicts: #E with #N: <c1>, <c2>; #F with #M: <c3>`
(or `none`), and `apply`, a lone `row` that writes `stage` or `status` and `merged` print it right after `começar agora:` when it is not `none`: the pairs the
coordinator's classifier must check in this cycle (then `pair … --checking`, and a `free`/`real` verdict per citation). A candidate is listed when its `vagas:`
reason is a file hold (`arquivo X com #N`); it lists **every** started stage (or one that starts now ahead of it) it still conflicts with, in queue order, and for each
pair **every** shared counted citation of the candidate (after the markers, `APPEND_ONLY`, the ignored citations and the `free` releases), not only the one `vagas:`
names. Never listed, with every pair of that candidate: a `?` on either side, an exclusive stage on either side, or a pair that decision 5 excludes (a common or unknown
`formato=`, both change the schema), because no verdict can free it. A pair with a `real` citation still shared, or a `--checking` less than `CHECKING_MINUTES` (60) minutes old
(`checkingAt`, against `--now`), is left out; a verdict on one citation clears `checkingAt`, so the others come back at the next write. `freed`: the write that starts a
candidate (`row '#E' status="em andamento"`, the one that stamps `cedo`) also stamps the row field `freed` = `#N:<citation>:append` (a marker freed that citation
against `#N`) or `#N:<citation>:pair` (a pair verdict did), space-separated, what would have held it without them; by hand only `freed=` (empty) is accepted, `import`
carries it and `reentra` clears it. `show '#n'` prints `freed:` and, per entry of `meta.conflictPairs` that names the row, `pair with #N: free <c>; real <c>; checking since
<time>; evidence: <text>`.
`exclusive=sim` on the row (`exclusive=` clears it) makes the stage start only with the queue
free of any started and not merged stage (`exclusiva (espera a fila esvaziar)`). Once started and not yet merged, it holds all
the others in any state (`em andamento`, `aguardando` with `started`, `esperando dono`, `falhou`), and the reason says the
state: `exclusiva #N <status>` (`em andamento` also for the one that starts in the same calculation). The way out is the owner's alone: with
their order written in the queue chat, the coordinator writes `row '#N' exclusive=` and the `log` "exclusiva #N liberada pelo dono" (decisions
2 and 3 of #1595). The exclusive stage at the front drains the queue (#1813): the first candidate by `order`, without `hold`, with a complete
ficha, merged dependencies and that does not start in this calculation, if it is exclusive, holds the candidates after it
(`segurada para a exclusiva #N`, after `exclusiva #N <status>` and before `exclusiva (espera a fila esvaziar)`) until the
last started one is merged; an ordinary one at the front that waits for a file, schema or slot is the first and there is no draining. `show`
says `drenando para a exclusiva: #N` (or `nenhuma`) after `começar agora:`; nothing is written (recalculated on every write).
Every `.md` under `docs/`, the root `.md` files (`AGENTS.md`, `README.md`) and the `.agents/skills/*/SKILL.md` are the documents
with sections, and are compared
by section (`docs/ARCHITECTURE.md#performance`, `AGENTS.md#architecture-rules`; `docs/TESTING.md` by script, `#R12`); the other
files, including the `.md` files of other folders, count whole; `slug "<title>"` prints the slug of a `##`.
`ciWait` (the PR whose CI the coordinator is waiting for, e.g. `PR #7`) and `ciWaitAt` (since when; `ciWait=` clears
both) go into the `CI esperando o coordenador:` line of `show`; changing or clearing `child` does not touch them.
A phase waiting for the owner in its chat (decision 7 of #1602): the row with `child` and a `wait` starting with `dono no chat da fase:`
(the mark; the `status` does not count, because `esperando dono` also applies to a requested merge and to a high-severity finding) goes into
`esperando o dono no chat da fase:` of `show`, and not into `esperando o coordenador:` or `atrasadas:` (the `wait` takes it out of
the count). Since the `wait` takes it out of `atrasadas:`, the `esperando o dono há mais de 1 h:` line gives it back to the hourly
check (`get_session` of the child), with "prazo vencido" from 240 min (CL1, #1627).
`apply DIR <file|->` writes several subcommands at once (one per line, in the command-line syntax
without `painel.py` and without the folder; blank lines and `#` are ignored; `show`, `init`, `published` and `apply` are not
allowed): all or nothing, with a single `alterados:` line and, on error, code 2 citing the line number.
Every write adds the files to `meta.unpublished` (`{since, files}`: what was written and not yet
published; `show` prints it). `published DIR` prints `at: <ISO UTC>` (the value of `updated.at` and `edit.at`
of the publication), lists the files to send, writes `meta.publishedAt` and `meta.publishing` (what is in flight), but
**keeps** `unpublished`: only `published DIR --done`, run after the successful `batch`, clears it (and only if nothing
was written since the `published`; otherwise what was written stays). Without the confirmation (dead session, context overflow),
`show` keeps saying what is missing and the check republishes. On resume, the published copy carries the `publishing` of the send that
succeeded: `published DIR --done` on it, after downloading the three files and before `show`, clears the `unpublished` it
carries (without `publishing`, from an old panel, it prints "nada em voo" and stays as not published; the next publication resolves it; decision 4
of #1595). `touch DIR` marks the three files again.
Cost (decisions 5 and 26 of #1532): `session DIR '#n' <id> kind=<type> [label=<code>]` adds `{id, issue, kind, label,
created}` to `meta.sessions` (without `kind`, only the row's `sessions`, as before); `cost DIR <id> usd= ctx= [model= effort=
served=] [issue= kind=]` writes the session's cost (`kind` required with a new id); `ctx` is the token count
(`context_usage.used_tokens`), never thousands, so `cost` refuses a `ctx` from 1 to 1000 (code 2, `erro: ctx= is the token count
(context_usage.used_tokens), not thousands: <v>`, nothing written; inside `apply` an `Erro` with the line number) and still takes `ctx=0`
(no measure; decision 14 of #2293); `costs [--desde <ISO>] DIR` reads only the `meta`
and prints the total, one line per kind (sessions, US$, median) and one per stage (with `--desde`, only those with `created` from
the date on; the line of a stage in `meta.partialCost` ends in ` (partial: imported)`, decisions 12 and 13 of #2293); `show` brings the `custo:` line.
`outliers [--desde <ISO>] [--encerradas-desde <ISO>] DIR` (decisions 3 to 9 of #1937, read-only, outside `apply`) reads the queue and the meta: for the `concluída` stages
with a valid `fases=` and a `toca=` other than `?` (with `--desde`, `started` from the date on) it divides the stage cost by the planned
phases and lists, per group (`process` by `is_process_stage`, else `product`), those strictly above `OUTLIER_FACTOR` times the group
median, with the cause: the session kind that went furthest above the group's median in that kind. The tester is apart (stage #2783,
decisions 13 and 14): the cost per planned phase leaves out the `testador` and `reteste` kinds, and the tester cost per step (their US$ over the `ok` + `falha`
of their `sinais`) is listed on its own, `by step`, when above `OUTLIER_FACTOR` times the group's median per step (the stages whose testers have steps, at least `OUTLIER_MIN_BASE` of them); each line ends
in `; tester US$ <usd> (<n> steps, US$ <y> per step)` (`tester —` without one) and `; by phase`, `; by step` or `; by phase and step`, and the group header adds
`, tester median US$ <x> per step, ceiling US$ <2x>`. A tester without `sinais` has no per-step value and never enters that criterion. A group under `OUTLIER_MIN_BASE` stages
flags nothing; a stage without a usable ficha (and one only in `meta.merged`) enters `without ficha`. A stage in `meta.partialCost` (below) is
out of the base and counted in the header's `, partial: <k>` (decision 13 of #2293). `--encerradas-desde <ISO>` (decision 11 of #2635) keeps the
medians over the base (every stage with a ficha, or those of `--desde`: the flag filters only the listing) and lists only the stages above the ceiling whose row `ended` is from `<ISO>` on (a row
with no `ended` is left out; the ones above the ceiling that ended earlier are counted in `none above the ceiling that ended in the window (<k> older above the ceiling)`); the header adds `, listed: ended from <ISO>`, a value that is not ISO UTC gives code 2, and without the flag the
output does not change.
Tester ceiling (decision 9 of #1639): a `cost` of a `testador` or `reteste` session with `ctx` above TESTER_CONTEXT_LIMIT
is written as always, exits with 0 and prints `acima do teto do testador (300 mil): <id> <ctx>`; `show` brings `testador acima do teto: <stage> <label> <ctx in thousands>k; …` (or `nenhum`), only for the stages not `concluída` or `recusada` and outside `meta.merged`.
Current session of each role (decision 7 of #1532, decision 9 of #4010): `role DIR <coordenador|supervisor|spawner> <id> [link=<url>]` writes
`meta.roles.<role> = {id, n, at, link, previous}` (`previous` = the id registered before) with `n` = the previous one + 1 (or 1); `roles DIR` reads only the `meta` and prints
`coordenador <n>: <id>`, `supervisor <n>: <id> (<link>)` and `spawner <n>: <id> (<link>)`, or `—`. A session that is not the registered one does not act.
`roles --sessao <id> DIR` (decisions 3 and 4 of #1643) adds the `esta sessão: …` line, the first that matches: `registrada` (the
`roles.supervisor.id`), `coordenador (não supervisiona)` (the `roles.coordenador.id` or `.previous`, or `kind: coordenador` in
`meta.sessions`), `antiga (atual: <id>)` (the `roles.supervisor.previous`, or `kind: supervisor` in `meta.sessions`),
`sucessora (antecessor: <id>)` (another id, with a registered supervisor) or `nova (nenhum supervisor registrado)`; an empty id gives code 2.
Supervisor requests (decision 9 of #1532): `sup DIR SUP-<n> [tipo=A|B] [pedido="…"] estado=<state> [evidencia="…"]` writes
to `meta.requests` (`{id, tipo, pedido, estado, evidencia, at, history}`; a new request needs `tipo` and `pedido`;
`aplicado` and `recusado` require `evidencia`; `atrasado` is not written); `requests DIR` reads only the `meta` and prints the table,
with `atrasado` for `enviado` or `aprovado` for more than 90 min; `show` brings `pedidos do supervisor:`.
`requests --desde <ISO> DIR` (decision 5 of #1643) shows, in the same format, only the requests with `at` from the given time on and all the
open ones (`enviado`, `perguntado ao dono`, `aprovado`); with requests left out, the last line is `<k> pedidos fechados antes de <ISO> fora
da lista`; with nothing to show, `nenhum desde <ISO>` (and `nenhum` if the panel has no request). A `--desde` that is not ISO UTC gives code 2.
Rules in force (decision 10): `rule DIR add "<text>" origem=<dono|SUP-n> [saida="…"]` gives `R<k>` in `meta.rules` and
`rule DIR end R<k> [motivo="…"]` withdraws it; `show` prints `regras em vigor:` with the full text of each one.
Owner questions (stage #2070, decisions 4 and 5): `pergunta DIR '#n' <verbo> texto="…"` opens a question in `meta.perguntas`
(`{issue, verbo, texto, at}`; the verbs are `PERGUNTA_VERBOS`: `segurar`, `reabrir`, `refazer`, `ampliar`, `soltar`; an unknown verb, a missing
`texto` or a row outside the queue gives code 2; the same row and verb already open changes nothing) and `pergunta DIR '#n' <verbo> --fim
[resposta="…"]` closes it, writing the `log` line `pergunta #n <verbo> fechada: <resposta>` (a question that is not open: no-op, code 0).
`row` with a final status closes the row's open questions (`fechada: etapa <status>`). An open question changes nothing in `vagas:`,
`começar agora:`, `atrasadas:` or `esperando o coordenador:`. `show` prints `perguntas ao dono: <k>` (or `nenhuma`) after
`pedidos do supervisor:`, with one indented line per question (`#n <verbo> (há <h> h): <texto>` and, for each supervisor request in
`perguntado ao dono`, `SUP-<k> (há <h> h): <pedido>`); `show '#n'` also prints the row's. `import` brings the questions of the rows it imports.
`pergunta` goes into `apply`.
Hot switch and migration (decisions 17 and 25 of #1532): `upgrade DIR` swaps, idempotently, the hold exactly
`ordem do dono (só com a fila vazia)` for `exclusive=sim` (without hold) and writes to the `log` what changed (nothing, if nothing changed).
`import NEW-DIR OLD-DIR` (a new folder just created with `init`, empty queue; otherwise code 2) brings from the old panel the rows
`aguardando`, `em andamento`, `esperando dono` and `falhou`, in order and renumbered, with the ficha, the phases, the step, the PR, the
`started` and the `hold` (the `em andamento` and `esperando dono` rows with `child` and `wait` also carry `child`, `childAt`, `wait`, `ciWait`, `ciWaitAt` and `sessions`); the
`concluída` ones go into `meta.merged` (together with the old one, without repeats) and the rules in force of `meta.rules` come with their origin. Not brought
over are the `ended`, nor from the `meta` the `sessions` (except those of the canaries, below), `requests`, `current`, `paralelo`, `reserve`, `context`, `roles` and `unpublished`, nor the
log. The holds use the `upgrade` conversion; the `pausada pelo dono` (the transition's drain) is erased. A line in the `log`
records what came over. `import` does not go into `apply`. The canaries (`meta.canarios`) come over with their baseline frozen (stage #2260): the old panel's own
"before" becomes the canary's `base` (`fonte: import`) when it has sessions, otherwise an old `base` stays; and the canary's sessions come with them, the ones whose id
is in the `sessoes` of a carried canary whole (`cost`, `sinais`, `canario`) and, of the same stages, the others without `cost`, so `k/n`, the canary side and the rework
ruler survive the switch and `custo:` counts only the canary's own; the `log` line then ends in `sessões de canário <k>`. The cost the import does not
bring leaves those stages partial (decision 12 of #2293): `meta.partialCost` is a sorted list, without repeats and absent when empty, of the union of the
imported rows with `started`, the stages of the carried canary sessions and the old panel's own `partialCost`.
Plan phases (stage #1705): `phases` keeps `<code>:<state>` separated by `|`, with the states `todo` (to do: only comes
from the ficha), `open` (open, with the session created) and `ok` (merged into the epic). Every write (`Sessao.flush`) completes the rows
from the ficha (`fases=`): its phases come first, in its order, with the state they already had (or `todo`), and then the `open`
and `ok` items that the ficha does not bring (the `CLn`); the `todo` of an old ficha goes away. The `concluída` row and an absent, empty
or `?` ficha do not change. If any row changed, `queue.json` goes into `alterados:` and into `meta.unpublished`, even on a `context`.
`phase` accepts only `ok` and `open`: the `todo` is not written by hand.
Queue graph (stage #1761): every write writes, right after `vagas` and `vagasItens`, `meta.grafoNos` and `meta.grafoSetas`
(`show` does not change). Node: `{issue, titulo, onda, rank, estado, motivo, fase, feitas, total}` of each non-`concluída` row, in
the order wave, `rank` (`null` last) and `order`; `estado` is `rodando`, `dono`, `arquivo`, `dep`, `exclusiva`, `segurada`, `livre`
or `ficha`, read from the reason that `slots_plan` gave the candidate. Waves, in rounds: wave 0 has the started ones and those that start now; in
each round enter, in `order`, those that depend only on nodes already placed and have no file (`first_conflict`) and no schema (both
`changes_schema`) in common with the ones already in that round; the rest wait for the next round, so a wave is a set of stages that
can run together (stage #2293). A row with `hold` or an incomplete ficha enters its round without the check, neither blocking nor
blocked. The slots do not cut a wave (`Vagas k/N` already shows them). The exclusive stage at the front (the first by `order`, without
`hold` and with a complete ficha) enters alone after the ordinary ones that come before it and before those it holds (`estado`
`exclusiva`, reason `segurada para a exclusiva #N`); in a cycle, what is left enters together in the last one.
`rank` (1, 2, 3…): the `aguardando` without `started`, except `segurada` and `ficha`, by wave and `order`; the others stay `null`. Arrow
`{de, para, tipo}` (the arrow runs from the holder to the held one): `dep` by the ficha's `dep=` between nodes (without `:main` or `meta.merged`), only the
transitive reduction, and `arquivo` (see below). Every blocker (stage #2293, decisions 4 and 5): a node that is not started, is outside wave 0 and
is not `segurada` or `ficha` has in its `motivo` all its blockers, read from the waves already assigned and joined by `; `: the open dependencies
(`dep #A, #B`, with `#N recusada`, as in `plan_block`), then one `arquivo <citation> com #N` per earlier-wave node (wave, then `order`) that shares a
file with it (the citation of `first_conflict`), then one `schema com #N` per earlier-wave node that shares only the schema. The `exclusiva` state keeps
the `slots_plan` reason first; with no blocker the `slots_plan` reason stays (`vagas cheias`). Each of those file and schema blockers is one `arquivo`
arrow to the node, each pair once; the single `holder` arrow of the reason stays only for the other nodes. `estado` and `rank` do not change.
Usage and quality (stage #1889, decisions 2 to 7): every write refreshes `meta.uso`, one entry per key (`papel`, `modelo`, `esforco`) of
the sessions with a `cost`: the model is the family of the id in `cost.model` (`Haiku`, `Sonnet`, `Opus`, `Fable`; another id as it came),
the effort as written; with `sessoes`, `usd`, `pct`, `medianaSessao`, `medianaEtapa` (only merged stages, without those in `meta.partialCost`), `ctxMediano`, `acimaTeto`
(`ctx` > 300000 in `fase`, `correção`, `testador` and `reteste`), `intervencoes` (`dono` plus the context switches), `sinais` (the signals added
up) and, for the roles with a rework ruler (`fase`, `correção`, `testador`, `reteste`): `decididas`, `comRetrabalho`, `sequencia` (decided sessions in
a row without rework, from the most recent back) and `candidato` (the step below, from CLEAN_STREAK = 10 in a row). `uso [--desde <ISO>] DIR`
prints one line per key and the signals. `sinal DIR <id> campo=valor…` writes `meta.sessions[i].sinais` (`ci`, `cr`, `crFix`, `ciclo`,
`dono`, `sub` in `fase` and `correção`; `ok`, `falha`, `alta`, `media`, `baixa`, `falso=<high|medium|low>` and `sub` in `testador` and `reteste`; a
number replaces and `+k` adds; all or nothing, code 2 on a bad field). `escapado DIR '#<bug>' etapa='#<n>' sev=<high|medium|low>` writes
`meta.escapados` (the same bug replaces) and `escapado DIR --conferido` writes `meta.escapadosAt`; `historico DIR --feito desde=<ISO>
ate=<ISO> [linhas=<k>]` writes `meta.historico`. `sinal`, `escapado` and `historico` go into `apply`; `uso` does not. `show` prints
`escapados:` (with `— conferir` after ESCAPE_CHECK_HOURS = 24 h or without a check), `histórico:` and `candidatos a teste:` right after
`testador acima do teto:`. Rework ruler (decision 6): only stages decided (`concluída` or in `meta.merged`) count; a session with no signal and no rework seen is "sem dado", not clean.
Rework per role: `fase` has it with a `correção` or a `testador` with `alta`+`media` > 0 in its stage, an escaped defect `high`/`medium` of the stage, `ci` >= 2
or `ciclo` >= 1; `correção`, with `ci` >= 2, `ciclo` >= 1, an escaped defect of the stage, another `correção` of a different label created after it or a `reteste`
created after it with `alta`+`media` > 0; `testador`, with an escaped defect `high`/`medium` of its stage; `reteste`, with a `falso` of `high` or `medium`.
`fechamento`, `coordenador` and `supervisor` have no ruler. The escaped `low`, `ci` 1 and a successor `correção` of the same label are not rework.
Canaries (stage #1889, decisions 12 to 15, and #2165): canary A (retest on Haiku) was promoted, so the ones in use are B (the phase) and C (the
tester), with A kept as history; `meta.canarios` holds `{id, papel, de, modelo, esforco, filtro, n, volta, inicio,
sessoes, estado, motivo, fim}` plus what every write recomputes (`contadas`, `retrabalhos`, `resumo`; the page draws them in the "Canaries" block).
`canario DIR add <id> papel=<role with a ruler> de="<model> <effort>" [modelo=<family>] [esforco=<effort>] [filtro=processo] n=<k> volta=<k>`
tries a cheaper configuration (`modelo` and `esforco` default to those of `de`; at least one has to change; `filtro` only `processo`;
`n` and `volta` positive; a repeated id, a role without ruler or any other bad field is code 2 and nothing is written);
`canario DIR end <id> [motivo="…"]` makes it `terminado pelo dono` (not a `revertido` one); both go into `apply`.
`canario DIR base <id> <old folder> [fonte=<text>]` (stage #2260) reads `queue.json` and `meta.json` of the old folder, read-only, and writes as the
canary's `base` the side of the canary's role, `de` and filter over the old sessions with a cost created before `inicio`, summarized with the old
panel's own ruler (its decided stages), plus `fonte` (default `painel anterior`) and `at`; it prints `base: <k> sessões` and, with 0 sessions, exits with
code 3 and writes nothing (1 is an uncaught error, 2 an unreadable folder or a bad argument). `canario DIR base <id> --nenhuma` writes `base = {fonte: nenhuma, sessoes: 0}`. A repeat replaces the base; an unknown canary
or a missing folder or file is code 2. It reads another folder, so it stays out of `apply` (an `Erro` there, as `usar`).
`canario DIR usar <fase|correção|reteste|testador> '#n' modelo=<m> esforco=<e>` only reads (outside `apply`) and prints `canario=<id> modelo=<m> esforco=<e>` when the
requested configuration is the `de` of an `ativo` canary of the role that has not counted `n` and, with `filtro=processo`, the ficha of `#n`
passes (decision 14: `testador=nenhum` and every citation of `toca=` is `.agents/`, `.claude/`, `.github/`, `scripts/ci/`, `tests/tooling/`, `changelog/`,
`docs/design-system/`, `docs/PROCESS.md`, `docs/FLOW.md`, `docs/TESTING-NUVEM.md` or `AGENTS.md`, with or without `#section`); otherwise `atual`.
`session DIR '#n' <id> kind=<role> [label=] canario=<id>` adds the session to the canary (code 2 for an unknown canary, another role or a
canary that is not `ativo`; a phase also takes its successor by context, the same stage and label, while the canary is `em avaliação`).
The canary counts `n` in sessions, and in `fase` and `correção` in distinct phases (stage + label). States: `ativo`, `em avaliação` (counted `n`),
`encerrado` (every stage of the canary decided), `revertido` as soon as the rework reaches `volta` (at any time, with one `log` line written
once: `canário <id> revertido: <k> retrabalhos (<ids>)`) and `terminado pelo dono`. Rework of a canary: `reteste`, each `falso` `high`/`medium` in
its sessions; `fase`, a `correção` in the stage of one of its sessions (once per stage) and each `ciclo`; another role, the ruler of decision 6.
`resumo` = `{antes, canario, medida, veredito}`: each side has `sessoes` (with a cost), `medianaSessao`, `medianaEtapa` (without the partial stages of the panel it reads), `decididas` and `comRetrabalho`
(decision 6) and, for `testador` and `reteste`, `passos` (`ok` + `falha` over the sessions that have either written), `usdPorPasso` (their US$ ÷
`passos`, 3 decimals), `xFalso`, `naoExec`, `xFalsoPct` (100 × `xFalso` ÷ `falha`) and `naoExecPct` (100 × `naoExec` ÷ (`ok` + `falha` + `naoExec`)), the
last four over the sessions that have `naoExec` written (`xFalso` absent counts 0; None without such a session or with a 0 denominator); the other roles have
them None. The effective "before" (`antes`) is the panel's own: the same role and the `de` configuration (and, with a filter, the same filter) created
before `inicio`, `fonte: painel`, when it has a session; otherwise the canary's `base` (its `fonte`); with neither, the empty side (`fonte: nenhuma`). `medida` is `passo` when the
role has steps and both sides have `usdPorPasso`, else `sessão` (`medianaSessao`). The verdict, in this order, is `revertido`, `sem base` (the "before" lacks
the measure compared; in any state), `pode promover` (`encerrado`, at most PROMOTE_MAX_REWORK = 1 rework and the measure lower than before) or `não promover`.
The signals `xFalso` (false ❌) and `naoExec` (steps not executed) are numbers like `ok` (`sinal` on `testador` and `reteste`; `uso` adds them up); they are recorded and shown, never part of the ruler, the rework or the verdict.
A role with a canary `ativo` or `em avaliação` has no `candidato` in `meta.uso`.
`show` prints the line `canários: <id> <role> <de> → <model> <effort> <k>/<n> (retrabalhos <r>/<volta>, <state>; <verdict>); …`
(or `canários: nenhum`) right after the `meta.uso` candidates line; a `sem base` verdict whose `base.fonte` is not `nenhuma` ends in ` — rodar canario base`.
Fast track in the queue (stage #1791, decisions 3 to 7): `KINDS` has `via-rapida` and `STATUS` has `recusada`, final until `reentra` (not a
candidate, not started, out of `grafoNos` and `fichas a refazer:`, skipped by `fill_phases` and `import`; a row that depends on it stays `dep` and its
reason says `dep #N recusada`).
A `via-rapida` row takes a slot and goes through dependency, file, schema, exclusive and draining like any row (there is no code path by kind in
`slots_plan`); its session kind `via-rapida` is in `SESSION_KINDS` (no ruler, signals or ceiling; it shows in `costs` and `uso`) and `canario usar`
answers `atual` for it. `row … phases=` takes only `<code>:<todo|open|ok>` items (an Erro, code 2, otherwise); `phase` counts an item without `:` as `open`.
`ended` follows the status in `row`: `concluída`, `falhou` or `recusada` write `ended=now` (if the row has none), `aguardando`, `em andamento` or
`esperando dono` clear it, and an explicit `ended=` wins. `end DIR` writes `meta.runEnd = now` (into `apply`); `start` clears it. A merge asked to the owner by
text is a row `esperando dono` with a `wait` starting with `merge pedido ao dono:` and no `child` (`row` stamps `childAt` on a new ask): `show` prints
`merge pedido ao dono: #n (PR #p, <hours since the ask>); …` (or `nenhum`), and the row is not in `esperando o coordenador:` nor `atrasadas:`.
Refused row (stage #2204, decisions 3 to 6): `reentra DIR '#n' kind=<via-rapida|etapa|bug> plan="<ficha>"` (also in `apply`) brings a `recusada` row
back as a fresh `aguardando` one (any other status is an Erro, code 2): it sets the `kind` and the `plan`, clears `started`, `ended`, `pr`, `child`,
`childAt`, `wait`, `ciWait`, `ciWaitAt`, `hold`, `stage` and `phases` (rebuilt from the new ficha, all `todo`), writes `step="reentrou depois da recusa"` and the
`log` line `#n reentrou depois da recusa (<kind>)`; the row keeps its `order` and its sessions (the coordinator applies the order again, `reorder`).
A row that depends on a `recusada` one shows `dep #N recusada` in `vagas:` (`dep #N recusada, #K` with another open dependency; the state stays `dep`), and
`show` prints `dependem de recusada: #M (#N); …` (or `nenhum`) right after `perguntas ao dono:`: the `aguardando` rows not yet started with a `recusada`
row among their open dependencies. The question verb `soltar` is the first command of the `soltar`/`esperar` pair. A `toca=` with only ignored
citations (`changelog/`, `docs/design-system/`, `mcp/version.ts`) is a `?` (stage #2562, decision 8), a ficha without a real `toca`: `outliers` counts it in `without ficha` and
`is_process_stage` (the `processo` canary filter too) answers no. Every `row` with a `wait=merge pedido ao dono: …` and no `child` restarts `childAt`.
Early start (stage #2373, phase EA1): a candidate whose only blockers are file conflicts (`first_conflict`) with eligible holders starts at once: a
started row `em andamento` or `esperando dono` in `Testador`, `Correção` or `Fechamento`, not `exclusive=sim`, not `via-rapida` and with no `cedo`
pending. The reason is `começa cedo (espera #S para testar)` (holders comma-separated), it takes a slot like `começa`, and `show` prints
`começar agora: #E (cedo: #S)`; the schema rule, a conflict with a stage that is not an eligible holder, a family in common in `formato=` (the ficha
field right after `schema=`: `não` or families from spec, component, proposal, comment, signature and icons, comma-separated; absent, `?` or an unknown
family is unknown and excludes the pair) and a `via-rapida` candidate keep the usual `arquivo <x> com #S`. `row '#E' status="em andamento"` on such a
candidate writes `cedo` = its holders (`#S #T`); by hand only `cedo=` (empty) is accepted, `import` carries it and `reentra` clears it. The status
`esperando entrega` (a stage that finished its phases and waits for its holders' merge, started and not merged, no slot, no child) is refused by `row`
without `cedo`, and every write rewrites its step to `espera merge de #S para testar` with only the holders still open. A holder is resolved when merged
(`concluída` or `meta.merged`) or released (`falhou`, `recusada` or no row); `show` prints, right after `merge pedido ao dono:`,
`esperando merge para testar: #E (espera #S); …` and `pode sincronizar: #E (#S mesclada; #T falhou); …` (the rows with every holder resolved, with each outcome:
`mesclada`, `falhou`, `recusada`, `fora da fila`), each `nenhuma` when empty; the `em andamento` line of a row with `cedo` ends in ` · cedo: #S`. Once
`cedo` is cleared the stage is an ordinary started one and opens the early start for another (the second level). `fichas a refazer:` also lists the
non-final rows whose ficha has no `formato=` at all (it does not make the ficha incomplete and holds nothing; `formato=?` is a written value). A standalone note in `toca=` (a comma item made only of balanced parenthesized groups, nested or adjacent: `a.ts,(novo),b.ts`, `(novo (ver #12))`, `(n)(m)`; decisions 4 of #2428 and 7 of #2562, read by one depth scan, `split_toca`) is dropped and also lists the row there, holding nothing; a note after its path (`x.ts (new, helper)`, `x.ts (novo (ver #12))`) is removed from the space before its `(` to the matching `)` and is not one of them; text outside the groups (`(a) x.ts (b)`) keeps it a citation. The
session kind `sincronização` (`SESSION_KINDS`) has no ruler, signals or context ceiling, and `sinal` refuses it. Graph: `estado` `entrega` (reason =
the step) for `esperando entrega`, `cedo` on every node (the holders still open, `#S, #T`, or "") and an arrow `{de: #S, para: #E, tipo: entrega}` for
each open holder of a started row with `cedo`; a `começa cedo` candidate is in wave 0 like `começa`.
`show` prints `phases to start: #12 P2, P3; #14 all merged` (or `none`; stage #3536, decision 7), computed on the state: for each row `em andamento` in
`Fases` (not `via-rapida`, complete ficha, no `SM<k>` open), the plan phases `todo` whose After (fourth part of `fases=`) are all `ok`, up to the stage's free
phase slots (`start --phase-slots`, default 2) and the queue's (`paralelo` x phase slots, every `open` item of the started rows counted); `all merged` when
every plan phase is `ok`. The `em andamento` line ends in ` · open: P2, P3`, and `apply`, a lone `row` that writes `stage` or `status` and a lone `phase`
print the line when it is not `none`. Guards (decision 8): with a ficha that carries fourth parts, `phase` refuses a plan phase `open` before its After are `ok`;
`row` refuses `stage=Testador`, `stage=Fechamento` and `status=esperando entrega` while a plan phase is `open` (or, with fourth parts, not `ok`). `waitChild=<id>`
(decision 9) is the id of `child` that `wait` is about: a `child` write keeps `wait` and `waitChild` while it stays in `child` and clears both otherwise,
`wait=` clears it, and `atrasadas:` still lists a row with `wait` whose `child` has another id.
A workstream leaves a delivery (stage #4639, decisions 10 and 11): `stream <folder> '#n' <letter> --out reason="..."` (also in `apply`) refuses a row without `streams=`, an unknown or already
out letter and the call that would leave the delivery with no workstream; it takes out the workstream and, transitively, every workstream with a phase after one of its phases (`streamsOut` on the row, letters
in `streams=` order, never written by hand; `import` carries it, `reentra` clears it), turns every phase of the out set into the state `out` (`todo`, `open` and `ok` alike; `phase` refuses to move one),
prints `stream out: #n A (+C: after A2)` and writes one `log` line with the reason. `out` counts as done for `all merged`, a phase's After and the stage guards, and as not merged in `phasesDone` and the README
(`1/5 (out: A1, A2)`).
Merge-back between deliveries (decisions 14 to 17 of #4639): `start <folder> --merge-back` records `meta.mergeBack=true` (sticky across later `start` calls; `--file-hold` turns it off; on a queue with started rows, the ones
with no `mainSeen` and no `mainSync` take the issues already merged as seen). In that mode a shared counted citation holds no candidate in `slots_plan` (a delivery, a stage and a fast track alike; the early start, the
`(append)` marker, the `pair` verdicts and `check conflicts:` have nothing left to free) and the graph's waves stop splitting on files; `dep=`, `hold`, an incomplete ficha (`toca=?` included), the free slot, the quota
holds, the schema rule and the exclusive stage hold as before, and the started rows of other queues are compared by the candidate's queue mode. Row fields `mainSeen` (set when the row starts, with the merged issues of every
registered queue) and `mainSync`, both `#N #M` in issue order, written by `painel.py` only (by hand only empty; `import` carries them, `reentra` clears them): on every write, a merged issue the row does not know yet whose ficha
shares a counted citation with it (`side_conflict`, markers and verdicts included) goes into `mainSync`, the others into `mainSeen`; a row in `Fechamento` collects nothing. `show` prints `bring main: #E (#S, #T); …` (or `none`) after `pode sincronizar:`;
`apply`, a lone `row` and `merged` print it when it is not `none`. While `mainSync` is not empty `phases to start:` lists no phase for the row (`all merged` still shows: the closing brings `main` in; and with `--file-hold` the fields are inert, `bring main:` is `none`); `phase '#n' SM<k>=ok` moves `mainSync` into `mainSeen`; `row '#n' stage=Fechamento`
clears `mainSync` (into `mainSeen`, so it does not come back). Without the flag no field is written, `show` says `bring main: none` and every other behavior is today's.
`row '#n' wait="quota: until <ISO>" waitChild=<child>` (decisions 14 and 16 of #4470) marks a child paused by the usage limit (`QUOTA_WAIT_PREFIX`): it is not in `atrasadas:` nor in
`esperando o coordenador:`, the stage keeps its slot (`vagas:`) and its status, and `show` prints `quota pauses: #n <child> (until <time> GMT-3)` (several joined by `; `; `(resume now)` once
`until` is past; `nenhuma` with none) right after `esperando o coordenador:`. `reconcile` marks a lease that expires during such a pause of its runner (`waitChild` = the lease's `runner`) stale as
usual, but does not count the expiry (`expiries` stays, no second-expiry escalation) and logs `<job>: lease expired during a quota pause (not counted)`; `claim` of the same runner on its stale
lease keeps the attempt and its `emit` is `late`.
Multi-queue registry (MQ1, decisions 6 to 9 and 11 to 14 of #4476): `config/queues.json` maps each queue `<key>` (`^[a-z0-9][a-z0-9-]{2,39}$`) to `{owner_login, label, folder, lock_ttl_minutes?}`,
with one default entry (`default`, `folder: "state"`, matching `config/queue.json`'s `owner_login`) and guest entries in `queues/<key>/state` (unique labels matching `^[a-z0-9][a-z0-9 ._-]{0,29}$`,
optional `lock_ttl_minutes >= 30`); validated by `validate_queues_config` in `config-check` and `load_store_configs`. `queue-add <store> --owner <login> --label <label>` creates a guest queue
(`q-<8 hex>` via `secrets`), initializes its empty state and writes the registry (seeding `default` when absent). `queues <store> [--login <login> | --key <key>]` lists `<key> <label> @<login> <folder> lock <holder|free>`
(printing `folder: <path>` when a filter matches one queue, and exiting 1 with `no queue <key>` on an unknown `--key`). `find_store_root` walks up from any state folder to `config/queue.json`
for `load_render_config`, `max_sessions_ceiling` and `QUOTA_DIR` lookups. With >= 2 queues, `render-md` and `push` (when paths include `state` or `queues`) render `## Queue <label> (<key>, @<login>)`
with demoted headings (byte-identical with <= 1 queue), and `show` prints `queue: <key> (<label>, @<login>)` first. `STORE_DEFAULT_PUSH_PATHS` includes `queues` and `reservations`; `init-store` creates `reservations/.gitkeep`;
`pin` in a guest folder exits 2 with `pin: runner jobs run only from the default queue`.
Coordinator lock (MQ2, decisions 8 and 10 of #4476): `lock <store> --queue <key> --session <id> --login <login> [--previous <id>]` (and `--release`)
writes or deletes `queues/<key>/coordinator.json` (`{v, queue, session, owner_login, acquired_at, renewed_at, expires_at}`) with a clean, pushed checkout
and optimistic Git push retry (first push wins; refused inside `apply`). Default TTL is 150 min (overridden by the entry's `lock_ttl_minutes`).
`queues <store> --holder <id>` matches a queue whose live or expired lock is held by `<id>` (printing `folder: <path>`, or exiting 1 with `no queue held by <id>`),
and the `queues` listing shows `lock <holder|free>` using live lock state. With >= 2 queues, `show` prints `lock: <holder> until <HH:MMZ>`, `lock: free`,
or `lock: expired <HH:MMZ>` right after `queue:`.
Stage reservations (MQ3, decisions 3 to 5 and 15 to 21 of #4476): `reservations/stage-<n>.json` (`{v, issue, queue, owner_login, session, reserved_at, renewed_at, expires_at}`)
is written outside `leases/` (untouched by `reconcile`). `take <folder> '#n' ['#m' ...] --session <id>` atomically reserves stages via optimistic Git push
(first push wins; refused dirty/unpushed and inside `apply`; default 24 h TTL via `stage_reservation_ttl_hours`; started rows including `falhou` never expire).
`renew <folder>` refreshes this queue's reservations in one commit/push, re-takes unclaimed expired ones, removes lost not-started rows with a log entry
(and reports lost reservations that never became a row), and deletes reservations of `concluída`/`recusada` rows. `drop <folder> '#n' [--force]` releases
a not-started stage (`--force` only from the repository owner's queue on another queue's not-started reservation; by exception to decision 11, `--force` also
removes the target queue's not-started row and refreshes its `meta.json` and the store `README.md` so decision 5 does not re-take it as `without reservation`).
In store queue folders, creating a new row (`row`) or `reentra` without this queue's live reservation exits 2 with `no reservation: take #n first`.
`reservations <store>` lists all reservations (`reserved|started|expired`); `show` prints `reservations:` and `without reservation:`;
README adds a collapsed `Reservations` section when any reservation exists.
Multi-queue slot rules (MQ4, decisions 22 to 26 of #4476): `slots_plan`, `conflict_checks`, `freed_marks`, `holder_outcome`, `open_deps`, `pair`, and `conflito --pasta`
read the started, unmerged rows (and `concluída`/`merged` outcomes) of every other registered queue in the same store, read-only. Other queues' started stages enter `taking`
(files, `(append)`, `APPEND_ONLY`, `pair` verdicts, `formato=`, schema, and exclusive) with reason suffix ` (queue <label>)`, while `busy`, `paralelo`, phase slots, and
usage quota (`quota hold until ...`) stay strictly per queue. An eligible holder in another queue opens `começa cedo`, and its `concluída`/`merged` state resolves
`pode sincronizar:` and `dep=`. `row '#n' exclusive=sim` is allowed only in queues whose `owner_login` matches `config/queue.json`'s `owner_login` (else exit 2 with
`exclusive: only the repository owner's queues`); an exclusive stage at the front drains every queue (`segurada para a exclusiva #N (queue <label>)`), starts only when
no queue has a started, unmerged stage, and once started holds every queue. `pair '#E' '#N'` accepts an open `#N` of another queue (stored in the candidate's queue);
`conflito --pasta` reports conflicts with other queues' started stages (`... (queue <label>)`); with >= 2 queues, `show` prints `other queues: <label> k started (#a, #b); ...`
or `other queues: none`. Without a registry or with only the default queue, every existing output stays identical.
Standard library only. Usage: painel.py [--now ISO] <subcommand> DIR ...
(the subcommand comes BEFORE the folder: `painel.py row <folder> '#n' status=...`).
"""
import argparse
import contextlib
import datetime
import fnmatch
import functools
import io
import json
import math
import os
import re
import secrets
import shlex
import shutil
import statistics
import subprocess
import sys
import tempfile
import unicodedata

REVIEW_STATES = ["", "pending", "closing", "done", "failed"]  # the row field `review` (decision 19 of #3404)
STATUS = ["aguardando", "em andamento", "concluída", "falhou", "esperando dono", "recusada", "esperando entrega"]
FINAL_STATUS = ("concluída", "falhou", "recusada")  # `ended` is written with them (decision 5 of #1791)
OPEN_STATUS = ("aguardando", "em andamento", "esperando dono", "esperando entrega")  # `ended` is cleared with them
KINDS = ["etapa", "bug", "patch", "via-rapida"]
STAGES = ["", "Fases", "Testador", "Correção", "Fechamento", "Mesclada"]
FILES = ["queue", "meta", "log"]
SESSION_KINDS = ["fase", "correção", "testador", "reteste", "fechamento", "coordenador", "supervisor", "via-rapida", "sincronização"]
COORDINATOR_CEILING = 350000  # the coordinator's switch ceiling in tokens (decision 6 of #3635)
AUTOCOMPACT_MARGIN = 80000  # tokens kept below the autocompact threshold; equals the one of scripts/ci/contextUsage.mjs
CONTEXT_STALE_MINUTES = 70  # a context measure older than this is flagged by `show` (decision 5 of #1874)
CONTEXT_MEASURE_TIMEOUT = 30  # seconds for `contextUsage.mjs` to answer
MEASURE_HINT = "meça com context --medir"
TESTER_CONTEXT_LIMIT = 300000  # tester final-context ceiling (decisions 8 and 9 of #1639): only recorded, it does not hold
TESTER_KINDS = ["testador", "reteste"]
ROLES = ["coordenador", "supervisor", "spawner"]
HOLD_EMPTY_QUEUE = "ordem do dono (só com a fila vazia)"  # becomes exclusive=sim (decisions 12, 17 and 25)
HOLD_PAUSED = "pausada pelo dono"  # the transition's drain: `import` erases it, `upgrade` leaves it
IMPORT_STATUS = ["aguardando", "em andamento", "esperando dono", "falhou", "esperando entrega"]
IMPORT_FIELDS = ["issue", "title", "kind", "plan", "phases", "phasesTotal", "phasesDone", "stage", "step", "pr",
                 "started", "hold", "cedo", "freed", "streamsOut", "mainSeen", "mainSync"]
OWNER_WAIT_PREFIX = "dono no chat da fase:"  # the mark of the `wait` of a phase waiting for the owner in its chat
QUOTA_WAIT_PREFIX = "quota: until "  # the mark of the `wait` of a child paused by the usage limit (decision 14 of #4470): `quota: until <ISO>`
MERGE_ASK_PREFIX = "merge pedido ao dono:"  # the mark of the `wait` of a merge asked to the owner by text (decision 3 of #1791)
OWNER_RECHECK_MINUTES = 60  # the hourly check rereads the phase waiting for the owner
CHECKING_MINUTES = 60  # a pair a classifier is reading (`pair --checking`) stays out of `check conflicts:` this long, then it is listed again (decision 9 of #4097)
OWNER_DEADLINE_MINUTES = 240  # with no answer from the owner by here, the coordinator interrupts the question
IMPORT_RUNNING_FIELDS = ["child", "childAt", "wait", "waitChild", "ciWait", "ciWaitAt", "sessions"]
DEFAULT_PARALELO = 2
INT_FIELDS = ["order", "phasesTotal", "phasesDone"]
QUEUE_EMPTY = {
    "order": 0, "issue": "", "title": "", "kind": "etapa", "step": "",
    "status": "aguardando", "pr": "", "started": "", "ended": "",
    "phases": "", "phasesTotal": 0, "phasesDone": 0, "stage": "",
    # Stage ficha (dependencies, phases, Toca em, Testador), so the issue is not reread.
    "plan": "",
    # Children that still owe a notice (ids separated by spaces) and since when.
    "child": "", "childAt": "",
    # PR whose CI the coordinator is waiting for (e.g. "PR #1467") and since when; empty if none.
    "ciWait": "", "ciWaitAt": "",
    # Short reason the child waits for the coordinator (question, stuck CI, calls the owner); empty if it does not wait.
    "wait": "",
    # The child (one of the ids of `child`) that `wait` is about; empty: `wait` is about the row (decision 9 of #3536).
    "waitChild": "",
    # Sessions created for the stage (ids separated by spaces), to archive at the end.
    "sessions": "",
    # The owner's reason for holding a stage that has not started ("esperando dono (…)",
    # "ordem do dono (…)", "pausada pelo dono"); empty: not held.
    "hold": "",
    # "sim": exclusive stage (starts only with the queue free of any started and not merged stage; no other starts with it); empty: not.
    "exclusive": "",
    # The eligible holders (`#S #T`, separated by spaces) an early-start stage waits for before its tester; written by `row` itself
    # when the stage starts with the reason `começa cedo`, cleared (`cedo=`) when the sync with `main` is merged; empty: not early.
    "cedo": "",
    # What would have held the stage without a marker or a pair verdict (`#N:<citation>:append|pair`, space-separated); written by `row` itself in
    # the write that starts the stage (decision 12 of #4097), by hand only `freed=` (empty); empty: nothing was freed.
    "freed": "",
    # Tool id pinned to this stage by `pin` (overrides routing filters, not capabilities/tiers/max_slots); empty: unpinned.
    "toolPin": "",
    # Per-epic code review state, written by the coordinator: `pending` (queue the `code_review` job), `closing` (the closing
    # reviewed the epic whole), `done`, `failed` (the job failed `max_attempts` times or its lease expired twice); empty: none
    # (decision 19 of #3404). Only a `concluída` row with `pending` gets a job.
    "review": "",
    # The workstreams of a delivery (`streams=`) that left it, letters separated by spaces in `streams=` order; written by `stream --out`, by hand
    # only `streamsOut=` (empty); empty: none left (decision 11 of #4639).
    "streamsOut": "",
    # Merge-back (decisions 16 and 17 of #4639), written by `painel.py` only while `meta.mergeBack` is on, by hand only empty: `mainSeen` is the merged
    # issues (`#N #M`, in issue order) the row already knows, `mainSync` the ones merged since that share a counted citation with its ficha, which
    # the row must bring from `main` before its next session; empty: none.
    "mainSeen": "", "mainSync": "",
}
TIME_FIELDS = ["started", "ended", "childAt", "ciWaitAt"]
LATE_MINUTES = 30
REQUEST_STATES = ["enviado", "aplicado", "recusado", "perguntado ao dono", "aprovado", "negado"]
REQUEST_NEEDS_EVIDENCE = ("aplicado", "recusado")
REQUEST_LATE_STATES = ("enviado", "aprovado")  # `atrasado` is computed, never written
REQUEST_OPEN_STATES = ("enviado", "perguntado ao dono", "aprovado")
REQUEST_LATE_MINUTES = 90
PERGUNTA_VERBOS = ["segurar", "reabrir", "refazer", "ampliar", "soltar"]  # the first command of each pair the owner can answer (decision 4 of #2070)
# Usage and quality per role x model x effort (stage #1889).
CLEAN_STREAK = 10  # decided sessions in a row without rework that make a key a candidate for a test (decision 7)
ESCAPE_CHECK_HOURS = 24  # `show` asks to check the escaped defects again after this many hours (decision 5)
RULER_KINDS = ["fase", "correção", "testador", "reteste"]  # the roles that have a rework ruler (decision 6)
PHASE_KINDS = ["fase", "correção"]  # the roles that can have a context switch (a successor session of the same stage and label)
CEILING_KINDS = RULER_KINDS  # where the 300 thousand context ceiling applies (decision 3)
OUTLIER_FACTOR = 2  # a stage is an outlier above this many times the median cost per planned phase (or tester cost per step) of its group
OUTLIER_MIN_BASE = 5  # fewer stages than this in a group: no median worth comparing
CONTEXT_CEILING = 300000  # final-context ceiling of the phase and of the tester (docs/FLOW.md, item 3)
EFFORT_LADDER = ["medium", "high", "xhigh", "max"]  # `low` is below `medium`: the step below of an effort above `medium` goes down this list
MODEL_LADDER = ["Haiku", "Sonnet", "Opus", "Fable"]  # cheapest first; the family is read from the id in `cost.model`
SEVERITIES = ["high", "medium", "low"]
PHASE_SIGNALS = ["ci", "cr", "crFix", "ciclo", "dono", "sub"]
TESTER_SIGNALS = ["ok", "falha", "alta", "media", "baixa", "falso", "sub", "xFalso", "naoExec"]
SIGNAL_FIELDS = {"fase": PHASE_SIGNALS, "correção": PHASE_SIGNALS, "testador": TESTER_SIGNALS, "reteste": TESTER_SIGNALS}
SIGNAL_SUMS = ["ci", "cr", "crFix", "ciclo", "dono", "ok", "falha", "alta", "media", "baixa", "xFalso", "naoExec"]  # the numeric signals `uso` adds up
PROMOTE_MAX_REWORK = 1  # a canary can be promoted with at most this much rework (decision 13, P3 of the stage)
STEP_KINDS = ("testador", "reteste")  # the roles whose sessions carry ok/falha: compared per tested step (decision 6 of #2260)
NO_SESSIONS_CODE = 3  # `canario base` over an old panel with no session of the canary (1 stays the uncaught error, 2 `Erro`)
NO_SOURCE = "nenhuma"  # the `fonte` of a side with no baseline
EFFORTS = ["low"] + EFFORT_LADDER  # the efforts a canary `de=` and `esforco=` accept
CANARY_FILTERS = ["processo"]  # the only stage filter: process stages (decision 14)
CANARY_KEYS = ["papel", "de", "modelo", "esforco", "filtro", "n", "volta"]  # the fields of `canario add` after the id
CANARIO_HELP = "canaries B (phase) and C (tester), A is history: add <id> papel= de=\"<model> <effort>\" [modelo=] [esforco=] [filtro=processo] n= volta= | end <id> [motivo=] | base <id> <old folder> [fonte=<text>] | base <id> --nenhuma | usar <fase|correção|reteste|testador> '#n' modelo= esforco= (read-only: `canario=<id> modelo=<m> esforco=<e>` or `atual`)"  # the help of `canario` (the list of commands and `canario --help`)
CANARY_BUSY = ("ativo", "em avaliação")  # the canary still running: its role has no candidate and `usar` may offer it
CANARY_FULL = ("em avaliação", "encerrado")  # reached n: a later session runs outside it
CANARY_FINAL = ("revertido", "terminado pelo dono")  # the states that never change again
PROCESS_PREFIXES = (".agents/", ".claude/", ".github/", "scripts/ci/", "tests/tooling/", "changelog/", "docs/design-system/")
PROCESS_FILES = ("docs/PROCESS.md", "docs/FLOW.md", "docs/TESTING-NUVEM.md", "AGENTS.md", "CLAUDE.md")  # with or without `#section`

NOW_OVERRIDE = None
BATCH = None  # the shared Sessao of an `apply` in progress (None outside it)


class Erro(Exception):
    """Usage error: exits with code 2 and the message."""


def now():
    if NOW_OVERRIDE:
        return NOW_OVERRIDE
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def check_iso(value):
    try:
        datetime.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        raise Erro(f"horário inválido '{value}' (use ISO UTC como 2026-11-08T16:00:11Z)")
    return value


def path(d, name):
    return os.path.join(d, name + ".json")


def load(d, name):
    p = path(d, name)
    if not os.path.exists(p):
        raise Erro(f"{p} não existe (rode `init` antes)")
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def save(d, name, data):
    """Atomic write: temporary file in the same folder + os.replace."""
    p = path(d, name)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, p)


class Sessao:
    """Loads on demand, marks what changed and writes everything at the end."""

    def __init__(self, d):
        self.d = d
        self.data = {}
        self.dirty = []
        self.deferred = False  # in an `apply`, each line's commit waits for the end of the batch
        self.loud = False  # some command that counts as "not published" (a lone `context` does not count)

    def get(self, name):
        if name not in self.data:
            self.data[name] = load(self.d, name)
        return self.data[name]

    def touch(self, name):
        if name not in self.dirty:
            self.dirty.append(name)

    def commit(self, quiet=False):
        self.loud = self.loud or not quiet
        if self.deferred:
            return
        self.flush()

    def flush(self):
        meta = self.get("meta")
        if not meta:
            raise Erro("meta.json está vazio")
        meta[0]["updatedAt"] = now()
        filled = False
        for row in self.get("queue"):
            filled = fill_phases(row) or filled
        other_queues = load_other_queues(self.d)
        filled = sync_delivery_steps(self.get("queue"), meta[0], other_queues=other_queues) or filled
        if filled:
            # The ficha completed phases: the change goes into the publication, even on a `context`, which alone is quiet.
            self.touch("queue")
            self.loud = True
        if sync_main(self.get("queue"), meta[0], other_queues=other_queues):
            self.touch("queue")
            self.loud = True  # the change goes into the publication, even on a quiet write
        prune_pairs(self.get("queue"), meta[0], other_queues=other_queues)
        text, _, items, reasons, _ = slots_plan(self.get("queue"), meta[0], other_queues=other_queues)
        meta[0]["vagas"] = text
        meta[0]["vagasItens"] = items
        meta[0]["grafoNos"], meta[0]["grafoSetas"] = queue_graph(
            self.get("queue"), meta[0], reasons, other_queues=other_queues
        )
        if update_canaries(self.get("queue"), meta[0], self.get("log")):
            self.touch("log")  # a canary reverted: the line goes into the publication
            self.loud = True
        meta[0]["uso"] = compute_uso(self.get("queue"), meta[0])
        self.touch("meta")
        order = [n for n in FILES if n in self.dirty]
        if self.loud:
            mark_unpublished(meta[0], order)
        for n in order:
            save(self.d, n, self.data[n])
        print("alterados: " + " ".join(n + ".json" for n in order))


def mark_unpublished(meta, files):
    """Adds `files` (names without .json) to meta.unpublished; the `since` is that of the first unpublished write."""
    meta.pop("publishing", None)  # writing again invalidates what was in flight
    pend = meta.get("unpublished") or {}
    have = set(pend.get("files", [])) | {n + ".json" for n in files}
    meta["unpublished"] = {
        "since": pend.get("since") or now(),
        "files": [n + ".json" for n in FILES if n + ".json" in have],
    }


def open_session(d):
    """The session of the `apply` in progress, if any; otherwise a new one."""
    return BATCH if BATCH is not None else Sessao(d)


def parse_pairs(items):
    out = {}
    for it in items:
        if "=" not in it:
            raise Erro(f"argumento '{it}' deveria ser chave=valor")
        k, v = it.split("=", 1)
        out[k.strip()] = v
    return out


def norm_issue(num):
    n = num.strip()
    if not n.startswith("#") or not n[1:].isdigit():
        raise Erro(f"issue '{num}' inválida (use '#123')")
    return n


def to_int(k, v):
    try:
        return int(v)
    except ValueError:
        raise Erro(f"{k} precisa ser inteiro, veio '{v}'")


def count_phases(phases):
    parts = [p for p in phases.split("|") if p]
    return len(parts), sum(1 for p in parts if p.endswith(":ok"))


PHASE_CODE = re.compile(r"[A-Za-z][A-Za-z0-9-]*")
PHASE_STATES = ("todo", "open", "ok", "out")
PHASE_DONE = ("ok", "out")  # a phase that no longer holds the next ones: merged, or out of the delivery (decision 11 of #4639)
PHASE_SM = re.compile(r"SM[0-9]+")  # a sync session of the stage: while it is open the row starts no new phase

# The delivery unit (decisions 5 to 9 of #4639): a row whose ficha has `streams=<letter>:#<issue>,…` is one integrated delivery. Its phases are
# `<letter><n>` (a workstream's chain) and the last one is `INT`; a ficha without `streams=` is an ordinary stage.
STREAM_CODE = re.compile(r"([A-H])[0-9]+")
STREAM_LETTERS = "ABCDEFGH"
MAX_STREAMS = 6
MAX_DELIVERY_PHASES = 16
INTEGRATION_PHASE = "INT"


def parse_streams_value(value):
    """([(letter, "#n")], [problems]) of a `streams=` value (and of `phase-plan --streams`): items `<letter A-H>:#<issue>` separated by commas,
    one letter and one issue each, at most MAX_STREAMS. The problems are the reasons (no `invalid: ` prefix); the pairs are the valid items."""
    out, problems = [], []
    items = [i.strip() for i in value.split(",")] if value.strip() else []
    if not items:
        problems.append("no workstream (expected <letter A-H>:#<issue>)")
    for item in items:
        letter, sep, issue = (x.strip() for x in item.partition(":"))
        if not (sep and letter in STREAM_LETTERS and len(letter) == 1 and re.fullmatch(r"#\d+", issue)):
            problems.append(f"malformed workstream '{item}' (expected <letter A-H>:#<issue>)")
        elif any(letter == a for a, _ in out):
            problems.append(f"workstream {letter} is repeated")
        elif any(issue == b for _, b in out):
            problems.append(f"issue {issue} is in two workstreams")
        else:
            out.append((letter, issue))
    if len(items) > MAX_STREAMS:
        problems.append(f"{len(items)} workstreams, at most {MAX_STREAMS}")
    return out, problems


def plan_streams(plan):
    """The ficha's `streams=`: None when the field is absent (an ordinary stage); `[]` when it is malformed (see `parse_streams_value`);
    otherwise [(letter, "#issue")] in the order written."""
    raw = plan_field(plan or "", "streams")
    if raw is None:
        return None
    pairs, problems = parse_streams_value(raw)
    return [] if problems else pairs


def stream_of(code, letters):
    """The workstream letter of a phase code (`A1` -> `A`) when it is one of `letters`; None for `INT`, an undeclared letter or a malformed code."""
    m = STREAM_CODE.fullmatch(code)
    return m.group(1) if m and m.group(1) in letters else None


def phase_ancestors(afters):
    """{code: set of every phase it is after, directly or not} from `{code: [After codes]}` given in plan order (every After already visited)."""
    ancestors = {}
    for code, after in afters.items():
        ancestors[code] = set(after).union(*(ancestors.get(a, set()) for a in after))
    return ancestors


def delivery_problems(letters, codes, ancestors):
    """The reasons (no `invalid: ` prefix) a delivery plan breaks decisions 1 and 7 of #4639: every code but `INT` starts with a declared letter
    followed by digits, `INT` is the last phase, at most MAX_DELIVERY_PHASES, and the phases of one workstream are a chain (`ancestors` empty
    when the After graph is not valid: the chain is then not checked)."""
    problems = [f"{c} does not start with a declared workstream letter followed by digits"
                for c in codes if c != INTEGRATION_PHASE and stream_of(c, letters) is None]
    if INTEGRATION_PHASE not in codes:
        problems.append(f"the last phase is not {INTEGRATION_PHASE}")
    elif codes[-1] != INTEGRATION_PHASE:
        problems.append(f"{INTEGRATION_PHASE} is not the last phase")
    if len(codes) > MAX_DELIVERY_PHASES:
        problems.append(f"{len(codes)} phases, at most {MAX_DELIVERY_PHASES}")
    problems += [f"workstream {letter} has no phase" for letter in letters if not any(stream_of(c, letters) == letter for c in codes)]
    for letter in letters:
        mine = [c for c in codes if stream_of(c, letters) == letter]
        problems += [f"{cur} is not after {prev}, the previous phase of workstream {letter}"
                     for prev, cur in zip(mine, mine[1:]) if ancestors and prev not in ancestors[cur]]
    return problems


def validate_phases(value):
    """`phases=` is `<code>:<state>` items separated by `|` (empty clears it); anything else is an Erro (decision 4 of #1791)."""
    for item in value.split("|") if value else []:
        code, sep, st = item.partition(":")
        if not (sep and PHASE_CODE.fullmatch(code) and st in PHASE_STATES):
            raise Erro(f"invalid phases item '{item}': each one is <code>:<state>, with the state todo, open, ok or out")


def plan_phase_codes(plan):
    """Codes of the ficha's `fases=`, in order and without repeats; None if missing, empty, `?` or without a valid code."""
    raw = plan_field(plan, "fases")
    if raw is None or raw.strip() in ("", "?"):
        return None
    codes = []
    for item in raw.split(","):
        code = item.split(":", 1)[0].strip()
        if PHASE_CODE.fullmatch(code) and code not in codes:
            codes.append(code)
    return codes or None


def fill_phases(row):
    """Completes `phases` from the ficha (its phases first, `todo` where missing) and returns whether the row changed."""
    if row.get("status") in ("concluída", "recusada"):
        return False
    codes = plan_phase_codes(row.get("plan") or "")
    if codes is None:
        return False
    state = {}
    for item in (row.get("phases") or "").split("|"):
        code, _, st = item.partition(":")
        if item and code not in state:
            state[code] = st or "open"  # a repeat counts as the first; without ":" (by hand) it becomes open, like the page
    out_letters = (row.get("streamsOut") or "").split()  # a phase added later to a workstream that left comes back out (decision 11 of #4639)
    parts = [(c, state.get(c) or ("out" if stream_of(c, out_letters) else "todo")) for c in codes]
    parts += [(c, st) for c, st in state.items() if c not in codes and st != "todo"]
    phases = "|".join(c + ":" + st for c, st in parts)
    total, done = count_phases(phases)
    if (phases, total, done) == (row.get("phases"), row.get("phasesTotal"), row.get("phasesDone")):
        return False
    row["phases"], row["phasesTotal"], row["phasesDone"] = phases, total, done
    return True


def validate_choice(k, v, allowed):
    if v not in allowed:
        raise Erro(f"{k} inválido '{v}'; válidos: " + ", ".join(repr(a) for a in allowed))


def find_row(queue, issue):
    for r in queue:
        if r["issue"] == issue:
            return r
    return None


# --- subcommands ---

def cmd_init(a):
    os.makedirs(a.dir, exist_ok=True)
    if not a.force:
        ex = [n + ".json" for n in FILES if os.path.exists(path(a.dir, n))]
        if ex:
            raise Erro("already exist: " + " ".join(ex) + " (use --force to recreate)")
    t = now()
    save(a.dir, "queue", [])
    save(a.dir, "meta", [{"runStart": "", "waitingSince": t, "updatedAt": t, "current": ""}])
    save(a.dir, "log", [])
    print("alterados: " + " ".join(n + ".json" for n in FILES))


def cmd_start(a):
    s = open_session(a.dir)
    m = s.get("meta")[0]
    if not m.get("runStart"):
        m["runStart"] = now()
    m["runEnd"] = ""  # a new run is not over (decision 6 of #1791)
    if a.paralelo is not None:
        if a.paralelo < 1:
            raise Erro("--paralelo precisa ser um inteiro a partir de 1")
        m["paralelo"] = a.paralelo
    if a.phase_slots is not None:
        if a.phase_slots < 1:
            raise Erro("--phase-slots must be an integer from 1")
        m["phaseSlots"] = a.phase_slots
    if a.merge_mode is not None:
        m["mergeMode"] = a.merge_mode
    if a.merge_back or a.file_hold:  # sticky: a later `start` without either flag keeps the mode (decision 14 of #4639)
        was_on = merge_back(m)
        m["mergeBack"] = bool(a.merge_back)
        if a.merge_back and not was_on:  # only when the mode turns on: a repeated call must not mark a pending merge as seen
            stamp_started_main_seen(s)
    s.touch("meta")
    s.commit()


def cmd_end(a):
    """Marks the end of the run: `meta.runEnd = now` (the page stops the total there); `start` clears it."""
    s = open_session(a.dir)
    s.get("meta")[0]["runEnd"] = now()
    s.touch("meta")
    s.commit()


def ended_follows_status(pairs, row):
    """Decision 5 of #1791: a final status writes `ended` (if the row has none), an open one clears it; an explicit `ended=` wins."""
    st = pairs.get("status")
    if "ended" in pairs:
        return
    if st in FINAL_STATUS and not (row or {}).get("ended"):
        pairs["ended"] = "now"
    elif st in OPEN_STATUS:
        pairs["ended"] = ""


def stamp_merge_ask(pairs, row):
    """A merge asked by text has no `child`: the `childAt` says since when (the hours of `show`), restarted on every `row` call that
    carries the ask, even with the same `wait` (the skill never records the same ask as a no-op; decision 6 of #2204)."""
    wait = pairs.get("wait") or ""
    if not wait.startswith(MERGE_ASK_PREFIX) or pairs.get("childAt"):
        return
    child = pairs["child"] if "child" in pairs else (row or {}).get("child")
    if not child:
        pairs["childAt"] = "now"


def validate_row_pairs(pairs, issue):
    """The `row` fields: known names, the closed values and the `phases=` form."""
    for k in pairs:
        if k not in QUEUE_EMPTY:
            raise Erro(f"campo desconhecido '{k}'; válidos: " + ", ".join(QUEUE_EMPTY))
    if "issue" in pairs and pairs["issue"] != issue:
        raise Erro("não é possível trocar o campo issue")
    for k, allowed in (("status", STATUS), ("kind", KINDS), ("exclusive", ["", "sim"]), ("stage", STAGES), ("review", REVIEW_STATES)):
        if k in pairs:
            validate_choice(k, pairs[k], allowed)
    if pairs.get("cedo"):
        raise Erro("cedo is written by painel.py when the stage starts early; by hand only `cedo=` (empty) is accepted")
    if pairs.get("freed"):
        raise Erro("freed is written by painel.py when the stage starts; by hand only `freed=` (empty) is accepted")
    if pairs.get("streamsOut"):
        raise Erro("streamsOut is written by `stream --out`; by hand only `streamsOut=` (empty) is accepted")
    for k in ("mainSeen", "mainSync"):
        if pairs.get(k):
            raise Erro(f"{k} is written by painel.py in merge-back mode; by hand only `{k}=` (empty) is accepted")
    if "phases" in pairs:
        validate_phases(pairs["phases"])


RECONCILE_EXCLUDE_BUSY = ()


def stamp_early_start(s, pairs, row):
    """Decision 3 of #2373: a candidate that starts (`status=em andamento`) with the reason `começa cedo` gets `cedo` = its holders,
    computed by `slots_plan` on the state before the write; an explicit `cedo=` in the same call wins. The same write stamps `freed`
    (decision 12 of #4097): what a marker or a pair verdict freed; an explicit `freed=` wins."""
    if pairs.get("status") != "em andamento":
        return
    if row is None or row["status"] != "aguardando" or row.get("started"):
        return
    q, meta = s.get("queue"), s.get("meta")[0]
    other_queues = load_other_queues(s.d)
    _, starting, _, reasons, _ = slots_plan(q, meta, exclude_busy=RECONCILE_EXCLUDE_BUSY, other_queues=other_queues)
    if "freed" not in pairs and "plan" not in pairs:  # a ficha written in the same call has no verdicts yet (`drop_stale_pairs` runs after this)
        marks = freed_marks(row, taking_of(q, starting, row, other_queues=other_queues), meta)
        if marks:
            pairs["freed"] = " ".join(marks)
    if "cedo" in pairs:
        return
    why, _, early = reasons.get(row["issue"], ("", "", []))
    if why.startswith(STARTS_EARLY):
        pairs["cedo"] = " ".join(early)


def check_delivery_wait(pairs, row):
    """Decision 4 of #2373: `esperando entrega` is only for a row with `cedo` (the one it ends with after this write)."""
    status = pairs.get("status", (row or {}).get("status"))
    if status == WAITS_DELIVERY and not pairs.get("cedo", (row or {}).get("cedo")):
        raise Erro("esperando entrega needs a row with cedo (the stage that started early waits for its holders)")


def check_phases_merged(pairs, row):
    """Decision 8 of #3536: `stage=Testador`, `stage=Fechamento` and `status=esperando entrega` wait for the plan phases: refused while one is
    `open` (a phase session still running) or, with a ficha that carries fourth parts, while one is not `ok`."""
    if not (pairs.get("stage") in ("Testador", "Fechamento") or pairs.get("status") == WAITS_DELIVERY) or row is None:
        return
    plan = pairs.get("plan", row.get("plan") or "")
    codes = plan_phase_codes(plan)
    if not codes:
        return
    state = dict(parse_row_phases(pairs.get("phases", row.get("phases") or "")))
    strict = plan_has_after(plan)
    pending = [c for c in codes if state.get(c, "todo") == "open" or (strict and state.get(c, "todo") not in PHASE_DONE)]
    if pending:
        raise Erro("the phases " + ", ".join(pending) + " are not merged yet: no stage Testador, Fechamento or esperando entrega before them")


def apply_wait_child(pairs, row):
    """Decision 9 of #3536: `waitChild` is one of the `child` ids. A `child` write keeps `wait` and `waitChild` while `waitChild` stays in
    `child` and clears both otherwise; `wait=` clears `waitChild`."""
    old = row or {}
    if "wait" in pairs and not pairs["wait"] and "waitChild" not in pairs:
        pairs["waitChild"] = ""
    if "child" in pairs and "waitChild" not in pairs:
        keep = old.get("waitChild") and old["waitChild"] in pairs["child"].split()
        if not keep:
            # Child replaced (session recreated) or removed: the previous one's wait does not apply to the new one.
            pairs["waitChild"] = ""
            if "wait" not in pairs:
                pairs["wait"] = ""
    wait_child = pairs.get("waitChild", old.get("waitChild") or "")
    if wait_child and "waitChild" in pairs:
        if wait_child not in pairs.get("child", old.get("child") or "").split():
            raise Erro(f"waitChild '{wait_child}' is not in child")
        if not pairs.get("wait", old.get("wait") or ""):
            raise Erro("waitChild needs a wait")
    check_quota_wait(pairs, old)


def check_quota_wait(pairs, old):
    """Decision 14 of #4470: a `wait` written with the quota mark is `quota: until <ISO UTC>` and carries the `waitChild` it is about."""
    wait = pairs.get("wait")
    if not (wait and wait.startswith(QUOTA_WAIT_PREFIX)):
        return
    check_iso(wait[len(QUOTA_WAIT_PREFIX):].strip())
    if not pairs.get("waitChild", old.get("waitChild") or ""):
        raise Erro("a quota wait needs waitChild (the child the pause is about)")


def cmd_row(a):
    s = open_session(a.dir)
    q = s.get("queue")
    issue = norm_issue(a.issue)
    pairs = parse_pairs(a.pairs)
    validate_row_pairs(pairs, issue)
    check_exclusive_owner_guard(a.dir, pairs)
    row = find_row(q, issue)
    stamp_early_start(s, pairs, row)
    stamp_main_seen(s, pairs, row)
    clear_main_sync(pairs, row)
    check_phases_merged(pairs, row)
    check_delivery_wait(pairs, row)
    ended_follows_status(pairs, row)
    if pairs.get("child") == "":
        pairs["childAt"] = ""
    if pairs.get("ciWait") == "":
        pairs["ciWaitAt"] = ""
    if pairs.get("ciWait") and "ciWaitAt" not in pairs:
        # New PR in the wait: the time is now, never that of the previous PR (nor blank).
        pairs["ciWaitAt"] = "now"
    stamp_merge_ask(pairs, row)
    if (pairs.get("status") in FINAL_STATUS or pairs.get("ended")) and "ciWait" not in pairs:
        # A finished stage does not wait for CI: a forgotten ciWait does not stay in the check forever.
        pairs["ciWait"] = pairs["ciWaitAt"] = ""
    apply_wait_child(pairs, row)
    for k in TIME_FIELDS:
        if k in pairs:
            pairs[k] = now() if pairs[k] == "now" else (check_iso(pairs[k]) if pairs[k] else "")
    for k in INT_FIELDS:
        if k in pairs:
            pairs[k] = to_int(k, pairs[k])
    if row is None:
        check_row_reservation_guard(a.dir, issue)
        row = dict(QUEUE_EMPTY)
        row["issue"] = issue
        if "order" not in pairs:
            row["order"] = max([r["order"] for r in q], default=0) + 1
        q.append(row)
    if pairs.get("status", "aguardando") != "aguardando" and "hold" not in pairs:
        pairs["hold"] = ""  # the hold only applies while the stage has not started
    drop_stale_pairs(s, issue, row, pairs)
    row.update(pairs)
    if "phases" in pairs:
        row["phasesTotal"], row["phasesDone"] = count_phases(row["phases"])
    close_final_questions(s, issue, pairs)
    s.touch("queue")
    s.commit()
    if BATCH is None and ("stage" in pairs or "status" in pairs):
        print_starting(s)  # a lone write that can free a start; inside an `apply` the batch prints once at the end
        print_check_conflicts(s)
        print_phases_to_start(s)
    if BATCH is None:
        print_bring_main(s)


REENTRA_KINDS = ["via-rapida", "etapa", "bug"]
REENTRA_CLEARED = ("stage", "started", "ended", "pr", "child", "childAt", "wait", "waitChild", "ciWait", "ciWaitAt", "hold", "phases", "cedo", "freed", "streamsOut", "mainSeen", "mainSync")


def cmd_reentra(a):
    """Decision 3 of #2204: a `recusada` row comes back as a fresh `aguardando` one, with the new `kind` and `plan`."""
    issue = norm_issue(a.issue)
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k not in ("kind", "plan"):
            raise Erro(f"unknown field '{k}'; valid: kind, plan")
    for k in ("kind", "plan"):
        if not pairs.get(k, "").strip():
            raise Erro(f"missing {k}=")
    validate_choice("kind", pairs["kind"], REENTRA_KINDS)
    s = open_session(a.dir)
    row = find_row(s.get("queue"), issue)
    if row is None:
        raise Erro(f"{issue} is not in the queue")
    if row["status"] != "recusada":
        raise Erro(f"{issue} is '{row['status']}': only a refused row re-enters")
    check_row_reservation_guard(a.dir, issue)
    row.update({k: QUEUE_EMPTY[k] for k in REENTRA_CLEARED})  # `phases` comes back from the new ficha (`fill_phases`, all `todo`)
    row.update(status="aguardando", kind=pairs["kind"], plan=pairs["plan"], step="reentrou depois da recusa",
               phasesTotal=0, phasesDone=0)
    s.get("log").append({"at": now(), "text": f"{issue} reentrou depois da recusa ({pairs['kind']})"})
    s.touch("queue")
    s.touch("log")
    s.commit()


def cmd_phase(a):
    s = open_session(a.dir)
    q = s.get("queue")
    issue = norm_issue(a.issue)
    row = find_row(q, issue)
    if row is None:
        raise Erro(f"{issue} is not in the queue")
    changes = parse_pairs(a.pairs)
    for v in changes.values():
        validate_choice("estado de fase", v, ["ok", "open"])
    # an item without ":" (an old panel, by hand) counts as `open`, as `fill_phases` does
    parts = [[c, st or "open"] for c, _, st in (item.partition(":") for item in row["phases"].split("|") if item)]
    for code, st in changes.items():
        for p in parts:
            if p[0] == code:
                if p[1] == "out":
                    raise Erro(f"phase {code} is out: its workstream left the delivery")
                p[1] = st
                break
        else:
            parts.append([code, st])
    check_phase_after(row, parts, changes)
    if any(PHASE_SM.fullmatch(c) and st == "ok" for c, st in changes.items()):
        settle_main_sync(row)
    row["phases"] = "|".join(c + ":" + st for c, st in parts)
    row["phasesTotal"], row["phasesDone"] = count_phases(row["phases"])
    s.touch("queue")
    s.commit()
    if BATCH is None:
        print_phases_to_start(s)


def out_set(plan, letter, letters):
    """Decision 11 of #4639: {letter: [out phases it is after]} of the workstreams that leave with `letter`, in the order of `letters`: `letter`
    itself (no codes) and, transitively, every workstream with a phase after a phase of one that is out."""
    after = plan_phase_after(plan)
    out = {letter}
    grew = True
    while grew:
        grew = False
        for x in letters:
            if x not in out and any(stream_of(a, letters) in out for c, afters in after.items() if stream_of(c, letters) == x for a in afters):
                out.add(x)
                grew = True
    return {x: [a for c, afters in after.items() if stream_of(c, letters) == x for a in afters if stream_of(a, letters) in out - {x}]
            for x in letters if x in out}


def stream_out_text(issue, letter, leaving):
    """`stream out: #n A (+C: after A2)` (several extras joined by `, `)."""
    extra = ", ".join(f"+{x}: after {'+'.join(dict.fromkeys(codes))}" for x, codes in leaving.items() if x != letter)
    return f"stream out: {issue} {letter}" + (f" ({extra})" if extra else "")


def cmd_stream(a):
    """Decisions 10 and 11 of #4639: `stream <folder> '#n' <letter> --out reason="..."` takes a workstream out of a delivery."""
    if a.out is None:
        raise Erro("nothing to do: pass --out reason=\"...\"")
    pairs = parse_pairs(a.out)
    for k in pairs:
        if k != "reason":
            raise Erro(f"unknown field '{k}' of --out; valid: reason")
    reason = pairs.get("reason", "").strip()
    if not reason:
        raise Erro("--out needs reason=\"...\"")
    s = open_session(a.dir)
    issue = norm_issue(a.issue)
    row = find_row(s.get("queue"), issue)
    if row is None:
        raise Erro(f"{issue} is not in the queue")
    plan = row.get("plan") or ""
    streams = plan_streams(plan)
    if streams is None:
        raise Erro(f"{issue} has no streams= in its ficha: only a delivery has workstreams to take out")
    letters = [x for x, _ in streams]
    if not letters:
        raise Erro(f"{issue} has a malformed streams= in its ficha")
    letter = a.letter.strip()
    if letter not in letters:
        raise Erro(f"workstream {letter} is not in streams= of {issue} ({', '.join(letters)})")
    if row.get("status") in ("concluída", "recusada"):
        raise Erro(f"{issue} is '{row['status']}': no workstream leaves it")
    already = (row.get("streamsOut") or "").split()
    if letter in already:
        raise Erro(f"workstream {letter} of {issue} is already out")
    leaving = out_set(plan, letter, letters)
    now_out = [x for x in letters if x in already or x in leaving]
    if len(now_out) == len(letters):
        raise Erro(f"taking out workstream {letter} ({', '.join(leaving)}) would leave the delivery {issue} empty: every workstream is out")
    fill_phases(row)
    row["streamsOut"] = " ".join(now_out)
    row["phases"] = "|".join(f"{c}:{'out' if stream_of(c, now_out) else st}" for c, st in parse_row_phases(row["phases"]))
    row["phasesTotal"], row["phasesDone"] = count_phases(row["phases"])
    text = stream_out_text(issue, letter, {x: c for x, c in leaving.items() if x == letter or x not in already})  # the ones already out are not news
    s.get("log").append({"at": now(), "text": f"{text}; reason: {reason}"})
    s.touch("queue")
    s.touch("log")
    s.commit()
    print(text)
    if BATCH is None:
        print_phases_to_start(s)


def check_phase_after(row, parts, changes):
    """Decision 8 of #3536: with a ficha that carries fourth parts, a plan phase that goes `open` needs every After `ok`, counting the call's own
    changes; `CL<k>`, `SM<k>` and `VR` (outside the ficha) are not checked."""
    plan = row.get("plan") or ""
    if not plan_has_after(plan):
        return
    state = dict((c, st) for c, st in parts)
    after = plan_phase_after(plan)
    for code, st in changes.items():
        waiting = [c for c in after.get(code, []) if st == "open" and state.get(c) not in PHASE_DONE]
        if waiting:
            raise Erro(f"phase {code} cannot be open: {', '.join(waiting)} not ok yet (its After)")


def cmd_reorder(a):
    s = open_session(a.dir)
    q = s.get("queue")
    cited = [norm_issue(i) for i in a.issues]
    if len(set(cited)) != len(cited):
        raise Erro("issue repetida na lista")
    waiting = {r["issue"]: r for r in q if r["status"] == "aguardando"}
    for i in cited:
        if i not in waiting:
            raise Erro(f"{i} não está aguardando (ou não está na fila)")
    rest = sorted((r for r in q if r["issue"] not in cited and r["status"] == "aguardando"),
                  key=lambda r: r["order"])
    seq = [waiting[i] for i in cited] + rest
    # Reuses the order numbers that the aguardando rows occupied.
    slots = sorted(r["order"] for r in seq)
    for r, o in zip(seq, slots):
        r["order"] = o
    q.sort(key=lambda r: r["order"])
    s.touch("queue")
    s.commit()


def cmd_log(a):
    s = open_session(a.dir)
    s.get("log").append({"at": now(), "text": a.text})
    s.touch("log")
    s.commit()


def cmd_current(a):
    s = open_session(a.dir)
    s.get("meta")[0]["current"] = a.text
    s.touch("meta")
    s.commit()


def cmd_reserve(a):
    s = open_session(a.dir)
    s.get("meta")[0]["reserve"] = a.trigger
    s.touch("meta")
    s.commit()


def cmd_session(a):
    s = open_session(a.dir)
    issue = norm_issue(a.issue)
    row = find_row(s.get("queue"), issue)
    if row is None:
        raise Erro(f"{a.issue} não está na fila")
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k not in ("kind", "label", "canario"):
            raise Erro(f"campo desconhecido '{k}'; válidos: kind, label, canario")
    if "label" in pairs and "kind" not in pairs:
        raise Erro("label= só com kind=")
    if "kind" in pairs:
        validate_choice("kind", pairs["kind"], SESSION_KINDS)
    meta = s.get("meta")[0]
    joined = canary_to_join(meta, pairs, a.session, issue) if "canario" in pairs else None
    if "canario" in pairs and joined is None:
        log_outside_canary(s, pairs["canario"], a.session)
    ids = row.get("sessions", "").split()
    if a.session not in ids:
        ids.append(a.session)
    row["sessions"] = " ".join(ids)
    s.touch("queue")
    if "kind" in pairs:
        entry = session_entry(meta, a.session)
        entry.setdefault("created", now())
        entry.update({"issue": issue, "kind": pairs["kind"]})
        if "label" in pairs or "label" not in entry:
            entry["label"] = pairs.get("label", "")
        s.touch("meta")
    if joined is not None:
        entry = session_entry(meta, a.session)
        entry["canario"] = joined["id"]
        if a.session not in joined["sessoes"]:
            joined["sessoes"].append(a.session)
        s.touch("meta")
    s.commit()


def log_outside_canary(s, canary_id, sid):
    """A session that asked for a canary that already has its `n` runs outside it; the log says so."""
    s.get("log").append({"at": now(), "text": f"canary {canary_id} already has its n: session {sid} runs outside it"})
    s.touch("log")


def session_entry(meta, sid):
    """The `meta.sessions` entry with that id; creates it (with only the id) if there is none."""
    lst = meta.setdefault("sessions", [])
    for e in lst:
        if e.get("id") == sid:
            return e
    e = {"id": sid}
    lst.append(e)
    return e


def to_number(k, v, conv):
    try:
        x = conv(v)
    except (ValueError, OverflowError):
        raise Erro(f"{k} precisa ser numérico, veio '{v}'")
    if x != x or x in (float("inf"), float("-inf")) or x < 0:
        raise Erro(f"{k} precisa ser numérico, veio '{v}'")
    return x


CTX_THOUSANDS_MAX = 1000  # a real session never ends at or below 1,000 tokens; in thousands, 1,000 is already the 1M context


def check_ctx_tokens(raw, ctx):
    """Decision 14 of #2293: `ctx` is `context_usage.used_tokens`; 1 to 1000 is a value in thousands (0 is "no measure")."""
    if 1 <= ctx <= CTX_THOUSANDS_MAX:
        raise Erro(f"ctx= is the token count (context_usage.used_tokens), not thousands: {raw}")


def cmd_cost(a):
    s = open_session(a.dir)
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k not in ("usd", "ctx", "model", "effort", "served", "issue", "kind"):
            raise Erro(f"campo desconhecido '{k}'; válidos: usd, ctx, model, effort, served, issue, kind")
    for k in ("usd", "ctx"):
        if k not in pairs:
            raise Erro(f"falta {k}=")
    usd = to_number("usd", pairs["usd"], float)
    ctx = to_number("ctx", pairs["ctx"], lambda v: int(float(v)))
    check_ctx_tokens(pairs["ctx"], ctx)
    if "kind" in pairs:
        validate_choice("kind", pairs["kind"], SESSION_KINDS)
    if "issue" in pairs:
        pairs["issue"] = norm_issue(pairs["issue"])
    m = s.get("meta")[0]
    known = any(e.get("id") == a.session for e in m.get("sessions", []))
    if not known and "kind" not in pairs:
        raise Erro(f"{a.session} é uma sessão nova: falta kind=<tipo>")
    entry = session_entry(m, a.session)
    for k in ("issue", "kind"):
        if k in pairs:
            entry[k] = pairs[k]
    cost = dict(entry.get("cost") or {})  # what was already written (model, effort, served) stays
    cost.update({"usd": usd, "ctx": ctx, "at": now()})
    for k in ("model", "effort", "served"):
        if pairs.get(k):
            cost[k] = pairs[k]
    entry["cost"] = cost
    s.touch("meta")
    s.commit()
    if (cost.get("model") or "").lower() in {f.lower() for f in MODEL_LADDER} and not cost.get("served"):
        print(f"{a.session}: model={cost['model']} is an alias: add served=<last_served_model>, or the version is lost")
    if over_tester_limit(entry):
        print(f"acima do teto do testador ({TESTER_CONTEXT_LIMIT // 1000} mil): {a.session} {ctx}")


def over_tester_limit(e):
    """Tester or retest session with the final context above the ceiling."""
    ctx = (e.get("cost") or {}).get("ctx")
    return (e.get("kind") in TESTER_KINDS and isinstance(ctx, (int, float))
            and ctx > TESTER_CONTEXT_LIMIT)


def tester_over_limit_text(q, meta):
    """`testador acima do teto:` of `show`: `<stage> <label> <ctx in thousands>k` of the stages not yet delivered (not `concluída`, `recusada` or in `meta.merged`)."""
    done = set(meta.get("merged") or []) | {r["issue"] for r in q if r["status"] in ("concluída", "recusada")}
    return "; ".join(
        f"{e.get('issue') or '—'} {e.get('label') or e['id']} {math.ceil(e['cost']['ctx'] / 1000)}k"
        for e in meta.get("sessions", []) if over_tester_limit(e) and e.get("issue") and e["issue"] not in done) or "nenhum"


def costed(meta, since=None):
    """Entries of `meta.sessions` with a cost; with `since`, only those with `created` from it on."""
    out = []
    for e in meta.get("sessions", []):
        if not e.get("cost"):
            continue
        started = e.get("created") or e["cost"].get("at")  # without `created`, the cost time applies
        if since and not (started and started >= since):
            continue
        out.append(e)
    return out


def usd_of(e):
    """US$ of the entry; 0 if the `cost` came without `usd` (the meta may be edited or published halfway)."""
    v = e["cost"].get("usd")
    return v if isinstance(v, (int, float)) else 0


def money(x):
    return f"US$ {x:.2f}"


def cost_summary(meta):
    """`custo: …` of `show`: total and number of sessions with a cost, or `—`."""
    es = costed(meta)
    if not es:
        return "—"
    return f"{money(sum(usd_of(e) for e in es))} em {len(es)} sessões"


PARTIAL_MARK = " (partial: imported)"


def cmd_costs(a):
    since = check_iso(a.desde) if a.desde else None
    m = load(a.dir, "meta")
    meta = m[0] if m else {}
    partial = partial_stages(meta)
    es = costed(meta, since)
    if not es:
        print("custo total: —")
        return
    print(f"custo total: {money(sum(usd_of(e) for e in es))} em {len(es)} sessões")
    by_kind, by_issue = {}, {}
    for e in es:
        by_kind.setdefault(e.get("kind") or "—", []).append(usd_of(e))
        by_issue.setdefault(e.get("issue") or "—", []).append(usd_of(e))
    print("por tipo:")
    for k in SESSION_KINDS + sorted(set(by_kind) - set(SESSION_KINDS)):
        if k in by_kind:
            v = by_kind[k]
            print(f"  {k}: {len(v)} sessões, {money(sum(v))}, mediana {money(statistics.median(v))}")
    print("por etapa:")
    for k in sorted(by_issue, key=issue_order):
        v = by_issue[k]
        print(f"  {k}: {len(v)} sessões, {money(sum(v))}{PARTIAL_MARK if k in partial else ''}")


# --- usage and quality per role x model x effort (stage #1889, phase QM1) ---

def model_family(model):
    """`Haiku`, `Sonnet`, `Opus` or `Fable` by the id in `cost.model`; another id stays as it came; empty, `—`."""
    text = (model or "").strip()
    for family in MODEL_LADDER:
        if family.lower() in text.lower():
            return family
    return text or "—"


def usage_key(e):
    """`(role, model, effort)` of a session with a cost: the kind, the model family and the effort as written."""
    cost = e["cost"]
    return e.get("kind") or "—", model_family(cost.get("model")), cost.get("effort") or "—"


def chronology(meta):
    """`okey(e)`: the order of a session in time: `created` (without it, `cost.at`); its place in `meta.sessions` breaks ties."""
    place = {id(e): i for i, e in enumerate(meta.get("sessions") or [])}

    def okey(e):
        return e.get("created") or (e.get("cost") or {}).get("at") or "", place.get(id(e), 0)
    return okey


def signal_count(e, name):
    """A numeric signal of the session; 0 when it is missing (a session of the history has none: no data is not rework)."""
    v = (e.get("sinais") or {}).get(name)
    return v if isinstance(v, int) and not isinstance(v, bool) else 0


def serious_findings(e):
    """A tester or retest session with ❌ of high or medium severity."""
    return signal_count(e, "alta") + signal_count(e, "media") > 0


def own_rework(e):
    """The session's own signals: `ci` of 2 or more (CI red after the PR opened) or a `ciclo` (the CI cycle diagnosis)."""
    return signal_count(e, "ci") >= 2 or signal_count(e, "ciclo") >= 1


def rework_fase(e, okey, stage, escaped):
    if own_rework(e) or e.get("issue") in escaped:
        return True
    return any(x.get("kind") == "correção" or (x.get("kind") == "testador" and serious_findings(x)) for _, x in stage)


def rework_correcao(e, okey, stage, escaped):
    if own_rework(e) or e.get("issue") in escaped:
        return True
    return any(k > okey and ((x.get("kind") == "correção" and x.get("label") != e.get("label"))
                             or (x.get("kind") == "reteste" and serious_findings(x))) for k, x in stage)


def rework_testador(e, okey, stage, escaped):
    return e.get("issue") in escaped


def rework_reteste(e, okey, stage, escaped):
    """A ✅ of this retest that turned out false (`falsos`) with high or medium severity."""
    return any(sev in ("high", "medium") for sev in (e.get("sinais") or {}).get("falsos") or [])


REWORK_RULES = {"fase": rework_fase, "correção": rework_correcao, "testador": rework_testador, "reteste": rework_reteste}


def severe_escaped(meta):
    """The stages with an escaped defect of high or medium severity (the low one is not rework)."""
    return {x.get("etapa") for x in meta.get("escapados") or [] if x.get("sev") in ("high", "medium")}


def partial_stages(meta):
    """`meta.partialCost` (decision 12 of #2293) as a set: the stages whose cost the import did not bring whole; missing or invalid, none."""
    v = meta.get("partialCost")
    return {i for i in v if isinstance(i, str)} if isinstance(v, list) else set()


class Ruler:
    """The rework ruler (decision 6), over every session of `meta.sessions`, with a cost or not: a stage counts only
    when decided (`concluída` in the queue or in `meta.merged`)."""

    def __init__(self, q, meta):
        self.okey = chronology(meta)
        self.escaped = severe_escaped(meta)
        self.decided = set(meta.get("merged") or []) | {r["issue"] for r in q if r["status"] == "concluída"}
        self.measured = self.decided - partial_stages(meta)  # the stages whose per-stage cost is whole (decision 13 of #2293)
        self.stages = {}
        for e in meta.get("sessions") or []:
            if e.get("issue"):
                self.stages.setdefault(e["issue"], []).append((self.okey(e), e))

    def verdict(self, e):
        """None: outside the ruler (role without it, stage not decided, or "sem dado": no signals and no rework seen);
        True: rework; False: clean."""
        rule = REWORK_RULES.get(e.get("kind"))
        if rule is None or e.get("issue") not in self.decided:
            return None
        rework = rule(e, self.okey(e), self.stages.get(e["issue"], []), self.escaped)
        return rework if rework or e.get("sinais") else None


def clean_streak(flags):
    """Decided sessions in a row without rework, from the most recent back; `flags` (True: rework) are in chronological order."""
    n = 0
    for bad in reversed(flags):
        if bad:
            break
        n += 1
    return n


def step_below(modelo, esforco):
    """The configuration one step below (decision 7), `(model, effort)`: an effort above `medium` goes down one step;
    with `medium` or `low` the model goes down one, with the same effort. None where there is no step."""
    if esforco in EFFORT_LADDER[1:]:
        return modelo, EFFORT_LADDER[EFFORT_LADDER.index(esforco) - 1]
    if esforco in ("medium", "low") and modelo in MODEL_LADDER and MODEL_LADDER.index(modelo) > 0:
        return MODEL_LADDER[MODEL_LADDER.index(modelo) - 1], esforco
    return None


def candidate_of(key, streak):
    """The step below of a key whose streak reached CLEAN_STREAK (a role with a ruler); None otherwise."""
    papel, modelo, esforco = key
    if papel not in RULER_KINDS or streak < CLEAN_STREAK:
        return None
    step = step_below(modelo, esforco)
    return " ".join(step) if step else None


def ruler_columns(key, es, ruler):
    """`decididas`, `comRetrabalho`, `sequencia` and `candidato` of a key; all `None` for a role without a ruler."""
    if key[0] not in RULER_KINDS:
        return {"decididas": None, "comRetrabalho": None, "sequencia": None, "candidato": None}
    judged = sorted(((ruler.okey(e), ruler.verdict(e)) for e in es), key=lambda t: t[0])
    flags = [v for _, v in judged if v is not None]
    streak = clean_streak(flags)
    return {"decididas": len(flags), "comRetrabalho": sum(flags), "sequencia": streak,
            "candidato": candidate_of(key, streak)}


def switch_successors(meta):
    """Ids of the fase/correção sessions that came after the first one of the same stage and label: the context switches."""
    okey = chronology(meta)
    groups = {}
    for e in meta.get("sessions") or []:
        if e.get("kind") in PHASE_KINDS and e.get("issue") and e.get("label"):
            groups.setdefault((e["kind"], e["issue"], e["label"]), []).append((okey(e), e["id"]))
    return {sid for g in groups.values() for _, sid in sorted(g)[1:]}


def stage_median(es, decided):
    """Median, among the decided stages (`Ruler.measured`: without the partial ones), of what the key spent in each one; None with none."""
    sums = {}
    for e in es:
        if e.get("issue") in decided:
            sums[e["issue"]] = sums.get(e["issue"], 0) + usd_of(e)
    return round(statistics.median(sums.values()), 2) if sums else None


def ctx_values(es):
    return [e["cost"]["ctx"] for e in es if isinstance((e.get("cost") or {}).get("ctx"), (int, float))]


def over_ceiling(papel, es):
    """Sessions above CONTEXT_CEILING; None in a role the ceiling does not apply to."""
    if papel not in CEILING_KINDS:
        return None
    return sum(1 for c in ctx_values(es) if c > CONTEXT_CEILING)


def signal_sums(es):
    """The numeric signals of the key's sessions added up (only those that were written) and the count of `falsos`."""
    out = {}
    for name in SIGNAL_SUMS:
        vals = [signal_count(e, name) for e in es if name in (e.get("sinais") or {})]
        if vals:
            out[name] = sum(vals)
    falsos = sum(len((e.get("sinais") or {}).get("falsos") or []) for e in es)
    if falsos:
        out["falsos"] = falsos
    return out


def usage_row(key, es, total, ruler, switches):
    """The `meta.uso` entry of a key (decision 3)."""
    papel, modelo, esforco = key
    usd = sum(usd_of(e) for e in es)
    sums = signal_sums(es)
    trocas = sum(1 for e in es if e["id"] in switches)
    if trocas:
        sums["trocas"] = trocas
    ctx = ctx_values(es)
    row = {
        "papel": papel, "modelo": modelo, "esforco": esforco, "sessoes": len(es),
        "usd": round(usd, 2), "pct": round(100 * usd / total, 1) if total else 0.0,
        "medianaSessao": round(statistics.median([usd_of(e) for e in es]), 2),
        "medianaEtapa": stage_median(es, ruler.measured),
        "ctxMediano": int(round(statistics.median(ctx))) if ctx else None,
        "acimaTeto": over_ceiling(papel, es),
        "intervencoes": sums.get("dono", 0) + trocas,
        "sinais": sums,
    }
    row.update(ruler_columns(key, es, ruler))
    return row


def usage_order(row):
    kind = row["papel"]
    return (SESSION_KINDS.index(kind) if kind in SESSION_KINDS else len(SESSION_KINDS), -row["usd"],
            row["modelo"], row["esforco"])


def compute_uso(q, meta, since=None):
    """The usage per role x model x effort of the sessions with a cost (`since` keeps those created from it on): the
    `meta.uso` that every write refreshes. The rework ruler reads all the sessions of a stage, with a cost or not."""
    es = costed(meta, since)
    total = sum(usd_of(e) for e in es)
    ruler, switches = Ruler(q, meta), switch_successors(meta)
    groups = {}
    for e in es:
        groups.setdefault(usage_key(e), []).append(e)
    rows = sorted((usage_row(k, g, total, ruler, switches) for k, g in groups.items()), key=usage_order)
    busy = {c.get("papel") for c in canary_list(meta) if c.get("estado") in CANARY_BUSY}
    tried = {(c["papel"], *parse_de(c["de"]), f"{c['modelo']} {c['esforco']}")
             for c in canary_list(meta) if c.get("estado") == "revertido"}
    for u in rows:
        if u["papel"] in busy or (u["papel"], u["modelo"], u["esforco"], u["candidato"]) in tried:
            u["candidato"] = None  # a role under a canary is already being tried; a reverted step is not offered again
    return rows


def dash(v):
    return "—" if v is None else str(v)


def usage_line(u):
    """One line of `uso` for a key."""
    ctx = "—" if u["ctxMediano"] is None else f"{round(u['ctxMediano'] / 1000)}k"
    stage = "—" if u["medianaEtapa"] is None else money(u["medianaEtapa"])
    rework = "—" if u["decididas"] is None else f"{u['comRetrabalho']} de {u['decididas']}"
    return (f"{u['papel']} {u['modelo']} {u['esforco']}: {u['sessoes']} sessões, {money(u['usd'])} ({u['pct']}%), "
            f"mediana {money(u['medianaSessao'])}, por etapa {stage}, contexto {ctx}, acima do teto {dash(u['acimaTeto'])}, "
            f"intervenções {u['intervencoes']}, retrabalho {rework}, sequência {dash(u['sequencia'])}, "
            f"candidato {dash(u['candidato'])}")


def cmd_uso(a):
    since = check_iso(a.desde) if a.desde else None
    q, m = load(a.dir, "queue"), load(a.dir, "meta")
    rows = compute_uso(q, m[0] if m else {}, since)
    if not rows:
        print("uso: —")
        return
    for u in rows:
        print(usage_line(u))
        if u["sinais"]:
            print("  sinais: " + ", ".join(f"{k} {v}" for k, v in u["sinais"].items()))


def find_session(meta, sid):
    for e in meta.get("sessions") or []:
        if e.get("id") == sid:
            return e
    raise Erro(f"{sid} is not in meta.sessions")


def signal_number(k, v):
    """`('add', n)` from `+n`, `('set', n)` from `n`; a negative number, a decimal or text is a usage error."""
    if re.fullmatch(r"\+?[0-9]+", v):
        return ("add" if v.startswith("+") else "set"), int(v)
    if re.fullmatch(r"-[0-9]+", v):
        raise Erro(f"{k} cannot be negative, got '{v}'")
    raise Erro(f"{k} must be an integer (or +<n> to add), got '{v}'")


def signal_change(k, v):
    """`(field, op, value)` of one `campo=valor` of a `sinal`."""
    if k == "sub":
        return k, "set", v
    if k == "falso":
        validate_choice("falso", v, SEVERITIES)
        return k, "falso", v
    op, n = signal_number(k, v)
    return k, op, n


def signal_changes(kind, pairs):
    """Every change of a `sinal`, validated before anything is written: the fields have to be those of the session's role."""
    allowed = SIGNAL_FIELDS.get(kind)
    if allowed is None:
        raise Erro(f"a {kind or '—'} session has no signals (only {', '.join(SIGNAL_FIELDS)})")
    known = set(PHASE_SIGNALS) | set(TESTER_SIGNALS)
    for k in pairs:
        if k not in known:
            raise Erro(f"unknown field '{k}'; valid in {kind}: " + ", ".join(allowed))
        if k not in allowed:
            raise Erro(f"field '{k}' does not apply to {kind}; valid: " + ", ".join(allowed))
    return [signal_change(k, v) for k, v in pairs.items()]


def write_signal(sinais, change):
    k, op, v = change
    if k == "falso":
        sinais.setdefault("falsos", []).append(v)
    elif op == "add":
        sinais[k] = signal_count({"sinais": sinais}, k) + v
    else:
        sinais[k] = v


def cmd_sinal(a):
    s = open_session(a.dir)
    entry = find_session(s.get("meta")[0], a.session)
    changes = signal_changes(entry.get("kind"), parse_pairs(a.pairs))
    sinais = entry.setdefault("sinais", {})
    for change in changes:
        write_signal(sinais, change)
    s.touch("meta")
    s.commit()


def escaped_record(a):
    """The `meta.escapados` entry of an `escapado`: `bug`, `etapa` and `sev` checked."""
    if not a.bug:
        raise Erro("missing the bug: escapado <folder> '#<bug>' etapa='#<n>' sev=<high|medium|low>")
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k not in ("etapa", "sev"):
            raise Erro(f"unknown field '{k}'; valid: etapa, sev")
    for k in ("etapa", "sev"):
        if k not in pairs:
            raise Erro(f"falta {k}=")
    validate_choice("sev", pairs["sev"], SEVERITIES)
    return {"bug": norm_issue(a.bug), "etapa": norm_issue(pairs["etapa"]), "sev": pairs["sev"], "at": now()}


def cmd_escapado(a):
    if a.conferido and (a.bug or a.pairs):
        raise Erro("--conferido takes no bug or fields")
    record = None if a.conferido else escaped_record(a)
    s = open_session(a.dir)
    m = s.get("meta")[0]
    if record is None:
        m["escapadosAt"] = now()
    else:
        listed = m.setdefault("escapados", [])
        for i, x in enumerate(listed):
            if x.get("bug") == record["bug"]:
                listed[i] = record
                break
        else:
            listed.append(record)
    s.touch("meta")
    s.commit()


def cmd_historico(a):
    if a.feito is None:
        raise Erro("historico needs --feito desde=<ISO> ate=<ISO> [linhas=<k>]")
    pairs = parse_pairs(a.feito + a.pairs)
    for k in pairs:
        if k not in ("desde", "ate", "linhas"):
            raise Erro(f"unknown field '{k}'; valid: desde, ate, linhas")
    for k in ("desde", "ate"):
        if k not in pairs:
            raise Erro(f"falta {k}=")
    lines = to_int("linhas", pairs.get("linhas", "0"))
    if lines < 0:
        raise Erro(f"linhas cannot be negative, got '{pairs['linhas']}'")
    since, until = check_iso(pairs["desde"]), check_iso(pairs["ate"])
    if since > until:
        raise Erro(f"desde ({since}) is after ate ({until})")
    s = open_session(a.dir)
    s.get("meta")[0]["historico"] = {"desde": since, "ate": until, "linhas": lines}
    s.touch("meta")
    s.commit()


def escaped_text(meta):
    """`escapados:` of `show`: the count, each `#bug→#etapa sev` and how long ago they were checked (`— conferir` after
    ESCAPE_CHECK_HOURS or never)."""
    listed = meta.get("escapados") or []
    head = str(len(listed))
    if listed:
        head += " (" + "; ".join(f"{x['bug']}→{x['etapa']} {x['sev']}" for x in listed) + ")"
    at = meta.get("escapadosAt")
    if not at:
        return f"{head} · conferidos: nunca — conferir"
    mins = minutes_since(at)
    late = " — conferir" if mins > ESCAPE_CHECK_HOURS * 60 else ""
    return f"{head} · conferidos há {mins // 60} h{late}"


def history_text(meta):
    """`histórico:` of `show`: `a recuperar` until `historico --feito`."""
    h = meta.get("historico")
    if not h:
        return "a recuperar"
    return f"recuperado ({h.get('desde')} a {h.get('ate')}; {h.get('linhas', 0)} linhas sem sessão)"


def candidates_text(rows):
    """`candidatos a teste:` of `show`: the keys with a candidate, or `nenhum`."""
    return "; ".join(f"{u['papel']} {u['modelo']} {u['esforco']} → {u['candidato']} ({u['sequencia']} seguidas)"
                     for u in rows if u.get("candidato")) or "nenhum"


# --- canaries (stage #1889, phase QM3, decisions 12 to 15; B for the phase and C for the tester since #2165, A is history) ---

def canary_list(meta):
    return meta.get("canarios") or []


def find_canary(meta, cid):
    for c in canary_list(meta):
        if c.get("id") == cid:
            return c
    return None


def tool_model(name):  # a Claude family or a runner tool id (canary D)
    return name in MODEL_LADDER or bool(TOOL_ID_RE.fullmatch(name))


def parse_de(text):
    """`(model family, effort)` of a `de="<model> <effort>"`; code 2 for anything else."""
    words = (text or "").split()
    if len(words) != 2 or not tool_model(model_family(words[0])) or words[1] not in EFFORTS:
        raise Erro(f"invalid de '{text}' (use de=\"<model> <effort>\", like \"Sonnet medium\")")
    return model_family(words[0]), words[1]


def positive_int(k, pairs):
    n = to_int(k, pairs[k])
    if n < 1:
        raise Erro(f"{k} must be positive, got '{pairs[k]}'")
    return n


def canary_config(pairs):
    """The fields of a new canary (all but the id and the run state), validated: code 2 for a missing or invalid one."""
    for k in pairs:
        if k not in CANARY_KEYS:
            raise Erro(f"unknown field '{k}'; valid: " + ", ".join(CANARY_KEYS))
    for k in ("papel", "de", "n", "volta"):
        if k not in pairs:
            raise Erro(f"falta {k}=")
    validate_choice("papel", pairs["papel"], RULER_KINDS)
    if "filtro" in pairs:
        validate_choice("filtro", pairs["filtro"], CANARY_FILTERS)
    if "modelo" not in pairs and "esforco" not in pairs:
        raise Erro("falta modelo= or esforco=: a canary changes at least one of them")
    de_model, de_effort = parse_de(pairs["de"])
    modelo = model_family(pairs["modelo"]) if "modelo" in pairs else de_model
    for m in (de_model, modelo):  # a runner tool id is only for canary D's role
        if pairs["papel"] != "fase" or not tool_model(m):
            validate_choice("modelo", m, MODEL_LADDER)
    esforco = pairs.get("esforco", de_effort)
    validate_choice("esforco", esforco, EFFORTS)
    if (modelo, esforco) == (de_model, de_effort):
        raise Erro("the canary changes nothing: the model and the effort are those of de=")
    return {"papel": pairs["papel"], "de": f"{de_model} {de_effort}", "modelo": modelo, "esforco": esforco,
            "filtro": pairs.get("filtro"), "n": positive_int("n", pairs), "volta": positive_int("volta", pairs)}


def canary_add(a):
    if not a.args or "=" in a.args[0]:
        raise Erro("canario add <id> papel= de=\"<model> <effort>\" [modelo=] [esforco=] [filtro=processo] n= volta=")
    cid = a.args[0]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", cid):
        raise Erro(f"invalid canary id '{cid}' (letters, digits, - and _)")
    config = canary_config(parse_pairs(a.args[1:]))
    s = open_session(a.dir)
    meta = s.get("meta")[0]
    if find_canary(meta, cid):
        raise Erro(f"canary {cid} already exists")
    canary = {"id": cid, **config, "inicio": now(), "sessoes": [], "estado": "ativo", "motivo": "", "fim": None}
    meta.setdefault("canarios", []).append(canary)
    s.touch("meta")
    s.commit()


def canary_end(a):
    if not a.args or "=" in a.args[0]:
        raise Erro("canario end <id> [motivo=\"…\"]")
    pairs = parse_pairs(a.args[1:])
    for k in pairs:
        if k != "motivo":
            raise Erro(f"unknown field '{k}'; valid: motivo")
    s = open_session(a.dir)
    meta = s.get("meta")[0]
    c = find_canary(meta, a.args[0])
    if c is None:
        raise Erro(f"canary {a.args[0]} does not exist")
    if c["estado"] in CANARY_FINAL:
        raise Erro(f"canary {c['id']} is already {c['estado']}")
    c.update({"estado": "terminado pelo dono", "motivo": pairs.get("motivo", ""), "fim": now()})
    s.touch("meta")
    s.commit()


def old_panel_side(c, old_dir):
    """`(sessions, side)` of the canary's role over an old panel, read-only: the sessions with a cost of the role, `de` and
    filter created before `inicio`, summarized with the old panel's own ruler (its decided stages)."""
    try:
        old_q, old_m = load(old_dir, "queue"), load(old_dir, "meta")
        meta = old_m[0] if old_m else {}
        ruler = Ruler(old_q, meta)
        es = canary_before(c, meta, old_q, ruler)
        return es, side_summary(es, ruler, c["papel"])
    except (ValueError, KeyError, TypeError, AttributeError, IndexError) as e:  # a corrupt or partial download is not "0 sessions"
        raise Erro(f"{old_dir} is not a readable panel ({type(e).__name__}: {e})")


def base_arguments(a):
    """`(id, old folder, fonte)` of `canario base` (the folder and the `fonte` are None with `--nenhuma`); code 2 for a
    bad shape or field."""
    usage = "canario base <id> <old folder> [fonte=<text>] | canario base <id> --nenhuma"
    words = a.args
    if not words or "=" in words[0]:
        raise Erro(usage)
    if a.nenhuma:
        if len(words) > 1:
            raise Erro(usage)
        return words[0], None, None
    if len(words) < 2 or "=" in words[1]:
        raise Erro(usage)
    pairs = parse_pairs(words[2:])
    for k in pairs:
        if k != "fonte":
            raise Erro(f"unknown field '{k}'; valid: fonte")
    return words[0], words[1], pairs.get("fonte", "painel anterior")


def canary_base(a):
    """`canario DIR base <id> <old folder> [fonte=<text>]` freezes the baseline from an old panel; `--nenhuma` declares there is none."""
    if BATCH is not None:
        raise Erro("`canario base` reads another folder: it stays out of the batch (`apply`)")
    cid, old_dir, fonte = base_arguments(a)
    s = open_session(a.dir)
    c = find_canary(s.get("meta")[0], cid)
    if c is None:
        raise Erro(f"canary {cid} does not exist")
    if old_dir is None:
        c["base"] = {"fonte": NO_SOURCE, "sessoes": 0}
    else:
        es, side = old_panel_side(c, old_dir)
        print(f"base: {len(es)} sessões")
        if not es:
            return NO_SESSIONS_CODE
        c["base"] = {**side, "fonte": fonte, "at": now()}
    s.touch("meta")
    s.commit()


# --- cost outliers per planned phase (stage #1937, phase CC2) ---


def outlier_base(q, meta, since):
    """The `concluída` rows with a valid `fases=` and a `toca=` other than `?` (and `started` from `since` on), the
    count of the stages that stay out for lack of a ficha (rows without one, and those only in `meta.merged`) and the
    count of those out because their cost is partial (`meta.partialCost`, decision 13 of #2293)."""
    partial = partial_stages(meta)
    rows = [r for r in q if r.get("status") == "concluída" and not (since and (r.get("started") or "") < since)]
    partial_rows = [r for r in rows if r.get("issue") in partial]
    rows = [r for r in rows if r.get("issue") not in partial]
    base = [r for r in rows if plan_phase_codes(r.get("plan") or "") and has_toca(r.get("plan") or "")]
    queued = {r.get("issue") for r in q}
    merged_only = {i for i in meta.get("merged") or [] if i not in queued}
    if since:  # a merged-only stage has no row: it counts only with a session created from `since` on
        recent = {e.get("issue") for e in meta.get("sessions") or [] if (e.get("created") or "") >= since}
        merged_only &= recent
    partial_only = merged_only & partial
    return base, len(rows) - len(base) + len(merged_only - partial_only), len(partial_rows) + len(partial_only)


def stage_kind_costs(meta, issues):
    """US$ per stage and session kind, over the sessions with a cost."""
    out = {i: {} for i in issues}
    for e in costed(meta):
        kinds = out.get(e.get("issue"))
        if kinds is not None:
            kinds[e.get("kind")] = kinds.get(e.get("kind"), 0) + usd_of(e)
    return out


def outlier_cause(kinds, group_kinds):
    """The session kind with the largest positive difference against the group's median in that kind (a missing kind
    is 0; a tie goes by the order of `SESSION_KINDS`; the tester kinds are apart, decision 13 of #2783): `(kind, usd,
    group median)`, or None with no positive difference."""
    best = None
    for k in SESSION_KINDS:
        if k in TESTER_KINDS:
            continue
        median = statistics.median([g.get(k, 0) for g in group_kinds])
        diff = kinds.get(k, 0) - median
        if diff > 0 and (best is None or diff > best[0]):
            best = (diff, k, kinds.get(k, 0), median)
    return best and best[1:]


def outlier_counts(meta, issue):
    """Switches, sessions above the ceiling, testers, retests and fixes of a stage."""
    es = [e for e in meta.get("sessions") or [] if e.get("issue") == issue]
    switches = switch_successors(meta)
    over = sum(1 for e in es if e.get("kind") in CEILING_KINDS for c in ctx_values([e]) if c > CONTEXT_CEILING)
    kinds = [e.get("kind") for e in es]
    return (sum(1 for e in es if e["id"] in switches), over,
            kinds.count("testador"), kinds.count("reteste"), kinds.count("correção"))


def phase_cost(kinds):
    """US$ of a stage without the tester kinds: the cost the per-phase criterion divides (decision 13 of #2783)."""
    return sum(v for k, v in kinds.items() if k not in TESTER_KINDS)


def tester_figures(meta, issue, kinds):
    """`(US$, steps, US$ per step)` of the stage's testers: `US$` is the whole cost of `testador` + `reteste`; the steps are
    the `ok` + `falha` of the `sinais` of those sessions, and the per-step value divides only the cost of the costed sessions
    that have them (the same `step_figures` rule), so a tester recorded before the signals existed does not inflate it; None
    with no step."""
    usd = sum(v for k, v in kinds.items() if k in TESTER_KINDS)
    es = [e for e in costed(meta) if e.get("issue") == issue and e.get("kind") in TESTER_KINDS
          and ("ok" in (e.get("sinais") or {}) or "falha" in (e.get("sinais") or {}))]
    steps = sum(signal_count(e, "ok") + signal_count(e, "falha") for e in es)
    return usd, steps, (sum(usd_of(e) for e in es) / steps if steps else None)


def outlier_line(row, total, phases, cause, counts, tester, criterion, phase_cost_of):
    switches, over, testers, retests, fixes = counts
    shown_cause = f"{cause[0]} {money(cause[1])} (group median {money(cause[2])})" if cause else "—"
    t_usd, t_steps, t_per = tester
    if not t_usd:
        shown = "—"
    elif t_per is None:
        shown = f"{money(t_usd)} (no steps)"
    else:
        shown = f"{money(t_usd)} ({t_steps} steps, {money(t_per)} per step)"
    return (f"  {row['issue']} {money(total)} ({phases} phases, {money(phase_cost_of / phases)} per phase) — "
            f"cause: {shown_cause}; switches {switches}; above 300k {over}; "
            f"testers {testers}; retests {retests}; fixes {fixes}; tester {shown}; {criterion}")


def outlier_group(name, rows, meta, costs, ended_since=None):
    """The lines of one group: its header and the stages above a ceiling, or `base too small`. Two criteria (stage
    #2783, decisions 13 and 14): the cost per planned phase without the tester kinds above `OUTLIER_FACTOR` times the group
    median (`by phase`), or the tester cost per step above `OUTLIER_FACTOR` times the median per step of the stages of
    the group whose testers have steps (`by step`; a tester without `sinais` is never listed by it). The medians and the
    ceilings come from every row of the group (the base `--desde` leaves); with `ended_since`, only the rows whose `ended` is from there on are listed
    (stage #2635, decision 11; ISO UTC strings compare in order, and a row with no `ended` is left out)."""
    if len(rows) < OUTLIER_MIN_BASE:
        return [f"{name}: base too small ({len(rows)} stages)"]
    per_phase = {}
    for r in rows:
        per_phase[r["issue"]] = phase_cost(costs[r["issue"]]) / len(plan_phase_codes(r["plan"]))
    median = statistics.median(per_phase.values())
    ceiling = OUTLIER_FACTOR * median
    tester = {r["issue"]: tester_figures(meta, r["issue"], costs[r["issue"]]) for r in rows}
    per_step = [t[2] for t in tester.values() if t[2] is not None]
    step_median = statistics.median(per_step) if len(per_step) >= OUTLIER_MIN_BASE else None
    step_ceiling = OUTLIER_FACTOR * step_median if step_median else None  # too few stages with steps, or a 0 median: no ceiling
    step_text = "tester median — per step, ceiling —" if step_ceiling is None else (
        f"tester median {money(step_median)} per step, ceiling {money(step_ceiling)}")
    lines = [f"{name}: {len(rows)} stages, median {money(median)} per phase, ceiling {money(ceiling)}, {step_text}"]
    group_kinds = [{k: v for k, v in costs[r["issue"]].items() if k not in TESTER_KINDS} for r in rows]

    def criteria(r):
        i = r["issue"]
        phase = per_phase[i] > ceiling
        step = step_ceiling is not None and tester[i][2] is not None and tester[i][2] > step_ceiling
        return phase, step

    def severity(r):  # the larger ratio against its own ceiling orders the listing
        i = r["issue"]
        ratios = [per_phase[i] / ceiling if ceiling else float("inf")]
        if step_ceiling and tester[i][2] is not None:
            ratios.append(tester[i][2] / step_ceiling)
        return max(ratios)

    above = [r for r in rows if any(criteria(r))]
    over = [r for r in above if not ended_since or (r.get("ended") or "") >= ended_since]
    for r in sorted(over, key=lambda r: -severity(r)):
        i, phases = r["issue"], len(plan_phase_codes(r["plan"]))
        by_phase, by_step = criteria(r)
        criterion = "by phase and step" if by_phase and by_step else ("by phase" if by_phase else "by step")
        kinds = {k: v for k, v in costs[i].items() if k not in TESTER_KINDS}
        lines.append(outlier_line(r, sum(costs[i].values()), phases, outlier_cause(kinds, group_kinds),
                                  outlier_counts(meta, i), tester[i], criterion, phase_cost(costs[i])))
    if over:
        return lines
    older = len(above) - len(over)  # only with `ended_since`: the outliers that ended before the window
    return lines + [f"  none above the ceiling that ended in the window ({older} older above the ceiling)" if older
                    else "  none above the ceiling"]


def cmd_outliers(a):
    since = check_iso(a.desde) if a.desde else None
    ended_since = check_iso(a.encerradas_desde) if a.encerradas_desde else None
    q, m = load(a.dir, "queue"), load(a.dir, "meta")
    meta = m[0] if m else {}
    base, without, partial = outlier_base(q, meta, since)
    costs = stage_kind_costs(meta, [r["issue"] for r in base])
    listed = f", listed: ended from {ended_since}" if ended_since else ""
    print(f"outliers (since {since or 'all'}): {len(base)} stages in the base, without ficha: {without}, partial: {partial}{listed}")
    for name, rows in (("product", [r for r in base if not is_process_stage(r)]),
                       ("process", [r for r in base if is_process_stage(r)])):
        print("\n".join(outlier_group(name, rows, meta, costs, ended_since)))


def process_cite(cite):
    """A citation of the `toca=` that belongs to a process stage: `#section` is not part of the path."""
    base = cite.split("#", 1)[0]
    return base.startswith(PROCESS_PREFIXES) or base in PROCESS_FILES


def is_process_stage(row):
    """Decision 14: the ficha says `testador=nenhum` and every citation of the `toca=` is process; no ficha or `?`, no."""
    if row is None:
        return False
    plan = row.get("plan") or ""
    if (plan_field(plan, "testador") or "").strip().lower() != "nenhum":
        return False
    cites = toca_list(plan)
    return has_toca(plan) and all(process_cite(c) for c in cites)


def canary_members(c, meta):
    ids = set(c.get("sessoes") or [])
    return [e for e in meta.get("sessions") or [] if e.get("id") in ids]


def canary_units(c, meta):
    """What `n` counts: sessions, or in a role with context switches (`fase`, `correção`) the distinct phases (stage + label)."""
    es = canary_members(c, meta)
    if c.get("papel") in PHASE_KINDS:
        return len({(e.get("issue"), e.get("label")) for e in es})
    return len(es)


def canary_offers(c, meta, q, papel, issue, want):
    """`usar`: this canary is active, of the role, with `want` as its `de`, still short of `n` and, with a filter, the stage passes."""
    if c.get("estado") != "ativo" or c.get("papel") != papel or parse_de(c["de"]) != want:
        return False
    if (find_row(q, issue) or {}).get("kind") == "via-rapida":
        return False  # the fast track always runs at `high` and never joins canary B (decision 7 of #1791)
    if canary_units(c, meta) >= c["n"]:
        return False
    return c.get("filtro") != "processo" or is_process_stage(find_row(q, issue))


def canary_use(a):
    if BATCH is not None:
        raise Erro("`canario usar` only reads: it stays out of the batch (`apply`)")
    if len(a.args) < 2:
        raise Erro("canario usar <papel> '#n' modelo=<model> esforco=<effort>")
    papel, issue = a.args[0], norm_issue(a.args[1])
    pairs = parse_pairs(a.args[2:])
    for k in ("modelo", "esforco"):
        if k not in pairs:
            raise Erro(f"falta {k}=")
    for k in pairs:
        if k not in ("modelo", "esforco"):
            raise Erro(f"unknown field '{k}'; valid: modelo, esforco")
    want = (model_family(pairs["modelo"]), pairs["esforco"])
    validate_choice("papel", papel, RULER_KINDS)
    if papel != "fase" or not tool_model(want[0]):
        validate_choice("modelo", want[0], MODEL_LADDER)
    validate_choice("esforco", want[1], EFFORTS)
    q, m = load(a.dir, "queue"), load(a.dir, "meta")
    meta = m[0] if m else {}
    for c in canary_list(meta):
        if canary_offers(c, meta, q, papel, issue, want):
            print(f"canario={c['id']} modelo={c['modelo']} esforco={c['esforco']}")
            return
    print("atual")


CANARY_ACTIONS = {"add": canary_add, "end": canary_end, "base": canary_base, "usar": canary_use}


def cmd_canario(a):
    fn = CANARY_ACTIONS.get(a.action)
    if fn is None:
        raise Erro(f"unknown action '{a.action}'; valid: " + ", ".join(CANARY_ACTIONS))
    return fn(a)


def canary_to_join(meta, pairs, sid, issue):
    """The canary a `session ... canario=<id>` joins, checked before anything is written. It has to exist, be of the
    role of the session and be `ativo`; a phase of the canary also takes its successor by context (same stage and
    label) while the canary is under evaluation, and the same id again changes nothing."""
    c = find_canary(meta, pairs["canario"])
    if c is None:
        raise Erro(f"canary {pairs['canario']} does not exist")
    known = next((e for e in meta.get("sessions") or [] if e.get("id") == sid), None) or {}
    kind = pairs.get("kind") or known.get("kind")
    if not kind:
        raise Erro("canario= needs kind= (or a session already registered with its kind)")
    if c["papel"] != kind:
        raise Erro(f"canary {c['id']} is for {c['papel']}, the session is {kind}")
    label = (pairs["label"] if "label" in pairs else known.get("label")) or ""
    if known.get("canario") not in (None, c["id"]):
        raise Erro(f"session {sid} is already in canary {known['canario']}, not {c['id']}")
    return c if canary_slot(c, meta, sid, kind, issue, label) else None


def canary_slot(c, meta, sid, kind, issue, label):
    """True when the session enters the canary, False when it already has `n` (it runs outside it); an ended or
    reverted canary refuses. The count reads the sessions, not the state, which only refreshes at the flush."""
    state = c["estado"]
    if sid in c["sessoes"] and state not in CANARY_FINAL:
        return True
    successor = kind in PHASE_KINDS and any(
        e.get("issue") == issue and (e.get("label") or "") == label for e in canary_members(c, meta))
    if state in CANARY_BUSY and successor:
        return True
    if state == "ativo":
        return canary_units(c, meta) < c["n"]
    if state in CANARY_FULL:
        return False
    raise Erro(f"canary {c['id']} is {state}, not ativo")


def canary_rework(c, members, meta, ruler):
    """The ids of the canary's sessions that count as rework, one entry per occurrence (decisions 12 and 14)."""
    if c["papel"] == "reteste":
        return [e["id"] for e in members for sev in (e.get("sinais") or {}).get("falsos") or []
                if sev in ("high", "medium")]
    if c["papel"] == "fase":
        return phase_canary_rework(members, meta)
    return [e["id"] for e in members if ruler.verdict(e) is True]


def phase_canary_rework(members, meta):
    """A `correção` in the stage of a session of the canary counts once per stage; each `ciclo` of a session of the canary counts."""
    stages = {e.get("issue") for e in members}
    okey = chronology(meta)
    fixes = sorted((okey(e), e["id"], e.get("issue")) for e in meta.get("sessions") or []
                   if e.get("kind") == "correção" and e.get("issue") in stages)
    out, seen = [], set()
    for _, sid, issue in fixes:
        if issue not in seen:
            seen.add(issue)
            out.append(sid)
    for e in members:
        out += [e["id"]] * signal_count(e, "ciclo")
    return out


def canary_state(c, members, units, ruler):
    if len(c["retrabalhos"]) >= c["volta"]:
        return "revertido"
    if units < c["n"]:
        return "ativo"
    return "encerrado" if all(e.get("issue") in ruler.decided for e in members) else "em avaliação"


def pct(part, whole):
    """100 x part / whole with one decimal; None with a 0 denominator."""
    return round(100 * part / whole, 1) if whole else None


def step_figures(es):
    """`passos` (ok + falha) over the sessions that have either one written, and their US$ per step (3 decimals; None with no step)."""
    steps = [e for e in es if "ok" in (e.get("sinais") or {}) or "falha" in (e.get("sinais") or {})]
    total = sum(signal_count(e, "ok") + signal_count(e, "falha") for e in steps)
    return {"passos": total, "usdPorPasso": round(sum(usd_of(e) for e in steps) / total, 3) if total else None}


def noise_figures(es):
    """`xFalso`, `naoExec` and their rates over the sessions that have `naoExec` written (decision 8 of #2260): the false
    ❌ per ❌ and the steps not executed per step; all None without such a session, a rate None with a 0 denominator."""
    seen = [e for e in es if "naoExec" in (e.get("sinais") or {})]
    if not seen:
        return {"xFalso": None, "naoExec": None, "xFalsoPct": None, "naoExecPct": None}
    wrong, skipped = (sum(signal_count(e, n) for e in seen) for n in ("xFalso", "naoExec"))
    failed, passed = (sum(signal_count(e, n) for e in seen) for n in ("falha", "ok"))
    return {"xFalso": wrong, "naoExec": skipped, "xFalsoPct": pct(wrong, failed),
            "naoExecPct": pct(skipped, passed + failed + skipped)}


NO_FIGURES = {"passos": None, "usdPorPasso": None, "xFalso": None, "naoExec": None, "xFalsoPct": None, "naoExecPct": None}


def side_summary(es, ruler, papel):
    """One side of the comparison, over sessions with a cost: sessions, median US$ per session and per merged stage, the
    stages decided with their rework by the ruler of decision 6 and, for the tester roles, the cost per tested step and
    the false ❌ and not executed figures (decisions 6 and 8 of #2260); the other roles have them None."""
    flags = [v for v in (ruler.verdict(e) for e in es) if v is not None]
    usd = [usd_of(e) for e in es]
    out = {"sessoes": len(es), "medianaSessao": round(statistics.median(usd), 2) if usd else None,
           "medianaEtapa": stage_median(es, ruler.measured), "decididas": len(flags), "comRetrabalho": sum(flags)}
    out.update({**step_figures(es), **noise_figures(es)} if papel in STEP_KINDS else NO_FIGURES)
    return out


def canary_before(c, meta, q, ruler):
    """The panel's own "before": sessions with a cost of the same role and the `de` configuration (and the same filter)
    created before `inicio`, leaving out the members of any canary (a test, and all the `import` carries with a cost)."""
    model, effort = parse_de(c["de"])
    members = {sid for k in meta.get("canarios") or [] for sid in k.get("sessoes") or []}
    out = []
    for e in costed(meta):
        if e.get("id") in members or usage_key(e) != (c["papel"], model, effort) or ruler.okey(e)[0] >= c["inicio"]:
            continue
        if c.get("filtro") == "processo" and not is_process_stage(find_row(q, e.get("issue"))):
            continue
        out.append(e)
    return out


def canary_antes(c, meta, q, ruler):
    """The effective "before" (decision 1 of #2260): the panel's own sessions (`fonte: painel`) when it has any; otherwise
    the canary's frozen `base` (its `fonte`); with neither, the empty side (`fonte: nenhuma`)."""
    own = canary_before(c, meta, q, ruler)
    if own:
        return {**side_summary(own, ruler, c["papel"]), "fonte": "painel"}
    empty = side_summary([], ruler, c["papel"])
    base = c.get("base")
    if base:
        return {**empty, **{k: v for k, v in base.items() if k != "at"}}
    return {**empty, "fonte": NO_SOURCE}


def canary_measure(c, antes, canario):
    """`(medida, field)` of the comparison: the cost per tested step when the role has steps and both sides have it,
    otherwise the median per session (decision 6 of #2260)."""
    if c.get("papel") in STEP_KINDS and antes.get("usdPorPasso") is not None and canario.get("usdPorPasso") is not None:
        return "passo", "usdPorPasso"
    return "sessão", "medianaSessao"


def canary_verdict(c, antes, canario):
    """In this order: `revertido` when it came back; `sem base` when the effective "before" lacks the measure; `pode
    promover` with the canary `encerrado`, at most PROMOTE_MAX_REWORK rework and a lower measure than before;
    `não promover` otherwise (a canary side without the measure included)."""
    if c["estado"] == "revertido":
        return "revertido"
    _, field = canary_measure(c, antes, canario)
    before, now_ = antes.get(field), canario.get(field)
    if before is None:
        return "sem base"
    cheaper = now_ is not None and now_ < before
    ok = c["estado"] == "encerrado" and len(c["retrabalhos"]) <= PROMOTE_MAX_REWORK and cheaper
    return "pode promover" if ok else "não promover"


def canary_summary(c, meta, q, ruler):
    antes = canary_antes(c, meta, q, ruler)
    canario = side_summary([e for e in canary_members(c, meta) if e.get("cost")], ruler, c["papel"])
    return {"antes": antes, "canario": canario, "medida": canary_measure(c, antes, canario)[0],
            "veredito": canary_verdict(c, antes, canario)}


def revert_text(c):
    ids = ", ".join(dict.fromkeys(c["retrabalhos"]))
    return f"{len(c['retrabalhos'])} retrabalhos ({ids})"


def refresh_canary(c, meta, q, ruler, log):
    """Recomputes the counts, the rework, the state and the summary of a canary; True when a log line was written."""
    members, units = canary_members(c, meta), canary_units(c, meta)
    c["contadas"] = units
    c["retrabalhos"] = canary_rework(c, members, meta, ruler)
    wrote = False
    if c["estado"] not in CANARY_FINAL:
        state = canary_state(c, members, units, ruler)
        if state != c["estado"]:
            c["estado"] = state
            c["fim"] = now() if state in ("encerrado", "revertido") else None
        if state == "revertido":
            c["motivo"] = revert_text(c)
            log.append({"at": now(), "text": f"canário {c['id']} revertido: {c['motivo']}"})
            wrote = True
    c["resumo"] = canary_summary(c, meta, q, ruler)
    return wrote


def update_canaries(q, meta, log):
    """Every write refreshes `meta.canarios` (the page draws it); True when a canary just reverted and the log grew."""
    if not canary_list(meta):
        return False
    ruler = Ruler(q, meta)
    wrote = False
    for c in canary_list(meta):
        wrote = refresh_canary(c, meta, q, ruler, log) or wrote
    return wrote


def canary_entry(c):
    """One entry of `canários:`; a `sem base` canary whose base was not declared `nenhuma` asks for `canario base`."""
    verdict = (c.get("resumo") or {}).get("veredito") or "—"
    asks = verdict == "sem base" and c.get("estado") in CANARY_BUSY and (c.get("base") or {}).get("fonte") != NO_SOURCE
    hint = " — rodar canario base" if asks else ""
    return (f"{c['id']} {c['papel']} {c['de']} → {c['modelo']} {c['esforco']} {c.get('contadas', 0)}/{c['n']} "
            f"(retrabalhos {len(c.get('retrabalhos') or [])}/{c['volta']}, {c['estado']}; {verdict}{hint})")


def canary_text(meta):
    """`canários:` of `show`: one entry per canary with the count, the rework, the state and the verdict, or `nenhum`."""
    return "; ".join(canary_entry(c) for c in canary_list(meta)) or "nenhum"


def cmd_merged(a):
    s = open_session(a.dir)
    n = norm_issue(a.issue)
    m = s.get("meta")[0]
    merged = m.setdefault("merged", [])
    if n not in merged:
        merged.append(n)
    s.touch("meta")
    s.commit()
    if BATCH is None:
        print_starting(s)
        print_check_conflicts(s)
        print_bring_main(s)


PAIR_FIELDS = ("free", "real", "evidence")
PAIR_HELP = ("pair verdict of two stages that share a citation (decisions 7 and 8 of #4097): '#E' '#N' (free=<citations> | real=<citations> | --checking) "
             "[evidence=\"...\"]. free= frees exactly that pair for the citations (a third stage that shares them still holds); real= records the "
             "citation as a real conflict (nothing changes in vagas:); --checking stamps checkingAt (a classifier is reading the pair). "
             "Written to meta.conflictPairs, one entry per unordered pair; allowed in apply; a ficha change of either stage voids it")


def pair_cites(raw, field):
    """The normalized citations of a `free=` or `real=` value, each valid for `toca`; anything else is an `Erro`."""
    cites = norm_toca(raw)
    if not cites or cites == ["?"]:
        raise Erro(f"{field}= needs citations of the toca= (got '{raw}')")
    bad, why = first_invalid(cites)
    if bad:
        raise Erro(f"{field}=: citation '{bad}' is not valid for toca ({why})")
    return cites


def _find_other_row(issue, other_queues):
    """Finds `issue` across `other_queues`, preferring a non-`recusada` row over a stale `recusada` one."""
    fallback = None
    for oq in other_queues or ():
        other = find_row(oq["rows"], issue)
        if other is None:
            continue
        if other["status"] != "recusada":
            return other
        fallback = fallback or other
    return fallback


def _find_row_across(q, issue, other_queues):
    """Finds `issue` in `q` first, then in `other_queues`; returns `(row, in_local)` without letting a stale `recusada` shadow an open row."""
    row = find_row(q, issue)
    if row is not None and row["status"] != "recusada":
        return row, True
    other = _find_other_row(issue, other_queues)
    if other is not None and other["status"] != "recusada":
        return other, False
    if row is not None:
        return row, True
    return (other, False) if other is not None else (None, False)


def pair_rows(q, issues, other_queues=None):
    """Both rows of a pair verdict must be open (not `concluída` or `recusada`); at least one must be in this queue."""
    any_local = False
    for issue in issues:
        row, in_local = _find_row_across(q, issue, other_queues)
        if row is None:
            raise Erro(f"{issue} is not in the queue")
        if row["status"] in ("concluída", "recusada"):
            raise Erro(f"{issue} is '{row['status']}': a pair verdict needs two open rows")
        any_local = any_local or in_local
    if not any_local:
        raise Erro(f"{issues[0]} is not in the queue")


def cmd_pair(a):
    """Decisions 7 and 8 of #4097: records `free`, `real` or `checking` for a pair of stages in `meta.conflictPairs`; nothing is written on an `Erro`."""
    first, second = norm_issue(a.issue), norm_issue(a.other)
    if first == second:
        raise Erro(f"a pair needs two different stages (got {first} twice)")
    given = parse_pairs(list(a.pairs) + list(a.checking or []))
    for k in given:
        if k not in PAIR_FIELDS:
            raise Erro(f"unknown field '{k}'; valid: " + ", ".join(PAIR_FIELDS))
    verdicts = [k for k in ("free", "real") if k in given]
    if len(verdicts) + (a.checking is not None) != 1:
        raise Erro("pair needs exactly one of free=<citations>, real=<citations> or --checking")
    s = open_session(a.dir)
    pair_rows(s.get("queue"), (first, second), other_queues=load_other_queues(a.dir))
    cites = pair_cites(given[verdicts[0]], verdicts[0]) if verdicts else []
    entry = s.get("meta")[0].setdefault("conflictPairs", {}).setdefault(pair_key(first, second), {})
    entry.setdefault("free", [])
    entry.setdefault("real", [])
    evidence = given.get("evidence", "").strip()
    if verdicts:
        kind = verdicts[0]
        opposite = "real" if kind == "free" else "free"
        entry[opposite] = [c for c in entry[opposite] if c not in cites]  # the latest verdict on a citation wins
        entry[kind] = entry[kind] + [c for c in cites if c not in entry[kind]]
        entry.pop("checkingAt", None)
        entry["evidence"] = evidence
        text = f"pair {first} {second} {kind}: {', '.join(cites)}" + (f" \u2014 {evidence}" if evidence else "")
    else:
        entry["checkingAt"] = now()
        entry["evidence"] = evidence or entry.get("evidence", "")
        text = f"pair {first} {second} checking"
    entry["at"] = now()
    s.get("log").append({"at": now(), "text": text})
    s.touch("meta")
    s.touch("log")
    s.commit()
    if BATCH is None:
        print_starting(s)


def drop_stale_pairs(s, issue, row, pairs):
    """Decision 8 of #4097: a `plan=` with another `toca=` voids every pair verdict of the row (the `log` says so); the same `toca=` keeps them."""
    if row is None or "plan" not in pairs:
        return
    old, new = (" ".join((plan_field(p or "", "toca") or "").split()) for p in (row.get("plan"), pairs["plan"]))
    meta = s.get("meta")
    entries = meta[0].get("conflictPairs") if meta else None
    gone = [k for k in entries or {} if issue in k.split()]
    if old == new or not gone:
        return
    for k in gone:
        del entries[k]
    s.get("log").append({"at": now(), "text": f"pairs of {issue} dropped: ficha changed"})
    s.touch("meta")
    s.touch("log")


def _other_queues_live_issues(other_queues):
    """Open, unmerged issue ids across `other_queues` (for preserving cross-queue pair verdicts)."""
    live = set()
    for oq in other_queues or ():
        for r in oq["rows"]:
            if r["status"] not in ("concluída", "recusada") and r["issue"] not in oq["merged"]:
                live.add(r["issue"])
    return live


def prune_pairs(q, meta, other_queues=None):
    """Decision 8 of #4097, on every write: drops the pair entries with a row that is not open any more (`concluída`, `recusada`, in
    `meta.merged`, or gone from the queue)."""
    entries = meta.get("conflictPairs")
    if not entries:
        meta.pop("conflictPairs", None)
        return
    live = ({r["issue"] for r in q if r["status"] not in ("concluída", "recusada")}
            | _other_queues_live_issues(other_queues)) - set(meta.get("merged") or [])
    for k in [k for k in entries if any(i not in live for i in k.split())]:
        del entries[k]
    if not entries:
        del meta["conflictPairs"]


def parse_key_values(text):
    """The `key=value` lines of an output."""
    values = {}
    for ln in text.splitlines():
        k, sep, v = ln.partition("=")
        if sep and k:
            values[k] = v
    return values


def measure_context(threshold):
    """Runs `scripts/ci/contextUsage.mjs --teto <ceiling> --threshold <n>` and returns the keys of the output (`contexto`, `limit`,
    `fonte`); fails with `Erro`, writing nothing, with no measure or with the script broken (decision 2 of #1874, decision 6 of #3635)."""
    root = repo_root()
    script = os.path.join(root, "scripts", "ci", "contextUsage.mjs") if root else None
    if not script or not os.path.isfile(script):
        raise Erro(f"não achei scripts/ci/contextUsage.mjs (procurei em {script or 'nenhuma raiz de repositório'})")
    try:
        out = subprocess.run(["node", script, "--teto", str(COORDINATOR_CEILING), "--threshold", str(threshold)],
                             capture_output=True, text=True, timeout=CONTEXT_MEASURE_TIMEOUT)
    except (OSError, subprocess.SubprocessError) as e:
        raise Erro(f"não consegui rodar {script}: {e}")
    values = parse_key_values(out.stdout)
    if out.returncode == 1:
        raise Erro(f"sem medida ({values.get('motivo', 'sem motivo')}): "
                   "grave o used_tokens do get_session com context <pasta> <tokens> --fonte get_session --threshold <n>")
    if out.returncode != 0 or not all(re.fullmatch("[0-9]+", values.get(k, "")) for k in ("contexto", "limit")):
        raise Erro(f"a medida falhou (código {out.returncode}): {(out.stderr or out.stdout).strip()}")
    return values


def check_threshold(raw, flag):
    """The window of the limit: an integer above AUTOCOMPACT_MARGIN (the `autocompact_state.threshold` of `read-session`, or its
    `max_tokens`)."""
    if not re.fullmatch("[0-9]+", raw) or int(raw) <= AUTOCOMPACT_MARGIN:
        raise Erro(f"{flag} needs an integer above {AUTOCOMPACT_MARGIN}, but got '{raw}'")
    return int(raw)


def context_threshold(a):
    """The `--threshold <n>` or `--max <n>` of `context` (the same value; both together is a usage error)."""
    if a.threshold is not None and a.max is not None:
        raise Erro("--threshold and --max are the same value: use only one")
    if a.threshold is None and a.max is None:
        raise Erro("use --threshold <n> (the autocompact_state.threshold of get_session without session_id, or its max_tokens without it)")
    return check_threshold(*((a.threshold, "--threshold") if a.threshold is not None else (a.max, "--max")))


def context_request(a):
    """What `context` writes: `(tokens, limit, fonte, medida)`, with the measure only on `--medir` (decisions 1 to 3 of #1874,
    decision 6 of #3635)."""
    if a.medir == (a.tokens is not None):
        raise Erro("use context <folder> <tokens> (--threshold <n> | --max <n>) [--fonte get_session] "
                   "or context <folder> --medir --threshold <n>")
    if a.medir and a.fonte is not None:
        raise Erro("--fonte não vale com --medir (a fonte vem do script)")
    if not a.medir and a.fonte not in (None, "get_session"):
        raise Erro(f"--fonte só aceita get_session, veio '{a.fonte}'")
    tokens = None if a.medir else check_tokens(a.tokens)  # the tokens first: a bad number is the first error to show
    threshold = context_threshold(a)
    if a.medir:
        values = measure_context(threshold)
        return int(values["contexto"]), int(values["limit"]), values.get("fonte", "sessao"), values
    return tokens, min(COORDINATOR_CEILING, threshold - AUTOCOMPACT_MARGIN), a.fonte or "manual", None


def check_tokens(raw):
    if not re.fullmatch("[0-9]+", raw):
        raise Erro(f"tokens needs an integer from 0 (the used_tokens of get_session), but got '{raw}'")
    return int(raw)


def cmd_context(a):
    s = open_session(a.dir)
    tokens, limit, fonte, measured = context_request(a)
    m = s.get("meta")[0]
    m.pop("context", None)  # the legacy percentage (before #3635)
    m["contextTokens"] = tokens
    m["contextLimit"] = limit
    m["contextAt"] = now()
    m["contextFonte"] = fonte
    s.touch("meta")
    if measured:
        print(f"medido: contexto={tokens} limit={limit} fonte={fonte}")
    s.commit(quiet=True)  # the context alone does not make the hourly check publish


# --- usage-limit readings (stage #4470) ---

QUOTA_WAKE_MARGIN_SECONDS = 120  # the wake-up lands this long after the earliest future reset
QUOTA_DIR = None  # the state folder of the command in progress (where `config/queue.json` and its `max_sessions` live)
QUOTA_CEILING_CACHE = {}  # state folder -> (max_sessions, quota_stage_hold) (the config does not change inside one command)
QUOTA_FIVE_HOURS = datetime.timedelta(hours=5)  # a quota pause ending within this long is the 5-hour window (decision 8 of #4514)


def is_json_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def is_json_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def epoch_iso(epoch):
    try:
        return datetime.datetime.fromtimestamp(epoch, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    except (OverflowError, OSError, ValueError):
        raise Erro(f"resetsAt {epoch} is outside the range of dates")


def quota_window(name, w, where):
    """One validated window (type, status, ISO reset, utilization or None) from a `status`/`resetsAt`/`utilization` object."""
    if not isinstance(w.get("status"), str) or not w["status"]:
        raise Erro(f"{where}: status must be a string")
    if not is_json_int(w.get("resetsAt")):
        raise Erro(f"{where}: resetsAt must be an integer (epoch seconds)")
    util = w.get("utilization")
    if util is not None and not is_json_number(util):
        raise Erro(f"{where}: utilization must be a number")
    return (name, w["status"], epoch_iso(w["resetsAt"]), util)


def parse_quota_reading(text):
    """(windows, overage) of a `rate_limit_info` object; refuses anything malformed before anything is written."""
    try:
        obj = json.loads(text)
    except ValueError:
        raise Erro("quota needs a JSON object (the rate_limit_info of get_session or of a rate_limit_event)")
    if not isinstance(obj, dict):
        raise Erro("quota needs a JSON object, not another JSON value")
    kind = obj.get("rateLimitType")
    if not isinstance(kind, str) or not kind:
        raise Erro("quota: rateLimitType must be a non-empty string")
    overage = obj.get("isUsingOverage")
    if overage is not None and not isinstance(overage, bool):
        raise Erro("quota: isUsingOverage must be a boolean")
    wins = obj.get("unifiedWindows")
    if wins is None or wins == {}:  # an empty unifiedWindows falls back to the top-level window
        return [quota_window(kind, obj, "quota")], overage
    if not isinstance(wins, dict):
        raise Erro("quota: unifiedWindows must be an object")
    for name in wins:
        if not isinstance(wins[name], dict):
            raise Erro(f"quota: unifiedWindows.{name} must be an object")
    quota_window(kind, obj, "quota")  # the top-level fields are still required
    return [quota_window(name, w, f"quota: unifiedWindows.{name}") for name, w in wins.items()], overage


def merge_quota_windows(q, windows, by=""):
    """Puts each window in `q["types"]`, with `by` (the registered coordinator, decision 11 of #4514); True when a type is new or changed its status or reset."""
    changed = False
    types = q.setdefault("types", {})
    for name, status, resets, util in windows:
        prev = types.get(name)
        moved = prev is None or prev.get("status") != status or prev.get("resetsAt") != resets
        changed = changed or moved
        entry = {"status": status, "resetsAt": resets}
        if util is not None:
            entry["utilization"] = util
        elif prev and "utilization" in prev and not moved:
            entry["utilization"] = prev["utilization"]
        entry["at"] = now()
        entry["by"] = by
        types[name] = entry
    return changed


def record_quota(q, windows, overage, by=""):
    """Updates `meta.quota`; True when the reading deserves a `log` line."""
    changed = merge_quota_windows(q, windows, by)
    if overage is not None:
        changed = changed or q.get("overage") != overage
        q["overage"] = overage
    return changed


def quota_stale(q, coordinator):
    """The names of the stale types (decision 12 of #4514): read by a coordinator other than the registered one (`by` absent counts as `""`),
    once the registered coordinator has read some type. A usage limit belongs to the account of the coordinator that read it."""
    types = q.get("types") or {}
    if not coordinator or not any(t.get("by", "") == coordinator for t in types.values()):  # with none registered nothing is stale
        return set()
    return {n for n, t in types.items() if t.get("by", "") != coordinator}


def quota_target(q, coordinator=""):
    """The ISO time to wake up: the earliest future reset plus the margin, or None; a stale type does not count."""
    stale = quota_stale(q, coordinator)
    future = [t["resetsAt"] for n, t in (q.get("types") or {}).items() if n not in stale and t["resetsAt"] > now()]
    if not future:
        return None
    base = datetime.datetime.strptime(min(future), "%Y-%m-%dT%H:%M:%SZ")
    return (base + datetime.timedelta(seconds=QUOTA_WAKE_MARGIN_SECONDS)).strftime("%Y-%m-%dT%H:%M:%SZ")


def quota_coordinator(meta):
    return ((meta.get("roles") or {}).get("coordenador") or {}).get("id") or ""


def quota_wakeup_notice(meta):
    """The `quota wake-up: schedule at …` line, or None when the recorded wake-up already serves the target."""
    q = meta.get("quota") or {}
    target = quota_target(q, quota_coordinator(meta))
    if target is None:
        return None
    rec = q.get("wakeup") or {}
    if rec and rec.get("at") == target and rec.get("by", "") == quota_coordinator(meta):
        return None
    secs = (datetime.datetime.strptime(target, "%Y-%m-%dT%H:%M:%SZ")
            - datetime.datetime.strptime(now(), "%Y-%m-%dT%H:%M:%SZ")).total_seconds()
    cancel = f"; cancel {rec['id']}" if rec.get("id") else ""
    return f"quota wake-up: schedule at {target} (in {int(secs // 60)} min){cancel}"


def quota_time(iso, inside_parens=False, dated=False):
    """An ISO UTC time in GMT-3 (decision 1 of #4514): `HH:MM` when it is today in GMT-3 (`now()`'s date), `YYYY-MM-DD HH:MM` otherwise
    (or always with `dated`), then ` (GMT-3)`, or ` GMT-3` inside a parenthesis that already exists (`inside_parens`)."""
    fmt = "%Y-%m-%dT%H:%M:%SZ"
    local = datetime.datetime.strptime(iso, fmt).replace(tzinfo=datetime.timezone.utc).astimezone(BRT_TZ)
    today = datetime.datetime.strptime(now(), fmt).replace(tzinfo=datetime.timezone.utc).astimezone(BRT_TZ).date()
    text = local.strftime("%H:%M" if local.date() == today and not dated else "%Y-%m-%d %H:%M")
    return f"{text} GMT-3" if inside_parens else f"{text} (GMT-3)"


def quota_type_hold(name, t, stage_hold=False):
    """`(level, end ISO, text)` of the hold a window puts on the queue, or None (decision 7 of #4470): `allowed` holds nothing, `allowed_warning`
    holds a session on `five_hour` and a stage on any other type (only with `quota_stage_hold`, decision 4 of #4514), any other status holds a session;
    a hold ends at its `resetsAt`."""
    if t["resetsAt"] <= now() or t["status"] == "allowed":
        return None
    level = "stage" if t["status"] == "allowed_warning" and name != "five_hour" else "session"
    if level == "stage" and not stage_hold:
        return None
    return (level, t["resetsAt"], f"no new {level} until {quota_time(t['resetsAt'])} ({name} {t['status']})")


def quota_holds(meta, max_sessions=None, in_use=0, stage_hold=False):
    """The holds in force, `[(level, end ISO or None, text)]`, ordered by type name, then the overage, then the sessions ceiling."""
    q = meta.get("quota") or {}
    types = q.get("types") or {}
    stale = quota_stale(q, quota_coordinator(meta))
    out = [h for h in (quota_type_hold(n, types[n], stage_hold) for n in sorted(types) if n not in stale) if h]
    if q.get("overage") and not q.get("creditsOk"):
        out.append(("session", None, "no new session until usage credits are off (isUsingOverage)"))
    if max_sessions and in_use >= max_sessions:
        out.append(("session", None, f"no new session while sessions {in_use} of {max_sessions}"))
    return out


def sessions_in_use(q):
    """How many distinct session ids the `child` fields of every row hold (a concluded row counts)."""
    ids = set()
    for r in q:
        ids.update(str(r.get("child") or "").split())
    return len(ids)


def max_sessions_of(cfg):
    """`max_sessions` of a config, or None when it is absent or not an integer >= 1 (`config-check` is the one that complains)."""
    val = cfg.get("max_sessions") if isinstance(cfg, dict) else None
    return val if is_plain_int(val) and val >= 1 else None


def stage_hold_of(cfg):
    """`quota_stage_hold` of a config: True only for the boolean `true` (a missing key, `false` or any other value is off; `config-check` complains)."""
    return isinstance(cfg, dict) and cfg.get("quota_stage_hold") is True


def quota_config():
    """`(max_sessions, quota_stage_hold)` of `<state folder>/../config/queue.json`; `(None, False)` with no folder, no file, no key or a broken file."""
    if QUOTA_DIR is None:
        return (None, False)
    if QUOTA_DIR not in QUOTA_CEILING_CACHE:
        try:
            cfg = load_render_config(QUOTA_DIR, None)
            QUOTA_CEILING_CACHE[QUOTA_DIR] = (max_sessions_of(cfg), stage_hold_of(cfg))
        except (Erro, OSError):
            QUOTA_CEILING_CACHE[QUOTA_DIR] = (None, False)
    return QUOTA_CEILING_CACHE[QUOTA_DIR]


def max_sessions_ceiling():
    return quota_config()[0]


def quota_stage_hold_on():
    return quota_config()[1]


def set_quota_dir(state_dir):
    """The state folder of the command in progress, where `config/queue.json` is looked up for `max_sessions`."""
    global QUOTA_DIR
    QUOTA_DIR = state_dir


def current_holds(q, meta):
    return quota_holds(meta, max_sessions_ceiling(), sessions_in_use(q), quota_stage_hold_on())


def session_held(q, meta):
    """True while a session hold applies: no new stage, no new phase, no sync."""
    return any(level == "session" for level, _, _ in current_holds(q, meta))


def sessions_room(q):
    """The phases the `max_sessions` ceiling still allows (M - k), or None without a ceiling."""
    ceiling = max_sessions_ceiling()
    return None if ceiling is None else max(ceiling - sessions_in_use(q), 0)


def hold_reason(holds):
    """The `vagas:` reason of a candidate that would start under `holds`: the latest end of the timed holds, or the untimed one."""
    if not holds:
        return ""
    if all(end for _, end, _ in holds):
        return f"quota hold until {quota_time(max(end for _, end, _ in holds))}"
    text = next(t for _, end, t in holds if end is None)
    return "quota hold " + text.replace("no new session ", "").replace(" (isUsingOverage)", "")


def quota_hold_text(holds):
    """The text after `quota hold: ` in `show` and in the `Quota hold` bullet of `render-md`."""
    return "; ".join(t for _, _, t in holds) or "none"


def quota_hold_notice(name, t, stage_hold=False):
    """The `notify owner:` line of a long hold (a type other than `five_hour`), or None; its time is always dated (decision 2 of #4514)."""
    hold = None if name == "five_hour" else quota_type_hold(name, t, stage_hold)
    if hold is None:
        return None
    return f"notify owner: quota hold — no new {hold[0]} until {quota_time(t['resetsAt'], dated=True)} because {name} {t['status']}"


def quota_overage_notice(q, done):
    """The overage notice, once per overage (key `overage`, dropped when the overage ends)."""
    if q.get("overage") is False:
        done.pop("overage", None)
    elif q.get("overage") is True and "overage" not in done:
        done["overage"] = now()
        if not q.get("creditsOk"):
            return ["notify owner: usage credits in use — no new session until you send \"use credits\" or the overage ends"]
    return []


def notice_key(name, t, hold):
    """`<type>@<resetsAt>`, or `<type>:session@<resetsAt>` for a session hold, so a warning that escalates to `rejected` in the same window notifies again."""
    level = ":session" if hold and hold[0] == "session" else ""
    return f"{name}{level}@{t['resetsAt']}"


def quota_notices(q, coordinator=""):
    """`notify owner:` lines still unsent (decision 9 of #4470); marks them in `meta.quota.notified` (`<type>@<resetsAt>`); a stale type sends none. Returns (lines, changed)."""
    before = q.get("notified") or {}
    done = {k: v for k, v in before.items() if k == "overage" or k.rsplit("@", 1)[-1] > now()}
    lines = []
    types = q.get("types") or {}
    stage_hold = quota_stage_hold_on()
    stale = quota_stale(q, coordinator)
    for name in sorted(n for n in types if n not in stale):
        text = quota_hold_notice(name, types[name], stage_hold)
        key = notice_key(name, types[name], quota_type_hold(name, types[name], stage_hold))
        if text and key not in done:
            done[key] = now()
            lines.append(text)
    lines += quota_overage_notice(q, done)
    if done != before:
        q["notified"] = done
    return lines, done != before


def quota_credits_cleared(q, overage):
    """A reading with `isUsingOverage: false` ends the credits the owner approved; True when there were some."""
    if overage is False and q.pop("creditsOk", False):
        return True
    return False


def log_line(s, text):
    s.get("log").append({"at": now(), "text": text})
    s.touch("log")


def quota_credits_ok(a):
    """`quota <folder> --credits-ok` (decision 10 of #4470): the owner allows the usage credits; lifts the overage hold, not the time ones."""
    if a.reading is not None or a.wakeup is not None or a.at is not None:
        raise Erro("quota --credits-ok takes no reading, --wakeup or --at")
    s = open_session(a.dir)
    q = s.get("meta")[0].setdefault("quota", {})
    if q.get("overage") is not True:
        raise Erro("quota --credits-ok needs an overage in use: no reading with isUsingOverage true is recorded")
    q["creditsOk"] = True
    s.touch("meta")
    log_line(s, "quota credits: OK by owner")
    s.commit()


def cmd_quota(a):
    if a.credits_ok:
        return quota_credits_ok(a)
    if a.wakeup is not None:
        return quota_set_wakeup(a)
    if a.at is not None:
        raise Erro("--at only goes with --wakeup <id>")
    if a.reading is None:
        raise Erro("quota needs a JSON reading or --wakeup <id> --at <ISO> (or --wakeup none)")
    windows, overage = parse_quota_reading(a.reading)
    s = open_session(a.dir)
    m = s.get("meta")[0]
    q = m.setdefault("quota", {})
    logged = record_quota(q, windows, overage, quota_coordinator(m))
    s.touch("meta")
    if logged:
        log_line(s, "quota: " + json.dumps(json.loads(a.reading), separators=(",", ":"), ensure_ascii=False))
    cleared = quota_credits_cleared(q, overage)
    if cleared:
        log_line(s, "quota credits: cleared")
    notices, noted = quota_notices(q, quota_coordinator(m))
    notice = quota_wakeup_notice(m)
    s.commit(quiet=not (logged or cleared or noted))  # a reading that changed nothing that matters stays quiet
    for line in [notice, *notices]:
        if line:
            print(line)


def quota_set_wakeup(a):
    if a.reading is not None:
        raise Erro("quota takes a JSON reading or --wakeup, not both")
    if a.wakeup == "none":
        if a.at is not None:
            raise Erro("--at does not go with --wakeup none")
        wake = None
    else:
        if not a.wakeup.strip():
            raise Erro("--wakeup needs a trigger id or none")
        if a.at is None:
            raise Erro("--wakeup <id> needs --at <ISO> (the time the wake-up fires)")
        wake = None
    s = open_session(a.dir)
    m = s.get("meta")[0]
    if a.wakeup != "none":
        wake = {"id": a.wakeup, "at": check_iso(a.at), "by": quota_coordinator(m)}
    m.setdefault("quota", {})["wakeup"] = wake
    s.touch("meta")
    s.commit(quiet=True)


def quota_type_text(name, t, stale=False):
    hm = quota_time(t["resetsAt"])
    text = f"{name} reset at {hm}" if t["resetsAt"] <= now() else f"{name} {t['status']} until {hm}"
    return f"{text} (stale: read {quota_time(t['at'], inside_parens=True)})" if stale else text


def quota_show_lines(meta, rows=()):
    """The `quota:`, `quota wake-up:`, `sessions:` (with `max_sessions`) and `quota hold:` lines of `show`."""
    q = meta.get("quota") or {}
    types = q.get("types") or {}
    if types:
        stale = quota_stale(q, quota_coordinator(meta))
        parts = [quota_type_text(n, types[n], n in stale) for n in sorted(types)]
        read = quota_time(max(t["at"] for n, t in types.items() if n not in stale), inside_parens=True)
        credits = "; usage credits in use" if q.get("overage") else ""
        first = f"quota: {'; '.join(parts)} (read {read}){credits}"
    else:
        first = "quota: —"
    rec = q.get("wakeup")
    second = f"quota wake-up: {rec['id']} at {quota_time(rec['at'])}" if rec else "quota wake-up: none"
    ceiling = max_sessions_ceiling()
    sessions = [] if ceiling is None else [f"sessions: {sessions_in_use(rows)} of {ceiling}"]
    return [first, second, *sessions, "quota hold: " + quota_hold_text(current_holds(rows, meta))]


def print_no_change():
    if BATCH is None:  # inside `apply`, the end of the batch prints `alterados:`
        print("alterados: nenhum")


def cmd_role(a):
    if a.role not in ROLES:
        raise Erro(f"papel inválido '{a.role}'; válidos: {', '.join(ROLES)}")
    if not a.session.strip():
        raise Erro("o id da sessão não pode ser vazio")
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k != "link":
            raise Erro(f"campo desconhecido '{k}'; válido: link")
    s = open_session(a.dir)
    m = s.get("meta")[0]
    roles = m.setdefault("roles", {})
    prev = roles.get(a.role) or {}
    n = prev.get("n")
    if prev.get("id") == a.session:  # the id already registered: nothing changes (#1628), not even `n`, `previous`, `at` or `link`
        print(f"{a.role} {n if isinstance(n, int) else '?'}: {a.session} já é o registrado; nada mudou")
        print_no_change()
        return
    roles[a.role] = {
        "id": a.session,
        "n": (n if isinstance(n, int) else 0) + 1,
        "at": now(),
        "link": pairs.get("link", ""),
        "previous": prev.get("id", ""),
    }
    s.touch("meta")
    s.commit()


def session_verdict(meta, sid):
    """The role of this session for `roles --sessao` (decisions 3 and 4 of #1643); the first that matches wins."""
    roles = meta.get("roles") or {}
    sup = roles.get("supervisor") or {}
    coord = roles.get("coordenador") or {}
    kinds = {e.get("kind") for e in meta.get("sessions") or [] if e.get("id") == sid}
    if sup.get("id") == sid:
        return "registrada"
    if sid in (coord.get("id"), coord.get("previous")) or "coordenador" in kinds:
        return "coordenador (não supervisiona)"
    if not sup.get("id"):
        return "nova (nenhum supervisor registrado)"
    if sid == sup.get("previous") or "supervisor" in kinds:
        return f"antiga (atual: {sup['id']})"
    return f"sucessora (antecessor: {sup['id']})"


def cmd_roles(a):
    if a.sessao is not None and not a.sessao.strip():
        raise Erro("o id da sessão não pode ser vazio")
    meta = (load(a.dir, "meta") or [{}])[0]
    roles = meta.get("roles") or {}
    for name in ROLES:
        r = roles.get(name)
        if not r:
            print(f"{name} —")
            continue
        link = f" ({r['link']})" if r.get("link") else ""
        print(f"{name} {r.get('n', 0)}: {r.get('id', '')}{link}")
    if a.sessao is not None:
        print(f"esta sessão: {session_verdict(meta, a.sessao.strip())}")


def check_request_id(v):
    if not re.fullmatch(r"SUP-[1-9][0-9]*", v):
        raise Erro(f"pedido '{v}' inválido (use SUP-<n>, como SUP-3)")
    return v


def close_questions(s, issue, verbo, reason):
    """Closes the open owner questions of `issue` (all of them, or only `verbo`), one `log` line each; returns whether any closed."""
    meta = s.get("meta")[0]
    keep, closed = [], []
    for p in meta.get("perguntas") or []:
        hit = p["issue"] == issue and verbo in (None, p["verbo"])
        (closed if hit else keep).append(p)
    if not closed:
        return False
    if keep:
        meta["perguntas"] = keep
    else:
        meta.pop("perguntas")
    for p in closed:
        s.get("log").append({"at": now(), "text": f"pergunta {issue} {p['verbo']} fechada: {reason}"})
    s.touch("meta")
    s.touch("log")
    return True


def close_final_questions(s, issue, pairs):
    """A row that reaches a final status closes its open questions (decision 4 of #2070)."""
    if pairs.get("status") in FINAL_STATUS:
        close_questions(s, issue, None, f"etapa {pairs['status']}")


def open_question(s, issue, verbo, texto):
    if find_row(s.get("queue"), issue) is None:
        raise Erro(f"{issue} não está na fila")
    if find_row(s.get("queue"), issue)["status"] in FINAL_STATUS:
        raise Erro(f"{issue} is already in a final status: nothing to ask")
    if not texto.strip():
        raise Erro("falta texto=")
    meta = s.get("meta")[0]
    opened = meta.setdefault("perguntas", [])
    if any(p["issue"] == issue and p["verbo"] == verbo for p in opened):
        print_no_change()  # the same row and verb: keeps `at` and `texto`
        return
    opened.append({"issue": issue, "verbo": verbo, "texto": texto, "at": now()})
    s.touch("meta")
    s.commit()


def cmd_pergunta(a):
    validate_choice("verbo", a.verbo, PERGUNTA_VERBOS)
    issue = norm_issue(a.issue)
    closing = a.fim is not None
    if closing and a.pairs:
        raise Erro("the fields go after --fim: --fim resposta=\"…\"")
    pairs = parse_pairs(a.fim if closing else a.pairs)
    allowed = "resposta" if closing else "texto"
    for k in pairs:
        if k != allowed:
            raise Erro(f"campo desconhecido '{k}'; válidos: {allowed}")
    s = open_session(a.dir)
    if not closing:
        open_question(s, issue, a.verbo, pairs.get("texto", ""))
    elif close_questions(s, issue, a.verbo, pairs.get("resposta", "").strip() or "sem resposta"):
        s.commit()
    else:
        print_no_change()


def cmd_sup(a):
    pairs = parse_pairs(a.pairs)
    for k in pairs:
        if k not in ("tipo", "pedido", "estado", "evidencia"):
            raise Erro(f"campo desconhecido '{k}'; válidos: tipo, pedido, estado, evidencia")
    rid = check_request_id(a.request)
    if "estado" not in pairs:
        raise Erro("falta estado=")
    estado = pairs["estado"]
    validate_choice("estado", estado, REQUEST_STATES)
    if estado in REQUEST_NEEDS_EVIDENCE and not pairs.get("evidencia", "").strip():
        raise Erro(f"estado={estado} exige evidencia=")
    if "tipo" in pairs:
        validate_choice("tipo", pairs["tipo"], ["A", "B"])
    s = open_session(a.dir)
    m = s.get("meta")[0]
    reqs = m.setdefault("requests", [])
    req = next((r for r in reqs if r.get("id") == rid), None)
    if req is None:
        for k in ("tipo", "pedido"):
            if not pairs.get(k, "").strip():
                raise Erro(f"{rid} é um pedido novo: falta {k}=")
        req = {"id": rid, "tipo": pairs["tipo"], "pedido": pairs["pedido"], "history": []}
        reqs.append(req)
    else:
        for k in ("tipo", "pedido"):
            if k in pairs and pairs[k] != req.get(k):
                raise Erro(f"{rid} já existe com {k}={req.get(k)!r}: o {k} não muda")
    if req.get("estado") != estado:  # repeating the state does not restart the atrasado count
        req["estado"] = estado
        req["at"] = now()
        req.pop("evidencia", None)  # the evidence belongs to the state, not to the request
        req.setdefault("history", []).append({"estado": estado, "at": req["at"]})
    if pairs.get("evidencia"):
        req["evidencia"] = pairs["evidencia"]
    s.touch("meta")
    s.commit()


def request_late(r):
    """`enviado` or `aprovado` for more than 90 min (`atrasado` is computed, never written)."""
    return (r.get("estado") in REQUEST_LATE_STATES and bool(r.get("at"))
            and minutes_since(r["at"]) > REQUEST_LATE_MINUTES)


def request_ids(meta, fn):
    return [r.get("id", "?") for r in meta.get("requests") or [] if fn(r)]


def requests_summary(meta):
    """`pedidos do supervisor:` of `show`: open and late ones, or `nenhum`."""
    opened = request_ids(meta, lambda r: r.get("estado") in REQUEST_OPEN_STATES)
    if not opened:
        return "nenhum"
    late = request_ids(meta, request_late)
    return f"{len(opened)} abertos (atrasados: {', '.join(late) or 'nenhum'})"


def request_line(r):
    late = " (atrasado)" if request_late(r) else ""
    return (f"{r.get('id', '?')} | tipo {r.get('tipo', '?')} | {r.get('estado', '?')}{late} "
            f"| {r.get('at', '—')} | {r.get('pedido', '')}")


def cmd_requests(a):
    since = check_iso(a.desde) if a.desde is not None else None
    meta = (load(a.dir, "meta") or [{}])[0]
    reqs = meta.get("requests") or []
    if not reqs:
        print("nenhum")
        return
    # `--desde` (decision 5 of #1643): those with `at` from the requested time on and all the open ones; ISO UTC sorts as text
    shown = [r for r in reqs if since is None or r.get("estado") in REQUEST_OPEN_STATES
             or (r.get("at") or "") >= since]
    if not shown:
        print(f"nenhum desde {since}")
        return
    for r in shown:
        print(request_line(r))
    if len(shown) < len(reqs):
        print(f"{len(reqs) - len(shown)} pedidos fechados antes de {since} fora da lista")


def cmd_rule(a):
    s = open_session(a.dir)
    m = s.get("meta")[0]
    rules = m.setdefault("rules", [])
    if a.action == "add":
        if len(a.args) < 2 or not a.args[0].strip():
            raise Erro("rule add \"<texto>\" origem=<dono|SUP-n> [saida=\"…\"]")
        pairs = parse_pairs(a.args[1:])
        for k in pairs:
            if k not in ("origem", "saida"):
                raise Erro(f"campo desconhecido '{k}'; válidos: origem, saida")
        origem = pairs.get("origem", "")
        if not origem:
            raise Erro("falta origem=<dono|SUP-n>")
        if origem != "dono":
            check_request_id(origem)
        n = max([int(r["id"][1:]) for r in rules if re.fullmatch(r"R[0-9]+", str(r.get("id", "")))],
                default=0) + 1
        rule = {"id": f"R{n}", "texto": a.args[0], "origem": origem, "at": now()}
        if pairs.get("saida"):
            rule["saida"] = pairs["saida"]
        rules.append(rule)
    elif a.action == "end":
        if not a.args:
            raise Erro("rule end R<k> [motivo=\"…\"]")
        pairs = parse_pairs(a.args[1:])
        for k in pairs:
            if k != "motivo":
                raise Erro(f"campo desconhecido '{k}'; válido: motivo")
        rule = next((r for r in rules if r.get("id") == a.args[0]), None)
        if rule is None:
            raise Erro(f"{a.args[0]} não existe em meta.rules")
        if rule.get("endedAt"):
            raise Erro(f"{a.args[0]} já foi encerrada")
        rule["endedAt"] = now()
        if pairs.get("motivo"):
            rule["motivo"] = pairs["motivo"]
    else:
        raise Erro(f"ação inválida '{a.action}'; válidas: add, end")
    s.touch("meta")
    s.commit()


def active_rules(meta):
    return [r for r in meta.get("rules") or [] if not r.get("endedAt")]


def print_rules(meta):
    rs = active_rules(meta)
    if not rs:
        print("regras em vigor: nenhuma")
        return
    print("regras em vigor:")
    for r in rs:
        exit_ = f" [exit: {r['saida']}]" if r.get("saida") else ""
        print(f"  {r.get('id', '?')} ({r.get('origem', '?')}): {r.get('texto', '')}{exit_}")


def convert_hold(row):
    """The empty-queue hold becomes `exclusive=sim` (without hold). True if the row changed."""
    if row.get("hold") != HOLD_EMPTY_QUEUE:
        return False
    row["hold"] = ""
    row["exclusive"] = "sim"
    return True


def cmd_upgrade(a):
    s = open_session(a.dir)
    changed = [r["issue"] for r in s.get("queue") if convert_hold(r)]
    if not changed:
        print_no_change()
        return
    s.get("log").append({"at": now(), "text": "upgrade: " + ", ".join(
        f"{i} '{HOLD_EMPTY_QUEUE}' → exclusive=sim" for i in changed)})
    s.touch("queue")
    s.touch("log")
    s.commit()


def imported_row(old, order):
    """The new row, with only what `import` brings (the rest stays at the default empty)."""
    row = dict(QUEUE_EMPTY)
    # the phase waiting for the owner in its chat (#1602) carries the session; a requested merge carries only its `wait` and `childAt`
    running = carries_session(old)
    for k in IMPORT_FIELDS + (IMPORT_RUNNING_FIELDS if running else []):
        if k in old:
            row[k] = old[k]
    if (old.get("wait") or "").startswith(MERGE_ASK_PREFIX):  # a merge asked to the owner keeps its mark and its hours
        row["wait"] = old["wait"]
        row["childAt"] = old.get("childAt", "")
    row["order"] = order
    row["status"] = old["status"]
    row["exclusive"] = old.get("exclusive", "")
    return row


IMPORT_QUALITY_KEYS = ("escapados", "escapadosAt", "historico", "canarios")


def carry_quality(old_meta, meta):
    """Carries the quality data (escaped defects, check time, recovered-history mark, canaries) when the old panel has it."""
    for k in IMPORT_QUALITY_KEYS:
        if old_meta.get(k):
            meta[k] = old_meta[k]


SESSION_KEPT_KEYS = ("id", "issue", "kind", "label", "created", "sinais")


def freeze_bases(old_q, old_meta, meta):
    """Decision 3 of #2260: each carried canary gets the old panel's own "before" as its `base` (`fonte: import`); one
    with no such session keeps the old `base`, if it had one."""
    ruler = Ruler(old_q, old_meta)
    for c in meta.get("canarios") or []:
        es = canary_before(c, old_meta, old_q, ruler)
        if es:
            c["base"] = {**side_summary(es, ruler, c["papel"]), "fonte": "import", "at": now()}


def carry_canary_sessions(old_meta, meta):
    """Decision 4 of #2260: the sessions of the carried canaries come whole (`cost` included) and, of the same stages, the
    others without `cost` (the ruler reads them); the count of the canary's own is returned."""
    ids = {sid for c in meta.get("canarios") or [] for sid in c.get("sessoes") or []}
    sessions = old_meta.get("sessions") or []
    stages = {e.get("issue") for e in sessions if e.get("id") in ids and e.get("issue")}
    kept = [e if e.get("id") in ids else {k: e[k] for k in SESSION_KEPT_KEYS if k in e}
            for e in sessions if e.get("id") in ids or e.get("issue") in stages]
    if kept:
        meta["sessions"] = kept
    return sum(1 for e in sessions if e.get("id") in ids)


def issue_order(issue):
    """Sort key of `#<n>` ids: numbers in order, anything else after."""
    return not issue.startswith("#"), int(issue[1:]) if issue[1:].isdigit() else 0, issue


def carry_partial_cost(old_meta, meta, rows):
    """Decision 12 of #2293: `meta.partialCost`, the stages whose old cost the import does not bring: the rows with `started`, the
    stages of the carried canary sessions and the old panel's own list (a sorted list without repeats; no key when empty)."""
    ids = {sid for c in meta.get("canarios") or [] for sid in c.get("sessoes") or []}
    partial = partial_stages(old_meta) | {r["issue"] for r in rows if r.get("started")}
    partial |= {e["issue"] for e in meta.get("sessions") or [] if e.get("id") in ids and e.get("issue")}
    if partial:
        meta["partialCost"] = sorted(partial, key=issue_order)


def carry_questions(old_meta, meta, rows):
    """Brings the open owner questions of the rows `import` kept; those of the others are dropped."""
    issues = {r["issue"] for r in rows}
    kept = [p for p in old_meta.get("perguntas") or [] if p["issue"] in issues]
    if kept:
        meta["perguntas"] = kept


def cmd_import(a):
    new = open_session(a.dir)
    if new.get("queue"):
        raise Erro(f"{a.dir} já tem fila ({len(new.get('queue'))} linhas): o import precisa de uma pasta nova (`init`)")
    old_q, old_m = load(a.old, "queue"), (load(a.old, "meta") or [{}])[0]
    load(a.old, "log")
    ordered = sorted(old_q, key=lambda r: r.get("order", 0))
    rows = []
    for r in ordered:
        if r.get("status") in IMPORT_STATUS:
            rows.append(imported_row(r, len(rows) + 1))
    exclusive, holds = [], []
    for row in rows:
        if row["hold"] == HOLD_PAUSED:
            row["hold"] = ""
            holds.append(f"{row['issue']} apagado")
        else:
            convert_hold(row)
            if row["hold"]:
                holds.append(f"{row['issue']} mantido")
        if row["exclusive"] == "sim":
            exclusive.append(row["issue"])
    new.get("queue").extend(rows)
    meta = new.get("meta")[0]
    merged = list(old_m.get("merged") or [])
    for r in ordered:
        if r.get("status") == "concluída" and r["issue"] not in merged:
            merged.append(r["issue"])
    if merged:
        meta["merged"] = merged
    imported = {r["issue"] for r in rows}
    carried = {k: v for k, v in (old_m.get("conflictPairs") or {}).items() if all(i in imported for i in k.split())}
    if carried:
        meta["conflictPairs"] = carried  # the pair verdicts of two imported rows (decision 8 of #4097)
    rules = [r for r in old_m.get("rules") or [] if not r.get("endedAt")]
    if rules:
        meta["rules"] = rules
    carry_quality(old_m, meta)
    freeze_bases(old_q, old_m, meta)
    kept = carry_canary_sessions(old_m, meta)
    carry_partial_cost(old_m, meta, rows)
    carry_questions(old_m, meta, rows)
    running = sum(1 for r in rows if carries_session(r))
    tail = f"; sessões de canário {kept}" if meta.get("canarios") else ""
    new.get("log").append({"at": now(), "text": (
        f"importado de {a.old}: {len(rows)} linhas ({running} em andamento); "
        f"exclusivas {' '.join(exclusive) or 'nenhuma'}; holds {', '.join(holds) or 'nenhum'}; merged {len(merged)}{tail}")})
    for n in FILES:
        new.touch(n)
    new.commit()


def cmd_touch(a):
    """The publication failed: marks the three files as not published again."""
    s = open_session(a.dir)
    mark_unpublished(s.get("meta")[0], FILES)
    s.touch("meta")
    s.commit()


def cmd_published(a):
    """Prints the real time of the publication and the files to send; clears what is left to publish."""
    d = a.dir
    m = load(d, "meta")
    if not m:
        raise Erro("meta.json está vazio")
    if a.done:
        if m[0].get("publishing"):
            m[0].pop("unpublished", None)
            m[0].pop("publishing", None)
            save(d, "meta", m)
        else:
            print("nada em voo (written after published, or there was no published): kept as unpublished")
        return
    at = now()
    files = list((m[0].get("unpublished") or {}).get("files", []))
    if "meta.json" not in files:
        files.append("meta.json")  # the meta changes on every published (publishedAt), so it always goes
    m[0]["publishedAt"] = at
    m[0]["publishing"] = {"at": at, "files": [n + ".json" for n in FILES if n + ".json" in files]}
    save(d, "meta", m)
    print(f"at: {at}")
    print("enviar: " + " ".join(n + ".json" for n in FILES if n + ".json" in files))
    print("alterados: meta.json")


STORE_GITKEEP_DIRS = ("jobs", "leases", "reservations", "events/inbox", "events/archive")
STORE_LAYOUT_DIRS = ("config", "state", "jobs", "leases", "reservations", "events/inbox", "events/archive", "handoffs", "dashboard")
STORE_DEFAULT_PUSH_PATHS = "state,queues,reservations,handoffs,README.md,dashboard,config"

STORE_DEFAULT_QUEUE_CONFIG = {
    "target_repo": "fabianofranca/mapping",
    "control_tower_issue": 1,
    "owner_login": "fabianofranca",
    "paralelo": 4,
    "auto_merge": False,
    "default_lease_ttl_minutes": 45,
    "tester_lease_ttl_minutes": 90,
    "cross_tool_code_review": "prefer",
    "escalate_tier_on_retry": True,
    "job_board": "off",
    "max_attempts": 3,
}

STORE_DEFAULT_TOOLS_CONFIG = {
    "tools": {
        "claude-code": {
            "max_slots": 2,
            "capabilities": ["code", "browser-xvfb", "claude-design", "spawn-children"],
            "context_control": {
                "mode": "tokens",
                "coordinator_pct_limit": 35,
                "phase_soft_tokens": 270000,
                "phase_hard_tokens": 300000,
                "tester_soft_tokens": 250000,
            },
            "tier_map": {
                "lite": {"model": "claude-haiku-5-5", "effort": "low"},
                "fast": {"model": "claude-haiku-5-5", "effort": "medium"},
                "standard": {"model": "claude-sonnet-5-6", "effort": "medium"},
                "reasoning": {"model": "claude-opus-5-6", "effort": "high"},
            },
            "routing": {
                "mode": "prefer",
                "issue_kinds": ["etapa", "bug", "via-rapida"],
                "job_kinds": [
                    "epic_init", "phase", "fix", "sync_main",
                    "tester", "retest", "closing", "via_rapida", "code_review",
                ],
            },
        },
        "generic-runner": {
            "max_slots": 2,
            "capabilities": ["code", "browser-xvfb", "spawn-children"],
            "subagent_model": "inherit",
            "context_control": {
                "mode": "budget",
                "max_jobs_per_session": 12,
                "max_session_hours": 6,
                "phase_soft_minutes": 25,
                "max_local_gate_cycles": 3,
                "max_ci_fix_commits": 2,
            },
            "tiers": ["lite", "fast", "standard"],
            "runner": {
                "environment": "runner-environment",
                "source_repo": "owner/private-repo",
                "script": "scripts/run-job.sh",
            },
            "routing": {
                "mode": "prefer",
                "issue_kinds": ["bug", "etapa", "via-rapida"],
                "job_kinds": ["epic_init", "phase", "fix", "sync_main", "tester", "retest", "via_rapida", "closing"],
            },
        },
    }
}

SUPERVISOR_HANDOFF_TEMPLATE = (
    "# Supervisor Handoff\n\n"
    "## Decisions\n\n"
    "## Issues\n\n"
    "## Schedules\n\n"
    "## Lessons\n"
)

STORE_RECONCILE_WORKFLOW = """\
name: Reconcile queue job board

on:
  push:
    branches:
      - main
    paths:
      - 'events/inbox/**'
      - 'config/**'
  issue_comment:
    types: [created]
  schedule:
    - cron: '17 * * * *'
  workflow_dispatch:

concurrency:
  group: reconcile
  cancel-in-progress: false

permissions:
  contents: write
  issues: write

jobs:
  reconcile:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Checkout queue store
        uses: actions/checkout@v4
        with:
          token: ${{ secrets.GITHUB_TOKEN }}
          fetch-depth: 0

      - name: Checkout mapping engine
        uses: actions/checkout@v4
        with:
          repository: fabianofranca/mapping
          ref: main
          token: ${{ secrets.MAPPING_REPO_TOKEN }}
          fetch-depth: 1
          path: mapping

      - name: Configure git identity
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

      - name: Reconcile and push
        env:
          EVENT_NAME: ${{ github.event_name }}
          EVENT_AUTHOR: ${{ github.event.comment.user.login }}
          EVENT_ISSUE: ${{ github.event.issue.number }}
          TOWER_FILE: ${{ runner.temp }}/control-tower.md
        run: |
          set -euo pipefail
          ENGINE="mapping/.agents/skills/implementar-fila/painel/painel.py"

          for attempt in 1 2 3; do
            rm -f "$TOWER_FILE"
            args=(reconcile . --mapping-dir mapping --tower "$TOWER_FILE")
            if [ "$EVENT_NAME" = "issue_comment" ]; then
              args+=(--event-author "$EVENT_AUTHOR" --event-issue "$EVENT_ISSUE")
            fi

            python3 "$ENGINE" "${args[@]}"

            set +e
            python3 "$ENGINE" push . \\
              --paths state,jobs,leases,events,README.md \\
              --message "reconcile [skip ci]" \\
              --retries 1
            push_rc=$?
            set -e

            if [ "$push_rc" -eq 0 ]; then
              break
            fi
            if [ "$push_rc" -eq 1 ] && [ "$attempt" -lt 3 ]; then
              echo "Push conflict on attempt $attempt; resetting to origin/main and rerunning reconcile..."
              git fetch origin main
              git reset --hard origin/main
              git clean -fd state jobs leases events
              continue
            fi
            exit "$push_rc"
          done

      - name: Update Control Tower issue
        if: success()
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          TOWER_FILE: ${{ runner.temp }}/control-tower.md
        run: |
          set -euo pipefail
          if [ ! -s "$TOWER_FILE" ]; then
            echo "No Control Tower update needed."
            exit 0
          fi
          board="$(python3 -c 'import json; d=json.load(open("config/queue.json")); print(d.get("job_board", "off"))')"
          if [ "$board" != "on" ]; then
            echo "Job board is off; skipping Control Tower update."
            exit 0
          fi
          issue_num="$(python3 -c 'import json; d=json.load(open("config/queue.json")); print(d.get("control_tower_issue") or "")')"
          if [ -z "$issue_num" ]; then
            echo "No control_tower_issue configured; skipping."
            exit 0
          fi
          gh api -X PATCH "repos/${GITHUB_REPOSITORY}/issues/${issue_num}" \\
            -F "body=@${TOWER_FILE}" \\
            --silent
          echo "Updated Control Tower issue #${issue_num}."
"""


def write_text_atomic(dest, content):
    abs_dest = os.path.abspath(dest)
    parent = os.path.dirname(abs_dest)
    if parent:
        os.makedirs(parent, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(
        prefix=f".{os.path.basename(abs_dest)}.",
        suffix=".tmp",
        dir=parent or ".",
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
        os.replace(tmp_path, abs_dest)
    except BaseException:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def write_json_atomic(dest, data, indent=2):
    write_text_atomic(dest, json.dumps(data, ensure_ascii=False, indent=indent) + "\n")


def copy_file_atomic(src, dest):
    parent = os.path.dirname(dest)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp = dest + ".tmp"
    shutil.copyfile(src, tmp)
    os.replace(tmp, dest)


def init_empty_state(state_dir, force=False):
    os.makedirs(state_dir, exist_ok=True)
    t = now()
    defaults = {
        "queue": [],
        "meta": [{"runStart": "", "waitingSince": t, "updatedAt": t, "current": ""}],
        "log": [],
    }
    created, kept = [], []
    for name in FILES:
        dest = path(state_dir, name)
        rel = f"state/{name}.json"
        if force or not os.path.exists(dest):
            save(state_dir, name, defaults[name])
            created.append(rel)
        else:
            kept.append(rel)
    return created, kept


def cmd_init_store(a):
    repo_dir = a.dir
    if a.dashboard is not None:
        if not os.path.isfile(a.dashboard):
            raise Erro(f"dashboard file not found: {a.dashboard}")
        dash_src = a.dashboard
    else:
        sibling = os.path.join(os.path.dirname(os.path.abspath(__file__)), "index.html")
        dash_src = sibling if os.path.isfile(sibling) else None

    os.makedirs(repo_dir, exist_ok=True)
    for rel_dir in STORE_LAYOUT_DIRS:
        os.makedirs(os.path.join(repo_dir, rel_dir), exist_ok=True)

    created, kept = [], []

    for rel, data in (
        ("config/queue.json", STORE_DEFAULT_QUEUE_CONFIG),
        ("config/tools.json", STORE_DEFAULT_TOOLS_CONFIG),
    ):
        dest = os.path.join(repo_dir, rel)
        if a.force or not os.path.exists(dest):
            write_json_atomic(dest, data, indent=2)
            created.append(rel)
        else:
            kept.append(rel)

    st_created, st_kept = init_empty_state(os.path.join(repo_dir, "state"), force=a.force)
    created.extend(st_created)
    kept.extend(st_kept)

    for rel_dir in STORE_GITKEEP_DIRS:
        rel = f"{rel_dir}/.gitkeep"
        dest = os.path.join(repo_dir, rel)
        if a.force or not os.path.exists(dest):
            write_text_atomic(dest, "")
            created.append(rel)
        else:
            kept.append(rel)

    handoff_rel = "handoffs/supervisor.md"
    handoff_dest = os.path.join(repo_dir, handoff_rel)
    if a.force or not os.path.exists(handoff_dest):
        write_text_atomic(handoff_dest, SUPERVISOR_HANDOFF_TEMPLATE)
        created.append(handoff_rel)
    else:
        kept.append(handoff_rel)

    if dash_src is not None:
        dash_rel = "dashboard/index.html"
        dash_dest = os.path.join(repo_dir, dash_rel)
        should_copy = a.force or not os.path.exists(dash_dest)
        if not should_copy and getattr(a, "sync_dashboard", False):
            try:
                with open(dash_src, "rb") as f1, open(dash_dest, "rb") as f2:
                    should_copy = f1.read() != f2.read()
            except OSError:
                should_copy = True
        if should_copy:
            copy_file_atomic(dash_src, dash_dest)
            created.append(dash_rel)
        else:
            kept.append(dash_rel)

    wf_rel = ".github/workflows/reconcile.yml"
    wf_dest = os.path.join(repo_dir, wf_rel)
    should_write_wf = a.force or not os.path.exists(wf_dest)
    if not should_write_wf and getattr(a, "sync_workflow", False):
        try:
            with open(wf_dest, "rb") as f:
                should_write_wf = f.read() != STORE_RECONCILE_WORKFLOW.encode("utf-8")
        except OSError:
            should_write_wf = True
    if should_write_wf:
        write_text_atomic(wf_dest, STORE_RECONCILE_WORKFLOW)
        created.append(wf_rel)
    else:
        kept.append(wf_rel)

    c_str = ", ".join(created) if created else "none"
    k_str = ", ".join(kept) if kept else "none"
    print(f"store initialized: {repo_dir} (created: {c_str}; kept: {k_str})")
    return 0


def run_git(repo_dir, *args):
    try:
        return subprocess.run(
            ["git", "-C", repo_dir, *args],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as e:
        raise Erro(f"unable to run git: {e}")


def validate_git_ref_arg(flag_name, value):
    v = (value or "").strip()
    if not v or v.startswith("-") or any(ch.isspace() for ch in v):
        raise Erro(f"invalid {flag_name} value: {value!r}")
    return v


def ensure_git_repo(repo_dir):
    if not os.path.isdir(repo_dir):
        raise Erro(f"repository directory does not exist: {repo_dir}")
    res = run_git(repo_dir, "rev-parse", "--git-dir")
    if res.returncode != 0:
        raise Erro(f"not a git repository: {repo_dir}")


def git_short_head(repo_dir):
    res = run_git(repo_dir, "rev-parse", "--short", "HEAD")
    return res.stdout.strip() if res.returncode == 0 else ""


def git_ahead_count(repo_dir, remote, branch):
    head = run_git(repo_dir, "rev-parse", "--verify", "--quiet", "HEAD")
    if head.returncode != 0:
        return 0
    ref = f"refs/remotes/{remote}/{branch}"
    remote_ref = run_git(repo_dir, "rev-parse", "--verify", "--quiet", ref)
    if remote_ref.returncode != 0:
        return 1
    count = run_git(repo_dir, "rev-list", "--count", f"{ref}..HEAD")
    if count.returncode != 0:
        return 0
    try:
        return int(count.stdout.strip())
    except ValueError:
        return 0


def git_error_text(res):
    return (res.stderr or res.stdout or "").strip() or f"exit code {res.returncode}"


def is_non_fast_forward(err_text):
    lower = err_text.lower()
    return (
        "non-fast-forward" in lower
        or "fetch first" in lower
        or "[rejected]" in lower
        or "cannot lock ref" in lower
        or "failed to lock" in lower
    )


def ensure_on_store_branch(repo_dir, remote, branch, allowed_paths=()):
    """Puts the checkout on <branch>, created from <remote>/<branch> when missing.

    A cloud session clones the store on its own `ccr-*` branch; pulling or pushing there leaves
    that branch ahead of the remote and the session ends up pushing a copy of `main`. Tracked
    changes outside `allowed_paths` (the paths about to be pushed) stop the switch.
    """
    head = run_git(repo_dir, "symbolic-ref", "--short", "--quiet", "HEAD")
    if head.stdout.strip() == branch:
        return
    st = run_git(repo_dir, "status", "--porcelain", "--untracked-files=no")
    keep = [os.path.normpath(p) for p in allowed_paths]
    changed = [line[3:].split(" -> ")[-1] for line in st.stdout.splitlines()]
    stray = [c for c in changed if not any(c == k or c.startswith(k + "/") for k in keep)]
    if stray:
        raise Erro(f"checkout is not on '{branch}' and has uncommitted changes outside the paths to push ({', '.join(stray[:5])}); commit or stash them first")
    fetched = run_git(repo_dir, "fetch", "--quiet", remote, f"+refs/heads/{branch}:refs/remotes/{remote}/{branch}")
    if fetched.returncode != 0:
        raise Erro(f"git fetch failed ({remote}/{branch}): {git_error_text(fetched)}")
    local = run_git(repo_dir, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}")
    target = ["switch", "--quiet", branch] if local.returncode == 0 else ["switch", "--quiet", "-c", branch, "--no-track", f"{remote}/{branch}"]
    switched = run_git(repo_dir, *target)
    if switched.returncode != 0:
        raise Erro(f"git switch {branch} failed: {git_error_text(switched)}")


def cmd_pull(a):
    repo_dir = a.dir
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    ensure_git_repo(repo_dir)
    ensure_on_store_branch(repo_dir, remote, branch)
    before = git_short_head(repo_dir)
    fetched = run_git(repo_dir, "fetch", "--quiet", remote, branch)
    if fetched.returncode != 0:
        raise Erro(f"git fetch failed ({remote}/{branch}): {git_error_text(fetched)}")
    pulled = run_git(repo_dir, "pull", "--rebase", "--autostash", "--quiet", remote, branch)
    if pulled.returncode != 0:
        run_git(repo_dir, "rebase", "--abort")
        raise Erro(f"git pull --rebase failed ({remote}/{branch}): {git_error_text(pulled)}")
    after = git_short_head(repo_dir)
    if before and before == after:
        print(f"up-to-date: {after}")
    else:
        print(f"pulled: {before}..{after}" if before else f"pulled: {after}")
    return 0


def push_triggers_readme(norm_paths):
    """True when the pushed paths include `state` or `queues` (or any file inside them)."""
    return any(
        p in ("state", "queues")
        or p.startswith("state" + os.sep)
        or p.startswith("queues" + os.sep)
        for p in norm_paths
    )


def render_readme_for_push(repo_dir, raw_paths):
    """Renders README.md from state (as `render-md --out` does) when the push carries `state` or `queues`; returns the paths to stage.

    A new list comes back when it rendered (with README.md added unless listed), the same list when it did not.

    The text is built in memory first, so a render error stops the push before anything is written.
    """
    norm = [os.path.normpath(p) for p in raw_paths]
    state_dir = os.path.join(repo_dir, "state")
    if not os.path.isdir(state_dir) or not push_triggers_readme(norm):
        return raw_paths
    cfg = load_render_config(state_dir, None)
    q_errors = validate_queue_config(cfg, partial=True) if cfg else []
    if q_errors:
        raise Erro("invalid config/queue.json: " + "; ".join(f"{key} — {reason}" for key, reason in q_errors))
    readme_md = render_store_readme_markdown(state_dir, cfg, resolve_render_repo(None, cfg), tower=False)
    write_render_output(os.path.join(repo_dir, "README.md"), "README.md", readme_md)
    return [*raw_paths] if "README.md" in norm else [*raw_paths, "README.md"]


def rebase_for_push(repo_dir, remote, branch, readme_rendered):
    """`git pull --rebase`; with a rendered README, it is rendered again from the merged state (a conflict only in it is solved that way)."""
    rebased = run_git(repo_dir, "pull", "--rebase", "--autostash", "--quiet", remote, branch)
    try:
        while rebased.returncode != 0 and readme_rendered:
            if run_git(repo_dir, "diff", "--name-only", "--diff-filter=U").stdout.split() != ["README.md"]:
                break
            render_readme_for_push(repo_dir, ["state"])
            run_git(repo_dir, "add", "--", "README.md")
            rebased = run_git(repo_dir, "-c", "core.editor=true", "rebase", "--continue")
        if rebased.returncode == 0 and readme_rendered:
            render_readme_for_push(repo_dir, ["state"])
            run_git(repo_dir, "add", "--", "README.md")
            if run_git(repo_dir, "diff", "--cached", "--name-only").stdout.strip():
                run_git(repo_dir, "commit", "--quiet", "-m", "chore: render README.md", "--", "README.md")
    except Erro:
        run_git(repo_dir, "rebase", "--abort")
        return False
    if rebased.returncode != 0:
        run_git(repo_dir, "rebase", "--abort")
    return rebased.returncode == 0


def cmd_push(a):
    repo_dir = a.dir
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    retries = a.retries
    message = (a.message or "").strip()
    if not message:
        raise Erro("--message cannot be empty")
    if retries < 1:
        raise Erro("--retries must be an integer >= 1")
    raw_paths = [p.strip() for p in (a.paths or "").split(",") if p.strip()]
    if not raw_paths:
        raise Erro("--paths must specify at least one path")
    ensure_git_repo(repo_dir)
    ensure_on_store_branch(repo_dir, remote, branch, raw_paths)
    rendered_paths = render_readme_for_push(repo_dir, raw_paths)
    readme_rendered = rendered_paths is not raw_paths
    raw_paths = rendered_paths

    stage_paths = []
    for rel in raw_paths:
        full = os.path.join(repo_dir, rel)
        if os.path.exists(full):
            stage_paths.append(rel)
        else:
            tracked = run_git(repo_dir, "ls-files", "--error-unmatch", "--", rel)
            if tracked.returncode == 0:
                stage_paths.append(rel)

    has_staged = False
    if stage_paths:
        status = run_git(repo_dir, "status", "--porcelain", "--", *stage_paths)
        if status.returncode != 0:
            raise Erro(f"git status failed: {git_error_text(status)}")
        if status.stdout.strip():
            added = run_git(repo_dir, "add", "--", *stage_paths)
            if added.returncode != 0:
                raise Erro(f"git add failed: {git_error_text(added)}")
            staged = run_git(repo_dir, "diff", "--cached", "--name-only", "--", *stage_paths)
            if staged.returncode != 0:
                raise Erro(f"git diff --cached failed: {git_error_text(staged)}")
            has_staged = bool(staged.stdout.strip())

    if has_staged:
        committed = run_git(repo_dir, "commit", "--quiet", "-m", message, "--", *stage_paths)
        if committed.returncode != 0:
            raise Erro(f"git commit failed: {git_error_text(committed)}")
    elif git_ahead_count(repo_dir, remote, branch) == 0:
        print("nothing to push")
        return 0

    for attempt in range(1, retries + 1):
        pushed = run_git(repo_dir, "push", "--quiet", remote, f"HEAD:{branch}")
        if pushed.returncode == 0:
            sha = git_short_head(repo_dir)
            print(f"pushed: {sha} (attempts: {attempt})")
            return 0
        err_text = git_error_text(pushed)
        if not is_non_fast_forward(err_text):
            raise Erro(f"git push failed ({remote}/{branch}): {err_text}")
        if attempt == retries:
            print(f"push conflict after {attempt} attempts", file=sys.stderr)
            return 1
        if not rebase_for_push(repo_dir, remote, branch, readme_rendered):
            print(f"push conflict after {attempt} attempts", file=sys.stderr)
            return 1
    print(f"push conflict after {retries} attempts", file=sys.stderr)
    return 1


def validate_source_state(source_dir):
    if not os.path.isdir(source_dir):
        raise Erro(f"source directory does not exist: {source_dir}")
    datasets = {}
    for name in FILES:
        p = path(source_dir, name)
        if not os.path.isfile(p):
            raise Erro(f"missing source file: {p}")
        try:
            with open(p, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError) as e:
            raise Erro(f"invalid JSON in {p}: {e}")
        if not isinstance(data, list):
            raise Erro(f"expected a JSON list in {p}")
        datasets[name] = data
    if not datasets["meta"] or not isinstance(datasets["meta"][0], dict):
        raise Erro(f"source meta.json must be a non-empty list of objects: {path(source_dir, 'meta')}")
    return datasets


def check_target_queue_empty(state_dir, force):
    if force:
        return
    q_path = path(state_dir, "queue")
    if not os.path.exists(q_path):
        return
    try:
        with open(q_path, encoding="utf-8") as f:
            existing = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise Erro(f"unable to read target queue {q_path}: {e} (use --force to overwrite)")
    if not isinstance(existing, list):
        raise Erro(f"target store state/queue.json is not a list; use --force to overwrite")
    if len(existing) > 0:
        raise Erro(
            f"target store state/queue.json is not empty ({len(existing)} rows); use --force to overwrite"
        )


def cmd_migrate_store(a):
    datasets = validate_source_state(a.source)
    state_dir = os.path.join(a.dir, "state")
    if os.path.realpath(a.source) == os.path.realpath(state_dir):
        raise Erro("source directory cannot be the same as target state directory")
    os.makedirs(state_dir, exist_ok=True)
    check_target_queue_empty(state_dir, a.force)

    if a.mode == "import":
        needs_init = a.force or any(not os.path.exists(path(state_dir, n)) for n in FILES)
        if needs_init:
            init_empty_state(state_dir, force=True)
        return cmd_import(argparse.Namespace(dir=state_dir, old=a.source))

    queue_data = datasets["queue"]
    meta_data = datasets["meta"]
    log_data = datasets["log"]

    changed = [r["issue"] for r in queue_data if isinstance(r, dict) and convert_hold(r)]
    if changed:
        log_data.append({
            "at": now(),
            "text": "upgrade: " + ", ".join(
                f"{i} '{HOLD_EMPTY_QUEUE}' → exclusive=sim" for i in changed
            ),
        })
        meta_data[0]["updatedAt"] = now()
        for row in queue_data:
            if isinstance(row, dict):
                fill_phases(row)
        sync_delivery_steps(queue_data, meta_data[0])
        text, _, items, reasons, _ = slots_plan(queue_data, meta_data[0])
        meta_data[0]["vagas"] = text
        meta_data[0]["vagasItens"] = items
        meta_data[0]["grafoNos"], meta_data[0]["grafoSetas"] = queue_graph(queue_data, meta_data[0], reasons)
        update_canaries(queue_data, meta_data[0], log_data)
        meta_data[0]["uso"] = compute_uso(queue_data, meta_data[0])

    meta_data[0].pop("unpublished", None)
    meta_data[0].pop("publishing", None)
    for name, data in (("queue", queue_data), ("meta", meta_data), ("log", log_data)):
        save(state_dir, name, data)

    sessions = meta_data[0].get("sessions") or []
    rules = meta_data[0].get("rules") or []
    canaries = meta_data[0].get("canarios") or []
    print(
        f"migrated (copy): {len(queue_data)} rows, {len(sessions)} sessions, "
        f"{len(rules)} rules, {len(canaries)} canaries"
    )
    return 0


DEFAULT_TARGET_REPO = "fabianofranca/mapping"
DEFAULT_OWNER_LOGIN = "fabianofranca"
COMPLETED_MD_LIMIT = 20
RECENT_LOG_MD_LIMIT = 15
BRT_TZ = datetime.timezone(datetime.timedelta(hours=-3))
COMPLETED_MD_STATUS = (FINAL_STATUS[0], "recusada")

CONTROL_TOWER_COMMANDS = (
    ("`mesclar #<n>`", "Approve and execute merge for stage `#<n>`"),
    ("`ainda não #<n>`", "Defer or hold back merge for stage `#<n>`"),
    ("`mesclar=auto` / `mesclar=manual`", "Switch queue merge mode between automatic and manual"),
    ("`aprovar SUP-<k>` / `negar SUP-<k>`", "Approve or deny supervisor request `SUP-<k>`"),
    ("`segurar #<n>` / `seguir #<n>`", "Hold stage `#<n>` or resume its execution"),
    ("`reabrir #<n>` / `esperar #<n>`", "Reopen stage `#<n>` or keep waiting"),
    ("`soltar #<n>` / `refazer #<n>` / `tirar #<n>`", "Release dependencies, redo plan, or remove `#<n>`"),
    ("`ampliar #<n>` / `manter #<n>`", "Expand touched-files scope or keep existing scope on `#<n>`"),
    ("`pausa` / `continua`", "Pause new stage starts or resume normal scheduling"),
    ("`drene a fila` / `retomar fila`", "Drain active work without starting new stages or resume queue"),
    ("`fixar #<n> <tool>` / `liberar ferramenta #<n>`", "Pin stage `#<n>` to `<tool>` or clear tool pin"),
)


def md_escape(value):
    if value is None:
        return ""
    text = re.sub(r"[\r\n]+", " ", str(value)).strip()
    return (
        text.replace("\\", "\\\\")
        .replace("|", "\\|")
        .replace("[", "\\[")
        .replace("]", "\\]")
    )


def load_render_state(state_dir):
    if not os.path.isdir(state_dir):
        raise Erro(f"state directory does not exist: {state_dir}")
    datasets = {}
    for name in FILES:
        p = path(state_dir, name)
        if not os.path.isfile(p):
            raise Erro(f"missing state file: {p}")
        try:
            with open(p, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError) as e:
            raise Erro(f"invalid JSON in {p}: {e}")
        if not isinstance(data, list):
            raise Erro(f"expected a JSON list in {p}")
        datasets[name] = data
    meta_list = datasets["meta"]
    if meta_list and not isinstance(meta_list[0], dict):
        raise Erro(f"expected meta.json[0] to be an object in {path(state_dir, 'meta')}")
    q_rows = [r for r in datasets["queue"] if isinstance(r, dict)]
    meta_obj = meta_list[0] if meta_list else {}
    log_entries = [e for e in datasets["log"] if isinstance(e, dict)]
    return q_rows, meta_obj, log_entries


def find_store_root(start_dir):
    """Walks up from `start_dir` to the first folder containing `config/queue.json`, or returns None."""
    if not start_dir:
        return None
    cur = os.path.abspath(start_dir)
    while True:
        if os.path.isfile(os.path.join(cur, "config", "queue.json")):
            return cur
        parent = os.path.dirname(cur)
        if parent == cur:
            return None
        cur = parent


def load_render_config(state_dir, config_path):
    if config_path is not None:
        if not os.path.isfile(config_path):
            raise Erro(f"config file not found: {config_path}")
        target = config_path
    else:
        store_root = find_store_root(state_dir)
        if store_root is None:
            return {}
        target = os.path.join(store_root, "config", "queue.json")
    try:
        with open(target, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        raise Erro(f"invalid JSON in config file {target}: {e}")
    if not isinstance(data, dict):
        raise Erro(f"expected a JSON object in config file {target}")
    return data


def resolve_render_repo(cli_repo, cfg):
    raw = cli_repo if cli_repo is not None else (cfg.get("target_repo") or DEFAULT_TARGET_REPO)
    slug = str(raw or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", slug):
        raise Erro(f"invalid --repo value: {raw!r} (expected owner/repo)")
    return slug


def format_updated_at_md(raw):
    if not isinstance(raw, str) or not raw.strip():
        return "—"
    s = raw.strip()
    try:
        iso = s[:-1] + "+00:00" if s.endswith("Z") else s
        dt = datetime.datetime.fromisoformat(iso)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        dt_utc = dt.astimezone(datetime.timezone.utc)
        dt_brt = dt.astimezone(BRT_TZ)
        return (
            f"{dt_utc.strftime('%Y-%m-%d %H:%M UTC')} / "
            f"{dt_brt.strftime('%Y-%m-%d %H:%M BRT (UTC-3)')}"
        )
    except ValueError:
        return md_escape(s) or "—"


def format_issue_link(raw_issue, repo):
    if raw_issue is None:
        return "—"
    s = str(raw_issue).strip()
    if not s:
        return "—"
    m = re.fullmatch(r"#?([1-9][0-9]*)", s)
    if m:
        num = m.group(1)
        return f"[#{num}](https://github.com/{repo}/issues/{num})"
    return md_escape(s)


def format_pr_link(raw_pr, repo):
    if raw_pr is None or raw_pr is False or raw_pr == 0:
        return "—"
    s = str(raw_pr).strip()
    if not s or s == "0":
        return "—"
    if s.startswith(("http://", "https://")):
        safe_url = re.sub(r"[\s()<>]+", "", s)
        if not safe_url:
            return "—"
        m_url = re.search(r"/pull/([1-9][0-9]*)(?:[/?#].*)?$", safe_url)
        if m_url:
            return f"[#{m_url.group(1)}]({safe_url})"
        return f"[PR]({safe_url})"
    m = re.fullmatch(r"(?:PR\s*)?#?([1-9][0-9]*)", s, flags=re.IGNORECASE)
    if m:
        num = m.group(1)
        return f"[#{num}](https://github.com/{repo}/pull/{num})"
    return md_escape(s)


def format_slots_md(q_rows, meta, cfg):
    vagas_itens = meta.get("vagasItens")
    if isinstance(vagas_itens, list) and vagas_itens:
        first = str(vagas_itens[0] or "").strip()
        if first:
            return md_escape(first)
    vagas_str = meta.get("vagas")
    if isinstance(vagas_str, str) and vagas_str.strip():
        head = vagas_str.split(" · ")[0].strip()
        if head:
            return md_escape(head)
    for source in (meta, cfg):
        par = source.get("paralelo")
        if isinstance(par, int) and not isinstance(par, bool) and par > 0:
            busy = sum(1 for r in q_rows if takes_slot(r))
            return f"Vagas {busy}/{par}"
    return "—"


def format_total_cost_md(meta):
    sessions = meta.get("sessions")
    if not isinstance(sessions, list):
        return "—"
    es = [e for e in sessions if isinstance(e, dict) and isinstance(e.get("cost"), dict)]
    if not es:
        return "—"
    total = sum(usd_of(e) for e in es)
    noun = "session" if len(es) == 1 else "sessions"
    return f"{money(total)} in {len(es)} {noun}"


def issue_cost_map(meta):
    totals = {}
    sessions = meta.get("sessions")
    if not isinstance(sessions, list):
        return totals
    for e in sessions:
        if not isinstance(e, dict) or not isinstance(e.get("cost"), dict):
            continue
        iss = str(e.get("issue") or "").strip()
        if iss:
            totals[iss] = totals.get(iss, 0.0) + usd_of(e)
    return totals


def format_phases_md(row):
    """`<done>/<total>`, plus ` (open: P2, P3)` when the row has open phases (decision 10 of #3536)."""
    cell = format_phases_count_md(row)
    raw = row.get("phases")
    open_codes = row_open_phases(row) if isinstance(raw, str) else []
    out_codes = [c for c, st in parse_row_phases(raw) if st == "out"] if isinstance(raw, str) else []  # out of the delivery: not merged (decision 11 of #4639)
    notes = [f"{label}: {', '.join(codes)}" for label, codes in (("open", open_codes), ("out", out_codes)) if codes]
    return f"{cell} ({'; '.join(notes)})" if notes and cell != "—" else cell


def format_phases_count_md(row):
    total = row.get("phasesTotal")
    done = row.get("phasesDone")
    if isinstance(total, int) and not isinstance(total, bool) and total > 0:
        ok_num = done if isinstance(done, int) and not isinstance(done, bool) else 0
        return f"{ok_num}/{total}"
    raw_phases = row.get("phases")
    if isinstance(raw_phases, str) and raw_phases.strip():
        parts = [p.strip() for p in raw_phases.split("|") if p.strip()]
        if parts:
            ok_num = sum(1 for p in parts if p.endswith(":ok"))
            return f"{ok_num}/{len(parts)}"
    if isinstance(raw_phases, list) and raw_phases:
        ok_num = sum(
            1 for item in raw_phases
            if (isinstance(item, dict) and item.get("state") == "ok")
            or (isinstance(item, str) and item.endswith(":ok"))
        )
        return f"{ok_num}/{len(raw_phases)}"
    return "—"


def build_blocker_maps(meta):
    grafo_by_issue = {}
    for node in meta.get("grafoNos") or []:
        if isinstance(node, dict):
            iss = str(node.get("issue") or "").strip()
            motivo = str(node.get("motivo") or "").strip()
            if iss and motivo:
                grafo_by_issue[iss] = motivo
    vagas_by_issue = {}
    for item in meta.get("vagasItens") or []:
        if isinstance(item, str):
            m = re.match(r"^(#[1-9][0-9]*)\s+(.+)$", item.strip())
            if m:
                vagas_by_issue[m.group(1)] = m.group(2).strip()
    return grafo_by_issue, vagas_by_issue


def format_row_blocker_md(row, grafo_by_issue, vagas_by_issue):
    iss = str(row.get("issue") or "").strip()
    cedo = str(row.get("cedo") or "").strip()
    for candidate in (
        grafo_by_issue.get(iss),
        vagas_by_issue.get(iss),
        row.get("wait"),
        row.get("hold"),
        row.get("step"),
        f"early: {cedo}" if cedo else "",
    ):
        if isinstance(candidate, str) and candidate.strip():
            return md_escape(candidate)
    return "—"


def safe_holder_outcome(holder_issue, by_issue, merged_set):
    if holder_issue in merged_set:
        return "merged"
    row = by_issue.get(holder_issue)
    if row is None:
        return "not in queue"
    st = row.get("status")
    if st == FINAL_STATUS[0]:
        return "merged"
    if st in ("falhou", "recusada"):
        return st
    return None


def render_attention_section(q_rows, meta, repo, cfg=None):
    bullets = []
    for r in q_rows:
        if r.get("status") != "esperando dono":
            continue
        wait_text = str(r.get("wait") or "")
        is_merge_ask = wait_text.startswith(MERGE_ASK_PREFIX)
        is_pr_ready = (
            not r.get("child")
            and bool(str(r.get("pr") or "").strip())
            and not wait_text.startswith(OWNER_WAIT_PREFIX)
        )
        if not (is_merge_ask or is_pr_ready):
            continue
        raw_pr = r.get("pr")
        if not str(raw_pr or "").strip() and is_merge_ask:
            tail = wait_text[len(MERGE_ASK_PREFIX):].strip()
            m_tail = re.match(r"(?:PR\s*)?#?([1-9][0-9]*)\b", tail, flags=re.IGNORECASE)
            raw_pr = m_tail.group(1) if m_tail else tail
        issue_link = format_issue_link(r.get("issue"), repo)
        title = md_escape(r.get("title")) or "—"
        pr_link = format_pr_link(raw_pr, repo)
        pr_suffix = f" (PR {pr_link})" if pr_link != "—" else ""
        bullets.append(f"- **Pending merge:** {issue_link} — {title}{pr_suffix}")

    for p in meta.get("perguntas") or []:
        if not isinstance(p, dict):
            continue
        issue_link = format_issue_link(p.get("issue"), repo)
        verbo = md_escape(p.get("verbo")) or "question"
        texto = md_escape(p.get("texto")) or "—"
        bullets.append(f"- **Owner question:** {issue_link} ({verbo}) — {texto}")

    for req in meta.get("requests") or []:
        if not isinstance(req, dict) or req.get("estado") not in REQUEST_OPEN_STATES:
            continue
        rid = md_escape(req.get("id")) or "?"
        tipo = md_escape(req.get("tipo"))
        estado = md_escape(req.get("estado")) or "—"
        pedido = md_escape(req.get("pedido")) or "—"
        tag = f"type {tipo}, {estado}" if tipo else estado
        bullets.append(f"- **Supervisor request:** **{rid}** ({tag}) — {pedido}")

    merged_raw = meta.get("merged")
    merged_set = {str(x).strip() for x in merged_raw} if isinstance(merged_raw, list) else set()
    by_issue = {
        str(r.get("issue") or "").strip(): r
        for r in q_rows
        if str(r.get("issue") or "").strip()
    }
    for r in q_rows:
        if r.get("status") != "esperando entrega":
            continue
        holders = str(r.get("cedo") or "").split()
        if not holders:
            continue
        outcomes = [safe_holder_outcome(h, by_issue, merged_set) for h in holders]
        if all(outcomes):
            issue_link = format_issue_link(r.get("issue"), repo)
            title = md_escape(r.get("title")) or "—"
            resolved = ", ".join(
                f"{format_issue_link(h, repo)} ({md_escape(o)})"
                for h, o in zip(holders, outcomes)
            )
            bullets.append(f"- **Ready to sync:** {issue_link} — {title} — holders: {resolved}")

    holds = quota_holds(meta, max_sessions_of(cfg), sessions_in_use(q_rows), stage_hold_of(cfg))
    if holds:
        bullets.append(f"- **Quota hold:** {md_escape(quota_hold_text(holds))}")

    if not bullets:
        return []
    return ["## Needs Owner Attention", "", *bullets, ""]


def md_time(iso):
    try:
        return datetime.datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError):
        return None


def md_age(iso, ref):
    """`40m`, `5h 12m` or `1d 3h` since `iso` (zero when negative); None when `iso` is not a time."""
    t = md_time(iso)
    m = max(0, int((ref - t).total_seconds() // 60)) if t else None
    if m is None or m < 60:
        return None if m is None else f"{m}m"
    return f"{m // 1440}d {m % 1440 // 60}h" if m >= 1440 else f"{m // 60}h {m % 60}m"


def format_running_md(r, ref):
    """`Running for` cell: since `started`, plus the current step's age from `childAt` when there is a child."""
    age = md_age(r.get("started"), ref)
    step = md_age(r.get("childAt"), ref) if r.get("child") else None
    return "—" if not age else f"{age} (step {step})" if step else age


def render_active_section(q_rows, meta, repo):
    active = [
        (idx, r) for idx, r in enumerate(q_rows)
        if r.get("status") not in COMPLETED_MD_STATUS
    ]
    lines = ["## Active & Waiting Queue", ""]
    if not active:
        lines.extend(["_No active or waiting items._", ""])
        return lines

    def active_sort_key(pair):
        idx, r = pair
        st = r.get("status")
        started_bucket = 0 if (
            st in ("em andamento", "esperando dono", "esperando entrega", "falhou")
            or bool(str(r.get("started") or "").strip())
        ) else 1
        ord_val = r.get("order")
        ord_num = ord_val if isinstance(ord_val, int) and not isinstance(ord_val, bool) else 10**9
        return (started_bucket, ord_num, idx)

    active.sort(key=active_sort_key)
    grafo_by_issue, vagas_by_issue = build_blocker_maps(meta)
    ref = md_time(meta.get("updatedAt")) or md_time(now())  # the README header's `Updated:` moment
    lines.extend([
        "| Issue | Title | Status | Running for | Phases | PR | Blocker / Reason |",
        "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |",
    ])
    for _, r in active:
        issue_cell = format_issue_link(r.get("issue"), repo)
        title_cell = md_escape(r.get("title")) or "—"
        st_raw = md_escape(r.get("status")) or "—"
        stage_raw = md_escape(r.get("stage"))
        status_cell = f"{st_raw} ({stage_raw})" if stage_raw else st_raw
        phases_cell = format_phases_md(r)
        pr_cell = format_pr_link(r.get("pr"), repo)
        blocker_cell = format_row_blocker_md(r, grafo_by_issue, vagas_by_issue)
        lines.append(
            f"| {issue_cell} | {title_cell} | {status_cell} | {format_running_md(r, ref)} | {phases_cell} | {pr_cell} | {blocker_cell} |"
        )
    lines.append("")
    return lines


def render_completed_section(q_rows, meta, repo):
    done = [
        (idx, r) for idx, r in enumerate(q_rows)
        if r.get("status") in COMPLETED_MD_STATUS
    ]
    total_done = len(done)

    def done_sort_key(pair):
        idx, r = pair
        ended_str = str(r.get("ended") or "")
        ord_val = r.get("order")
        ord_num = ord_val if isinstance(ord_val, int) and not isinstance(ord_val, bool) else -1
        return (ended_str, ord_num, idx)

    done.sort(key=done_sort_key, reverse=True)
    shown = [r for _, r in done[:COMPLETED_MD_LIMIT]]
    costs_by_issue = issue_cost_map(meta)

    lines = ["<details>", f"<summary>Completed ({total_done})</summary>", ""]
    if not shown:
        lines.extend(["_No completed items._", "", "</details>", ""])
        return lines

    if total_done > COMPLETED_MD_LIMIT:
        lines.extend([
            f"_Showing {len(shown)} most recent of {total_done} completed items._",
            "",
        ])

    lines.extend([
        "| Issue | Title | Status / Kind | PR | Cost |",
        "| :--- | :--- | :--- | :--- | :--- |",
    ])
    for r in shown:
        issue_raw = str(r.get("issue") or "").strip()
        issue_cell = format_issue_link(issue_raw, repo)
        title_cell = md_escape(r.get("title")) or "—"
        st_part = md_escape(r.get("status"))
        kind_part = md_escape(r.get("kind"))
        if st_part and kind_part:
            status_kind_cell = f"{st_part} / {kind_part}"
        else:
            status_kind_cell = st_part or kind_part or "—"
        pr_cell = format_pr_link(r.get("pr"), repo)
        if issue_raw and issue_raw in costs_by_issue:
            cost_cell = money(costs_by_issue[issue_raw])
        elif isinstance(r.get("cost"), (int, float)) and not isinstance(r.get("cost"), bool):
            cost_cell = money(r["cost"])
        else:
            cost_cell = "—"
        lines.append(
            f"| {issue_cell} | {title_cell} | {status_kind_cell} | {pr_cell} | {cost_cell} |"
        )
    lines.extend(["", "</details>", ""])
    return lines


def collapsible_section(title, body_lines):
    """Wraps README body lines in `<details>`; the blank lines around the body keep Markdown rendering on GitHub."""
    body = list(body_lines)
    while body and body[-1] == "":
        body.pop()
    return ["<details>", f"<summary>{title}</summary>", "", *body, "", "</details>", ""]


def render_rules_and_canaries_sections(meta):
    return render_rules_section(meta) + render_canaries_section(meta)


def render_rules_section(meta):
    lines = []
    raw_rules = meta.get("rules")
    active = [
        r for r in (raw_rules if isinstance(raw_rules, list) else [])
        if isinstance(r, dict) and not r.get("endedAt")
    ]
    if not active:
        lines.append("—")
    else:
        for r in active:
            rid = md_escape(r.get("id")) or "?"
            origin = md_escape(r.get("origem")) or "—"
            texto = md_escape(r.get("texto")) or "—"
            saida = md_escape(r.get("saida"))
            exit_suffix = f" _(exit: {saida})_" if saida else ""
            lines.append(f"- **{rid}** ({origin}): {texto}{exit_suffix}")
    return collapsible_section(f"Rules in Force ({len(active)})", lines)


def render_canaries_section(meta):
    lines = []
    raw_canaries = meta.get("canarios")
    canaries = [
        c for c in (raw_canaries if isinstance(raw_canaries, list) else [])
        if isinstance(c, dict)
    ]
    if not canaries:
        lines.append("—")
    else:
        for c in canaries:
            cid = md_escape(c.get("id")) or "?"
            role = md_escape(c.get("papel")) or "—"
            src = md_escape(c.get("de")) or "—"
            target_parts = [str(x).strip() for x in (c.get("modelo"), c.get("esforco")) if x]
            target = md_escape(" ".join(target_parts)) if target_parts else "—"
            counted = c.get("contadas", 0)
            n_total = c.get("n", "?")
            raw_rew = c.get("retrabalhos")
            if isinstance(raw_rew, list):
                reworks = len(raw_rew)
            elif isinstance(raw_rew, int) and not isinstance(raw_rew, bool):
                reworks = raw_rew
            else:
                reworks = 0
            volta = c.get("volta", "?")
            state = md_escape(c.get("estado")) or "—"
            resumo = c.get("resumo") if isinstance(c.get("resumo"), dict) else {}
            verdict = md_escape(resumo.get("veredito") or c.get("veredito")) or "—"
            motivo = md_escape(c.get("motivo"))
            note = f", note: {motivo}" if motivo else ""
            lines.append(
                f"- **{cid}** ({role}: {src} -> {target}) — {counted}/{n_total}, "
                f"reworks {reworks}/{volta}, state: {state}, verdict: **{verdict}**{note}"
            )
    return collapsible_section(f"Canaries ({len(canaries)})", lines)


def render_recent_log_section(log_entries):
    lines = []
    recent = list(reversed(log_entries[-RECENT_LOG_MD_LIMIT:]))
    if not recent:
        lines.append("—")
    for entry in recent:
        raw_at = str(entry.get("at") or "").replace("`", "").strip()
        at_text = md_escape(raw_at) or "—"
        body_text = md_escape(entry.get("text")) or "—"
        lines.append(f"- `{at_text}` — {body_text}")
    return collapsible_section(f"Recent Log ({len(recent)})", lines)


def render_owner_commands_section(cfg):
    raw_owner = str(cfg.get("owner_login") or "").strip() or DEFAULT_OWNER_LOGIN
    safe_owner = md_escape(raw_owner).replace("`", "") or DEFAULT_OWNER_LOGIN
    lines = [
        f"> **Governance:** Commands posted on this Control Tower issue are accepted strictly from `@{safe_owner}` (`owner_login`). Comments from any other GitHub user are ignored.",
        "",
        "| Command | Action |",
        "| :--- | :--- |",
    ]
    for cmd_syntax, desc in CONTROL_TOWER_COMMANDS:
        lines.append(f"| {cmd_syntax} | {desc} |")
    return collapsible_section("Owner Commands", lines)


def five_hour_indicator(q_rows, meta):
    """The `> ⏳ **Waiting for the 5-hour window** …` line, or None (decision 8 of #4514): a `five_hour` hold in force, or a quota pause
    that ends within 5 hours; the time is the latest of those ends, the tail counts the pauses."""
    fmt = "%Y-%m-%dT%H:%M:%SZ"
    ends = []
    q = meta.get("quota") or {}
    t = (q.get("types") or {}).get("five_hour")
    if t and "five_hour" not in quota_stale(q, quota_coordinator(meta)) and quota_type_hold("five_hour", t):
        ends.append(t["resetsAt"])
    now_iso = now()
    limit = (datetime.datetime.strptime(now_iso, fmt) + QUOTA_FIVE_HOURS).strftime(fmt)
    pauses = [u for u in (r["wait"][len(QUOTA_WAIT_PREFIX):].strip() for r in q_rows if is_quota_wait(r)) if now_iso < u <= limit]
    ends += pauses
    if not ends:
        return None
    tail = "" if not pauses else f"; {len(pauses)} session{'' if len(pauses) == 1 else 's'} paused"
    return f"> ⏳ **Waiting for the 5-hour window** — resumes at {quota_time(max(ends))}{tail}"


def render_queue_body_lines(q_rows, meta, log_entries, cfg, repo):
    current_text = md_escape(meta.get("current")) or "—"
    slots_text = format_slots_md(q_rows, meta, cfg)
    raw_meta_mode = str(meta.get("mergeMode") or "").strip().lower()
    if raw_meta_mode in ("auto", "manual"):
        merge_mode = raw_meta_mode
    else:
        raw_auto = cfg.get("auto_merge")
        is_auto = raw_auto is True or str(raw_auto or "").strip().lower() == "auto"
        merge_mode = "auto" if is_auto else "manual"
    cost_text = format_total_cost_md(meta)
    updated_text = format_updated_at_md(meta.get("updatedAt"))

    indicator = five_hour_indicator(q_rows, meta)
    lines = ([indicator, ""] if indicator else []) + [
        f"- **Status:** {current_text}",
        f"- **Slots:** {slots_text}",
        f"- **Merge mode:** `{merge_mode}`",
        f"- **Total cost:** {cost_text}",
        f"- **Updated:** {updated_text}",
        "",
    ]
    lines.extend(render_attention_section(q_rows, meta, repo, cfg))
    lines.extend(render_active_section(q_rows, meta, repo))
    lines.extend(render_completed_section(q_rows, meta, repo))
    lines.extend(render_rules_and_canaries_sections(meta))
    lines.extend(render_recent_log_section(log_entries))
    return lines


def render_queue_markdown(q_rows, meta, log_entries, cfg, repo, tower=False):
    heading = "# Development Queue — Control Tower" if tower else "# Development Queue"
    lines = [heading, ""]
    lines.extend(render_queue_body_lines(q_rows, meta, log_entries, cfg, repo))
    if tower:
        lines.extend(render_owner_commands_section(cfg))
    return "\n".join(lines).rstrip() + "\n"


def demote_markdown_headings(lines):
    """Shifts markdown headings (`## ` .. `##### `) one level down for per-queue README sections."""
    return [f"#{line}" if re.match(r"^#{2,5} ", line) else line for line in lines]


def render_multi_queue_markdown(store_root, queues, cfg, repo):
    """Renders `# Development Queue` with one `## Queue <label> (<key>, @<login>)` section per queue."""
    lines = ["# Development Queue", ""]
    for key in ordered_queue_keys(queues):
        entry = queues[key]
        q_state_dir = os.path.join(store_root, entry["folder"])
        q_rows, meta, log_entries = load_render_state(q_state_dir)
        lines.append(f"## Queue {entry['label']} ({key}, @{entry['owner_login']})")
        lines.append("")
        lines.extend(demote_markdown_headings(render_queue_body_lines(q_rows, meta, log_entries, cfg, repo)))
    return "\n".join(lines).rstrip() + "\n"


def render_reservations_section(store_root, queues, current_now):
    """Renders the README collapsed `Reservations` section, or returns [] when no reservation exists (decision 21)."""
    items = list_reservations(store_root)
    if not items:
        return []
    lines = [
        "| Stage | Queue | Owner | Status | Until |",
        "| :--- | :--- | :--- | :--- | :--- |",
    ]
    for res in items:
        q_key = res["queue"]
        q_entry = queues.get(q_key)
        label = md_escape(queue_label_for(queues, q_key))
        login = md_escape(res.get("owner_login") or (q_entry or {}).get("owner_login", ""))
        state = reservation_status(res, find_queue_row(store_root, q_entry, res["issue"]), current_now)
        until = format_hhmm(res["expires_at"])
        lines.append(f"| {res['issue']} | {label} | @{login} | {state} | `{until}Z` |")
    return collapsible_section(f"Reservations ({len(items)})", lines)


def render_store_readme_markdown(state_dir, cfg, repo, tower=False):
    """Renders README (multi-queue when the store registry has >= 2 queues, byte-identical otherwise) or Control Tower."""
    if not tower:
        store_root = find_store_root(state_dir)
        if store_root is not None:
            queues, has_registry = load_store_queues(store_root, cfg)
            if has_registry and len(queues) >= 2:
                base = render_multi_queue_markdown(store_root, queues, cfg, repo)
            else:
                q_rows, meta, log_entries = load_render_state(state_dir)
                base = render_queue_markdown(q_rows, meta, log_entries, cfg, repo, tower=False)
            res_lines = render_reservations_section(store_root, queues, now())
            return (base + "\n" + "\n".join(res_lines).rstrip() + "\n") if res_lines else base
    q_rows, meta, log_entries = load_render_state(state_dir)
    return render_queue_markdown(q_rows, meta, log_entries, cfg, repo, tower=tower)


def write_render_output(dest, flag_name, content):
    if not str(dest or "").strip():
        raise Erro(f"{flag_name} path cannot be empty")
    try:
        write_text_atomic(dest, content)
    except OSError as e:
        raise Erro(f"unable to write {dest}: {e}")


def cmd_render_md(a):
    cfg = load_render_config(a.dir, a.config)
    if cfg:
        q_errors = validate_queue_config(cfg, partial=True)
        if q_errors:
            for key, reason in q_errors:
                print(f"invalid: config/queue.json: {key} — {reason}")
            return 1
    repo = resolve_render_repo(a.repo, cfg)
    if a.out is None and a.tower is None:
        sys.stdout.write(render_store_readme_markdown(a.dir, cfg, repo, tower=False))
        return 0
    if a.out is not None and a.tower is not None:
        if os.path.abspath(a.out) == os.path.abspath(a.tower):
            raise Erro("--out and --tower cannot point to the same file")
    if a.out is not None:
        readme_md = render_store_readme_markdown(a.dir, cfg, repo, tower=False)
        write_render_output(a.out, "--out", readme_md)
    if a.tower is not None:
        tower_md = render_store_readme_markdown(a.dir, cfg, repo, tower=True)
        write_render_output(a.tower, "--tower", tower_md)
    return 0


# --- Multi-agent job board: config validation & job derivation (stage #3403) ---

JOB_KINDS = (
    "epic_init",
    "phase",
    "fix",
    "sync_main",
    "tester",
    "retest",
    "closing",
    "via_rapida",
    "code_review",
)
MODEL_TIERS = ("lite", "fast", "standard", "reasoning")
TOOL_CAPABILITIES = ("code", "browser-xvfb", "claude-design", "spawn-children")
ROUTING_MODES = ("only", "prefer")
TOOL_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
CONTEXT_MODES = ("tokens", "budget")
BUDGET_KEYS = ("max_jobs_per_session", "max_session_hours", "phase_soft_minutes", "max_local_gate_cycles", "max_ci_fix_commits", "tester_batch_steps")
TOKEN_KEYS = ("coordinator_pct_limit", "phase_soft_tokens", "phase_hard_tokens", "tester_soft_tokens")
RUNNER_REQUIRED = ("environment", "source_repo", "script")
QUOTA_BUCKET_KEYS = ("q5h", "qweek")
SOURCE_REPO_RE = re.compile(r"^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")
HIGH_OR_ABOVE_EFFORTS = ("high", "xhigh", "max")
DS_NO_PENDING_RE = re.compile(
    r"^(?:\*\*)?(?:[A-Za-z][A-Za-z0-9_-]*\s*:\s*(?:\*\*\s*)?|\*\*\s*)?(?:nenhum[ao]?|none|nothing|n/a|sem\s+pend[e\u00ea]ncias?|sem\s+impacto)(?:[\s.,;:(].*)?$",
    re.IGNORECASE,
)

JOB_KIND_SPEC = {
    "epic_init": ("fast", "medium", ["code"]),
    "phase": ("standard", "medium", ["code"]),
    "fix": ("standard", "medium", ["code"]),
    "sync_main": ("standard", "medium", ["code"]),
    "tester": ("fast", "medium", ["code", "browser-xvfb"]),
    "retest": ("fast", "medium", ["code", "browser-xvfb"]),
    "closing": ("standard", "medium", ["code"]),
    "via_rapida": ("standard", "high", ["code"]),
    "code_review": ("standard", "high", ["code"]),
}


def is_plain_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_pos_int_keys(cfg, keys, optional, errors):
    for key in keys:
        if optional and key not in cfg:
            continue
        val = cfg.get(key)
        if not (is_plain_int(val) and val >= 1):
            errors.append((key, "must be an integer >= 1"))


def validate_queue_config(cfg, partial=False):
    errors = []
    if not isinstance(cfg, dict):
        return [("root", "must be a JSON object")]
    validate_pos_int_keys(cfg, ("paralelo", "default_lease_ttl_minutes", "tester_lease_ttl_minutes"), partial, errors)
    validate_pos_int_keys(cfg, ("max_attempts", "max_sessions", "stage_reservation_ttl_hours"), True, errors)
    if "quota_stage_hold" in cfg and not isinstance(cfg["quota_stage_hold"], bool):
        errors.append(("quota_stage_hold", "must be a boolean"))
    if "job_board" in cfg and cfg["job_board"] not in ("on", "off"):
        errors.append(("job_board", "must be 'on' or 'off'"))
    if (not partial or "escalate_tier_on_retry" in cfg) and not isinstance(cfg.get("escalate_tier_on_retry"), bool):
        errors.append(("escalate_tier_on_retry", "must be a boolean"))
    return errors


def validate_tool_routing(prefix, routing):
    errors = []
    if not isinstance(routing, dict):
        return [(f"{prefix}.routing", "must be a JSON object")]
    mode = routing.get("mode", "prefer")
    if mode not in ROUTING_MODES:
        errors.append((f"{prefix}.routing.mode", "must be 'only' or 'prefer'"))
    list_checks = (
        ("issue_kinds", KINDS),
        ("job_kinds", JOB_KINDS),
        ("efforts", EFFORTS),
        ("severities", SEVERITIES),
    )
    for key, allowed in list_checks:
        if key not in routing:
            continue
        val = routing[key]
        if not isinstance(val, list) or not all(isinstance(x, str) for x in val):
            errors.append((f"{prefix}.routing.{key}", "must be a list of strings"))
            continue
        bad = [x for x in val if x not in allowed]
        if bad:
            errors.append((f"{prefix}.routing.{key}", "unknown values: " + ", ".join(bad)))
    return errors


def validate_context_control(prefix, cc):
    """`context_control` (decision 13 of #3404): `mode` is required; the other keys are integers >= 1 and depend on the mode."""
    path = f"{prefix}.context_control"
    if not isinstance(cc, dict):
        return [(path, "must be a JSON object")]
    mode = cc.get("mode")
    if mode not in CONTEXT_MODES:
        return [(f"{path}.mode", "must be 'tokens' or 'budget'")]
    allowed = BUDGET_KEYS if mode == "budget" else TOKEN_KEYS
    errors = []
    for key, val in cc.items():
        if key == "mode":
            continue
        if key not in allowed:
            errors.append((f"{path}.{key}", f"unknown key for mode '{mode}'"))
        elif not (is_plain_int(val) and val >= 1):
            errors.append((f"{path}.{key}", "must be an integer >= 1"))
    return errors


def non_empty_string(value):
    return isinstance(value, str) and bool(value.strip())


def validate_runner(prefix, runner):
    """`runner` (decision 17 of #3404): the environment, the source repository and the private script, plus optional quota bucket ids."""
    path = f"{prefix}.runner"
    if not isinstance(runner, dict):
        return [(path, "must be a JSON object")]
    errors = []
    for key in RUNNER_REQUIRED:
        if not non_empty_string(runner.get(key)):
            errors.append((f"{path}.{key}", "must be a non-empty string"))
    repo = runner.get("source_repo")
    if non_empty_string(repo) and not SOURCE_REPO_RE.fullmatch(repo.strip()):
        errors.append((f"{path}.source_repo", "must look like owner/repo"))
    script = runner.get("script")
    if non_empty_string(script):
        parts = script.strip().replace("\\", "/").split("/")
        if script.strip().startswith("/") or ".." in parts:
            errors.append((f"{path}.script", "must be a relative path without '..'"))
    if "quota_buckets" in runner:
        buckets = runner["quota_buckets"]
        if not isinstance(buckets, dict):
            errors.append((f"{path}.quota_buckets", "must be a JSON object"))
        else:
            for key, val in buckets.items():
                if key not in QUOTA_BUCKET_KEYS:
                    errors.append((f"{path}.quota_buckets.{key}", "unknown bucket (only q5h and qweek)"))
                elif not non_empty_string(val):
                    errors.append((f"{path}.quota_buckets.{key}", "must be a non-empty string"))
    return errors


def validate_tools_config(cfg):
    errors = []
    if not isinstance(cfg, dict):
        return [("root", "must be a JSON object")]
    tools = cfg.get("tools")
    if not isinstance(tools, dict):
        return [("tools", "must be a JSON object")]
    for tool_id, entry in tools.items():
        prefix = f"tools.{tool_id}"
        if not (isinstance(tool_id, str) and TOOL_ID_RE.fullmatch(tool_id)):
            errors.append((prefix, "tool id must match ^[a-z0-9][a-z0-9-]{0,39}$"))
        if not isinstance(entry, dict):
            errors.append((prefix, "must be a JSON object"))
            continue
        max_slots = entry.get("max_slots")
        if not (is_plain_int(max_slots) and max_slots >= 0):
            errors.append((f"{prefix}.max_slots", "must be an integer >= 0"))
        caps = entry.get("capabilities")
        if not isinstance(caps, list) or not all(isinstance(x, str) for x in caps):
            errors.append((f"{prefix}.capabilities", "must be a list of strings"))
        else:
            bad_caps = [x for x in caps if x not in TOOL_CAPABILITIES]
            if bad_caps:
                errors.append((f"{prefix}.capabilities", "unknown capabilities: " + ", ".join(bad_caps)))

        valid_tiers = set()
        if "tiers" in entry:
            tiers = entry["tiers"]
            if not isinstance(tiers, list) or not all(isinstance(x, str) for x in tiers):
                errors.append((f"{prefix}.tiers", "must be a list of strings"))
            else:
                bad_tiers = [x for x in tiers if x not in MODEL_TIERS]
                if bad_tiers:
                    errors.append((f"{prefix}.tiers", "unknown tiers: " + ", ".join(bad_tiers)))
                valid_tiers.update(x for x in tiers if x in MODEL_TIERS)
        if "tier_map" in entry:
            tmap = entry["tier_map"]
            if not isinstance(tmap, dict):
                errors.append((f"{prefix}.tier_map", "must be a JSON object"))
            else:
                for tier_key, spec in tmap.items():
                    if tier_key not in MODEL_TIERS:
                        errors.append((f"{prefix}.tier_map", f"unknown tier '{tier_key}'"))
                    else:
                        valid_tiers.add(tier_key)
                    if not isinstance(spec, dict):
                        errors.append((f"{prefix}.tier_map.{tier_key}", "must be a JSON object"))
                        continue
                    model = spec.get("model")
                    if not (isinstance(model, str) and model.strip()):
                        errors.append((f"{prefix}.tier_map.{tier_key}.model", "must be a non-empty string"))
                    if "effort" in spec and spec["effort"] not in EFFORTS:
                        errors.append((f"{prefix}.tier_map.{tier_key}.effort", "unknown effort"))
        if not valid_tiers:
            errors.append((prefix, "must declare at least one valid tier in tiers or tier_map"))
        if "routing" in entry:
            errors.extend(validate_tool_routing(prefix, entry["routing"]))
        if "context_control" in entry:
            errors.extend(validate_context_control(prefix, entry["context_control"]))
        if "lease_ttl_minutes" in entry:
            ttl = entry["lease_ttl_minutes"]
            if not (is_plain_int(ttl) and ttl >= 1):
                errors.append((f"{prefix}.lease_ttl_minutes", "must be an integer >= 1"))
        if "runner" in entry:
            errors.extend(validate_runner(prefix, entry["runner"]))
    return errors


QUEUE_KEY_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,39}$")
QUEUE_LABEL_RE = re.compile(r"^[a-z0-9][a-z0-9 ._-]{0,29}$")
DEFAULT_QUEUE_KEY = "default"
DEFAULT_QUEUE_LABEL = "default"
DEFAULT_QUEUE_FOLDER = "state"
MIN_LOCK_TTL_MINUTES = 30
DEFAULT_LOCK_TTL_MINUTES = 150


def validate_queue_folder(prefix, key, entry, expected_owner):
    """Validates `folder` (and default key/owner rules) for one `config/queues.json` entry."""
    errors = []
    if key == DEFAULT_QUEUE_KEY and expected_owner:
        owner = entry.get("owner_login")
        if non_empty_string(owner) and owner.strip() != expected_owner:
            errors.append((f"{prefix}.owner_login", "must match config/queue.json owner_login"))
    folder = entry.get("folder")
    if folder == DEFAULT_QUEUE_FOLDER:
        if key != DEFAULT_QUEUE_KEY:
            errors.append((f"{prefix}.folder", "only the 'default' queue may use folder 'state'"))
        return errors, True
    if key == DEFAULT_QUEUE_KEY:
        errors.append((f"{prefix}.folder", "default queue must use folder 'state'"))
    elif folder != f"queues/{key}/state":
        errors.append((f"{prefix}.folder", f"must be 'queues/{key}/state'"))
    return errors, False


def validate_queue_label(prefix, entry, seen_labels):
    """Validates a queue entry's `label` format and uniqueness."""
    label = entry.get("label")
    if not (isinstance(label, str) and QUEUE_LABEL_RE.fullmatch(label)):
        return [(f"{prefix}.label", "label must match ^[a-z0-9][a-z0-9 ._-]{0,29}$")]
    if label in seen_labels:
        return [(f"{prefix}.label", f"duplicate label '{label}'")]
    seen_labels.add(label)
    return []


def validate_lock_ttl(prefix, entry):
    """Validates optional `lock_ttl_minutes` (>= 30) on a queue entry."""
    if "lock_ttl_minutes" not in entry:
        return []
    ttl = entry["lock_ttl_minutes"]
    if not (is_plain_int(ttl) and ttl >= MIN_LOCK_TTL_MINUTES):
        return [(f"{prefix}.lock_ttl_minutes", "must be an integer >= 30")]
    return []


def validate_queue_entry(key, entry, expected_owner, seen_labels):
    """Validates one `<key>: {...}` entry of `config/queues.json`; returns `(errors, is_state_folder)`."""
    prefix = f"queues.{key}"
    errors = []
    if not (isinstance(key, str) and QUEUE_KEY_RE.fullmatch(key)):
        errors.append((prefix, "key must match ^[a-z0-9][a-z0-9-]{2,39}$"))
    if not isinstance(entry, dict):
        errors.append((prefix, "must be a JSON object"))
        return errors, False
    if not non_empty_string(entry.get("owner_login")):
        errors.append((f"{prefix}.owner_login", "must be a non-empty string"))
    errors.extend(validate_queue_label(prefix, entry, seen_labels))
    folder_errors, is_state = validate_queue_folder(prefix, key, entry, expected_owner)
    errors.extend(folder_errors)
    errors.extend(validate_lock_ttl(prefix, entry))
    return errors, is_state


def validate_queues_config(cfg, queue_cfg=None):
    """Validates `config/queues.json` (decision 6 of #4476); returns list of `(key, reason)` pairs."""
    if not isinstance(cfg, dict):
        return [("root", "must be a JSON object")]
    queues = cfg.get("queues")
    if not isinstance(queues, dict):
        return [("queues", "must be a JSON object")]
    expected_owner = (
        queue_cfg["owner_login"].strip()
        if isinstance(queue_cfg, dict) and non_empty_string(queue_cfg.get("owner_login"))
        else ""
    )
    errors, seen_labels, state_count = [], set(), 0
    for key, entry in queues.items():
        entry_errors, is_state = validate_queue_entry(key, entry, expected_owner, seen_labels)
        errors.extend(entry_errors)
        if is_state:
            state_count += 1
    if state_count != 1:
        msg = "must declare exactly one queue with folder 'state'" if state_count == 0 else "must declare only one queue with folder 'state'"
        errors.append(("queues", msg))
    return errors


def load_optional_queues_errors(store_dir, queue_cfg):
    """Validates `config/queues.json` when present in `store_dir`; returns formatted `invalid:` lines."""
    queues_path = os.path.join(store_dir, "config", "queues.json")
    if not os.path.exists(queues_path):
        return []
    try:
        with open(queues_path, encoding="utf-8") as f:
            queues_cfg = json.load(f)
    except OSError as e:
        return [f"invalid: config/queues.json: file — {e.strerror or e}"]
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        return [f"invalid: config/queues.json: json — {e}"]
    return [f"invalid: config/queues.json: {k} — {r}" for k, r in validate_queues_config(queues_cfg, queue_cfg)]


def default_queue_entry(queue_cfg):
    """Returns the implicit default queue entry backed by `state/`."""
    owner = (
        queue_cfg["owner_login"].strip()
        if isinstance(queue_cfg, dict) and non_empty_string(queue_cfg.get("owner_login"))
        else DEFAULT_OWNER_LOGIN
    )
    return {"owner_login": owner, "label": DEFAULT_QUEUE_LABEL, "folder": DEFAULT_QUEUE_FOLDER}


def ordered_queue_keys(queues):
    """Returns queue keys in deterministic order: `default` first, then remaining keys sorted."""
    rest = sorted(k for k in queues if k != DEFAULT_QUEUE_KEY)
    return ([DEFAULT_QUEUE_KEY] + rest) if DEFAULT_QUEUE_KEY in queues else rest


def load_store_queues(store_dir, queue_cfg=None):
    """Loads `config/queues.json` if present (validating it), or returns the implicit default queue."""
    if queue_cfg is None:
        q_path = os.path.join(store_dir, "config", "queue.json")
        if os.path.isfile(q_path):
            queue_cfg = load_render_config(store_dir, q_path)
        else:
            queue_cfg = {}
    queues_path = os.path.join(store_dir, "config", "queues.json")
    if not os.path.isfile(queues_path):
        return {DEFAULT_QUEUE_KEY: default_queue_entry(queue_cfg)}, False
    try:
        with open(queues_path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as e:
        raise Erro(f"invalid config/queues.json: {e}")
    q_errors = validate_queues_config(data, queue_cfg)
    if q_errors:
        raise Erro("invalid config/queues.json: " + "; ".join(f"{k} — {r}" for k, r in q_errors))
    return data["queues"], True


def queue_for_state_dir(state_dir):
    """Returns `(key, entry, total_queues)` for `state_dir` inside a store, or None outside a store."""
    store_root = find_store_root(state_dir)
    if store_root is None:
        return None
    queues, _ = load_store_queues(store_root)
    target = os.path.realpath(state_dir)
    for key in ordered_queue_keys(queues):
        entry = queues[key]
        if os.path.realpath(os.path.join(store_root, entry["folder"])) == target:
            return key, entry, len(queues)
    return None


def cmd_queue_add(a):
    """Adds a guest queue (`queues/<key>/state`) and updates `config/queues.json` (decision 7 of #4476)."""
    store_dir = a.dir
    q_cfg_path = os.path.join(store_dir, "config", "queue.json")
    if not os.path.isfile(q_cfg_path):
        raise Erro(f"config/queue.json not found in {store_dir}")
    queue_cfg = load_render_config(store_dir, q_cfg_path)
    if not non_empty_string(a.owner):
        raise Erro("--owner must be a non-empty string")
    owner = a.owner.strip()
    label = a.label or ""
    if not QUEUE_LABEL_RE.fullmatch(label):
        raise Erro("label must match ^[a-z0-9][a-z0-9 ._-]{0,29}$")
    queues, _ = load_store_queues(store_dir, queue_cfg)
    if any(entry.get("label") == label for entry in queues.values()):
        raise Erro(f"label already in use: '{label}'")
    key = f"q-{secrets.token_hex(4)}"
    while key in queues:
        key = f"q-{secrets.token_hex(4)}"
    folder = f"queues/{key}/state"
    init_empty_state(os.path.join(store_dir, "queues", key, "state"), force=False)
    updated = dict(queues)
    updated[key] = {"owner_login": owner, "label": label, "folder": folder}
    write_json_atomic(os.path.join(store_dir, "config", "queues.json"), {"queues": updated}, indent=2)
    print(f"queue added: {key} ({label}, @{owner}), folder {folder}")
    return 0


def coordinator_lock_rel(queue_key):
    """Returns the relative path of a queue's coordinator lock file inside the store."""
    return f"queues/{queue_key}/coordinator.json"


def read_coordinator_lock(store_dir, queue_key):
    """Reads and validates a queue's coordinator lock file, or returns None if absent/invalid."""
    data = read_single_json(os.path.join(store_dir, coordinator_lock_rel(queue_key)))
    if data is None or not non_empty_string(data.get("session")):
        return None
    exp_raw = data.get("expires_at")
    if not isinstance(exp_raw, str):
        return None
    try:
        check_iso(exp_raw)
    except Erro:
        return None
    return data


def lock_is_live(lock_data, current_now):
    """Returns True when a coordinator lock dict has not expired against `current_now`."""
    if not lock_data:
        return False
    try:
        return check_iso(lock_data.get("expires_at", "")) >= current_now
    except Erro:
        return False


def format_locked_line(queue_key, lock_data):
    """Formats the contention line for a held coordinator lock."""
    renewed = format_hhmm(lock_data.get("renewed_at", ""))
    until = format_hhmm(lock_data.get("expires_at", ""))
    return f"locked: {queue_key} by {lock_data.get('session', '')} (renewed {renewed}Z, until {until}Z)"


def format_queue_lock_show(store_root, queue_key, current_now):
    """Formats the `lock:` line printed by `show` right after `queue:`."""
    lock_data = read_coordinator_lock(store_root, queue_key) if store_root else None
    if lock_data is None:
        return "lock: free"
    until = format_hhmm(lock_data["expires_at"])
    if lock_is_live(lock_data, current_now):
        return f"lock: {lock_data['session']} until {until}Z"
    return f"lock: expired {until}Z"


def queue_lock_display(store_dir, queue_key, current_now):
    """Returns `<holder>` when a queue's lock is live, else `free`."""
    lock_data = read_coordinator_lock(store_dir, queue_key)
    if lock_data is not None and lock_is_live(lock_data, current_now):
        return lock_data["session"]
    return "free"


def filter_store_queues(queues, key_filter=None, login_filter=None, holder_filter=None, store_dir=None):
    """Returns ordered `(key, entry)` pairs matching optional `--key`, `--login`, and `--holder` filters."""
    matched = []
    for key in ordered_queue_keys(queues):
        entry = queues[key]
        if key_filter is not None and key != key_filter:
            continue
        if login_filter is not None and entry["owner_login"] != login_filter:
            continue
        if holder_filter is not None:
            lock_data = read_coordinator_lock(store_dir, key) if store_dir else None
            if lock_data is None or lock_data.get("session") != holder_filter:
                continue
        matched.append((key, entry))
    return matched


def ensure_store_dir(store_dir):
    """Verifies `store_dir` is an existing queue store (has `config/queue.json` or `state/`)."""
    has_cfg = os.path.isfile(os.path.join(store_dir, "config", "queue.json"))
    has_state = os.path.isdir(os.path.join(store_dir, DEFAULT_QUEUE_FOLDER))
    if not (os.path.isdir(store_dir) and (has_cfg or has_state)):
        raise Erro(f"not a queue store: {store_dir}")


def cmd_queues(a):
    """Lists registered queues in a store, optionally filtered by `--login`, `--holder`, or `--key` (decision 8 of #4476)."""
    store_dir = a.dir
    ensure_store_dir(store_dir)
    queues, _ = load_store_queues(store_dir)
    if a.key is not None and a.key not in queues:
        print(f"no queue {a.key}")
        return 1
    holder_filter = getattr(a, "holder", None)
    matched = filter_store_queues(
        queues, key_filter=a.key, login_filter=a.login, holder_filter=holder_filter, store_dir=store_dir
    )
    if holder_filter is not None and not matched:
        print(f"no queue held by {holder_filter}")
        return 1
    current_now = now()
    for key, entry in matched:
        lock_state = queue_lock_display(store_dir, key, current_now)
        print(f"{key} {entry['label']} @{entry['owner_login']} {entry['folder']} lock {lock_state}")
    has_filter = a.key is not None or a.login is not None or holder_filter is not None
    if has_filter and len(matched) == 1:
        print(f"folder: {os.path.normpath(os.path.join(store_dir, matched[0][1]['folder']))}")
    return 0


def load_store_configs(store_dir):
    """Loads and validates config/queue.json, config/tools.json, and optional config/queues.json.

    Returns (queue_cfg, tools_cfg, error_lines). Missing job_board/max_attempts default to off/3.
    """
    error_lines = []
    q_path = os.path.join(store_dir, "config", "queue.json")
    t_path = os.path.join(store_dir, "config", "tools.json")
    queue_cfg = None
    tools_cfg = None

    try:
        with open(q_path, encoding="utf-8") as f:
            queue_cfg = json.load(f)
    except OSError as e:
        error_lines.append(f"invalid: config/queue.json: file — {e.strerror or e}")
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        error_lines.append(f"invalid: config/queue.json: json — {e}")
    else:
        for key, reason in validate_queue_config(queue_cfg):
            error_lines.append(f"invalid: config/queue.json: {key} — {reason}")
        if isinstance(queue_cfg, dict):
            queue_cfg = dict(queue_cfg)
            queue_cfg.setdefault("job_board", "off")
            queue_cfg.setdefault("max_attempts", 3)

    try:
        with open(t_path, encoding="utf-8") as f:
            tools_cfg = json.load(f)
    except OSError as e:
        error_lines.append(f"invalid: config/tools.json: file — {e.strerror or e}")
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        error_lines.append(f"invalid: config/tools.json: json — {e}")
    else:
        for key, reason in validate_tools_config(tools_cfg):
            error_lines.append(f"invalid: config/tools.json: {key} — {reason}")

    error_lines.extend(load_optional_queues_errors(store_dir, queue_cfg))

    return queue_cfg, tools_cfg, error_lines


def cmd_config_check(a):
    _, tools_cfg, errors = load_store_configs(a.dir)
    if errors:
        print("\n".join(errors))
        return 1
    n = len((tools_cfg or {}).get("tools", {}))
    print(f"config ok: {n} tools")
    return 0


def phase_item_effort(third):
    """The effort of a `fases=` item's third part: a bare effort (`high`) or `<Model> <effort>` (`Sonnet high`, the last word); None if neither."""
    words = (third or "").split()
    return words[-1] if words and words[-1] in EFFORTS else None


def plan_phase_effort_problems(plan):
    """[(code, item)] of the `fases=` items whose third part is not empty yet names no known effort (`parse_plan_phases` reads them as `medium`)."""
    raw = plan_field(plan or "", "fases")
    if raw is None or raw.strip() in ("", "?"):
        return []
    out = []
    for item in raw.split(","):
        parts = [p.strip() for p in item.strip().split(":")]
        if PHASE_CODE.fullmatch(parts[0]) and len(parts) >= 3 and parts[2] and phase_item_effort(parts[2]) is None:
            out.append((parts[0], ":".join(parts[:3])))
    return out


def parse_plan_phases(plan):
    """Returns [(code, sub_issue, effort)] from the ficha's `fases=` field in order."""
    raw = plan_field(plan or "", "fases")
    if raw is None or raw.strip() in ("", "?"):
        return []
    out = []
    seen = set()
    for item in raw.split(","):
        parts = [p.strip() for p in item.strip().split(":")]
        if not parts or not PHASE_CODE.fullmatch(parts[0]) or parts[0] in seen:
            continue
        code = parts[0]
        seen.add(code)
        sub_issue = parts[1] if len(parts) >= 2 and parts[1].startswith("#") else ""
        effort = (phase_item_effort(parts[2]) if len(parts) >= 3 else None) or "medium"
        out.append((code, sub_issue, effort))
    return out


def plan_has_after(plan):
    """Does the ficha's `fases=` carry a fourth part (an After) in any item? Without one the ficha runs one phase at a time, as before. A ficha
    with `streams=` always counts as having one."""
    if plan_streams(plan) is not None:  # a delivery (valid or not) is always strict: INT must merge before the stage moves on
        return True
    raw = plan_field(plan or "", "fases")
    return bool(raw) and any(len(item.split(":")) >= 4 for item in raw.split(","))


def plan_phase_after(plan):
    """{code: [After codes]} of the ficha's `fases=`, in order (decision 3 of #3536): the fourth part of an item is its After codes joined with
    `+` (`-` for none); an item without it is after the previous code (the first: after none). The codes are returned as written, not checked
    (`phase_graph_ok` checks them); empty without a valid `fases=`."""
    raw = plan_field(plan or "", "fases")
    out = {}
    if raw is None or raw.strip() in ("", "?"):
        return out
    prev = None
    for item in raw.split(","):
        parts = [p.strip() for p in item.strip().split(":")]
        code = parts[0]
        if not PHASE_CODE.fullmatch(code) or code in out:
            continue
        if len(parts) >= 4:
            out[code] = [] if parts[3] == "-" else [c.strip() for c in parts[3].split("+")]
        else:
            out[code] = [prev] if prev else []
        prev = code
    return out


def phase_graph_ok(plan):
    """Do the After codes of the ficha name only earlier codes of its `fases=` (decision 3 of #3536)? An unknown code, the phase itself,
    a later code or an empty part is not."""
    earlier = []
    afters = plan_phase_after(plan)
    for code, after in afters.items():
        if any(c not in earlier for c in after):
            return False
        earlier.append(code)
    streams = plan_streams(plan)  # a delivery (decision 7 of #4639); a malformed `streams=` is reported by `incomplete_fields`
    if not streams:
        return True
    ancestors = phase_ancestors(afters)
    codes = list(afters)
    return not delivery_problems([a for a, _ in streams], codes, ancestors) and all(
        c in ancestors[codes[-1]] for c in codes[:-1])


def parse_row_phases(phases_str):
    """Returns [(code, state)] from row['phases'] preserving order."""
    out = []
    for item in (phases_str or "").split("|"):
        if not item:
            continue
        code, _, st = item.partition(":")
        if code:
            out.append((code, st or "open"))
    return out


def tester_effort_from_plan(plan):
    """Extracts Tester effort from the last segment of the ficha `testador=` group, ignoring punctuation."""
    if not plan:
        return "medium"
    for field in plan.split("|"):
        stripped = field.strip()
        if not stripped.startswith("testador="):
            continue
        segments = [s.strip() for s in stripped.split(";") if s.strip()]
        if len(segments) < 2:
            return "medium"
        last = segments[-1]
        if "=" in last:
            return "medium"
        for tok in reversed(last.split()):
            cleaned = tok.strip(".,;:()[]{}\"'`")
            if cleaned in EFFORTS:
                return cleaned
        return "medium"
    return "medium"


def read_live_leases(store_dir, current_now):
    """Returns {job_id: lease_dict} for valid, non-expired lease files in <store>/leases/."""
    leases_dir = os.path.join(store_dir, "leases")
    live = {}
    if not os.path.isdir(leases_dir):
        return live
    for name in sorted(os.listdir(leases_dir)):
        if not name.endswith(".json"):
            continue
        fpath = os.path.join(leases_dir, name)
        try:
            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            continue
        if not isinstance(data, dict):
            continue
        if data.get("expired_at"):
            continue
        job_id = data.get("job")
        if not (isinstance(job_id, str) and job_id.strip()):
            continue
        expires_at = data.get("expires_at")
        if not isinstance(expires_at, str):
            continue
        try:
            exp_iso = check_iso(expires_at)
        except Erro:
            continue
        if exp_iso < current_now:
            continue
        live[job_id] = data
    return live


def ds_pendencias_has_items(text):
    """Returns True if the `## Pendências` section contains at least one non-empty, non-placeholder list item."""
    in_section = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("## "):
            if in_section:
                break
            if stripped == "## Pendências":
                in_section = True
            continue
        if in_section and (stripped.startswith("- ") or stripped.startswith("* ")):
            item = stripped[2:].strip()
            if not item or DS_NO_PENDING_RE.fullmatch(item):
                continue
            return True
    return False


def check_claude_design_requirement(epic, mapping_dir):
    """Returns (requires_design: bool, unknown: bool) per decision 8."""
    if not mapping_dir or not epic or epic == "?":
        return True, True
    if not os.path.isdir(mapping_dir):
        return True, True
    branch = epic if epic.startswith("epic/") else f"epic/{epic}"
    slug = branch[len("epic/"):]
    if not slug or ".." in slug or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", slug):
        return True, True
    try:
        fetch_res = run_git(mapping_dir, "fetch", "--quiet", "--", "origin", f"refs/heads/epic/{slug}")
        if fetch_res.returncode != 0:
            return True, True
        show_res = run_git(mapping_dir, "show", f"FETCH_HEAD:docs/design-system/{slug}.md")
        if show_res.returncode == 0:
            return ds_pendencias_has_items(show_res.stdout), False
        ls_res = run_git(mapping_dir, "ls-tree", "--name-only", "FETCH_HEAD", "docs/design-system/")
        if ls_res.returncode != 0:
            return True, True
        suffix = f"-{slug}.md"
        dated = sorted(
            p.strip()
            for p in ls_res.stdout.splitlines()
            if p.strip().startswith("docs/design-system/") and p.strip().endswith(suffix)
        )
        if not dated:
            return True, True
        show_dated = run_git(mapping_dir, "show", f"FETCH_HEAD:{dated[-1]}")
        if show_dated.returncode != 0:
            return True, True
        return ds_pendencias_has_items(show_dated.stdout), False
    except (Erro, OSError):
        return True, True


def read_existing_jobs(store_dir):
    jobs_dir = os.path.join(store_dir, "jobs")
    existing = {}
    if not os.path.isdir(jobs_dir):
        return existing
    for name in sorted(os.listdir(jobs_dir)):
        if not name.endswith(".json"):
            continue
        fpath = os.path.join(jobs_dir, name)
        try:
            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            continue
        if isinstance(data, dict) and isinstance(data.get("id"), str):
            existing[data["id"]] = data
    return existing


def job_id_for(issue, kind, code=""):
    digits = re.sub(r"\D", "", str(issue or ""))
    return f"{digits}-{kind}-{code}" if code else f"{digits}-{kind}"


def escalated_effort(base_effort, attempt, escalate):
    """Computes effective effort from base_effort and attempt (decision 21)."""
    if not escalate or attempt <= 1 or base_effort not in EFFORTS:
        return base_effort
    idx = EFFORTS.index(base_effort)
    return EFFORTS[min(idx + (attempt - 1), len(EFFORTS) - 1)]


def can_sync_row(r, q, merged, other_queues=None):
    """True when an `esperando entrega` row has all holders resolved with at least one merged."""
    holders = (r.get("cedo") or "").split()
    if not holders:
        return False
    outcomes = [holder_outcome(h, q, merged, other_queues=other_queues) for h in holders]
    return all(outcomes) and "mesclada" in outcomes


def next_sync_code(row_phases):
    """Open SM<k> if present, otherwise SM<max_k + 1>."""
    sm_items = []
    for code, st in row_phases:
        m = re.fullmatch(r"SM(\d+)", code)
        if m:
            sm_items.append((int(m.group(1)), code, st))
    for _, code, st in sm_items:
        if st != "ok":
            return code
    next_k = (max(k for k, _, _ in sm_items) + 1) if sm_items else 1
    return f"SM{next_k}"


def latest_cl_phase(row_phases):
    """Returns (code, state) for the latest CL<k> phase, or (None, None)."""
    cl_items = []
    for code, st in row_phases:
        m = re.fullmatch(r"CL(\d+)", code)
        if m:
            cl_items.append((int(m.group(1)), code, st))
    if not cl_items:
        return None, None
    cl_items.sort(key=lambda x: x[0])
    _, code, st = cl_items[-1]
    return code, st


def compute_design_waiting(q, live_leases, mapping_dir):
    closing_design = {}
    design_waiting = set()
    for r in q:
        if r.get("hold") or r.get("status") != "em andamento" or r.get("stage") != "Fechamento":
            continue
        epic = plan_field(r.get("plan") or "", "epico") or ""
        req_ds, unknown_ds = check_claude_design_requirement(epic, mapping_dir)
        closing_design[r["issue"]] = (req_ds, unknown_ds)
        jid = job_id_for(r["issue"], "closing")
        if req_ds and not unknown_ds and jid not in live_leases:
            design_waiting.add(r["issue"])
    return closing_design, design_waiting


def build_queue_job(r, kind, code, effort, requires, inputs, epic, prev, ov, current_now, escalate_on_retry):
    """One derived queue job (`prev`: its file on disk, if any; `ov`: the attempt, handoffs and expiries overrides of the reconcile)."""
    tier, default_effort, default_requires = JOB_KIND_SPEC[kind]
    created_at = prev.get("created_at") if prev and isinstance(prev.get("created_at"), str) else current_now
    if is_plain_int(ov.get("attempt")) and ov["attempt"] >= 1:
        attempt = ov["attempt"]
    elif prev and is_plain_int(prev.get("attempt")) and prev.get("attempt") >= 1:
        attempt = prev["attempt"]
    else:
        attempt = 1
    job = {
        "v": 1,
        "id": job_id_for(r["issue"], kind, code),
        "kind": kind,
        "issue": r["issue"],
        "code": code,
        "epic": epic,
        "tier": tier,
        "effort": escalated_effort(effort or default_effort, attempt, escalate_on_retry),
        "requires": list(requires if requires is not None else default_requires),
        "attempt": attempt,
        "origin": "queue",
        "inputs": inputs,
        "created_at": created_at,
    }
    handoffs = ov.get("handoffs") if "handoffs" in ov else (prev.get("handoffs") if prev else 0)
    if is_plain_int(handoffs) and handoffs > 0:
        job["handoffs"] = handoffs
    expiries = ov.get("expiries") if "expiries" in ov else (prev.get("expiries") if prev else 0)
    if is_plain_int(expiries) and expiries > 0:
        job["expiries"] = expiries
    return job


def phase_job_specs(r, plan_phases, row_phase_map, startable, leased=()):
    """[(code, sub_issue, effort)] of the `phase` jobs of a row `em andamento` in `Fases` (decision 10 of #3536): every plan phase that is
    `open`, plus the ones that start now by decision 7 (`startable`, from `phases_to_start`) and the ones whose job holds a live lease (`leased`,
    job ids: a claimed phase keeps its job while other rows fill the queue slots), in plan order. A row outside decision 7 (an
    incomplete ficha, a fast track) keeps today's single job: the first plan phase not `ok`."""
    if row_incomplete(r) or r.get("kind") == "via-rapida":
        return [spec for spec in plan_phases if row_phase_map.get(spec[0], "todo") not in PHASE_DONE][:1]
    starting = startable if isinstance(startable, list) else []
    return [spec for spec in plan_phases
            if row_phase_map.get(spec[0], "todo") == "open"
            or (row_phase_map.get(spec[0], "todo") not in PHASE_DONE
                and (spec[0] in starting or job_id_for(r["issue"], "phase", spec[0]) in leased))]


def derive_jobs(store_dir, mapping_dir=None, escalate_on_retry=True, job_overrides=None, q_override=None, meta_override=None):
    """Derives the current queue jobs from state/queue.json and state/meta.json.

    Returns (jobs_list, info_dict) where info_dict has 'leases' and 'unknown_design' set.
    """
    state_dir = os.path.join(store_dir, "state")
    set_quota_dir(state_dir)  # `max_sessions` is read from the store's config folder
    q = q_override if q_override is not None else load(state_dir, "queue")
    if meta_override is not None:
        meta = meta_override
    else:
        meta_list = load(state_dir, "meta")
        meta = meta_list[0] if meta_list else {}
    merged = set(meta.get("merged", []))
    current_now = now()
    live_leases = read_live_leases(store_dir, current_now)
    existing = read_existing_jobs(store_dir)
    overrides = job_overrides or {}

    closing_design, design_waiting = compute_design_waiting(q, live_leases, mapping_dir)

    other_queues = load_other_queues(state_dir)
    _, agora, _, _, _ = slots_plan(q, meta, exclude_busy=design_waiting, other_queues=other_queues)
    agora_set = set(agora)

    jobs_out = []
    unknown_design_ids = set()
    startable = phases_to_start(q, meta)

    for r in sorted(q, key=lambda x: x.get("order", 0)):
        if r.get("hold"):
            continue
        status = r.get("status", "")
        stage = r.get("stage", "")
        plan = r.get("plan") or ""
        epic_raw = plan_field(plan, "epico") or ""
        epic = "" if epic_raw == "?" else epic_raw
        plan_phases = parse_plan_phases(plan)
        row_phases = parse_row_phases(r.get("phases") or "")
        row_phase_map = dict(row_phases)
        last_sub = plan_phases[-1][1] if plan_phases else ""

        kind = None
        code = ""
        effort = None
        requires = None
        inputs = {"sub_issue": ""}
        extra_phases = []

        if status == "aguardando" and not r.get("started") and r["issue"] in agora_set:
            kind = "via_rapida" if r.get("kind") == "via-rapida" else "epic_init"
        elif status == "em andamento":
            if stage == "Fases":
                specs = phase_job_specs(r, plan_phases, row_phase_map, startable.get(r["issue"]), live_leases)
                if specs:
                    kind = "phase"
                    code, psub, effort = specs[0]
                    inputs = {"sub_issue": psub}
                    extra_phases = specs[1:]
            elif stage == "Testador":
                kind = "tester"
                effort = tester_effort_from_plan(plan)
                inputs = {
                    "sub_issue": last_sub,
                    "scripts": plan_field(plan, "testador") or "",
                    "visual": plan_field(plan, "visual") or "",
                }
            elif stage == "Correção":
                cl_code, cl_state = latest_cl_phase(row_phases)
                if cl_code is not None:
                    if cl_state == "ok":
                        kind = "retest"
                        code = cl_code
                        effort = tester_effort_from_plan(plan)
                        inputs = {
                            "sub_issue": last_sub,
                            "scripts": plan_field(plan, "testador") or "",
                            "visual": plan_field(plan, "visual") or "",
                        }
                    else:
                        kind = "fix"
                        code = cl_code
                        inputs = {"sub_issue": last_sub}
            elif stage == "Fechamento":
                kind = "closing"
                has_high = any(pe in HIGH_OR_ABOVE_EFFORTS for _, _, pe in plan_phases)
                effort = "high" if has_high else "medium"
                req_ds, unknown_ds = closing_design.get(r["issue"], (True, True))
                requires = ["code", "claude-design"] if req_ds else ["code"]
                if unknown_ds:
                    unknown_design_ids.add(job_id_for(r["issue"], "closing"))
        elif status == WAITS_DELIVERY and can_sync_row(r, q, merged, other_queues=other_queues):
            kind = "sync_main"
            code = next_sync_code(row_phases)
        elif status == "concluída" and r.get("review") == "pending":
            kind = "code_review"  # decision 19 of #3404: one per finished row the closing left for review

        if kind is None:
            continue

        job_specs = [(code, effort, inputs)] + [
            (pcode, peffort, {"sub_issue": psub}) for pcode, psub, peffort in extra_phases
        ]
        for jcode, jeffort, jinputs in job_specs:
            jobs_out.append(build_queue_job(
                r, kind, jcode, jeffort, requires, jinputs, epic, existing.get(job_id_for(r["issue"], kind, jcode)),
                overrides.get(job_id_for(r["issue"], kind, jcode)) or {}, current_now, escalate_on_retry))

    return jobs_out, {"leases": live_leases, "unknown_design": unknown_design_ids}


def write_derived_jobs(store_dir, jobs_list):
    """Writes derived queue jobs atomically, never overwriting non-queue origin files.

    Returns a list of conflict lines for skipped non-queue job files.
    """
    jobs_dir = os.path.join(store_dir, "jobs")
    os.makedirs(jobs_dir, exist_ok=True)
    derived_ids = {j["id"] for j in jobs_list}
    conflicts = []

    for j in jobs_list:
        dest = os.path.join(jobs_dir, f"{j['id']}.json")
        rendered = json.dumps(j, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
        if os.path.exists(dest):
            try:
                with open(dest, encoding="utf-8") as f:
                    raw = f.read()
            except (OSError, UnicodeDecodeError):
                raw = None
            if raw is not None:
                try:
                    existing_obj = json.loads(raw)
                except json.JSONDecodeError:
                    existing_obj = None
                if isinstance(existing_obj, dict) and existing_obj.get("origin") not in (None, "queue"):
                    conflicts.append(f"conflict: {j['id']} exists with origin={existing_obj.get('origin')} (skipped)")
                    continue
                if raw == rendered:
                    continue
        write_text_atomic(dest, rendered)

    for name in sorted(os.listdir(jobs_dir)):
        if not name.endswith(".json"):
            continue
        jid = name[:-5]
        if jid in derived_ids:
            continue
        fpath = os.path.join(jobs_dir, name)
        try:
            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            continue
        if isinstance(data, dict) and data.get("origin") == "queue":
            try:
                os.unlink(fpath)
            except OSError:
                pass

    return conflicts


def format_hhmm(iso_str):
    if isinstance(iso_str, str) and "T" in iso_str:
        time_part = iso_str.split("T", 1)[1]
        if len(time_part) >= 5:
            return time_part[:5]
    return str(iso_str or "")


JOB_BOARD_OFF_CODE = 3
JOB_BOARD_OFF_MSG = "job board is off (config/queue.json job_board)"


def tool_effective_tiers(tool_entry):
    tiers = set(tool_entry.get("tiers") or [])
    tmap = tool_entry.get("tier_map")
    if isinstance(tmap, dict):
        tiers.update(tmap.keys())
    return tiers


def tool_model_for_tier(tool_entry, tier):
    tmap = tool_entry.get("tier_map")
    if isinstance(tmap, dict):
        spec = tmap.get(tier)
        if isinstance(spec, dict) and isinstance(spec.get("model"), str) and spec["model"].strip():
            return spec["model"].strip()
    return "inherit"


def row_severity_level(row):
    """Extracts severity/impact level (`high`/`medium`/`low`) from a row's ficha `nivel=`."""
    if not row:
        return ""
    raw = plan_field(row.get("plan") or "", "nivel") or ""
    if ":" in raw:
        raw = raw.split(":", 1)[1]
    level = raw.strip().lower()
    return level if level in SEVERITIES else ""


def tool_live_lease_count(live_leases, tool_id):
    return sum(1 for lease in live_leases.values() if lease.get("tool") == tool_id)


def read_lease_job_ids(store_dir):
    """Returns set of job IDs that have a non-stale lease file on disk in <store>/leases/."""
    leases_dir = os.path.join(store_dir, "leases")
    leased = set()
    if not os.path.isdir(leases_dir):
        return leased
    for name in sorted(os.listdir(leases_dir)):
        if not name.endswith(".json"):
            continue
        fpath = os.path.join(leases_dir, name)
        try:
            with open(fpath, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError, UnicodeDecodeError):
            leased.add(name[:-5])
            continue
        if isinstance(data, dict) and data.get("expired_at"):
            continue
        leased.add(name[:-5])
        if isinstance(data, dict) and isinstance(data.get("job"), str) and data["job"].strip():
            leased.add(data["job"].strip())
    return leased


def effective_pin(job, row, tools_map=None):
    """The tool the job is pinned to, or "" (decision 2 of #3404): a pin applies only to the job kinds that the pinned tool's
    `routing.job_kinds` lists (with no list, to every kind), and never to `code_review`."""
    pin = (row.get("toolPin") or "").strip() if row else ""
    if not pin or (job or {}).get("kind") == "code_review":
        return ""
    pinned_entry = (tools_map or {}).get(pin)
    routing = pinned_entry.get("routing") if isinstance(pinned_entry, dict) else None
    if isinstance(routing, dict) and "job_kinds" in routing and (job or {}).get("kind") not in routing["job_kinds"]:
        return ""
    return pin


def check_tool_job_eligibility(job, row, tool_id, tool_entry, live_leases, leased_job_ids=None, tools_map=None):
    """Checks whether `tool_id` can claim `job` (reused by `next` and `claim`).

    `tools_map` (the config's `tools`) lets the pin scope read the pinned tool's `routing.job_kinds`.
    Returns (eligible: bool, preferred: bool, reason: str).
    """
    jid = job.get("id", "")
    leased = live_leases if leased_job_ids is None else leased_job_ids
    if jid in leased:
        return False, False, "already leased"
    max_slots = tool_entry.get("max_slots", 0)
    live_count = tool_live_lease_count(live_leases, tool_id)
    if live_count >= max_slots:
        return False, False, f"max_slots reached ({live_count}/{max_slots})"
    if row and tools_map is None:
        tools_map = {tool_id: tool_entry}
    pin = effective_pin(job, row, tools_map)
    if pin and pin != tool_id:
        return False, False, f"pinned to {pin}"
    tool_caps = set(tool_entry.get("capabilities") or [])
    req_caps = job.get("requires") or []
    missing_caps = [c for c in req_caps if c not in tool_caps]
    if missing_caps:
        return False, False, "missing capabilities: " + ",".join(missing_caps)
    tier = job.get("tier", "")
    if tier not in tool_effective_tiers(tool_entry):
        return False, False, f"tier {tier} not supported"

    if pin == tool_id:
        return True, True, ""

    routing = tool_entry.get("routing")
    if not isinstance(routing, dict):
        return True, True, ""
    mode = routing.get("mode", "prefer")
    matched = True
    if "job_kinds" in routing and job.get("kind") not in routing["job_kinds"]:
        matched = False
    if "issue_kinds" in routing:
        issue_kind = (row.get("kind") or "") if row else ""
        if issue_kind not in routing["issue_kinds"]:
            matched = False
    if "efforts" in routing and job.get("effort") not in routing["efforts"]:
        matched = False
    if "severities" in routing:
        sev = row_severity_level(row)
        if sev not in routing["severities"]:
            matched = False
    if mode == "only" and not matched:
        return False, False, "filtered by routing"
    return True, matched, ""


def cmd_jobs(a):
    queue_cfg, tools_cfg, errors = load_store_configs(a.dir)
    if errors:
        print("\n".join(errors))
        return 1
    escalate = bool((queue_cfg or {}).get("escalate_tier_on_retry", True))
    jobs_list, info = derive_jobs(a.dir, mapping_dir=a.mapping_dir, escalate_on_retry=escalate)
    conflicts = []
    if a.write:
        conflicts = write_derived_jobs(a.dir, jobs_list)
    leases = info["leases"]
    unknown_design = info["unknown_design"]
    q = load(os.path.join(a.dir, "state"), "queue")
    rows_by_issue = {r.get("issue"): r for r in q}
    tools_map = (tools_cfg or {}).get("tools", {})
    for j in jobs_list:
        caps = ",".join(j["requires"])
        line = f"{j['id']} {j['tier']}/{j['effort']} requires={caps}"
        lease = leases.get(j["id"])
        if lease:
            tool = lease.get("tool", "?")
            until = format_hhmm(lease.get("expires_at", ""))
            line += f" leased by {tool} until {until}"
        if j["id"] in unknown_design:
            line += " claude-design: unknown"
        row = rows_by_issue.get(j.get("issue"))
        pin = effective_pin(j, row, tools_map)
        if pin and pin in tools_map:
            tool_caps = set(tools_map[pin].get("capabilities") or [])
            missing = [c for c in j["requires"] if c not in tool_caps]
            if missing:
                line += f" pinned to {pin}: missing {','.join(missing)}"
        print(line)
    for c in conflicts:
        print(c)
    for r in q:
        if r.get("hold") or r.get("status") in FINAL_STATUS:
            continue
        for _, item in plan_phase_effort_problems(r.get("plan") or ""):
            print(f"ficha: {r.get('issue')} fases= item {item} has no known effort ({', '.join(EFFORTS)}; used medium)")
    print(f"jobs: {len(jobs_list)}")
    return 0


def cmd_next(a):
    queue_cfg, tools_cfg, errors = load_store_configs(a.dir)
    if errors:
        print("\n".join(errors))
        return 1
    if (queue_cfg or {}).get("job_board", "off") != "on":
        print(JOB_BOARD_OFF_MSG)
        return JOB_BOARD_OFF_CODE
    tools_map = (tools_cfg or {}).get("tools", {})
    tool_id = a.tool
    if tool_id not in tools_map:
        raise Erro(f"unknown tool '{tool_id}' (not in config/tools.json)")
    tool_entry = tools_map[tool_id]

    current_now = now()
    live_leases = read_live_leases(a.dir, current_now)
    leased_job_ids = read_lease_job_ids(a.dir)
    max_slots = tool_entry.get("max_slots", 0)
    live_count = tool_live_lease_count(live_leases, tool_id)
    if live_count >= max_slots:
        print(f"next: none (max_slots reached ({live_count}/{max_slots}))")
        return 0

    state_dir = os.path.join(a.dir, "state")
    q = load(state_dir, "queue")
    rows_by_issue = {r.get("issue"): r for r in q}
    existing_jobs = read_existing_jobs(a.dir)

    candidates = []
    for j in existing_jobs.values():
        if not isinstance(j.get("id"), str) or not isinstance(j.get("kind"), str):
            continue
        row = rows_by_issue.get(j.get("issue"))
        eligible, preferred, _ = check_tool_job_eligibility(
            j, row, tool_id, tool_entry, live_leases, leased_job_ids=leased_job_ids, tools_map=tools_map
        )
        if not eligible:
            continue
        order = row.get("order", 10**9) if row else 10**9
        candidates.append((0 if preferred else 1, order, j["id"], j))

    if not candidates:
        print("next: none (no eligible job)")
        return 0

    candidates.sort(key=lambda item: (item[0], item[1], item[2]))
    chosen = candidates[0][3]
    model = tool_model_for_tier(tool_entry, chosen.get("tier", ""))
    print(
        f"next: {chosen['id']} kind={chosen['kind']} issue={chosen.get('issue', '')} "
        f"tier={chosen.get('tier', '')} effort={chosen.get('effort', '')} model={model}"
    )
    return 0


def brief_cli_effort(job_effort, map_effort):
    """`cli_effort`: the tier_map's effort, or the job's when that is higher (or the map has none)."""
    if map_effort not in EFFORTS:
        return job_effort
    if job_effort in EFFORTS and EFFORTS.index(job_effort) > EFFORTS.index(map_effort):
        return job_effort
    return map_effort


def brief_lower_effort(cli_effort, wanted):
    """`--effort` (runner canary D) only lowers `cli_effort`; a higher value is a usage error."""
    if wanted and (cli_effort not in EFFORTS or EFFORTS.index(wanted) > EFFORTS.index(cli_effort)):
        raise Erro(f"--effort {wanted} is above cli_effort {cli_effort}: it may only lower it")
    return wanted or cli_effort


def brief_mcp_rc(job, plan):
    """`yes` only for the last ficha phase of a row whose `mcp=` does not opt out; a `fix` is never `yes`."""
    if job.get("kind") != "phase":
        return "no"
    phases = parse_plan_phases(plan)
    if not phases or phases[-1][0] != job.get("code"):
        return "no"
    mcp = (plan_field(plan, "mcp") or "").strip()
    return "yes" if re.match(r"(?i)(major|minor|patch)\b", mcp) else "no"  # the ficha: an opt-out, or the bump and the version


def brief_budget_lines(tool_entry):
    cc = tool_entry.get("context_control")
    if not isinstance(cc, dict):
        return []
    order = BUDGET_KEYS if cc.get("mode") == "budget" else TOKEN_KEYS
    return [f"budget.{k}: {cc[k]}" for k in ("mode",) + order if k in cc]


def brief_runner_quota(runner):
    buckets = runner.get("quota_buckets")
    pairs = [f"{k}={buckets[k]}" for k in QUOTA_BUCKET_KEYS if isinstance(buckets, dict) and k in buckets]
    return ",".join(pairs) or "none"


def cmd_brief(a):
    """Decision 4 of #3404: the read-only hand-off block of a runner job, one `key: value` per line."""
    job_id = validate_job_id(a.job)
    queue_cfg, tools_cfg, errors = load_store_configs(a.dir)
    if errors:
        print("\n".join(errors))
        return 1
    job = read_single_json(os.path.join(a.dir, "jobs", f"{job_id}.json"))
    if job is None:
        print(f"brief: job '{job_id}' not found")
        return 1
    tool_entry = ((tools_cfg or {}).get("tools") or {}).get(a.tool)
    if tool_entry is None:
        print(f"brief: unknown tool '{a.tool}' (not in config/tools.json)")
        return 1
    runner = tool_entry.get("runner")
    if not isinstance(runner, dict):
        print(f"brief: tool '{a.tool}' has no runner object (config/tools.json)")
        return 1
    row = find_row(load(os.path.join(a.dir, "state"), "queue"), job.get("issue", "")) if job.get("issue") else None
    tmap = tool_entry.get("tier_map")
    spec = tmap.get(job.get("tier", "")) if isinstance(tmap, dict) else None
    map_effort = spec.get("effort") if isinstance(spec, dict) else None
    effort = job.get("effort", "")
    if a.review:
        review = f"/code-review {a.review}"
    elif effort in HIGH_OR_ABOVE_EFFORTS:
        review = f"/code-review {effort}"
    else:
        review = "none"
    lines = [
        f"job: {job_id}",
        f"kind: {job.get('kind', '')}",
        f"issue: {job.get('issue', '')}",
        f"sub_issue: {(job.get('inputs') or {}).get('sub_issue', '')}",
        f"epic: {job.get('epic', '')}",
        f"branch: runner/{job_id}",
        f"attempt: {job.get('attempt', 1)}",
        f"tier: {job.get('tier', '')}",
        f"effort: {effort}",
        f"model: {tool_model_for_tier(tool_entry, job.get('tier', ''))}",
        f"cli_effort: {brief_lower_effort(brief_cli_effort(effort, map_effort), a.effort)}",
        f"lease_ttl_minutes: {lease_ttl_minutes(queue_cfg, job, tool_entry)}",
    ]
    lines += brief_budget_lines(tool_entry)
    lines += [
        f"review: {review}",
        f"mcp_rc: {brief_mcp_rc(job, (row or {}).get('plan') or '')}",
        f"runner_environment: {runner['environment']}",
        f"runner_source: {runner['source_repo']}",
        f"runner_script: {runner['script']}",
        f"runner_quota: {brief_runner_quota(runner)}",
    ]
    print("\n".join(lines))
    return 0


def cmd_pin(a):
    store_root = find_store_root(a.dir)
    if store_root is not None:
        default_state = os.path.realpath(os.path.join(store_root, DEFAULT_QUEUE_FOLDER))
        if os.path.realpath(a.dir) != default_state:
            raise Erro("pin: runner jobs run only from the default queue")
    if a.clear and a.tool is not None:
        raise Erro("specify either <tool> or --clear, not both")
    if not a.clear and not a.tool:
        raise Erro("specify <tool> or --clear")

    tool = "" if a.clear else a.tool
    if tool:
        tools_path = (
            os.path.join(store_root, "config", "tools.json")
            if store_root is not None
            else os.path.normpath(os.path.join(a.dir, "..", "config", "tools.json"))
        )
        if os.path.isfile(tools_path):
            try:
                with open(tools_path, encoding="utf-8") as f:
                    tools_cfg = json.load(f)
            except (OSError, json.JSONDecodeError, UnicodeDecodeError) as e:
                raise Erro(f"cannot read config/tools.json: {e}")
            t_errors = validate_tools_config(tools_cfg)
            if t_errors:
                for key, reason in t_errors:
                    print(f"invalid: config/tools.json: {key} — {reason}")
                return 1
            if tool not in tools_cfg.get("tools", {}):
                raise Erro(f"unknown tool '{tool}' (not in config/tools.json)")
        elif not TOOL_ID_RE.fullmatch(tool):
            raise Erro(f"invalid tool id '{tool}'")

    s = open_session(a.dir)
    q = s.get("queue")
    issue = norm_issue(a.issue)
    row = find_row(q, issue)
    if row is None:
        raise Erro(f"{issue} is not in the queue")
    row["toolPin"] = tool
    log_msg = f"{issue}: toolPin={tool}" if tool else f"{issue}: toolPin cleared"
    s.get("log").append({"at": now(), "text": log_msg})
    s.touch("queue")
    s.touch("log")
    s.commit()
    print(f"pinned: {issue} -> {tool}" if tool else f"unpinned: {issue}")
    return 0


# --- Multi-agent job board: leases and event inbox (JL3, stage #3403) ---

RUNNER_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
JOB_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")
EMIT_OUTCOMES = ("done", "failed", "handoff", "refused")


def validate_runner_id(runner):
    if not (isinstance(runner, str) and RUNNER_ID_RE.fullmatch(runner)):
        raise Erro(f"invalid --runner '{runner}': must match ^[A-Za-z0-9._-]{{1,64}}$")
    return runner


def validate_job_id(job_id):
    if not (isinstance(job_id, str) and JOB_ID_RE.fullmatch(job_id)) or ".." in job_id:
        raise Erro(f"invalid job id '{job_id}'")
    return job_id


def iso_plus_minutes(iso_str, minutes):
    dt = datetime.datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
    return (dt + datetime.timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")


def lease_ttl_minutes(queue_cfg, job, tool_entry=None):
    """The lease TTL: the tool's own `lease_ttl_minutes` (decision 14 of #3404), else the queue's tester or default one."""
    own = (tool_entry or {}).get("lease_ttl_minutes")
    if is_plain_int(own) and own >= 1:
        return own
    kind = (job or {}).get("kind", "")
    if kind in ("tester", "retest"):
        return int((queue_cfg or {}).get("tester_lease_ttl_minutes", 90))
    return int((queue_cfg or {}).get("default_lease_ttl_minutes", 45))


def ensure_clean_and_synced_checkout(repo_dir, remote, branch):
    ensure_git_repo(repo_dir)
    st = run_git(repo_dir, "status", "--porcelain")
    if st.returncode != 0:
        raise Erro(f"git status failed: {git_error_text(st)}")
    if st.stdout.strip():
        raise Erro("checkout has uncommitted changes; commit or clean first")
    if git_ahead_count(repo_dir, remote, branch) > 0:
        raise Erro("checkout has unpushed commits; push or reset first")


def git_pull_clean(repo_dir, remote, branch):
    fetched = run_git(repo_dir, "fetch", "--quiet", remote, branch)
    if fetched.returncode != 0:
        raise Erro(f"git fetch failed ({remote}/{branch}): {git_error_text(fetched)}")
    pulled = run_git(repo_dir, "pull", "--rebase", "--quiet", remote, branch)
    if pulled.returncode != 0:
        run_git(repo_dir, "rebase", "--abort")
        raise Erro(f"git pull --rebase failed ({remote}/{branch}): {git_error_text(pulled)}")


def reset_to_remote(repo_dir, remote, branch):
    run_git(repo_dir, "fetch", "--quiet", remote, branch)
    run_git(repo_dir, "reset", "--hard", f"{remote}/{branch}")


def read_single_json(fpath):
    try:
        with open(fpath, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return None
    return data if isinstance(data, dict) else None


def remote_lease_is_non_stale(repo_dir, remote, branch, lease_rel):
    show = run_git(repo_dir, "show", f"{remote}/{branch}:{lease_rel}")
    if show.returncode != 0:
        return False
    try:
        data = json.loads(show.stdout)
    except json.JSONDecodeError:
        return True
    return not (isinstance(data, dict) and data.get("expired_at"))


def cmd_claim(a):
    repo_dir = a.dir
    job_id = validate_job_id(a.job)
    runner = validate_runner_id(a.runner)
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    retries = a.retries
    if retries < 1:
        raise Erro("--retries must be an integer >= 1")

    ensure_clean_and_synced_checkout(repo_dir, remote, branch)
    git_pull_clean(repo_dir, remote, branch)

    queue_cfg, tools_cfg, errors = load_store_configs(repo_dir)
    if errors:
        print("\n".join(errors))
        return 1
    if (queue_cfg or {}).get("job_board", "off") != "on":
        print(JOB_BOARD_OFF_MSG)
        return JOB_BOARD_OFF_CODE
    tools_map = (tools_cfg or {}).get("tools", {})
    tool_id = a.tool
    if tool_id not in tools_map:
        raise Erro(f"unknown tool '{tool_id}' (not in config/tools.json)")
    tool_entry = tools_map[tool_id]

    job_path = os.path.join(repo_dir, "jobs", f"{job_id}.json")
    job = read_single_json(job_path)
    if job is None:
        print(f"claim lost: {job_id} (job not found)")
        return 1

    current_now = now()
    q = load(os.path.join(repo_dir, "state"), "queue")
    row = find_row(q, job.get("issue", "")) if job.get("issue") else None
    live_leases = read_live_leases(repo_dir, current_now)
    leased_job_ids = read_lease_job_ids(repo_dir)
    eligible, _, reason = check_tool_job_eligibility(
        job, row, tool_id, tool_entry, live_leases, leased_job_ids=leased_job_ids, tools_map=tools_map
    )
    if not eligible:
        print(f"claim lost: {job_id} ({reason})")
        return 1

    ttl = lease_ttl_minutes(queue_cfg, job, tool_entry)
    expires_at = iso_plus_minutes(current_now, ttl)
    lease_rel = f"leases/{job_id}.json"
    lease_path = os.path.join(repo_dir, lease_rel)
    existed_before = os.path.exists(lease_path)
    lease = {
        "v": 1,
        "job": job_id,
        "tool": tool_id,
        "runner": runner,
        "attempt": job.get("attempt", 1),
        "claimed_at": current_now,
        "heartbeat_at": current_now,
        "expires_at": expires_at,
    }
    write_text_atomic(lease_path, json.dumps(lease, ensure_ascii=False, indent=2, sort_keys=True) + "\n")

    added = run_git(repo_dir, "add", "--", lease_rel)
    if added.returncode != 0:
        if not existed_before:
            try:
                os.unlink(lease_path)
            except OSError:
                pass
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(added)}")
    committed = run_git(repo_dir, "commit", "--quiet", "-m", f"claim {job_id} ({tool_id})", "--", lease_rel)
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")

    for attempt in range(1, retries + 1):
        pushed = run_git(repo_dir, "push", "--quiet", remote, f"HEAD:{branch}")
        if pushed.returncode == 0:
            print(f"claimed: {job_id} until {expires_at}")
            return 0
        err_text = git_error_text(pushed)
        if not is_non_fast_forward(err_text):
            reset_to_remote(repo_dir, remote, branch)
            raise Erro(f"git push failed ({remote}/{branch}): {err_text}")
        if attempt == retries:
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (push retries exhausted)")
            return 1
        rebased = run_git(repo_dir, "pull", "--rebase", "--quiet", remote, branch)
        if rebased.returncode != 0:
            run_git(repo_dir, "rebase", "--abort")
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (conflict)")
            return 1

        # Re-check remote lease, commit integrity, job attempt, and eligibility (including max_slots) after rebase
        if remote_lease_is_non_stale(repo_dir, remote, branch, lease_rel):
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (already leased)")
            return 1
        if git_ahead_count(repo_dir, remote, branch) != 1:
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (job changed)")
            return 1
        queue_cfg2, tools_cfg2, errors2 = load_store_configs(repo_dir)
        if errors2 or (queue_cfg2 or {}).get("job_board", "off") != "on":
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (config or board changed)")
            return 1
        tool_entry2 = (tools_cfg2 or {}).get("tools", {}).get(tool_id)
        job2 = read_single_json(job_path)
        if tool_entry2 is None or job2 is None:
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (job or tool removed)")
            return 1
        if job2.get("attempt", 1) != lease["attempt"]:
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} (job changed)")
            return 1
        q2 = load(os.path.join(repo_dir, "state"), "queue")
        row2 = find_row(q2, job2.get("issue", "")) if job2.get("issue") else None
        live2 = {k: v for k, v in read_live_leases(repo_dir, current_now).items() if k != job_id}
        leased2 = read_lease_job_ids(repo_dir) - {job_id}
        elig2, _, reason2 = check_tool_job_eligibility(
            job2, row2, tool_id, tool_entry2, live2, leased_job_ids=leased2,
            tools_map=(tools_cfg2 or {}).get("tools", {}),
        )
        if not elig2:
            reset_to_remote(repo_dir, remote, branch)
            print(f"claim lost: {job_id} ({reason2})")
            return 1

    reset_to_remote(repo_dir, remote, branch)
    print(f"claim lost: {job_id} (push retries exhausted)")
    return 1


def push_with_rebase_or_reset(repo_dir, remote, branch, retries):
    """Pushes committed changes with rebase retry; on conflict/exhaustion resets to remote and returns False."""
    for attempt in range(1, retries + 1):
        pushed = run_git(repo_dir, "push", "--quiet", remote, f"HEAD:{branch}")
        if pushed.returncode == 0:
            return True
        err_text = git_error_text(pushed)
        if not is_non_fast_forward(err_text):
            reset_to_remote(repo_dir, remote, branch)
            raise Erro(f"git push failed ({remote}/{branch}): {err_text}")
        if attempt == retries:
            reset_to_remote(repo_dir, remote, branch)
            return False
        rebased = run_git(repo_dir, "pull", "--rebase", "--quiet", remote, branch)
        if rebased.returncode != 0:
            run_git(repo_dir, "rebase", "--abort")
            reset_to_remote(repo_dir, remote, branch)
            return False
    reset_to_remote(repo_dir, remote, branch)
    return False


def cmd_heartbeat(a):
    repo_dir = a.dir
    job_id = validate_job_id(a.job)
    runner = validate_runner_id(a.runner)
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    retries = a.retries
    if retries < 1:
        raise Erro("--retries must be an integer >= 1")

    ensure_clean_and_synced_checkout(repo_dir, remote, branch)
    git_pull_clean(repo_dir, remote, branch)

    queue_cfg, tools_cfg, errors = load_store_configs(repo_dir)
    if errors:
        print("\n".join(errors))
        return 1

    lease_rel = f"leases/{job_id}.json"
    lease_path = os.path.join(repo_dir, lease_rel)
    lease = read_single_json(lease_path)
    if lease is None or lease.get("expired_at") or lease.get("runner") != runner:
        print(f"lease lost: {job_id}")
        return 1

    current_now = now()
    job = read_single_json(os.path.join(repo_dir, "jobs", f"{job_id}.json"))
    tool_entry = ((tools_cfg or {}).get("tools") or {}).get(lease.get("tool"))
    ttl = lease_ttl_minutes(queue_cfg, job, tool_entry)
    expires_at = iso_plus_minutes(current_now, ttl)
    lease["heartbeat_at"] = current_now
    lease["expires_at"] = expires_at
    write_text_atomic(lease_path, json.dumps(lease, ensure_ascii=False, indent=2, sort_keys=True) + "\n")

    added = run_git(repo_dir, "add", "--", lease_rel)
    if added.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(added)}")
    committed = run_git(repo_dir, "commit", "--quiet", "-m", f"heartbeat {job_id} ({runner})", "--", lease_rel)
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")

    if not push_with_rebase_or_reset(repo_dir, remote, branch, retries):
        print(f"lease lost: {job_id}")
        return 1
    print(f"heartbeat: {job_id} until {expires_at}")
    return 0


def cmd_release(a):
    repo_dir = a.dir
    job_id = validate_job_id(a.job)
    runner = validate_runner_id(a.runner)
    reason = (a.reason or "").strip()
    if not reason:
        raise Erro("--reason cannot be empty")
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    retries = a.retries
    if retries < 1:
        raise Erro("--retries must be an integer >= 1")

    ensure_clean_and_synced_checkout(repo_dir, remote, branch)
    git_pull_clean(repo_dir, remote, branch)

    _, _, errors = load_store_configs(repo_dir)
    if errors:
        print("\n".join(errors))
        return 1

    lease_rel = f"leases/{job_id}.json"
    lease_path = os.path.join(repo_dir, lease_rel)
    lease = read_single_json(lease_path)
    if lease is None or lease.get("expired_at") or lease.get("runner") != runner:
        print(f"lease lost: {job_id}")
        return 1

    try:
        os.unlink(lease_path)
    except OSError as e:
        raise Erro(f"cannot delete {lease_rel}: {e.strerror or e}")
    staged = run_git(repo_dir, "add", "-A", "--", lease_rel)
    if staged.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(staged)}")
    committed = run_git(
        repo_dir, "commit", "--quiet", "-m", f"release {job_id} ({runner}): {reason}", "--", lease_rel
    )
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")

    if not push_with_rebase_or_reset(repo_dir, remote, branch, retries):
        print(f"lease lost: {job_id}")
        return 1
    print(f"released: {job_id}")
    return 0


def read_remote_json(repo_dir, remote, branch, rel_path):
    """Reads a JSON object from `<remote>/<branch>:<rel_path>`, or returns None."""
    show = run_git(repo_dir, "show", f"{remote}/{branch}:{rel_path}")
    if show.returncode != 0:
        return None
    try:
        data = json.loads(show.stdout)
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


def can_acquire_lock(lock_data, session_id, previous_id, current_now):
    """Returns True when `session_id` may acquire or renew a coordinator lock."""
    if lock_data is None or not lock_is_live(lock_data, current_now):
        return True
    holder = lock_data.get("session")
    return holder == session_id or (previous_id is not None and holder == previous_id)


def build_lock_payload(queue_key, entry, session_id, existing, current_now):
    """Builds the `queues/<key>/coordinator.json` payload (decision 10 of #4476)."""
    raw_ttl = entry.get("lock_ttl_minutes")
    ttl = raw_ttl if (is_plain_int(raw_ttl) and raw_ttl >= MIN_LOCK_TTL_MINUTES) else DEFAULT_LOCK_TTL_MINUTES
    expires_at = iso_plus_minutes(current_now, ttl)
    is_renewal = (
        existing is not None
        and existing.get("session") == session_id
        and lock_is_live(existing, current_now)
        and isinstance(existing.get("acquired_at"), str)
    )
    acquired_at = existing["acquired_at"] if is_renewal else current_now
    return {
        "v": 1,
        "queue": queue_key,
        "session": session_id,
        "owner_login": entry["owner_login"],
        "acquired_at": acquired_at,
        "renewed_at": current_now,
        "expires_at": expires_at,
    }


def validate_lock_target(repo_dir, queue_key, login):
    """Validates that `queue_key` exists in the store and belongs to `login` (when given)."""
    ensure_store_dir(repo_dir)
    queues, _ = load_store_queues(repo_dir)
    if queue_key not in queues:
        return None, f"no queue {queue_key}"
    entry = queues[queue_key]
    if login is not None and login != entry["owner_login"]:
        return None, f"not your queue: {queue_key} belongs to @{entry['owner_login']}"
    return entry, None


def commit_lock_file(repo_dir, remote, branch, lock_rel, lock_path, lock_data, message):
    """Writes, stages, and commits the lock file; returns False when nothing changed."""
    write_text_atomic(lock_path, json.dumps(lock_data, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
    added = run_git(repo_dir, "add", "--", lock_rel)
    if added.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(added)}")
    if run_git(repo_dir, "diff", "--cached", "--quiet", "--", lock_rel).returncode == 0:
        return False
    committed = run_git(repo_dir, "commit", "--quiet", "-m", message, "--", lock_rel)
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")
    return True


def report_lock_lost(repo_dir, queue_key, fallback):
    """Prints the winning holder from the local checkout (after reset) or a fallback line."""
    remote_lock = read_coordinator_lock(repo_dir, queue_key)
    print(format_locked_line(queue_key, remote_lock) if remote_lock is not None else fallback)


def recheck_lock_after_rebase(repo_dir, remote, branch, queue_key, login, session_id, previous_id, current_now):
    """Re-checks remote lock and queue ownership after a clean rebase."""
    remote_lock = read_remote_json(repo_dir, remote, branch, coordinator_lock_rel(queue_key))
    if remote_lock is not None and not can_acquire_lock(remote_lock, session_id, previous_id, current_now):
        reset_to_remote(repo_dir, remote, branch)
        print(format_locked_line(queue_key, remote_lock))
        return False
    _, err_msg = validate_lock_target(repo_dir, queue_key, login)
    if err_msg is not None:
        reset_to_remote(repo_dir, remote, branch)
        print(err_msg)
        return False
    return True


def push_lock_acquire(repo_dir, remote, branch, retries, queue_key, login, session_id, previous_id, current_now):
    """Pushes a committed lock with rebase+recheck retry; first push wins."""
    for attempt in range(1, retries + 1):
        pushed = run_git(repo_dir, "push", "--quiet", remote, f"HEAD:{branch}")
        if pushed.returncode == 0:
            return True
        err_text = git_error_text(pushed)
        if not is_non_fast_forward(err_text):
            reset_to_remote(repo_dir, remote, branch)
            raise Erro(f"git push failed ({remote}/{branch}): {err_text}")
        if attempt == retries:
            break
        rebased = run_git(repo_dir, "pull", "--rebase", "--quiet", remote, branch)
        if rebased.returncode != 0:
            run_git(repo_dir, "rebase", "--abort")
            reset_to_remote(repo_dir, remote, branch)
            report_lock_lost(repo_dir, queue_key, f"locked: {queue_key} (conflict)")
            return False
        if not recheck_lock_after_rebase(repo_dir, remote, branch, queue_key, login, session_id, previous_id, current_now):
            return False
    reset_to_remote(repo_dir, remote, branch)
    report_lock_lost(repo_dir, queue_key, f"locked: {queue_key} (push retries exhausted)")
    return False


def release_queue_lock(repo_dir, remote, branch, retries, queue_key, session_id):
    """Deletes `queues/<key>/coordinator.json` and pushes only when `session_id` holds it."""
    lock_rel = coordinator_lock_rel(queue_key)
    lock_path = os.path.join(repo_dir, lock_rel)
    existing = read_coordinator_lock(repo_dir, queue_key)
    if existing is None or existing.get("session") != session_id:
        if existing is not None and lock_is_live(existing, now()):
            print(format_locked_line(queue_key, existing))
        else:
            print(f"lock not held by {session_id}: {queue_key}")
        return 1
    try:
        os.unlink(lock_path)
    except OSError as e:
        raise Erro(f"cannot delete {lock_rel}: {e.strerror or e}")
    staged = run_git(repo_dir, "add", "-A", "--", lock_rel)
    if staged.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(staged)}")
    committed = run_git(repo_dir, "commit", "--quiet", "-m", f"release lock {queue_key} ({session_id})", "--", lock_rel)
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")
    if not push_with_rebase_or_reset(repo_dir, remote, branch, retries):
        report_lock_lost(repo_dir, queue_key, f"lock not held by {session_id}: {queue_key}")
        return 1
    print(f"lock released: {queue_key}")
    return 0


def parse_lock_args(a):
    """Validates and normalizes `lock` CLI arguments."""
    queue_key = (a.queue or "").strip()
    if not queue_key:
        raise Erro("--queue must be a non-empty string")
    if not non_empty_string(a.session):
        raise Erro("--session must be a non-empty string")
    session_id = a.session.strip()
    login = a.login.strip() if non_empty_string(a.login) else None
    if not a.release and login is None:
        raise Erro("--login is required unless --release is set")
    previous_id = a.previous.strip() if non_empty_string(a.previous) else None
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    if a.retries < 1:
        raise Erro("--retries must be an integer >= 1")
    return queue_key, session_id, login, previous_id, remote, branch, a.retries


def cmd_lock(a):
    """Acquires, renews, or releases a queue's coordinator lock via optimistic Git push (decision 10 of #4476)."""
    repo_dir = a.dir
    queue_key, session_id, login, previous_id, remote, branch, retries = parse_lock_args(a)
    ensure_clean_and_synced_checkout(repo_dir, remote, branch)
    git_pull_clean(repo_dir, remote, branch)
    entry, err_msg = validate_lock_target(repo_dir, queue_key, login)
    if err_msg is not None:
        print(err_msg)
        return 1
    if a.release:
        return release_queue_lock(repo_dir, remote, branch, retries, queue_key, session_id)
    current_now = now()
    existing = read_coordinator_lock(repo_dir, queue_key)
    if not can_acquire_lock(existing, session_id, previous_id, current_now):
        print(format_locked_line(queue_key, existing))
        return 1
    lock_data = build_lock_payload(queue_key, entry, session_id, existing, current_now)
    lock_rel = coordinator_lock_rel(queue_key)
    committed = commit_lock_file(
        repo_dir, remote, branch, lock_rel, os.path.join(repo_dir, lock_rel), lock_data, f"lock {queue_key} ({session_id})"
    )
    if committed and not push_lock_acquire(repo_dir, remote, branch, retries, queue_key, login, session_id, previous_id, current_now):
        return 1
    print(f"lock: {queue_key} held by {session_id} until {format_hhmm(lock_data['expires_at'])}Z")
    return 0


DEFAULT_STAGE_RESERVATION_TTL_HOURS = 24
RESERVATION_FINAL_STATUS = ("concluída", "recusada")
RESERVATION_FILE_RE = re.compile(r"^stage-(\d+)\.json$")


def reservation_rel(issue):
    """Returns the store-relative path `reservations/stage-<n>.json` for a normalized issue."""
    return f"reservations/stage-{issue.lstrip('#')}.json"


def iso_plus_hours(iso_str, hours):
    return iso_plus_minutes(iso_str, hours * 60)


def stage_reservation_ttl_hours(store_dir, queue_cfg=None):
    """Returns `stage_reservation_ttl_hours` from `config/queue.json`, defaulting to 24 (decision 17)."""
    if queue_cfg is None:
        q_path = os.path.join(store_dir, "config", "queue.json")
        queue_cfg = load_render_config(store_dir, q_path) if os.path.isfile(q_path) else {}
    raw = (queue_cfg or {}).get("stage_reservation_ttl_hours")
    return raw if (is_plain_int(raw) and raw >= 1) else DEFAULT_STAGE_RESERVATION_TTL_HOURS


def valid_reservation_obj(data):
    """Returns True when `data` has the required stage reservation fields and valid ISO timestamps."""
    if not isinstance(data, dict):
        return False
    if not all(non_empty_string(data.get(k)) for k in ("issue", "queue", "owner_login", "expires_at")):
        return False
    try:
        check_iso(data["expires_at"])
    except Erro:
        return False
    return True


def read_reservation(store_dir, issue):
    """Reads `reservations/stage-<n>.json`, returning None when absent or malformed."""
    data = read_single_json(os.path.join(store_dir, reservation_rel(issue)))
    return data if valid_reservation_obj(data) else None


def list_reservations(store_dir):
    """Lists all valid stage reservations in `<store>/reservations/`, sorted by issue number."""
    res_dir = os.path.join(store_dir, "reservations")
    if not os.path.isdir(res_dir):
        return []
    items = []
    for name in sorted(os.listdir(res_dir)):
        m = RESERVATION_FILE_RE.fullmatch(name)
        if not m:
            continue
        data = read_single_json(os.path.join(res_dir, name))
        if valid_reservation_obj(data):
            items.append((int(m.group(1)), data))
    items.sort(key=lambda pair: pair[0])
    return [data for _, data in items]


def row_is_started_active(row):
    """True when a row is started (active `STARTED_STATUS` or `aguardando` with `started` set)."""
    return bool(row and is_started(row))


def is_reservation_store(store_root):
    """True when `store_root` is an actual queue store (not a bare `../config/queue.json` fixture)."""
    if store_root is None:
        return False
    return any(
        os.path.exists(os.path.join(store_root, rel))
        for rel in (
            "reservations",
            os.path.join("config", "queues.json"),
            os.path.join("config", "tools.json"),
            ".git",
        )
    )


def reservation_status(res, owner_row, current_now):
    """Returns `'started'`, `'reserved'`, or `'expired'` for a reservation (decisions 17, 21)."""
    if row_is_started_active(owner_row):
        return "started"
    return "reserved" if check_iso(res["expires_at"]) >= current_now else "expired"


def queue_label_for(queues, queue_key):
    entry = queues.get(queue_key)
    return entry["label"] if entry else queue_key


def find_queue_row(store_dir, queue_entry, issue):
    """Reads `issue` from a queue entry's `queue.json`, or returns None if absent."""
    if not queue_entry:
        return None
    q_dir = os.path.join(store_dir, queue_entry["folder"])
    if not os.path.isfile(os.path.join(q_dir, "queue.json")):
        return None
    return find_row(load(q_dir, "queue"), issue)


def resolve_queue_folder(state_dir):
    """Resolves `(store_root, queue_key, queue_entry)` for a store queue folder, or raises Erro."""
    store_root = find_store_root(state_dir)
    q_info = queue_for_state_dir(state_dir) if store_root is not None else None
    if store_root is None or q_info is None:
        raise Erro(f"folder is not a registered queue state folder inside a store: {state_dir}")
    return store_root, q_info[0], q_info[1]


def check_row_reservation_guard(state_dir, issue):
    """Decision 20: in a store queue folder, creating a new row or `reentra` requires this queue's live reservation."""
    q_info = queue_for_state_dir(state_dir)
    store_root = find_store_root(state_dir) if q_info is not None else None
    if q_info is None or not is_reservation_store(store_root):
        return
    queue_key = q_info[0]
    res = read_reservation(store_root, issue)
    if res is None or res.get("queue") != queue_key or check_iso(res["expires_at"]) < now():
        raise Erro(f"no reservation: take {issue} first")


def unreserved_queue_issues(q, live_issues):
    """Returns non-final row issues in `q` that do not have a live reservation."""
    return [
        r["issue"] for r in q
        if r.get("status") not in RESERVATION_FINAL_STATUS and r["issue"] not in live_issues
    ]


def format_show_reservation_lines(state_dir, q, current_now):
    """Formats `reservations:` and `without reservation:` lines for `show` inside a store (decisions 5, 21)."""
    q_info = queue_for_state_dir(state_dir)
    store_root = find_store_root(state_dir) if q_info is not None else None
    if q_info is None or not is_reservation_store(store_root):
        return []
    queue_key = q_info[0]
    parts = []
    live_issues = set()
    for res in list_reservations(store_root):
        if res["queue"] != queue_key:
            continue
        st = reservation_status(res, find_row(q, res["issue"]), current_now)
        parts.append(f"{res['issue']} {st} (until {format_hhmm(res['expires_at'])}Z)")
        if st != "expired":
            live_issues.add(res["issue"])
    unreserved = unreserved_queue_issues(q, live_issues)
    return [
        "reservations: " + (", ".join(parts) or "none"),
        "without reservation: " + (", ".join(unreserved) or "none"),
    ]


def stage_and_commit_paths(repo_dir, remote, branch, rel_paths, message):
    """Stages `rel_paths` (including deletions) and commits when staged changes exist."""
    unique_paths = list(dict.fromkeys(rel_paths))
    if not unique_paths:
        return False
    added = run_git(repo_dir, "add", "-A", "--", *unique_paths)
    if added.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(added)}")
    if run_git(repo_dir, "diff", "--cached", "--quiet", "--", *unique_paths).returncode == 0:
        return False
    committed = run_git(repo_dir, "commit", "--quiet", "-m", message, "--", *unique_paths)
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")
    return True


def run_optimistic_store_op(store_root, remote, branch, retries, op_fn):
    """Runs `op_fn()` -> `(result, committed)` with reset+retry on non-fast-forward push."""
    result = None
    for attempt in range(1, retries + 1):
        result, committed = op_fn()
        if not committed:
            return result
        pushed = run_git(store_root, "push", "--quiet", remote, f"HEAD:{branch}")
        if pushed.returncode == 0:
            return result
        err_text = git_error_text(pushed)
        reset_to_remote(store_root, remote, branch)
        if not is_non_fast_forward(err_text):
            raise Erro(f"git push failed ({remote}/{branch}): {err_text}")
        if attempt == retries:
            raise Erro(f"git push failed after {retries} attempts ({remote}/{branch}): {err_text}")
    return result


def check_other_queue_rows_for_take(store_root, queues, queue_key, issue, existing):
    """Returns a `taken:` message if another queue holds a blocking non-final row for `issue`."""
    for okey in ordered_queue_keys(queues):
        if okey == queue_key:
            continue
        oentry = queues[okey]
        orow = find_queue_row(store_root, oentry, issue)
        if orow is None or orow.get("status") in RESERVATION_FINAL_STATUS:
            continue
        if row_is_started_active(orow) or existing is None:
            return f"taken: {issue} is a row of queue {oentry['label']}"
    return None


def check_take_conflict(store_root, queues, queue_key, issue, current_now):
    """Returns a `taken:` refusal line if another queue blocks `take` on `issue`, else None."""
    existing = read_reservation(store_root, issue)
    if existing is not None and existing["queue"] != queue_key:
        other_key = existing["queue"]
        other_entry = queues.get(other_key)
        other_row = find_queue_row(store_root, other_entry, issue)
        if reservation_status(existing, other_row, current_now) != "expired":
            label = queue_label_for(queues, other_key)
            login = existing.get("owner_login") or (other_entry or {}).get("owner_login", "")
            return f"taken: {issue} by queue {label} (@{login}) until {format_hhmm(existing['expires_at'])}Z"
    return check_other_queue_rows_for_take(store_root, queues, queue_key, issue, existing)


def build_reservation_payload(issue, queue_key, queue_entry, session_id, existing, own_row, current_now, ttl_hours):
    """Builds `reservations/stage-<n>.json` payload (decisions 15, 16, 17)."""
    is_own_live = (
        existing is not None
        and existing.get("queue") == queue_key
        and reservation_status(existing, own_row, current_now) != "expired"
        and isinstance(existing.get("reserved_at"), str)
    )
    reserved_at = existing["reserved_at"] if is_own_live else current_now
    return {
        "v": 1,
        "issue": issue,
        "queue": queue_key,
        "owner_login": queue_entry["owner_login"],
        "session": session_id,
        "reserved_at": reserved_at,
        "renewed_at": current_now,
        "expires_at": iso_plus_hours(current_now, ttl_hours),
    }


def attempt_take_once(store_root, queue_key, issues, session_id, current_now, remote, branch):
    """Evaluates, writes, and commits all eligible stage reservations for one push attempt."""
    queues, _ = load_store_queues(store_root)
    queue_entry = queues[queue_key]
    ttl_hours = stage_reservation_ttl_hours(store_root)
    outcomes = []
    rel_paths = []
    reserved_issues = []
    for issue in issues:
        conflict = check_take_conflict(store_root, queues, queue_key, issue, current_now)
        if conflict is not None:
            outcomes.append(("taken", conflict))
            continue
        existing = read_reservation(store_root, issue)
        own_row = find_queue_row(store_root, queue_entry, issue)
        payload = build_reservation_payload(
            issue, queue_key, queue_entry, session_id, existing, own_row, current_now, ttl_hours
        )
        rel = reservation_rel(issue)
        write_text_atomic(os.path.join(store_root, rel), json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
        rel_paths.append(rel)
        reserved_issues.append(issue)
        outcomes.append(("reserved", f"reserved: {issue} until {payload['expires_at']}"))
    msg = f"take {' '.join(reserved_issues)} ({queue_key})"
    committed = stage_and_commit_paths(store_root, remote, branch, rel_paths, msg) if rel_paths else False
    return outcomes, committed


def parse_take_args(a):
    """Validates and normalizes `take` CLI arguments."""
    issues = list(dict.fromkeys(norm_issue(x) for x in a.issues))
    if not issues:
        raise Erro("at least one issue number is required")
    if not non_empty_string(a.session):
        raise Erro("--session must be a non-empty string")
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    if a.retries < 1:
        raise Erro("--retries must be an integer >= 1")
    return issues, a.session.strip(), remote, branch, a.retries


def cmd_take(a):
    """Atomically reserves one or more stages for this queue via optimistic Git push (decision 16)."""
    store_root, queue_key, _ = resolve_queue_folder(a.dir)
    issues, session_id, remote, branch, retries = parse_take_args(a)
    ensure_clean_and_synced_checkout(store_root, remote, branch)
    git_pull_clean(store_root, remote, branch)
    current_now = now()
    outcomes = run_optimistic_store_op(
        store_root, remote, branch, retries,
        lambda: attempt_take_once(store_root, queue_key, issues, session_id, current_now, remote, branch),
    )
    for _, line in outcomes:
        print(line)
    return 0 if all(kind == "reserved" for kind, _ in outcomes) else 1


def previous_uninterrupted_expiry(store_root, issue, queue_key):
    """Returns the last `expires_at` of `(issue, queue_key)` before any deletion in git history, or None."""
    rel = reservation_rel(issue)
    hist = run_git(store_root, "log", "-n", "200", "--format=%H", "--", rel)
    if hist.returncode != 0:
        return None
    for sha in hist.stdout.splitlines():
        show = run_git(store_root, "show", f"{sha}:{rel}")
        if show.returncode != 0:
            return None
        try:
            data = json.loads(show.stdout)
        except json.JSONDecodeError:
            continue
        if valid_reservation_obj(data) and data["queue"] == queue_key:
            return data["expires_at"]
    return None


def previous_expiry_for_queue(store_root, issue, queue_key, fallback_iso):
    """Looks up the last `expires_at` recorded for `(issue, queue_key)` in git history."""
    return previous_uninterrupted_expiry(store_root, issue, queue_key) or fallback_iso


def remove_rows_with_logs(state_dir, removals, current_now):
    """Removes `(issue, log_text)` entries via `Sessao` (refreshing `meta.json`) and appends `log.json`."""
    remove_set = {issue for issue, _ in removals} - {None}
    s = open_session(state_dir)
    if remove_set:
        s.data["queue"] = [r for r in s.get("queue") if r["issue"] not in remove_set]
        s.touch("queue")
    lg = s.get("log")
    for _, text in removals:
        lg.append({"at": current_now, "text": text})
    s.touch("log")
    with contextlib.redirect_stdout(io.StringIO()):
        s.commit()
    return list(s.dirty)


def renew_own_reservations(store_root, queue_key, own_q, current_now, ttl_hours):
    """Renews active/unclaimed-expired own reservations and deletes `concluída`/`recusada` ones."""
    renewed = []
    changed = []
    for res in list_reservations(store_root):
        if res["queue"] != queue_key:
            continue
        rel = reservation_rel(res["issue"])
        fpath = os.path.join(store_root, rel)
        row = find_row(own_q, res["issue"])
        if row is not None and row.get("status") in RESERVATION_FINAL_STATUS:
            os.unlink(fpath)
            changed.append(rel)
            continue
        updated = dict(res)
        updated["renewed_at"] = current_now
        updated["expires_at"] = iso_plus_hours(current_now, ttl_hours)
        write_text_atomic(fpath, json.dumps(updated, ensure_ascii=False, indent=2, sort_keys=True) + "\n")
        changed.append(rel)
        renewed.append(res["issue"])
    return renewed, changed


def collect_lost_rows(store_root, queues, queue_key, own_q, current_now):
    """Finds not-started rows whose reservation was taken by another queue after expiry."""
    removals = []
    for row in own_q:
        if row_is_started_active(row) or row.get("status") in RESERVATION_FINAL_STATUS:
            continue
        res = read_reservation(store_root, row["issue"])
        if res is None or res["queue"] == queue_key:
            continue
        other_label = queue_label_for(queues, res["queue"])
        exp_iso = previous_expiry_for_queue(store_root, row["issue"], queue_key, res.get("reserved_at", current_now))
        line = f"lost: {row['issue']} (expired {format_hhmm(exp_iso)}Z, now queue {other_label})"
        removals.append((row["issue"], line))
    return removals


def already_logged_loss(own_log, issue, exp_iso):
    """True when `own_log` already recorded a `lost: <issue>` entry at or after `exp_iso`."""
    prefix = f"lost: {issue} "
    return any(
        entry.get("at", "") >= exp_iso and entry.get("text", "").startswith(prefix)
        for entry in own_log
    )


def collect_lost_rowless(store_root, queues, queue_key, own_q, own_log):
    """Finds reservations lost to another queue that never became a row in `own_q`."""
    losses = []
    for res in list_reservations(store_root):
        if res["queue"] == queue_key or find_row(own_q, res["issue"]) is not None:
            continue
        exp_iso = previous_uninterrupted_expiry(store_root, res["issue"], queue_key)
        if exp_iso is None or already_logged_loss(own_log, res["issue"], exp_iso):
            continue
        other_label = queue_label_for(queues, res["queue"])
        losses.append((None, f"lost: {res['issue']} (expired {format_hhmm(exp_iso)}Z, now queue {other_label})"))
    return losses


def attempt_renew_once(store_root, queue_key, current_now, remote, branch):
    """Performs one renew pass and commits all reservation/row updates in a single commit."""
    queues, _ = load_store_queues(store_root)
    queue_entry = queues[queue_key]
    state_dir = os.path.join(store_root, queue_entry["folder"])
    own_q = load(state_dir, "queue")
    own_log = load(state_dir, "log")
    ttl_hours = stage_reservation_ttl_hours(store_root)
    renewed, changed = renew_own_reservations(store_root, queue_key, own_q, current_now, ttl_hours)
    losses = collect_lost_rows(store_root, queues, queue_key, own_q, current_now)
    losses.extend(collect_lost_rowless(store_root, queues, queue_key, own_q, own_log))
    if losses:
        written = remove_rows_with_logs(state_dir, losses, current_now)
        changed.extend(f"{queue_entry['folder']}/{name}.json" for name in written)
        changed = render_readme_for_push(store_root, changed)
    committed = stage_and_commit_paths(store_root, remote, branch, changed, f"renew reservations ({queue_key})")
    return (renewed, [line for _, line in losses]), committed


def cmd_renew(a):
    """Renews this queue's stage reservations in one commit and push (decision 18)."""
    store_root, queue_key, _ = resolve_queue_folder(a.dir)
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    if a.retries < 1:
        raise Erro("--retries must be an integer >= 1")
    ensure_clean_and_synced_checkout(store_root, remote, branch)
    git_pull_clean(store_root, remote, branch)
    current_now = now()
    renewed, lost_lines = run_optimistic_store_op(
        store_root, remote, branch, a.retries,
        lambda: attempt_renew_once(store_root, queue_key, current_now, remote, branch),
    )
    print("renewed: " + (", ".join(renewed) or "none"))
    for line in lost_lines:
        print(line)
    return 0


def delete_reservation_and_row(store_root, target_entry, issue, log_text, current_now):
    """Deletes `reservations/stage-<n>.json` and removes a non-final `issue` row from `target_entry`'s state."""
    changed = []
    rel = reservation_rel(issue)
    fpath = os.path.join(store_root, rel)
    if os.path.isfile(fpath):
        os.unlink(fpath)
        changed.append(rel)
    if target_entry is not None:
        target_dir = os.path.join(store_root, target_entry["folder"])
        if os.path.isfile(os.path.join(target_dir, "queue.json")):
            row = find_row(load(target_dir, "queue"), issue)
            if row is not None and row.get("status") not in RESERVATION_FINAL_STATUS:
                written = remove_rows_with_logs(target_dir, [(issue, log_text)], current_now)
                changed.extend(f"{target_entry['folder']}/{name}.json" for name in written)
                changed = render_readme_for_push(store_root, changed)
    return changed


def attempt_force_drop(store_root, queues, queue_cfg, queue_key, issue, current_now, remote, branch):
    """Handles `drop --force`: repository owner only, on another queue's not-started reservation."""
    repo_owner = default_queue_entry(queue_cfg)["owner_login"]
    caller_entry = queues[queue_key]
    if caller_entry["owner_login"] != repo_owner:
        return (1, f"drop: --force requires the repository owner (@{repo_owner})"), False
    res = read_reservation(store_root, issue)
    if res is None:
        return (1, f"drop: {issue} has no reservation"), False
    target_key = res["queue"]
    if target_key == queue_key:
        return (1, "drop: --force is only for another queue's reservation"), False
    target_entry = queues.get(target_key)
    if row_is_started_active(find_queue_row(store_root, target_entry, issue)):
        return (1, f"drop: {issue} started; a started stage stays with its queue"), False
    log_text = f"dropped {issue} (force by queue {caller_entry['label']})"
    changed = delete_reservation_and_row(store_root, target_entry, issue, log_text, current_now)
    committed = stage_and_commit_paths(store_root, remote, branch, changed, f"force drop {issue} ({queue_key})")
    return (0, f"dropped: {issue} (force, was queue {queue_label_for(queues, target_key)})"), committed


def attempt_own_drop(store_root, queues, queue_key, issue, current_now, remote, branch):
    """Handles `drop` (without `--force`) for a not-started stage of this queue."""
    own_entry = queues[queue_key]
    own_row = find_queue_row(store_root, own_entry, issue)
    if row_is_started_active(own_row):
        return (1, f"drop: {issue} started; a started stage stays with its queue"), False
    res = read_reservation(store_root, issue)
    if res is not None and res["queue"] != queue_key:
        return (1, f"drop: {issue} belongs to queue {queue_label_for(queues, res['queue'])}"), False
    has_droppable_row = own_row is not None and own_row.get("status") not in RESERVATION_FINAL_STATUS
    if res is None and not has_droppable_row:
        return (1, f"drop: {issue} is not reserved by this queue"), False
    changed = delete_reservation_and_row(store_root, own_entry, issue, f"dropped {issue}", current_now)
    committed = stage_and_commit_paths(store_root, remote, branch, changed, f"drop {issue} ({queue_key})")
    return (0, f"dropped: {issue}"), committed


def attempt_drop_once(store_root, queue_key, issue, force, current_now, remote, branch):
    queues, _ = load_store_queues(store_root)
    q_path = os.path.join(store_root, "config", "queue.json")
    queue_cfg = load_render_config(store_root, q_path) if os.path.isfile(q_path) else {}
    if force:
        return attempt_force_drop(store_root, queues, queue_cfg, queue_key, issue, current_now, remote, branch)
    return attempt_own_drop(store_root, queues, queue_key, issue, current_now, remote, branch)


def cmd_drop(a):
    """Releases a not-started stage reservation and removes its row with a log entry (decision 19)."""
    store_root, queue_key, _ = resolve_queue_folder(a.dir)
    issue = norm_issue(a.issue)
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    if a.retries < 1:
        raise Erro("--retries must be an integer >= 1")
    ensure_clean_and_synced_checkout(store_root, remote, branch)
    git_pull_clean(store_root, remote, branch)
    current_now = now()
    rc, msg = run_optimistic_store_op(
        store_root, remote, branch, a.retries,
        lambda: attempt_drop_once(store_root, queue_key, issue, a.force, current_now, remote, branch),
    )
    print(msg)
    return rc


def cmd_reservations(a):
    """Lists all stage reservations in the store as `reserved`, `started`, or `expired` (decision 21)."""
    store_dir = a.dir
    ensure_store_dir(store_dir)
    queues, _ = load_store_queues(store_dir)
    current_now = now()
    for res in list_reservations(store_dir):
        q_key = res["queue"]
        q_entry = queues.get(q_key)
        label = queue_label_for(queues, q_key)
        login = res.get("owner_login") or (q_entry or {}).get("owner_login", "")
        state = reservation_status(res, find_queue_row(store_dir, q_entry, res["issue"]), current_now)
        print(f"{res['issue']} queue {label} (@{login}) {state} until {format_hhmm(res['expires_at'])}Z")
    return 0


def parse_findings_arg(raw):
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    out = {}
    for p in parts:
        k, sep, v = p.partition("=")
        k = k.strip()
        v = v.strip()
        if not sep or k not in ("high", "medium", "low") or k in out:
            raise Erro(f"invalid --findings '{raw}': expected high=<k>,medium=<k>,low=<k>")
        if not v.isdigit():
            raise Erro(f"invalid --findings '{raw}': '{k}' must be a non-negative integer")
        out[k] = int(v)
    if set(out.keys()) != {"high", "medium", "low"}:
        raise Erro(f"invalid --findings '{raw}': expected high=<k>,medium=<k>,low=<k>")
    return out


def parse_pr_arg(raw):
    s = str(raw).strip().lstrip("#")
    if not s.isdigit() or int(s) < 1:
        raise Erro(f"invalid --pr '{raw}': must be a positive integer")
    return int(s)


USAGE_INT_KEYS = ("in", "out", "cache", "wall", "runs", "bypass")
USAGE_FRACTION_KEYS = ("q5h", "qweek")
USAGE_KEYS = USAGE_INT_KEYS + USAGE_FRACTION_KEYS  # the order of the `log` suffix
USAGE_FRACTION_RE = re.compile(r"^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$")


def usage_value_ok(key, val):
    """One `usage` value (decision 5 of #3404): a non-negative integer, or `<before>-<after>` remaining fractions (0 to 1)."""
    if key in USAGE_INT_KEYS:
        return is_plain_int(val) and val >= 0
    if key in USAGE_FRACTION_KEYS and isinstance(val, str):
        m = USAGE_FRACTION_RE.fullmatch(val)
        return bool(m) and float(m.group(1)) <= 1 and float(m.group(2)) <= 1
    return False


def parse_usage_arg(raw):
    out = {}
    for part in str(raw).split(","):
        key, sep, val = part.strip().partition("=")
        if not sep or key not in USAGE_KEYS or key in out:
            raise Erro(f"invalid --usage '{raw}': expected <k>=<v>,... with k in {', '.join(USAGE_KEYS)}, each once")
        if key in USAGE_INT_KEYS:
            val = int(val) if re.fullmatch(r"\d+", val) else None
        if not usage_value_ok(key, val):
            raise Erro(f"invalid --usage '{raw}': bad value for '{key}' (integer >= 0, or <fraction>-<fraction> for q5h and qweek)")
        out[key] = val
    return out


def valid_usage_obj(usage):
    return isinstance(usage, dict) and bool(usage) and all(k in USAGE_KEYS and usage_value_ok(k, v) for k, v in usage.items())


def format_usage(usage):
    return ",".join(f"{k}={usage[k]}" for k in USAGE_KEYS if k in usage)


def cmd_emit(a):
    repo_dir = a.dir
    job_id = validate_job_id(a.job)
    runner = validate_runner_id(a.runner)
    outcome = a.outcome
    if outcome not in EMIT_OUTCOMES:
        raise Erro(f"invalid --outcome '{outcome}'")
    usage = parse_usage_arg(a.usage) if a.usage is not None else None
    remote = validate_git_ref_arg("--remote", a.remote)
    branch = validate_git_ref_arg("--branch", a.branch)
    retries = a.retries
    if retries < 1:
        raise Erro("--retries must be an integer >= 1")

    ensure_clean_and_synced_checkout(repo_dir, remote, branch)
    git_pull_clean(repo_dir, remote, branch)

    queue_cfg, tools_cfg, errors = load_store_configs(repo_dir)
    if errors:
        print("\n".join(errors))
        return 1
    if (queue_cfg or {}).get("job_board", "off") != "on":
        print(JOB_BOARD_OFF_MSG)
        return JOB_BOARD_OFF_CODE
    tools_map = (tools_cfg or {}).get("tools", {})
    tool_id = a.tool
    if tool_id not in tools_map:
        raise Erro(f"unknown tool '{tool_id}' (not in config/tools.json)")

    job = read_single_json(os.path.join(repo_dir, "jobs", f"{job_id}.json"))
    if job is None:
        print(f"lease lost: {job_id}")
        return 1
    kind = job.get("kind", "")

    # Validate outcome and kind-specific flags (decision 16)
    findings = None
    if a.findings is not None:
        if kind not in ("tester", "retest"):
            raise Erro(f"--findings is only allowed on tester/retest jobs, not '{kind}'")
        findings = parse_findings_arg(a.findings)
    elif outcome == "done" and kind in ("tester", "retest"):
        raise Erro(f"--findings is required when emitting done for '{kind}'")

    retest = None
    if a.retest is not None:
        if kind != "fix":
            raise Erro(f"--retest is only allowed on fix jobs, not '{kind}'")
        if a.retest not in ("yes", "no"):
            raise Erro("--retest must be 'yes' or 'no'")
        retest = a.retest
    elif outcome == "done" and kind == "fix":
        raise Erro("--retest is required when emitting done for 'fix'")

    pr_num = None
    if a.pr is not None:
        pr_num = parse_pr_arg(a.pr)
    elif outcome == "done" and kind in ("phase", "via_rapida"):
        raise Erro(f"--pr is required when emitting done for '{kind}'")

    if outcome == "refused" and kind != "via_rapida":
        raise Erro(f"outcome 'refused' is only allowed on via_rapida jobs, not '{kind}'")

    # Lease check (decision 16 + amendment A4: live lease or runner's own stale lease)
    current_now = now()
    lease = read_single_json(os.path.join(repo_dir, "leases", f"{job_id}.json"))
    if lease is None or lease.get("runner") != runner or lease.get("tool") != tool_id:
        print(f"lease lost: {job_id}")
        return 1
    is_stale = bool(lease.get("expired_at"))
    if not is_stale:
        exp_raw = lease.get("expires_at")
        if not isinstance(exp_raw, str):
            print(f"lease lost: {job_id}")
            return 1
        try:
            exp_iso = check_iso(exp_raw)
        except Erro:
            print(f"lease lost: {job_id}")
            return 1
        if exp_iso < current_now:
            is_stale = True

    compact_ts = current_now.replace("-", "").replace(":", "")
    inbox_dir = os.path.join(repo_dir, "events", "inbox")
    os.makedirs(inbox_dir, exist_ok=True)
    base_name = f"{compact_ts}-{tool_id}-{job_id}"
    event_rel = f"events/inbox/{base_name}.json"
    event_path = os.path.join(repo_dir, event_rel)
    seq = 1
    while os.path.exists(event_path):
        seq += 1
        event_rel = f"events/inbox/{base_name}-{seq}.json"
        event_path = os.path.join(repo_dir, event_rel)

    payload = {
        "v": 1,
        "type": "job_result",
        "job": job_id,
        "tool": tool_id,
        "runner": runner,
        "attempt": lease.get("attempt", job.get("attempt", 1)),
        "outcome": outcome,
        "at": current_now,
    }
    if pr_num is not None:
        payload["pr"] = pr_num
    if findings is not None:
        payload["findings"] = findings
    if retest is not None:
        payload["retest"] = retest
    if a.note:
        payload["note"] = a.note
    if usage is not None:
        payload["usage"] = usage
    if is_stale:
        payload["late"] = True

    write_text_atomic(event_path, json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n")

    added = run_git(repo_dir, "add", "--", event_rel)
    if added.returncode != 0:
        try:
            os.unlink(event_path)
        except OSError:
            pass
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git add failed: {git_error_text(added)}")
    committed = run_git(
        repo_dir, "commit", "--quiet", "-m", f"emit {job_id}: {outcome} ({tool_id})", "--", event_rel
    )
    if committed.returncode != 0:
        reset_to_remote(repo_dir, remote, branch)
        raise Erro(f"git commit failed: {git_error_text(committed)}")

    if not push_with_rebase_or_reset(repo_dir, remote, branch, retries):
        print(f"push conflict after {retries} attempts", file=sys.stderr)
        return 1
    print(f"emitted: {event_rel}")
    return 0


# --- Multi-agent job board: reconcile (JL4, stage #3403) ---


def validate_inbox_event_base(ev):
    if not isinstance(ev, dict):
        return False
    if not (is_plain_int(ev.get("v")) and ev["v"] == 1) or ev.get("type") != "job_result":
        return False
    job_val = ev.get("job")
    tool_val = ev.get("tool")
    runner_val = ev.get("runner")
    if not (isinstance(job_val, str) and job_val.strip()):
        return False
    if not (isinstance(tool_val, str) and TOOL_ID_RE.fullmatch(tool_val)):
        return False
    if not (isinstance(runner_val, str) and RUNNER_ID_RE.fullmatch(runner_val)):
        return False
    if ev.get("outcome") not in EMIT_OUTCOMES:
        return False
    if "note" in ev and ev["note"] is not None and not isinstance(ev["note"], str):
        return False
    if "usage" in ev and not valid_usage_obj(ev["usage"]):
        return False
    return True


def validate_inbox_event_for_kind(ev, kind):
    outcome = ev["outcome"]
    if outcome == "refused" and kind != "via_rapida":
        return False
    if "findings" in ev:
        if kind not in ("tester", "retest"):
            return False
        f = ev["findings"]
        if not isinstance(f, dict):
            return False
        for k in ("high", "medium", "low"):
            if not (is_plain_int(f.get(k)) and f[k] >= 0):
                return False
    elif outcome == "done" and kind in ("tester", "retest"):
        return False
    if "retest" in ev:
        if kind != "fix" or ev["retest"] not in ("yes", "no"):
            return False
    elif outcome == "done" and kind == "fix":
        return False
    if "pr" in ev:
        if not (is_plain_int(ev["pr"]) and ev["pr"] >= 1):
            return False
    elif outcome == "done" and kind in ("phase", "via_rapida"):
        return False
    return True


def move_file_unique(src, dest_dir, name):
    os.makedirs(dest_dir, exist_ok=True)
    stem, ext = os.path.splitext(name)
    dest = os.path.join(dest_dir, name)
    seq = 1
    while os.path.exists(dest):
        seq += 1
        dest = os.path.join(dest_dir, f"{stem}-{seq}{ext}")
    os.replace(src, dest)


def run_batch_subcmd(parser, state_dir, argv):
    try:
        sub = parser.parse_args([argv[0], state_dir] + argv[1:])
        rc = sub.fn(sub)
    except SystemExit as e:
        raise Erro(f"batch subcommand '{argv[0]}' invalid arguments (exit {e.code})")
    if rc:
        raise Erro(f"batch subcommand '{argv[0]}' failed with exit {rc}")


def next_stage_after_phases(plan):
    raw_tester = (plan_field(plan or "", "testador") or "").strip().lower()
    return "Fechamento" if raw_tester == "nenhum" else "Testador"


def count_cl_phases(row):
    return sum(1 for code, _ in parse_row_phases(row.get("phases") or "") if re.fullmatch(r"CL\d+", code))


def all_plan_phases_ok(row):
    plan_phases = parse_plan_phases(row.get("plan") or "")
    if not plan_phases:
        return False
    pmap = dict(parse_row_phases(row.get("phases") or ""))
    return all(pmap.get(code) in PHASE_DONE for code, _, _ in plan_phases)


def handle_failed_attempt(parser, state_dir, job, job_overrides, existing_jobs, max_attempts, note):
    jid = job["id"]
    ov = job_overrides.setdefault(jid, {})
    prev = existing_jobs.get(jid) or {}
    cur_attempt = ov.get("attempt", prev.get("attempt", job.get("attempt", 1)))
    if not (is_plain_int(cur_attempt) and cur_attempt >= 1):
        cur_attempt = 1
    if cur_attempt >= max_attempts:
        step_text = f"{job['kind']} failed {cur_attempt} times: {note or 'failed'}"
        if job["kind"] == "code_review":
            # the row is already finished (`concluída`): a failing review ends as `review=failed` (so the job is not
            # derived again) and is logged, never a failed stage
            run_batch_subcmd(parser, state_dir, ["row", job["issue"], "review=failed"])
            run_batch_subcmd(parser, state_dir, ["log", "--", f"{job['issue']}: {step_text}"])
            return
        run_batch_subcmd(parser, state_dir, ["row", job["issue"], "status=falhou", f"step={step_text}"])
    else:
        ov["attempt"] = cur_attempt + 1


def lease_expired_in_quota_pause(lease, job, q):
    """Decision 16 of #4470: the expired lease's runner is the child paused by the usage limit on the job's row (`quota:` wait)."""
    row = next((r for r in q if r.get("issue") == job.get("issue")), None)
    return bool(row and is_quota_wait(row) and row.get("waitChild") == lease.get("runner"))


def cmd_reconcile(a):
    global BATCH, RECONCILE_EXCLUDE_BUSY
    store_dir = a.dir
    queue_cfg, _, errors = load_store_configs(store_dir)
    if errors:
        print("\n".join(errors))
        return 1

    # Step 1: owner guard (decision 17.1)
    if a.event_author is not None or a.event_issue is not None:
        owner_login = str((queue_cfg or {}).get("owner_login") or "fabianofranca")
        tower_issue = str((queue_cfg or {}).get("control_tower_issue") or 1)
        author_mismatch = a.event_author is not None and a.event_author != owner_login
        issue_mismatch = a.event_issue is not None and str(a.event_issue).lstrip("#") != tower_issue
        if author_mismatch or issue_mismatch:
            print(f"ignored: comment by {a.event_author or 'unknown'}")
            return 0

    current_now = now()
    escalate = bool((queue_cfg or {}).get("escalate_tier_on_retry", True))
    max_attempts = int((queue_cfg or {}).get("max_attempts", 3))

    # Step 2: board off -> preview jobs/ only (decision 3 & 17.2)
    if (queue_cfg or {}).get("job_board", "off") != "on":
        jobs_list, _ = derive_jobs(store_dir, mapping_dir=a.mapping_dir, escalate_on_retry=escalate)
        write_derived_jobs(store_dir, jobs_list)
        print(f"reconciled: 0 events (0 rejected, 0 stale), 0 leases expired, {len(jobs_list)} jobs")
        return 0

    state_dir = os.path.join(store_dir, "state")
    inbox_dir = os.path.join(store_dir, "events", "inbox")
    ym = current_now[:7]
    archive_dir = os.path.join(store_dir, "events", "archive", ym)
    rejected_dir = os.path.join(archive_dir, "rejected")
    existing_jobs = read_existing_jobs(store_dir)

    inbox_files = []
    if os.path.isdir(inbox_dir):
        inbox_files = sorted(f for f in os.listdir(inbox_dir) if f.endswith(".json"))

    rejected_moves = []
    archive_moves = []
    leases_to_delete = set()
    leases_to_mark_stale = []
    job_overrides = {}
    rejected_count = 0
    stale_count = 0
    processed_count = 0
    expired_count = 0

    # Steps 3-5: single atomic apply transaction over state/
    parser = build_parser()
    BATCH = open_session(state_dir)
    BATCH.deferred = True
    try:
        # Step 3: sync paralelo from config/queue.json into meta
        cfg_paralelo = queue_cfg["paralelo"]
        meta_list = BATCH.get("meta")
        if meta_list and meta_list[0].get("paralelo") != cfg_paralelo:
            meta_list[0]["paralelo"] = cfg_paralelo
            BATCH.touch("meta")
            run_batch_subcmd(parser, state_dir, ["log", "--", f"paralelo={cfg_paralelo} (from config/queue.json)"])

        # Step 4: process inbox in filename order
        for fname in inbox_files:
            fpath = os.path.join(inbox_dir, fname)
            ev = read_single_json(fpath)
            if not validate_inbox_event_base(ev):
                rejected_moves.append((fpath, fname))
                rejected_count += 1
                continue

            cur_jobs, _ = derive_jobs(
                store_dir,
                mapping_dir=a.mapping_dir,
                escalate_on_retry=escalate,
                job_overrides=job_overrides,
                q_override=BATCH.get("queue"),
                meta_override=BATCH.get("meta")[0] if BATCH.get("meta") else {},
            )
            cur_jobs_map = {j["id"]: j for j in cur_jobs}
            jid = ev["job"]
            job = cur_jobs_map.get(jid)
            if job is None:
                archive_moves.append((fpath, fname))
                stale_count += 1
                continue

            kind = job["kind"]
            if not validate_inbox_event_for_kind(ev, kind):
                rejected_moves.append((fpath, fname))
                rejected_count += 1
                continue

            tool = ev["tool"]
            outcome = ev["outcome"]
            pr = ev.get("pr")
            note = ev.get("note") or ""
            issue = job["issue"]
            code = job.get("code") or ""
            row = find_row(BATCH.get("queue"), issue)
            if row is None:
                archive_moves.append((fpath, fname))
                stale_count += 1
                continue

            log_line = f"{tool} {jid}: {outcome}"
            if pr:
                log_line += f" (PR #{pr})"
            if note:
                log_line += f": {note}"
            if ev.get("usage"):
                log_line += f" usage {format_usage(ev['usage'])}"
            run_batch_subcmd(parser, state_dir, ["log", "--", log_line])

            if outcome == "done":
                if kind == "epic_init":
                    ev_at = ev.get("at") if isinstance(ev.get("at"), str) else current_now
                    try:
                        ev_at = check_iso(ev_at)
                    except Erro:
                        ev_at = current_now
                    row_args = ["row", issue, "status=em andamento", "stage=Fases", f"started={ev_at}"]
                    if pr:
                        row_args.append(f"pr={pr}")
                    _, design_waiting = compute_design_waiting(
                        BATCH.get("queue"), read_live_leases(store_dir, current_now), a.mapping_dir
                    )
                    RECONCILE_EXCLUDE_BUSY = design_waiting
                    try:
                        run_batch_subcmd(parser, state_dir, row_args)
                    finally:
                        RECONCILE_EXCLUDE_BUSY = ()
                elif kind == "phase":
                    run_batch_subcmd(parser, state_dir, ["phase", issue, f"{code}=ok"])
                    row_args = ["row", issue]
                    if pr:
                        row_args.append(f"pr={pr}")
                    if all_plan_phases_ok(row):
                        if (row.get("cedo") or "").strip():
                            row_args.append(f"status={WAITS_DELIVERY}")
                        else:
                            row_args.append(f"stage={next_stage_after_phases(row.get('plan') or '')}")
                    if len(row_args) > 2:
                        run_batch_subcmd(parser, state_dir, row_args)
                elif kind == "sync_main":
                    run_batch_subcmd(parser, state_dir, ["phase", issue, f"{code}=ok"])
                    nxt = next_stage_after_phases(row.get("plan") or "")
                    run_batch_subcmd(parser, state_dir, ["row", issue, "cedo=", "status=em andamento", f"stage={nxt}"])
                elif kind in ("tester", "retest"):
                    f = ev["findings"]
                    total_f = f["high"] + f["medium"] + f["low"]
                    if total_f == 0:
                        run_batch_subcmd(parser, state_dir, ["row", issue, "stage=Fechamento"])
                    else:
                        next_cl = count_cl_phases(row) + 1
                        if next_cl > 5:
                            run_batch_subcmd(
                                parser, state_dir, ["row", issue, "status=falhou", "step=tester failed 6 rounds"]
                            )
                        else:
                            run_batch_subcmd(parser, state_dir, ["row", issue, "stage=Correção"])
                            run_batch_subcmd(parser, state_dir, ["phase", issue, f"CL{next_cl}=open"])
                elif kind == "code_review":
                    run_batch_subcmd(parser, state_dir, ["row", issue, "review=done"])
                elif kind == "fix":
                    run_batch_subcmd(parser, state_dir, ["phase", issue, f"{code}=ok"])
                    if ev["retest"] == "no":
                        run_batch_subcmd(parser, state_dir, ["row", issue, "stage=Fechamento"])
                elif kind in ("closing", "via_rapida"):
                    pr_val = pr or (row.get("pr") or "").strip()
                    pr_clean = re.sub(r"^(?:PR\s*)?#*", "", str(pr_val).strip(), flags=re.IGNORECASE).strip()
                    pr_ref = f"PR #{pr_clean}" if pr_clean else "PR"
                    row_args = ["row", issue, "status=esperando dono", f"wait={MERGE_ASK_PREFIX} {pr_ref}"]
                    if pr:
                        row_args.append(f"pr={pr}")
                    run_batch_subcmd(parser, state_dir, row_args)
            elif outcome == "refused":
                run_batch_subcmd(
                    parser, state_dir, ["row", issue, "status=recusada", "child=", f"step={note or 'refused'}"]
                )
            elif outcome == "failed":
                job_overrides.setdefault(jid, {})["expiries"] = 0
                handle_failed_attempt(parser, state_dir, job, job_overrides, existing_jobs, max_attempts, note)
            elif outcome == "handoff":
                ov = job_overrides.setdefault(jid, {})
                ov["expiries"] = 0
                prev = existing_jobs.get(jid) or {}
                cur_h = ov.get("handoffs", prev.get("handoffs", 0))
                if not (is_plain_int(cur_h) and cur_h >= 0):
                    cur_h = 0
                new_h = cur_h + 1
                if new_h >= 5:
                    ov["handoffs"] = 0
                    handle_failed_attempt(
                        parser, state_dir, job, job_overrides, existing_jobs, max_attempts, note or "5th handoff"
                    )
                else:
                    ov["handoffs"] = new_h

            leases_to_delete.add(jid)
            archive_moves.append((fpath, fname))
            processed_count += 1

        # Step 5: expired leases -> stale (A4) + expiries counter without failing attempt (A5)
        leases_dir = os.path.join(store_dir, "leases")
        if os.path.isdir(leases_dir):
            post_jobs, _ = derive_jobs(
                store_dir,
                mapping_dir=a.mapping_dir,
                escalate_on_retry=escalate,
                job_overrides=job_overrides,
                q_override=BATCH.get("queue"),
                meta_override=BATCH.get("meta")[0] if BATCH.get("meta") else {},
            )
            post_jobs_map = {j["id"]: j for j in post_jobs}
            for lname in sorted(os.listdir(leases_dir)):
                if not lname.endswith(".json"):
                    continue
                lpath = os.path.join(leases_dir, lname)
                lease = read_single_json(lpath)
                if lease is None or lease.get("expired_at"):
                    continue
                jid = lease.get("job")
                if not (isinstance(jid, str) and jid.strip()) or jid in leases_to_delete:
                    continue
                exp_raw = lease.get("expires_at")
                if not isinstance(exp_raw, str):
                    continue
                try:
                    exp_iso = check_iso(exp_raw)
                except Erro:
                    continue
                if exp_iso >= current_now:
                    continue

                expired_count += 1
                stale_lease = dict(lease)
                stale_lease["expired_at"] = current_now
                leases_to_mark_stale.append((lpath, stale_lease))

                job = post_jobs_map.get(jid)
                if job is not None and lease_expired_in_quota_pause(lease, job, BATCH.get("queue") or []):
                    run_batch_subcmd(parser, state_dir, ["log", f"{jid}: lease expired during a quota pause (not counted)"])
                elif job is not None:
                    ov = job_overrides.setdefault(jid, {})
                    prev = existing_jobs.get(jid) or {}
                    cur_exp = ov.get("expiries", prev.get("expiries", 0))
                    if not (is_plain_int(cur_exp) and cur_exp >= 0):
                        cur_exp = 0
                    new_exp = cur_exp + 1
                    ov["expiries"] = new_exp
                    if new_exp >= 2:
                        step_msg = f"{jid}: lease expired twice without a result"
                        # a finished row stays `concluída`: its review ends as `failed`, so the job is not derived again
                        if job.get("kind") == "code_review":
                            row_change = ["review=failed"]
                        else:
                            row_change = ["status=esperando dono", f"step={step_msg}"]
                        run_batch_subcmd(parser, state_dir, ["row", job["issue"]] + row_change)
                        run_batch_subcmd(parser, state_dir, ["log", step_msg])

        if BATCH.dirty:
            with contextlib.redirect_stdout(io.StringIO()):
                BATCH.flush()
    finally:
        BATCH = None

    # Commit non-state filesystem updates after the state transaction succeeded
    for src, fname in rejected_moves:
        move_file_unique(src, rejected_dir, fname)
    for src, fname in archive_moves:
        move_file_unique(src, archive_dir, fname)
    for jid in leases_to_delete:
        lpath = os.path.join(store_dir, "leases", f"{jid}.json")
        if os.path.exists(lpath):
            try:
                os.unlink(lpath)
            except OSError:
                pass
    for lpath, stale_lease in leases_to_mark_stale:
        write_text_atomic(lpath, json.dumps(stale_lease, ensure_ascii=False, indent=2, sort_keys=True) + "\n")

    # Step 6: rewrite jobs/ and remove leases of jobs that no longer exist (decision 19)
    final_jobs, _ = derive_jobs(
        store_dir, mapping_dir=a.mapping_dir, escalate_on_retry=escalate, job_overrides=job_overrides
    )
    write_derived_jobs(store_dir, final_jobs)
    leases_dir = os.path.join(store_dir, "leases")
    jobs_dir = os.path.join(store_dir, "jobs")
    if os.path.isdir(leases_dir):
        for lname in sorted(os.listdir(leases_dir)):
            if not lname.endswith(".json"):
                continue
            jid = lname[:-5]
            if not os.path.exists(os.path.join(jobs_dir, f"{jid}.json")):
                try:
                    os.unlink(os.path.join(leases_dir, lname))
                except OSError:
                    pass

    # Step 7: render README.md and optional --tower
    repo = resolve_render_repo(a.repo, queue_cfg)
    readme_md = render_store_readme_markdown(state_dir, queue_cfg, repo, tower=False)
    readme_path = os.path.join(store_dir, "README.md")
    should_write_readme = True
    if os.path.exists(readme_path):
        try:
            with open(readme_path, encoding="utf-8") as f:
                if f.read() == readme_md:
                    should_write_readme = False
        except (OSError, UnicodeDecodeError):
            pass
    if should_write_readme:
        write_text_atomic(readme_path, readme_md)
    if a.tower is not None:
        tower_md = render_store_readme_markdown(state_dir, queue_cfg, repo, tower=True)
        write_render_output(a.tower, "--tower", tower_md)

    total_events = processed_count + rejected_count + stale_count
    print(
        f"reconciled: {total_events} events ({rejected_count} rejected, {stale_count} stale), "
        f"{expired_count} leases expired, {len(final_jobs)} jobs"
    )
    return 0


BATCH_REJECTED = ("show", "apply", "init", "published", "slug", "toca", "conflito", "costs", "roles", "requests", "import",
                  "uso", "outliers", "init-store", "pull", "push", "migrate-store", "render-md", "config-check", "queue-add", "queues",
                  "lock", "take", "renew", "drop", "reservations", "jobs", "next", "claim", "heartbeat", "release", "emit", "reconcile",
                  "phase-plan", "brief")


def batch_lines(src):
    if src == "-":
        text = sys.stdin.read()
    else:
        try:
            with open(src, encoding="utf-8") as f:
                text = f.read()
        except OSError as e:
            raise Erro(f"não consegui ler {src}: {e.strerror}")
    return text.splitlines()


def parse_batch_line(n, line, d):
    """The arguments of a batch line, with the folder placed after the subcommand."""
    try:
        words = shlex.split(line)
    except ValueError as e:
        raise Erro(f"linha {n}: {e}")
    if words[0] in BATCH_REJECTED:
        raise Erro(f"linha {n}: `{words[0]}` não entra no lote")
    return [words[0], d] + words[1:]


def cmd_apply(a):
    global BATCH
    parsed = []
    for n, line in enumerate(batch_lines(a.file), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        parsed.append((n, parse_batch_line(n, line, a.dir)))
    if not parsed:
        raise Erro("o lote não tem nenhum comando")
    BATCH = Sessao(a.dir)
    BATCH.deferred = True
    parser = build_parser()
    try:
        for n, argv in parsed:
            try:
                sub = parser.parse_args(argv)
                rc = sub.fn(sub)
                if rc:
                    return rc
            except Erro as e:
                raise Erro(e if str(e).startswith(f"linha {n}:") else f"linha {n}: {e}")
            except SystemExit:  # argparse's `-h`: not a command
                raise Erro(f"linha {n}: ajuda (-h) não entra no lote")
        BATCH.deferred = False
        BATCH.flush()
        print_starting(BATCH)
        print_check_conflicts(BATCH)
        print_phases_to_start(BATCH)
        print_bring_main(BATCH)
    finally:
        BATCH = None


# --- slots (stage #1440) ---

IGNORED_PREFIXES = ("changelog/", "docs/design-system/")
IGNORED_EXACT = ("mcp/version.ts", "docs/TESTING-NUVEM.md#blocos", "docs/TESTING-NUVEM.md#full-round-in-blocks")
# Index sections and key files that every stage appends to (decisions 1 to 3 of #2314): git merges the two additions, so they leave the
# comparison of `first_conflict`. Unlike IGNORED_*, `norm_toca`/`toca_list` keep them: `toca` still validates them and the ficha cites them.
APPEND_ONLY = (
    "docs/MCP.md#tools",
    "docs/AGENT-GUIDE.md#changing-a-project-proposals-for-review",
    ".agents/skills/spec-author/SKILL.md#method",
    "docs/ARCHITECTURE.md#where-everything-lives",
    "docs/TESTING.md#start-here",
    "docs/TESTING.md#8-test-scripts",
    "tests/tooling/roundBlocks.test.ts",
    "src/i18n/en-US.ts",
    "src/i18n/pt-BR.ts",
    # Registries every stage appends to, and the MCP version mentions (the epic's closing redoes a colliding version); the two `docs/MCP.md`
    # sections also get real additions (merge-driver steps, an asset table row), which git merges too (#3764).
    "docs/TESTING-NUVEM.md#inicio",
    "docs/TESTING-NUVEM.md#what-to-run",
    "tests/tooling/testingGuide.test.ts",
    "tests/examples/featureCoverage.test.ts",
    "tests/examples/featureCoverage.ts",
    "src/i18n/modelMessagesTemplatesPtBR.ts",
    "docs/TESTING.md#appendix-a-for-the-tester-agent",
    "docs/MCP.md#installation",
    "docs/MCP.md#publishing-a-version-maintainers",
)
# Generated files (decision 4 of #3536): two phases of one stage that share only these may run together, because a conflict in one of them is
# resolved by its generator (decision 13), never by hand. It only applies between the phases of a stage (`phase-plan`); the comparison between
# stages (`first_conflict` with no `skip`) still counts them. A phase still cites them in its "Toca em:".
REGENERATED = (
    "public/guide/index.html",
    "examples/full-example.zip",
    "examples/proposal-components.zip",
    "examples/proposal-example.zip",
    "examples/suggestions-kotlin.zip",
    "examples/material3-compose.zip",
)
DEFAULT_PHASE_SLOTS = 2  # phases of one stage open at once when `meta.phaseSlots` is absent (decision 6 of #3536)
SECTION_GLOB = ".agents/skills/*/SKILL.md"  # besides every `.md` of docs/ and of the root: compared by anchor (`##` section)
TESTING_DOC = "docs/TESTING.md"  # its anchors are also scripts (`R<n>`, `RP`, `RF`, `RA`, `RB`)
STARTED_STATUS = ("em andamento", "esperando dono", "falhou", "esperando entrega")
WAITS_DELIVERY = "esperando entrega"  # a stage that finished its phases and waits for its holders' merge before its tester
STARTS_EARLY = "começa cedo"  # the early start (#2373): the same reason with the holders, `começa cedo (espera #S para testar)`
EARLY_STAGES = ("Testador", "Correção", "Fechamento")  # the stages of a started row that open the early start (decision 1)
FORMAT_FAMILIES = ("spec", "component", "proposal", "comment", "signature", "icons")  # the families of `formato=` (decision 8)
EXCLUSIVE_WAITS = "exclusiva (espera a fila esvaziar)"  # the exclusive stage that waits for the queue to empty (and drains, if at the front)
APPEND_MARK = "append"  # the note after a citation of `toca=` that marks an addition (decision 1 of #4097)
STARTS_NOW = "começa"  # the reason of the candidate that `slots_plan` makes start now (the graph puts it in wave 0)


def plan_field(plan, key):
    """Value of `key=` in the ficha (fields separated by `|` or `;`); None if missing."""
    for part in plan.replace(";", "|").split("|"):
        part = part.strip()
        if part.startswith(key + "="):
            return part[len(key) + 1:].strip()
    return None


def norm_path(x):
    x = x.replace("`", "").replace(" ", "")
    while x.startswith("./"):
        x = x[2:]
    if x == "CLAUDE.md" or x.startswith("CLAUDE.md#"):
        return "AGENTS.md" + x[len("CLAUDE.md"):]
    if x.startswith(".claude/skills/"):
        return ".agents/skills/" + x[len(".claude/skills/"):]
    return x


def group_end(s, i):
    """Index of the `)` that closes the `(` at `s[i]`, counting nested groups; -1 when it is never closed (that `(` is plain text)."""
    depth = 0
    for j in range(i, len(s)):
        if s[j] == "(":
            depth += 1
        elif s[j] == ")":
            depth -= 1
            if depth == 0:
                return j
    return -1


def split_depth0(raw):
    """The comma-separated items of a raw `toca=`, splitting only at depth 0: a comma inside a balanced `(...)` stays in its item."""
    items, cur, i = [], [], 0
    while i < len(raw):
        end = group_end(raw, i) if raw[i] == "(" else -1
        if end >= 0:
            cur.append(raw[i:end + 1])
            i = end + 1
            continue
        if raw[i] == ",":
            items.append("".join(cur))
            cur = []
        else:
            cur.append(raw[i])
        i += 1
    items.append("".join(cur))
    return items


def scan_item(item):
    """(text, is_note, marked) of one comma item (decision 7 of #2562): a balanced `(...)` group at depth 0 preceded by a space is a note after the
    path and leaves `text`; an item made only of such groups (`(novo (ver #12))`, `(n)(m)`) is a standalone note (`is_note`, `text` empty).
    `marked` is the `(append)` marker (decisions 1 and 3 of #4097): one of the notes after the path is `append` or lists it (`(new, append)`),
    in any letter case; it is read from the same groups that leave `text`, so a group glued to the path (`x.ts(append)`) is no marker."""
    kept, outside, groups, notes, i = [], [], 0, [], 0
    while i < len(item):
        end = group_end(item, i) if item[i] == "(" else -1
        if end < 0:
            kept.append(item[i])
            outside.append(item[i])
            i += 1
            continue
        groups += 1
        if not (i > 0 and item[i - 1].isspace()):
            kept.append(item[i:end + 1])
        else:
            notes.append(item[i + 1:end])
        i = end + 1
    if groups and not "".join(outside).strip():
        return "", True, False
    marked = any(part.strip().lower() == APPEND_MARK for note in notes for part in note.split(","))
    return "".join(kept), False, marked


def split_toca_marked(raw):
    """([(citation text, marked)], [standalone notes]) of a raw `toca=`: the single reading `norm_toca`, `loose_notes` and `append_cites` share
    (decision 7 of #2562; `marked` is the `(append)` marker of decision 1 of #4097)."""
    cites, notes = [], []
    for item in split_depth0(raw):
        text, is_note, marked = scan_item(item)
        if is_note:
            notes.append(item.strip())
        else:
            cites.append((text, marked))
    return cites, notes


def split_toca(raw):
    """([citation texts], [standalone notes]) of a raw `toca=`: `split_toca_marked` without the markers."""
    cites, notes = split_toca_marked(raw)
    return [t for t, _ in cites], notes


def loose_notes(raw):
    """The standalone parenthesized notes of a raw `toca=` (a list; empty when there is none, also for `None`, `""` and `?`).

    Read by `redo_rows` (which lists the ficha); `norm_toca` drops them through the same `split_toca`. A note after its path
    (`x.ts (new, helper)`) is not one of them."""
    if raw is None:
        return []
    return split_toca(raw)[1]


def norm_toca(raw):
    """Citations of a `toca=` already normalized, without the ones that do not count; `?` if it says nothing.

    A non-empty `toca=` whose citations are all dropped by IGNORED_PREFIXES or IGNORED_EXACT also gives `["?"]` (decision 8 of #2562);
    one made only of standalone notes gives `[]`."""
    if raw is None or raw.strip() in ("", "?"):
        return ["?"]
    out, ignored = [], 0
    for x in (norm_path(t) for t in split_toca(raw)[0]):
        if not x:
            continue
        if is_ignored(x):
            ignored += 1
            continue
        out.append(x)
    return out if out or not ignored else ["?"]


def is_ignored(x):
    """Is the normalized citation one that never counts (IGNORED_PREFIXES, IGNORED_EXACT)?"""
    return x in IGNORED_EXACT or x.startswith(IGNORED_PREFIXES)


def append_cites(raw):
    """The normalized citations of a raw `toca=` that are additions for the stage (decisions 1 and 3 of #4097): every occurrence of the
    citation in the list carries the `(append)` marker. A citation cited twice, once marked and once not, is not one. Empty for `None`,
    `""` and `?`; the ignored citations never count (as in `norm_toca`)."""
    if raw is None or raw.strip() in ("", "?"):
        return set()
    marks = {}
    for text, marked in split_toca_marked(raw)[0]:
        x = norm_path(text)
        if x and not is_ignored(x):
            marks[x] = marks.get(x, True) and marked
    return {x for x, every in marks.items() if every}


def only_ignored(raw):
    """Is the raw `toca=` non-empty and not `?`, but normalizes to `?` because every citation is ignored (decision 8 of #2562)?"""
    if raw is None or raw.strip() in ("", "?") or norm_toca(raw) != ["?"]:
        return False
    return not any(norm_path(t) == "?" for t in split_toca(raw)[0])  # a literal `?` in the list is a `?`, not an ignored citation


def toca_list(plan):
    """Citations of the `toca=` already normalized, without the ones that do not count; `?` if the ficha does not say."""
    return norm_toca(plan_field(plan, "toca"))


def has_toca(plan):
    """Whether the ficha has a real `toca=`: not `?` (also when it has only ignored citations, decision 8 of #2562) and not only notes (`[]`)."""
    return toca_list(plan) not in (["?"], [])


@functools.lru_cache(maxsize=None)
def repo_root():
    """The repository root: the folder above `painel.py` that has `.git` (file or folder) or, when installed
    outside it (`~/.claude/skills`), the one `git rev-parse --show-toplevel` gives in the current directory. `None` if
    neither finds one: the check fails instead of assuming a root (`toca_invalid`)."""
    d = os.path.dirname(os.path.abspath(__file__))
    while True:
        if os.path.exists(os.path.join(d, ".git")):
            return d
        up = os.path.dirname(d)
        if up == d:
            break
        d = up
    try:
        out = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    top = out.stdout.strip()
    return top if out.returncode == 0 and top else None


def is_folder(p):
    """Folder: ends in `/` or `/**`, or exists as a folder at the repository root."""
    return p.endswith(("/", "/**")) or os.path.isdir(os.path.join(repo_root() or "", p))


def bad_pattern(p):
    """Pattern outside decision 1: `*` outside the last segment, a last segment that starts with `*`,
    or a pattern in `docs/`, in `.claude/`, in `.agents/` or in a root `.md` (there the file and the section are cited)."""
    if any(c in p for c in "?[]"):
        return True  # only `*` is a pattern: `covers` and `glob_overlap` do not understand `?` or `[...]`
    if "*" not in p:
        return False
    segs = p.split("/")
    if any("*" in s for s in segs[:-1]) or segs[-1].startswith("*"):
        return True
    return p.startswith(("docs/", ".claude/", ".agents/")) or (len(segs) == 1 and p.endswith(".md"))


@functools.lru_cache(maxsize=None)
def doc_slugs(p):
    """Slugs of the `##` of file `p` (outside code blocks) plus `inicio`; `None` if the file does not exist."""
    path = os.path.join(repo_root() or "", p)
    if not os.path.isfile(path):
        return None
    slugs, fence = {"inicio"}, False
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("```"):
                fence = not fence
            elif not fence and line.startswith("## "):
                slugs.add(slugify(line[3:]))
    return slugs


def bad_anchor(p, anc):
    """Anchor outside decision 2: in `docs/TESTING.md`, `R<n>`, `RP`, `RF`, `RA`, `RB` (uppercase) or the slug of
    a `##`; in the others, the slug of a `##` of the file (the output of `painel.py slug`) or `inicio`. A document that
    does not exist yet accepts any slug (the phase creates it)."""
    if p == TESTING_DOC and re.fullmatch(r"R(\d+|P|F|A|B)", anc):
        return False
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", anc) or re.fullmatch(r"r(\d+|p|f|a|b)", anc):
        return True
    slugs = doc_slugs(p)
    return slugs is not None and anc not in slugs


@functools.lru_cache(maxsize=None)
def toca_invalid(x):
    """Reason why the citation is not valid (decision 2 of #1812), in the order checked; "" if valid.

    The citation arrives already normalized and past the filter of what does not count. Existing folders and documents are read at the
    repository root (`repo_root`), never in the current directory. The anchor is checked against the `##` of the existing
    file (`doc_slugs`). The result is memoized per citation: the file does not change during a command.
    """
    if x == "?":
        return "a ficha não diz"  # `?` in the middle of a list (the whole field as `?` gives just `toca`)
    if repo_root() is None:
        return "raiz do repositório não achada"  # without the root, folder and document cannot be checked: safe failure
    p, _, anc = x.partition("#")
    if is_folder(p):
        return "pasta"
    if "**" in p:
        return "**"
    if bad_pattern(p):
        return "padrão"
    if not by_section(p):
        return ""  # file (with or without anchor): counts whole, as today
    if not anc:
        return "documento inteiro" if os.path.isfile(os.path.join(repo_root(), p)) else ""
    return "âncora" if bad_anchor(p, anc) else ""


def first_invalid(cites):
    """(citation, reason) of the first invalid citation of the list; (None, "") if all are valid."""
    for x in cites:
        why = toca_invalid(x)
        if why:
            return x, why
    return None, ""


def covers(a, b):
    """Does `a` (folder `x/` or `x/**`, folder without a trailing slash, or glob `*`) cover the path `b`?"""
    if a.endswith("/**"):
        a = a[:-2]
    if a.endswith("/"):
        return b.startswith(a)
    if "*" in a:
        return fnmatch.fnmatchcase(b, a)
    return b.startswith(a + "/")


def by_section(path):
    """Is the file compared by anchor (`##` section, or script in docs/TESTING.md)? Every `.md` under `docs/`,
    every root `.md` (without `/`) and the SKILL.md files; the other files, including `.md` of other folders, count whole."""
    if not path.endswith(".md") or any(c in path for c in "*?"):
        return False  # a glob (`docs/*.md`) covers everything it matches, with or without anchor
    return path.startswith("docs/") or "/" not in path or fnmatch.fnmatchcase(path, SECTION_GLOB)


def glob_overlap(a, b):
    """Do two patterns with `*` (which matches any sequence, including `/`) match some path in common?"""
    seen = {}

    def go(i, j):
        if (i, j) in seen:
            return seen[i, j]
        if i == len(a) and j == len(b):
            r = True
        elif i < len(a) and a[i] == "*":
            r = go(i + 1, j) or (j < len(b) and go(i, j + 1))
        elif j < len(b) and b[j] == "*":
            r = go(i, j + 1) or (i < len(a) and go(i + 1, j))
        else:
            r = i < len(a) and j < len(b) and a[i] == b[j] and go(i + 1, j + 1)
        seen[i, j] = r
        return r

    return go(0, 0)


def same_target(a, b):
    """Do two citations of the `toca=` touch the same place? (section or script, folder, file)"""
    if a == "?" or b == "?":
        return True
    pa, _, anc_a = a.partition("#")
    pb, _, anc_b = b.partition("#")
    if pa != pb:
        if "*" in pa and "*" in pb and not pa.endswith(("/", "/**")) and not pb.endswith(("/", "/**")):
            return glob_overlap(pa, pb)
        return covers(pa, pb) or covers(pb, pa)
    if not by_section(pa):
        return True
    return not anc_a or not anc_b or anc_a.lower() == anc_b.lower()


def is_append_only(cite):
    """Is the citation (as `norm_toca` leaves it) an entry of APPEND_ONLY? The anchor is compared case-insensitively, as in `same_target`; `?` never."""
    if cite == "?":
        return False
    path, _, anchor = cite.partition("#")
    for entry in APPEND_ONLY:
        entry_path, _, entry_anchor = entry.partition("#")
        if path == entry_path and anchor.lower() == entry_anchor.lower():
            return True
    return False


def is_regenerated(cite):
    """Is the citation (as `norm_toca` leaves it) a file of REGENERATED, whole or with an anchor?"""
    return cite.partition("#")[0] in REGENERATED


def first_conflict(mine, other, between_phases=False, skip=None):
    """The citation of `mine` (or `?`) that touches the same place as one of `other`; the append-only ones of both sides do not count,
    and between the phases of one stage (`between_phases`) neither do the REGENERATED ones. `skip(x, y)` (the stage comparison of
    `side_conflict`, decision 4 of #4097) drops a shared pair; `phase-plan` never passes it."""
    if "?" in mine or "?" in other:  # before the filter: an empty list (only notes or append-only citations) does not escape a started `?`
        return "?"

    def counts(c):
        return not is_append_only(c) and not (between_phases and is_regenerated(c))

    for x in (c for c in mine if counts(c)):
        for y in (c for c in other if counts(c)):
            if same_target(x, y) and not (skip and skip(x, y)):
                return x
    return None


@functools.lru_cache(maxsize=None)
def plan_side(plan):
    """What the stage comparison reads from a ficha: `(citations, additions, format families, changes the schema)` (decisions 3 to 5 of #4097).
    Memoized by the ficha text (every `slots_plan` pass reads each started row again); callers never change the lists and sets it returns."""
    return toca_list(plan), append_cites(plan_field(plan, "toca")), format_families(plan), changes_schema(plan)


def pair_key(a, b):
    """The `meta.conflictPairs` key of the unordered pair of issues: `#lo #hi`, the smaller number first (decision 7 of #4097)."""
    lo, hi = sorted((a, b), key=lambda i: int(i[1:]))
    return f"{lo} {hi}"


class Released(dict):
    """`released_pairs`: `{pair key: free citations}`, plus `files`, whether a shared counted citation holds at all (`False` in merge-back mode)."""

    files = True


def merge_back(meta):
    """Is the queue in merge-back mode (`start --merge-back`, decision 14 of #4639)? A shared counted citation then holds no stage."""
    return bool(meta.get("mergeBack"))


def released_pairs(meta):
    """`{pair key: free citations}` of `meta.conflictPairs` (decision 8 of #4097): what every reader of the stage comparison skips for that pair.
    Only the pairs with a `free` citation are in it. In merge-back mode its `files` is `False`: `pair_conflict` finds none."""
    out = Released((k, frozenset(e["free"])) for k, e in (meta.get("conflictPairs") or {}).items() if e.get("free"))
    out.files = not merge_back(meta)
    return out


def pair_conflict(a, b, released, issue_a, issue_b):
    """`side_conflict` of two `plan_side`s for the readers of the file hold (`slots_plan`, the graph's waves and blockers): `None` in merge-back mode,
    where a shared counted citation no longer holds (decision 14 of #4639); `released` is `released_pairs(meta)` of the candidate's queue."""
    if not released.files:
        return None
    return side_conflict(a, b, released.get(pair_key(issue_a, issue_b), ()))


def pair_excluded(a, b):
    """Is the marker ignored for these two `plan_side`s (decision 5 of #4097)? Both change the schema, or the formats are unknown or share a family."""
    return bool((a[3] and b[3]) or families_excluded(a[2], b[2]))


def pair_skip(a, b, free=()):
    """`skip(x, y)` of a stage pair for `first_conflict`: a shared pair of citations does not count when either side marks its citation as an addition
    (decision 4 of #4097) or when either citation is one the pair's verdict freed (`free`, decision 8). `None` when neither can apply."""
    marked = not pair_excluded(a, b)
    if not marked and not free:
        return None
    adds_a, adds_b = a[1], b[1]
    return lambda x, y: x in free or y in free or (marked and (x in adds_a or y in adds_b))


def side_conflict(a, b, free=()):
    """The one comparison of every stage reader (decision 6 of #4097): `first_conflict` of two `plan_side`s, where a shared pair of citations
    does not count when either side marks its citation as an addition (decision 4) or when either citation is one the pair's verdict freed
    (`free`, decision 8: the citations of `meta.conflictPairs` for these two stages, `released_pairs`). The markers are ignored for a pair
    that both change the schema or whose formats are unknown or share a family (`pair_excluded`, decision 5); a verdict is not."""
    return first_conflict(a[0], b[0], skip=pair_skip(a, b, free))


def shared_citations(a, b, skip=None):
    """`[(x, y)]` of every counted citation of `a` that touches the same place as a counted one of `b` (not only the first one `first_conflict`
    returns), `skip` as in `first_conflict`; `?` is the caller's business."""
    return [(x, y) for x in a[0] if not is_append_only(x) for y in b[0]
            if not is_append_only(y) and same_target(x, y) and not (skip and skip(x, y))]


def dep_state(plan):
    """Dependencies of the ficha: ('?', []) if missing; otherwise ('ok', [(#n, state)])."""
    raw = plan_field(plan, "dep")
    if raw is None or raw.strip() in ("", "?"):
        return None
    if raw.strip().lower() == "nenhuma":
        return []
    deps = []
    for d in raw.split(","):
        d = d.strip()
        if not d:
            continue
        num, _, st = d.partition(":")
        deps.append((num.strip(), st.strip()))
    return deps or None


def incomplete_fields(plan, exclusive=False):
    """Fields missing from the ficha: `dep` and `toca` as `?` or absent; `fases` only as `?` or empty.

    Decision 6 of #1812: the first invalid citation of the `toca=` gives `toca: <citation>`. The exclusive row does not go
    through this validation (`exclusive`): its `toca` does not count, because it waits for the queue to empty.
    """
    out = []
    if dep_state(plan) is None:
        out.append("dep")
    cites = toca_list(plan)
    if cites == ["?"]:
        out.append("toca")
    elif not exclusive:
        bad, _ = first_invalid(cites)
        if bad:
            out.append(f"toca: {bad}")
    streams = plan_streams(plan)
    if streams is not None and not streams:
        out.append("streams")
    fases = plan_field(plan, "fases")
    if (fases is None and streams) or (fases is not None and (fases.strip() in ("", "?") or not phase_graph_ok(plan))):
        out.append("fases")
    return out


def row_incomplete(r):
    """Fields missing from the row's ficha, respecting its `exclusive`."""
    return incomplete_fields(r.get("plan", ""), r.get("exclusive") == "sim")


def needs_redo(r):
    """Does the row's ficha have to be redone: incomplete, no `formato=` field at all, or a standalone note in `toca=`?"""
    plan = r.get("plan", "")
    return bool(row_incomplete(r) or plan_field(plan, "formato") is None or loose_notes(plan_field(plan, "toca")))


def redo_rows(q):
    """Non-final rows whose ficha is incomplete, has no `formato=` field at all or has a standalone note in `toca=` (the ficha is redone in the cycle).

    Decision 8 of #2373: the missing `formato=` does not make the ficha incomplete (`row_incomplete`), so it never holds the normal
    start, and `formato=?` is a written value that is not listed again. Decision 4 of #2428: the same for a standalone parenthesized
    note in `toca=` (`a.ts,(novo),b.ts`): `norm_toca` drops it, the row is listed here, nothing is held."""
    return [r for r in q if r["status"] not in ("concluída", "recusada") and needs_redo(r)]


def format_families(plan):
    """The format families the ficha raises (`formato=`): the set (empty for `não`), or None when unknown (absent, `?` or a family outside
    FORMAT_FAMILIES). Decision 8 of #2373."""
    v = plan_field(plan, "formato")
    if v is None:
        return None
    v = v.strip()
    if v == "não":
        return set()
    families = [f.strip() for f in v.split(",")]
    return set(families) if all(f in FORMAT_FAMILIES for f in families) else None


def format_pair_excluded(mine, other):
    """A pair is out of the early start when either side is unknown or they share a family (decision 8 of #2373)."""
    return families_excluded(format_families(mine), format_families(other))


def families_excluded(a, b):
    """`format_pair_excluded` on the families themselves (`format_families`: a set, or None when unknown)."""
    return a is None or b is None or bool(a & b)


def _read_queue_snapshot(store_root, key, entry, repo_owner, precedes_self=False):
    """Read-only snapshot of one registered queue's rows and merged issues."""
    q_dir = os.path.join(store_root, entry["folder"])
    rows = load(q_dir, "queue") if os.path.isfile(os.path.join(q_dir, "queue.json")) else []
    meta_list = load(q_dir, "meta") if os.path.isfile(os.path.join(q_dir, "meta.json")) else []
    merged = set((meta_list[0] if meta_list else {}).get("merged") or [])
    return {
        "key": key,
        "label": entry["label"],
        "owner_login": entry["owner_login"],
        "is_repo_owner": entry["owner_login"] == repo_owner,
        "precedes_self": precedes_self,
        "rows": rows,
        "merged": merged,
    }


def load_other_queues(state_dir):
    """Read-only snapshots of every other registered queue in the same store (MQ4, decision 22)."""
    if not state_dir:
        return []
    store_root = find_store_root(state_dir)
    q_info = queue_for_state_dir(state_dir) if store_root is not None else None
    if store_root is None or q_info is None or q_info[2] < 2:
        return []
    self_key = q_info[0]
    cfg_path = os.path.join(store_root, "config", "queue.json")
    queue_cfg = load_render_config(store_root, cfg_path) if os.path.isfile(cfg_path) else {}
    repo_owner = default_queue_entry(queue_cfg)["owner_login"]
    queues, _ = load_store_queues(store_root, queue_cfg)
    ordered = ordered_queue_keys(queues)
    self_idx = ordered.index(self_key)
    return [
        _read_queue_snapshot(store_root, key, queues[key], repo_owner, precedes_self=idx < self_idx)
        for idx, key in enumerate(ordered)
        if key != self_key
    ]


def external_started_rows(other_queues):
    """Started, unmerged rows of other queues, tagged with `_queue_label` for reason formatting."""
    return [
        {**r, "_queue_label": oq["label"]}
        for oq in (other_queues or ())
        for r in oq["rows"]
        if is_started(r)
    ]


def queue_suffix(row):
    """` (queue <label>)` for a row from another queue, or `""` for a local row."""
    label = row.get("_queue_label")
    return f" (queue {label})" if label else ""


def other_queues_done_merged(other_queues):
    """Returns `(done_issues, merged_issues)` across all other queues (decision 23)."""
    done = set()
    merged = set()
    for oq in other_queues or ():
        merged.update(oq["merged"])
        for r in oq["rows"]:
            if r["status"] == "concluída":
                done.add(r["issue"])
    return done, merged


# --- merge-back between deliveries (stage #4639, decisions 14 to 17) ---


def sorted_issues(issues):
    """The issues (`#N`) without repeats, in number order."""
    return sorted(set(issues), key=issue_order)


def merged_everywhere(meta, other_queues=None):
    """The merged issues of this queue and of every registered queue, in number order."""
    return sorted_issues(set(meta.get("merged", [])) | other_queues_done_merged(other_queues)[1])


def main_seen(row):
    return (row.get("mainSeen") or "").split()


def main_sync(row):
    return (row.get("mainSync") or "").split()


def stamp_started_main_seen(s):
    """`start --merge-back` on a queue with started rows: the ones with no `mainSeen` and no `mainSync` (started before the mode) take the issues
    already merged as seen, so a row does not collect every old merge as news."""
    q, meta = s.get("queue"), s.get("meta")[0]
    seen = merged_everywhere(meta, load_other_queues(s.d))
    for r in q:
        if is_started(r) and not r.get("mainSeen") and not r.get("mainSync"):
            r["mainSeen"] = " ".join(seen)
            s.touch("queue")


def stamp_main_seen(s, pairs, row):
    """Decision 16 of #4639: a candidate that starts (`status=em andamento`) in merge-back mode gets `mainSeen` = the merged issues of every registered
    queue; an explicit `mainSeen=` in the same call wins. The same write as `stamp_early_start`."""
    if pairs.get("status") != "em andamento" or "mainSeen" in pairs:
        return
    if row is not None and (row["status"] != "aguardando" or row.get("started")):  # a new row created already started stamps too
        return
    meta = s.get("meta")[0]
    if merge_back(meta):
        pairs["mainSeen"] = " ".join(merged_everywhere(meta, load_other_queues(s.d)))


def clear_main_sync(pairs, row):
    """Decision 17 of #4639: `stage=Fechamento` clears `mainSync` (the closing brings `main` in); what it held counts as seen, so no write brings it back."""
    if pairs.get("stage") != "Fechamento" or row is None or not row.get("mainSync"):
        return
    pairs["mainSeen"] = " ".join(sorted_issues(main_seen(row) + main_sync(row)))
    pairs["mainSync"] = ""


def settle_main_sync(row):
    """`phase '#n' SM<k>=ok` (decision 17 of #4639): the sync session brought `main` in, so `mainSync` moves into `mainSeen`."""
    if row.get("mainSync"):
        row["mainSeen"] = " ".join(sorted_issues(main_seen(row) + main_sync(row)))
        row["mainSync"] = ""


def sync_main(q, meta, other_queues=None):
    """Decision 16 of #4639, on every write in merge-back mode: for each started row not yet in its closing, a merged issue of any registered queue it
    does not know yet goes into `mainSync` when its ficha shares a counted citation with the row's (`side_conflict`, markers and verdicts included),
    otherwise into `mainSeen`. Returns whether a row changed."""
    if not merge_back(meta):
        return False
    merged = merged_everywhere(meta, other_queues)
    released = released_pairs(meta)
    changed = False
    for r in q:
        if not is_started(r) or r.get("stage") in ("Fechamento", "Mesclada"):
            continue
        known = set(main_seen(r)) | set(main_sync(r)) | {r["issue"]}
        news = [i for i in merged if i not in known]
        if not news:
            continue
        mine = plan_side(r.get("plan", ""))
        seen, sync = main_seen(r), main_sync(r)
        for i in news:
            other, _ = _find_row_across(q, i, other_queues)
            hit = other is not None and side_conflict(mine, plan_side(other.get("plan", "")), released.get(pair_key(r["issue"], i), ()))
            (sync if hit else seen).append(i)
        r["mainSeen"], r["mainSync"] = " ".join(sorted_issues(seen)), " ".join(sorted_issues(sync))
        changed = True
    return changed


def bring_main_text(q, meta):
    """`#E (#S, #T); #F (#U)` of the started rows with a `mainSync`, or `none` (always `none` outside merge-back mode: the fields are inert)."""
    if not merge_back(meta):
        return "none"
    return "; ".join(f"{r['issue']} ({', '.join(main_sync(r))})" for r in sorted(q, key=lambda x: x["order"]) if main_sync(r)) or "none"


def print_bring_main(s):
    """`bring main:` after a write, as `phases to start:`; silent when `none`."""
    text = bring_main_text(s.get("queue"), s.get("meta")[0])
    if text != "none":
        print("bring main: " + text)


def _queue_front_exclusive(oq, all_done, all_merged):
    """Returns `(issue, label)` if `oq`'s first eligible candidate is exclusive, else `("", "")`."""
    cands = sorted(
        (r for r in oq["rows"] if r["status"] == "aguardando" and not r.get("started")),
        key=lambda r: r["order"],
    )
    refused = refused_issues(oq["rows"])
    for r in cands:
        if r.get("hold") or plan_block(r, all_merged, all_done, refused):
            continue
        if r.get("exclusive") == "sim":
            return r["issue"], oq["label"]
        return "", ""
    return "", ""


def other_queue_front_exclusive(other_queues, all_done, all_merged, self_has_front=False):
    """Returns `(issue, label)` of the winning repository-owner queue draining for an exclusive stage (decision 24).

    Breaks ties deterministically by `ordered_queue_keys` order (`precedes_self`) when two repository-owner queues
    both have an eligible exclusive stage at their front.
    """
    for oq in other_queues or ():
        if not oq["is_repo_owner"] or (self_has_front and not oq.get("precedes_self")):
            continue
        issue, label = _queue_front_exclusive(oq, all_done, all_merged)
        if issue:
            return issue, label
    return "", ""


def check_exclusive_owner_guard(state_dir, pairs):
    """Decision 24: `exclusive=sim` is allowed only in queues owned by the repository owner."""
    if pairs.get("exclusive") != "sim":
        return
    q_info = queue_for_state_dir(state_dir)
    if q_info is None:
        return
    store_root = find_store_root(state_dir)
    cfg_path = os.path.join(store_root, "config", "queue.json")
    queue_cfg = load_render_config(store_root, cfg_path) if os.path.isfile(cfg_path) else {}
    repo_owner = default_queue_entry(queue_cfg)["owner_login"]
    if q_info[1]["owner_login"] != repo_owner:
        raise Erro("exclusive: only the repository owner's queues")


def format_other_queues_show(other_queues):
    """Formats `other queues: <label> k started (#a, #b); ...` or `other queues: none` (decision 25)."""
    parts = []
    for oq in other_queues or ():
        issues = [r["issue"] for r in oq["rows"] if is_started(r)]
        if issues:
            parts.append(f"{oq['label']} {len(issues)} started ({', '.join(issues)})")
    return "other queues: " + ("; ".join(parts) if parts else "none")


def eligible_holder(r):
    """Decision 1 of #2373: a started row that opens the early start: `em andamento` or `esperando dono` in a stage of EARLY_STAGES, not
    exclusive, not a fast track and with no `cedo` pending (so the second level of decision 9 comes from the empty `cedo`)."""
    return (r["status"] in ("em andamento", "esperando dono") and r.get("stage") in EARLY_STAGES
            and r.get("exclusive") != "sim" and r.get("kind") != "via-rapida" and not r.get("cedo"))


def _row_holder_outcome(row):
    """Outcome of a single row: `mesclada`, `falhou`, `recusada`, or None while still open."""
    st = row["status"]
    if st == "concluída":
        return "mesclada"
    return st if st in ("falhou", "recusada") else None


def _other_holder_outcome(issue, other_queues):
    """Resolves `issue` across `other_queues`, returning `(found, outcome)` and preferring non-`recusada` rows."""
    saw_refused = False
    for oq in other_queues or ():
        if issue in oq["merged"]:
            return True, "mesclada"
        row = find_row(oq["rows"], issue)
        if row is None:
            continue
        outcome = _row_holder_outcome(row)
        if outcome != "recusada":
            return True, outcome
        saw_refused = True
    return (True, "recusada") if saw_refused else (False, None)


def holder_outcome(issue, q, merged, other_queues=None):
    """How the holder `issue` ended (decision 5 of #2373, decision 23 of #4476): `mesclada` (a `concluída` row or `meta.merged`),
    `falhou`, `recusada`, `fora da fila` (no row) or None while it is still open."""
    if issue in merged:
        return "mesclada"
    row = find_row(q, issue)
    local = _row_holder_outcome(row) if row is not None else None
    if row is not None and local != "recusada":
        return local
    found, outcome = _other_holder_outcome(issue, other_queues)
    if found and outcome != "recusada":
        return outcome
    return "recusada" if (row is not None or found) else "fora da fila"


def open_holders(r, q, merged, other_queues=None):
    """The holders of `r.cedo` that are still open."""
    return [h for h in (r.get("cedo") or "").split() if holder_outcome(h, q, merged, other_queues=other_queues) is None]


def delivery_rows(q):
    """The `esperando entrega` rows."""
    return [r for r in q if r["status"] == WAITS_DELIVERY]


def delivery_step(r, q, merged, other_queues=None):
    """The step of an `esperando entrega` row, rewritten on every write: `espera merge de #S, #T para testar`, with the holders still open
    (the step stays as it is when none is left: the row is in `pode sincronizar:`)."""
    holders = open_holders(r, q, merged, other_queues=other_queues)
    return "espera merge de " + ", ".join(holders) + " para testar" if holders else r.get("step", "")


def sync_delivery_steps(q, meta, other_queues=None):
    """Rewrites the step of each `esperando entrega` row; True when one changed."""
    merged = set(meta.get("merged", []))
    changed = False
    for r in delivery_rows(q):
        step = delivery_step(r, q, merged, other_queues=other_queues)
        if step != r.get("step"):
            r["step"], changed = step, True
    return changed


def starting_text(issue, reasons):
    """An item of `começar agora:`: `#E`, or `#E (cedo: #S, #T)` for a candidate that starts early (decision 2 of #2373)."""
    early = reasons.get(issue, ("", "", []))[2]
    return f"{issue} (cedo: {', '.join(early)})" if early else issue


def print_starting(s):
    """`começar agora:` after a write (#2480): the `slots_plan` calculation `show` uses, on the state just written; silent when `nenhuma`."""
    _, agora, _, reasons, _ = slots_plan(s.get("queue"), s.get("meta")[0], other_queues=load_other_queues(s.d))
    if agora:
        print("começar agora: " + " ".join(starting_text(i, reasons) for i in agora))


def row_open_phases(r):
    """Codes `open` in the row's `phases` (plan phases, `CL<k>`, `SM<k>` and `VR` alike), in order."""
    return [c for c, st in parse_row_phases(r.get("phases")) if st == "open"]


def takes_slot(r):
    """Decision 6 of #3015: a row takes a stage slot when it is `em andamento`, or `esperando dono` with a phase item still `open`
    (plan phase, `CL<k>`, `SM<k>` or `VR`): the owner's wait does not free the slot while a session of the stage runs. It frees the slot
    when its last item leaves `open`, and as before when it has none (merge asked of the owner, a finding, a ruleset approval, a stuck CI
    on the epic PR). `falhou`, `esperando entrega` and `aguardando` with `started` never take one."""
    return r.get("status") == "em andamento" or (r.get("status") == "esperando dono" and bool(row_open_phases(r)))


def one_per_stream(todo, open_now, letters):
    """The `todo` codes (plan order) of a delivery that start now: at most one per workstream, and none for one with a phase `open`. A code
    outside the workstreams (`INT`) is its own group."""
    taken = {stream_of(c, letters) or c for c in open_now}
    ready = []
    for c in todo:
        group = stream_of(c, letters) or c
        if group not in taken:
            taken.add(group)
            ready.append(c)
    return ready


def phases_to_start(q, meta):
    """Decision 7 of #3536: {issue: [codes] or "all merged"} of the rows `em andamento` in `Fases` (not `via-rapida`, complete ficha, no `SM<k>`
    open): the plan phases `todo` whose After are all `ok`, up to the stage's free phase slots (`meta.phaseSlots`) and the queue's
    (`paralelo` x phase slots, every `open` item of the started rows counted), in queue order. A delivery row (`streams=`) opens at most one
    phase per workstream instead of the stage's slots (decision 9 of #4639), under the same queue cap."""
    if session_held(q, meta):
        return {}
    slots = meta.get("phaseSlots") or DEFAULT_PHASE_SLOTS
    overall = (meta.get("paralelo") or DEFAULT_PARALELO) * slots - sum(
        len(row_open_phases(r)) for r in q if r.get("status") in STARTED_STATUS)
    room = sessions_room(q)
    overall = overall if room is None else min(overall, room)
    out = {}
    for r in sorted(q, key=lambda x: x.get("order", 0)):
        codes = plan_phase_codes(r.get("plan") or "")
        open_now = row_open_phases(r)
        if (r.get("status") != "em andamento" or r.get("stage") != "Fases" or r.get("kind") == "via-rapida" or not codes
                or row_incomplete(r) or any(PHASE_SM.fullmatch(c) for c in open_now)):
            continue
        state = dict(parse_row_phases(r.get("phases")))
        if all(state.get(c) in PHASE_DONE for c in codes):
            out[r["issue"]] = "all merged"  # the closing brings `main` in, so a `mainSync` does not hide it
            continue
        if merge_back(meta) and r.get("mainSync"):  # the row brings `main` in before its next phase (decision 17 of #4639)
            continue
        after = plan_phase_after(r.get("plan") or "")
        todo = [c for c in codes if state.get(c, "todo") == "todo" and all(state.get(a) in PHASE_DONE for a in after.get(c, []))]
        streams = plan_streams(r.get("plan") or "")
        if streams:  # a delivery: one phase per workstream, under the queue cap (decision 9 of #4639)
            ready = one_per_stream(todo, open_now, [a for a, _ in streams])[:max(overall, 0)]
        else:
            ready = todo[:max(min(slots - len(open_now), overall), 0)]
        if ready:
            out[r["issue"]] = ready
            overall -= len(ready)
    return out


def phases_to_start_text(q, meta):
    """`#12 P2, P3; #14 all merged`, or `none`."""
    return "; ".join(f"{i} " + (v if isinstance(v, str) else ", ".join(v)) for i, v in phases_to_start(q, meta).items()) or "none"


def print_phases_to_start(s):
    """`phases to start:` after a write, as `começar agora:`; silent when `none`."""
    text = phases_to_start_text(s.get("queue"), s.get("meta")[0])
    if text != "none":
        print("phases to start: " + text)


def waiting_delivery_text(q, meta, other_queues=None):
    """`#E (espera #S, #T); …` of the `esperando entrega` rows with a holder still open, or `nenhuma`."""
    merged = set(meta.get("merged", []))
    return "; ".join(f"{r['issue']} (espera {', '.join(open_holders(r, q, merged, other_queues=other_queues))})"
                     for r in delivery_rows(q) if open_holders(r, q, merged, other_queues=other_queues)) or "nenhuma"


def can_sync_text(q, meta, other_queues=None):
    """`#E (#S mesclada; #T falhou); …` of the `esperando entrega` rows whose holders are all resolved, or `nenhuma`."""
    if session_held(q, meta):
        return "nenhuma"
    merged = set(meta.get("merged", []))
    out = []
    for r in delivery_rows(q):
        holders = (r.get("cedo") or "").split()
        outcomes = [holder_outcome(h, q, merged, other_queues=other_queues) for h in holders]
        if holders and all(outcomes):
            out.append(f"{r['issue']} (" + "; ".join(f"{h} {o}" for h, o in zip(holders, outcomes)) + ")")
    return "; ".join(out) or "nenhuma"


def changes_schema(plan):
    v = plan_field(plan, "schema")
    return v is None or v.strip() != "não"


def open_deps(r, merged, done):
    """The `dep=` of the ficha that are still open: not `:main`, not merged and not `concluída` in the queue."""
    return [d for d, st in dep_state(r.get("plan", "")) or []
            if not (st == "main" or d in merged or d in done)]


def plan_block(r, merged, done, refused=()):
    """Reason the ficha holds the stage: incomplete ficha or dependency outside `main`; "" if it does not hold.

    Decision 4 of #2204: a dependency whose row is `recusada` (`refused`) is written `#N recusada` in the reason (`dep #N recusada, #K`);
    the state stays `dep`."""
    miss = row_incomplete(r)
    if miss:
        return "ficha incompleta (" + ", ".join(miss) + ")"
    return dep_reason(r, merged, done, refused)


def dep_reason(r, merged, done, refused=()):
    """`dep #A, #B recusada` for the open dependencies of the ficha (`#N recusada` for a refused row); "" with none open."""
    miss = [d + " recusada" if d in refused else d for d in open_deps(r, merged, done)]
    return "dep " + ", ".join(miss) if miss else ""


def exclusive_block(r, taking, front="", front_label=""):
    """Decision 12: the exclusive stage only starts with nothing started; with an exclusive one started, nothing starts.

    Decisions 2 and 3 of #1595: the exclusive stage holds the queue in any state, and the reason says the row's `status`
    (`falhou`, `esperando dono`, `aguardando` with `started`); `em andamento` and the one that starts in the same calculation give
    `em andamento`. Decisions 3 and 4 of #1813: with the exclusive stage at the front (`front`, the `#N`), the candidates after it
    give `segurada para a exclusiva #N`; itself, and the exclusive stage that is not at the front, give `exclusiva (espera a fila
    esvaziar)`. Decision 24 of #4476: reasons from another queue end in ` (queue <label>)`.
    """
    for o in taking:
        if o.get("exclusive") == "sim":
            # an `aguardando` without `started` is the one that starts in the same calculation (it just entered `taking`)
            state = "em andamento" if o["status"] == "aguardando" and not o.get("started") else o["status"]
            return f"exclusiva {o['issue']} {state}{queue_suffix(o)}"
    if front:
        suffix = f" (queue {front_label})" if front_label else ""
        return f"segurada para a exclusiva {front}{suffix}"
    if r.get("exclusive") == "sim" and taking:
        return EXCLUSIVE_WAITS
    return ""


def refused_issues(q):
    """The issues of the `recusada` rows."""
    return {r["issue"] for r in q if r["status"] == "recusada"}


def file_conflicts(r, taking, released):
    """`[(started row, citation)]` of every stage of `taking` that the ficha of row `r` touches the same place as (decision 2 of #2373: all of
    them, not only the first), by `side_conflict` (the `(append)` marker and the pair verdicts `released`, decisions 6 and 8 of #4097)."""
    mine = plan_side(r.get("plan", ""))
    out = []
    for o in taking:
        c = pair_conflict(mine, plan_side(o.get("plan", "")), released, r["issue"], o["issue"])
        if c:
            out.append((o, c))
    return out


def file_block(r, conflicts):
    """`(reason, holder, early holders)` of the file check. A conflict with a stage that is not an eligible holder holds the candidate
    and names that stage; a fast track holds on the first one (it has no tester to wait before); with every conflict on an eligible
    holder the candidate may start early: no reason yet, and the holders come back (decisions 1 and 2 of #2373)."""
    if not conflicts:
        return "", "", []
    stuck = [(o, c) for o, c in conflicts if not eligible_holder(o)]
    if not stuck and r.get("kind") == "via-rapida":
        stuck = conflicts[:1]  # the first code path by kind in `slots_plan`: no tester step to wait before
    if stuck:
        o, c = stuck[0]
        return f"arquivo {c} com {o['issue']}{queue_suffix(o)}", o["issue"], []
    return "", "", [o["issue"] for o, _ in conflicts]


def format_block(plan, conflicts):
    """`(reason, holder)` of the same-format pair check of the early start (decision 8 of #2373); `("", "")` if none holds."""
    for o, c in conflicts:
        if format_pair_excluded(plan, o.get("plan", "")):
            return f"arquivo {c} com {o['issue']}{queue_suffix(o)}", o["issue"]
    return "", ""


def schema_block(plan, taking):
    """`(reason, holder)` of the schema rule: it holds against every started stage, early or not (decision 10 of #2373)."""
    for o in taking:
        if changes_schema(plan) and changes_schema(o.get("plan", "")):
            return f"schema com {o['issue']}{queue_suffix(o)}", o["issue"]
    return "", ""


def slots_plan(q, meta, exclude_busy=(), other_queues=None):
    """(text of meta.vagas, [issues that start now], pieces of the text, reasons, exclusive stage at the front).

    Decisions 4 and 5 of #1440. The reasons (decision 4 of #1761) are `{issue: (reason text, #N that holds, early holders)}` per
    candidate; the `#N` only comes in the reasons `arquivo <x> com #N` and `schema com #N`, otherwise it is "". The early holders
    (decision 2 of #2373) are the eligible holders of a `começa cedo` candidate (`["#S", …]`), otherwise `[]`: `row` writes them in `cedo`.

    Early start (#2373): a candidate whose only blockers are file conflicts with eligible holders (`eligible_holder`) starts with the
    reason `começa cedo (espera #S para testar)`, after the schema and the same-format checks and in a free slot; a `via-rapida`
    candidate never does.

    Decision 1 of #1813: the exclusive stage at the front is the first candidate, by `order`, without `hold`, with a complete ficha and
    merged dependencies, that does not start in this calculation, if it is exclusive and waits for the queue to empty ("" if the first
    is ordinary, or if there is none). Recalculated on every call, stateless.

    Decisions 22 to 24 of #4476: started, unmerged rows of `other_queues` enter `taking` (never `busy`), their `concluída`/`merged`
    rows satisfy `dep=`, and a repository-owner queue's front exclusive drains this queue too.
    """
    n = meta.get("paralelo") or DEFAULT_PARALELO
    merged = set(meta.get("merged", []))
    other_done, other_merged = other_queues_done_merged(other_queues)
    dep_merged = merged | other_merged
    done = {r["issue"] for r in q if r["status"] == "concluída"} | other_done
    refused = refused_issues(q)
    excluded = set(exclude_busy)
    busy = sum(1 for r in q if takes_slot(r) and r["issue"] not in excluded)
    started = [r for r in q if is_started(r)]
    cands = sorted((r for r in q if r["status"] == "aguardando" and not r.get("started")),
                   key=lambda r: r["order"])
    free = n - busy
    parts = [f"Vagas {busy}/{n}"]
    now_list = []
    reasons = {}
    taking = list(started) + external_started_rows(other_queues)
    released = released_pairs(meta)
    hold_why = hold_reason(current_holds(q, meta))
    self_has_front = bool(_queue_front_exclusive({"rows": q, "label": ""}, done, dep_merged)[0])
    front, front_label = other_queue_front_exclusive(other_queues, done, dep_merged, self_has_front=self_has_front)
    decided = False
    for r in cands:
        plan = r.get("plan", "")
        holder, early = "", []
        why = r.get("hold") or ""
        counts = not why
        if not why:
            why = plan_block(r, dep_merged, done, refused)
            counts = not why
        if not why:
            why = exclusive_block(r, taking, front, front_label)
            if why == EXCLUSIVE_WAITS and not decided:
                front, front_label = r["issue"], ""
        conflicts = file_conflicts(r, taking, released) if not why else []
        if conflicts:
            why, holder, early = file_block(r, conflicts)
        if not why:
            why, holder = schema_block(plan, taking)
        if not why and early:
            why, holder = format_block(plan, conflicts)
        if why:
            early = []
        elif free > 0 and hold_why:  # a quota hold replaces only the would-start branch (decision 8 of #4470)
            why, early = hold_why, []
        elif free > 0:
            why = f"{STARTS_EARLY} (espera {', '.join(early)} para testar)" if early else STARTS_NOW
            free -= 1
            now_list.append(r["issue"])
            taking.append(r)
        else:
            why, early = "vagas cheias", []
        decided = decided or (counts and not why.startswith(STARTS_NOW))
        parts.append(f"{r['issue']} {why}")
        reasons[r["issue"]] = (why, holder, early)
    if free > 0:
        parts.append("nenhuma ready elegível")
    front_out = f"{front} (queue {front_label})" if front and front_label else front
    return " · ".join(parts), now_list, parts, reasons, front_out


def taking_of(q, starting, r, other_queues=None):
    """The stages candidate `r` is compared with, as `slots_plan` builds its `taking`: every started row (local and other queues), and the ones that start now ahead of it."""
    local = [o for o in q if is_started(o) or (o["issue"] in starting and o["order"] < r["order"])]
    return local + external_started_rows(other_queues)


def pair_settled(entry, shared):
    """Has the pair's entry in `meta.conflictPairs` taken it out of `check conflicts:`? A `real` citation still shared (either side), or a
    `--checking` stamped less than CHECKING_MINUTES ago (decision 9 of #4097)."""
    if not entry:
        return False
    real = set(entry.get("real") or [])
    if any(x in real or y in real for x, y in shared):
        return True
    at = entry.get("checkingAt")
    return bool(at) and minutes_since(at) < CHECKING_MINUTES


def candidate_checks(r, taking, meta):
    """`[(holder issue, [citations])]` the classifier must check for candidate `r` (decision 9 of #4097), in queue order: for every stage of `taking` it
    still conflicts with (after the markers and the `free` releases), every shared counted citation of `r`, unless the pair is settled
    (`pair_settled`). `None` when a verdict cannot free `r`: a `?` or an exclusive stage on either side, or a pair excluded by decision 5."""
    mine = plan_side(r.get("plan", ""))
    entries = meta.get("conflictPairs") or {}
    released = released_pairs(meta)
    out = []
    for o in sorted(taking, key=lambda x: x["order"]):
        other = plan_side(o.get("plan", ""))
        key = pair_key(r["issue"], o["issue"])
        skip = pair_skip(mine, other, released.get(key, ()))
        if not first_conflict(mine[0], other[0], skip=skip):
            continue
        if "?" in mine[0] or "?" in other[0] or o.get("exclusive") == "sim" or pair_excluded(mine, other):
            return None
        shared = shared_citations(mine, other, skip)
        if not pair_settled(entries.get(key), shared):
            out.append((o["issue"], list(dict.fromkeys(x for x, _ in shared))))
    return out


def conflict_checks(q, meta, other_queues=None):
    """`[(candidate, holder, [citations])]` of `check conflicts:` (decision 9 of #4097): the candidates whose `vagas:` reason is a file hold, in queue order."""
    _, starting, _, reasons, _ = slots_plan(q, meta, other_queues=other_queues)
    out = []
    for r in sorted((r for r in q if r["issue"] in reasons), key=lambda x: x["order"]):
        if not reasons[r["issue"]][0].startswith("arquivo ") or r.get("exclusive") == "sim":
            continue
        out += [(r["issue"], n, cites) for n, cites in candidate_checks(r, taking_of(q, starting, r, other_queues=other_queues), meta) or []]
    return out


def conflict_checks_text(q, meta, other_queues=None):
    """`#E with #N: <c1>, <c2>; #F with #M: <c3>`, or `none`."""
    return "; ".join(f"{e} with {n}: {', '.join(c)}" for e, n, c in conflict_checks(q, meta, other_queues=other_queues)) or "none"


def print_check_conflicts(s):
    """`check conflicts:` after a write, as `começar agora:` (decision 9 of #4097): the pairs the coordinator's classifier must check in this cycle; silent when `none`."""
    text = conflict_checks_text(s.get("queue"), s.get("meta")[0], other_queues=load_other_queues(s.d))
    if text != "none":
        print("check conflicts: " + text)


def freed_marks(r, taking, meta):
    """`["#N:<citation>:append|pair"]` for row `r` (decision 12 of #4097): every counted citation it shares with a stage of `taking` that only a marker
    (`append`) or a pair verdict (`pair`) keeps from holding it; the evidence for tuning the rule, written in the write that starts the stage."""
    mine = plan_side(r.get("plan", ""))
    released = released_pairs(meta)
    out = []
    for o in sorted(taking if released.files else (), key=lambda x: x["order"]):  # merge-back mode holds nothing, so nothing is freed
        other = plan_side(o.get("plan", ""))
        if "?" in mine[0] or "?" in other[0]:  # a `?` still holds: no marker or verdict freed anything against it
            continue
        raw = shared_citations(mine, other)
        free = released.get(pair_key(r["issue"], o["issue"]), ())
        held = {x for x, _ in shared_citations(mine, other, pair_skip(mine, other, free))}
        for x in dict.fromkeys(x for x, _ in raw if x not in held):
            marked = not pair_excluded(mine, other) and all(x in mine[1] or y in other[1] for a, y in raw if a == x)
            out.append(f"{o['issue']}:{x}:" + ("append" if marked else "pair"))
    return out


# --- queue graph (stage #1761) ---


def is_started(r):
    return r["status"] in STARTED_STATUS or (r["status"] == "aguardando" and bool(r.get("started")))


def started_state(r):
    """(estado, motivo) of a started row (decision 5 of #1761)."""
    st = r["status"]
    if st == "em andamento":
        return "rodando", r.get("step") or "em andamento"
    if st == "esperando dono":
        return "dono", r.get("wait") or "esperando o dono"
    if st == "falhou":
        return "dono", "falhou"
    if st == WAITS_DELIVERY:
        return "entrega", r.get("step") or "espera merge para testar"
    return "dep", r.get("step") or "parada"


def candidate_state(r, why):
    """State of a candidate from the reason `slots_plan` gave, in the order of decision 5 of #1761."""
    if r.get("hold"):
        return "segurada"
    if why.startswith("ficha incompleta"):
        return "ficha"
    if r.get("exclusive") == "sim" or why.startswith(("exclusiva", "segurada para a exclusiva")):
        return "exclusiva"
    if why.startswith("dep "):
        return "dep"
    if why.startswith(("arquivo ", "schema ")):
        return "arquivo"
    return "livre"


def graph_deps(r, nodes, merged):
    """Dependencies of the ficha's `dep=` that are graph nodes, without the `:main` ones or the merged ones (before the reduction)."""
    out = []
    for d, st in dep_state(r.get("plan", "")) or []:
        if d in nodes and d != r["issue"] and st != "main" and d not in merged and d not in out:
            out.append(d)
    return out


def ancestors_of(issue, deps):
    """All the dependencies, direct and indirect, of `issue`; with a cycle, it does not loop."""
    seen = set()
    todo = list(deps.get(issue, []))
    while todo:
        d = todo.pop()
        if d not in seen:
            seen.add(d)
            todo.extend(deps.get(d, []))
    return seen


def reduce_deps(issue, deps, anc):
    """Transitive reduction: drops dependency `p` that is an ancestor of another dependency `q` (outside a cycle with `p`)."""
    mine = deps[issue]
    return [p for p in mine
            if not any(q != p and p in anc[q] and q not in anc[p] for q in mine)]


def eligible_exclusive(r):
    """Exclusive stage without `hold` and with a complete ficha: the one that can stay at the front of the order (decision 6 of #1813)."""
    return (r.get("exclusive") == "sim" and not r.get("hold")
            and not row_incomplete(r))


def unplannable(r):
    """A row with `hold` or an incomplete ficha: it has no reliable `toca=`, so the wave check skips it both ways (decision 2 of #2293)."""
    return bool(r.get("hold") or row_incomplete(r))


def wave_key(r):
    """What the wave check reads from a row, computed once per round: (skips the check, its `plan_side`, its issue)."""
    return unplannable(r), plan_side(r.get("plan", "")), r["issue"]


def wave_conflict(a, b, released):
    """Two `wave_key`s that cannot share a wave: a file in common (`side_conflict`, with the pair verdicts `released`) or both change the
    schema (decision 1 of #2293)."""
    if a[0] or b[0]:
        return False
    return pair_conflict(a[1], b[1], released, a[2], b[2]) is not None or (a[1][3] and b[1][3])


def pack_round(rows, released):
    """The rows of `rows` (taken in `order`) that fit in one round: each one with no conflict with those already placed."""
    placed, keys = [], []
    for r in sorted(rows, key=lambda x: x["order"]):
        key = wave_key(r)
        if not any(wave_conflict(key, k, released) for k in keys):
            placed.append(r)
            keys.append(key)
    return placed


def wave_round(pending, ready, released):
    """The rows of a round of the waves; `E` is the first eligible exclusive stage among the ready ones (decision 6 of #1813).

    Candidates are the ordinary ones that come before `E` in `order`, plus the ordinary ones with `hold` or an incomplete ficha (in any
    position); of those, `pack_round` keeps the ones with no file or schema in common (the rest wait for the next round). With none of
    them, `E` alone; without `E`, all the ordinary ones; with neither ordinary ones nor `E`, the first ready one; in a cycle,
    what is left enters together.
    """
    front = next((r for r in ready if eligible_exclusive(r)), None)
    plain = [r for r in ready if r.get("exclusive") != "sim"]
    before = [r for r in plain if front is None or r["order"] < front["order"] or unplannable(r)]
    return pack_round(before, released) or ([front] if front else ready[:1]) or pending


def assign_waves(rows, wave, deps, released):
    """Decisions 6 of #1761 and of #1813: simulation in rounds; `wave` already carries wave 0 and receives the others."""
    w = 0
    total = len({r["issue"] for r in rows})  # an issue repeated on two rows counts once
    while len(wave) < total:
        w += 1
        pending = [r for r in rows if r["issue"] not in wave]
        if not pending:
            break
        ready = [r for r in pending if all(d in wave for d in deps[r["issue"]])]
        for r in wave_round(pending, ready, released):
            wave[r["issue"]] = w


def file_blockers(mine, earlier, released):
    """`(files, schemas)` of the earlier nodes that `mine` (a `wave_key`) shares a file or the schema with (decision 4 of #2293).

    `files` is `[(#N, "arquivo <citation> com #N")]`, the citation being the one `side_conflict` returns; `schemas` is
    `[(#N, "schema com #N")]` of the nodes that share only the schema (a pair with a file in common is listed once, as in `schema_block`,
    which runs only without a file conflict). `earlier` is `[(#N, wave_key, wave)]` by wave, then `order`. A wave 0 node always counts (the
    slots read the started ones whatever their ficha); a later one counts only when plannable (decision 2 of #2293). `released` holds the
    pair verdicts (`released_pairs`)."""
    files, schemas = [], []
    for issue, (skip, side, _), w in earlier:
        if skip and w:
            continue
        cite = pair_conflict(mine[1], side, released, mine[2], issue)
        if cite:
            files.append((issue, f"arquivo {cite} com {issue}"))
        elif mine[1][3] and side[3]:
            schemas.append((issue, f"schema com {issue}"))
    return files, schemas


def node_blockers(r, placed, wave, ctx, released):
    """`(reason parts, holders)` of a node of decision 4 of #2293, from the waves already assigned: the `dep` part (`dep_reason`), then the
    `arquivo` items, then the `schema` ones. `holders` are the file and schema blockers (the `arquivo` arrows). `placed` is
    `[(#N, wave_key, wave)]` of every node by wave, then `order` (computed once); `ctx` is `(merged, done, refused)`."""
    w = wave[r["issue"]]
    files, schemas = file_blockers(wave_key(r), [t for t in placed if t[2] < w], released)
    held = files + schemas
    parts = [dep_reason(r, *ctx)] + [text for _, text in held]
    return [p for p in parts if p], [h for h, _ in held]


def blocker_graph(r, why, placed, wave, ctx, released):
    """`(motivo, holders)` of a node of decision 4: the blockers joined by `; `; the `exclusiva` state keeps the `slots_plan` reason
    first (`dep` parts that it already carries are not repeated); with no blocker the `slots_plan` reason stays (`vagas cheias`)."""
    parts, holders = node_blockers(r, placed, wave, ctx, released)
    if candidate_state(r, why) == "exclusiva":
        parts = [why] + [p for p in parts if not (why.startswith("dep ") and p.startswith("dep "))]
    return ("; ".join(parts) if parts else why), holders


def graph_blockers(nodes, state, wave, q, meta, other_queues=None):
    """`{issue: (motivo, holders)}` of every node of decision 4 of #2293: not started, outside wave 0, not `segurada` or `ficha`."""
    other_done, other_merged = other_queues_done_merged(other_queues)
    ctx = (
        set(meta.get("merged", [])) | other_merged,
        {r["issue"] for r in q if r["status"] == "concluída"} | other_done,
        refused_issues(q),
    )
    placed = [(k, wave_key(nodes[k]), wave[k]) for k in sorted(nodes, key=lambda k: (wave[k], nodes[k]["order"]))]
    released = released_pairs(meta)
    return {k: blocker_graph(r, state[k][1], placed, wave, ctx, released) for k, r in nodes.items()
            if not is_started(r) and wave[k] and state[k][0] not in ("segurada", "ficha")}


def open_phases_text(r):
    """Every open phase code of the row, comma-separated (`P2, P3`); one open phase stays as its code, none is empty (decision 10 of #3536)."""
    return ", ".join(row_open_phases(r))


def queue_graph(q, meta, reasons, other_queues=None):
    """(grafoNos, grafoSetas) of the queue; decisions 3 to 8 of #1761. Reads what `slots_plan` already decided.

    Early start (decisions 7 and 11 of #2373): the node has `cedo` (the holders still open, `#S, #T`, or ""), a started `esperando entrega`
    row has `estado` `entrega` with its step as `motivo`, and every open holder of a started row with `cedo` has an arrow
    `(holder, row, "entrega")`. A `começa cedo` candidate is in wave 0 like a `começa` one (the reason is read by prefix)."""
    rows = sorted((r for r in q if r["status"] not in ("concluída", "recusada")), key=lambda r: r["order"])
    nodes = {r["issue"]: r for r in rows}
    other_done, other_merged = other_queues_done_merged(other_queues)
    merged = set(meta.get("merged", []))
    deps = {k: graph_deps(r, nodes, merged | other_merged | other_done) for k, r in nodes.items()}
    state = {}
    for r in rows:
        why = reasons.get(r["issue"], ("", ""))[0]
        state[r["issue"]] = started_state(r) if is_started(r) else (candidate_state(r, why), why)
    wave = {r["issue"]: 0 for r in rows
            if is_started(r) or reasons.get(r["issue"], ("", ""))[0].startswith(STARTS_NOW)}
    assign_waves(rows, wave, deps, released_pairs(meta))
    blocked = graph_blockers(nodes, state, wave, q, meta, other_queues=other_queues)
    ranked = sorted((r for r in rows if not is_started(r) and state[r["issue"]][0] not in ("segurada", "ficha")),
                    key=lambda r: (wave[r["issue"]], r["order"]))
    rank = {r["issue"]: i for i, r in enumerate(ranked, 1)}
    listed = sorted(rows, key=lambda r: (wave[r["issue"]], rank.get(r["issue"], math.inf), r["order"]))
    pos = {r["issue"]: i for i, r in enumerate(listed)}
    anc = {k: ancestors_of(k, deps) for k in nodes}
    edges = []
    for k in nodes:
        edges += [(d, k, "dep") for d in reduce_deps(k, deps, anc)]
        holders = blocked[k][1] if k in blocked else [reasons.get(k, ("", ""))[1]]
        edges += [(h, k, "arquivo") for h in holders if h and h in nodes]
        if is_started(nodes[k]):
            edges += [(h, k, "entrega") for h in open_holders(nodes[k], q, merged, other_queues=other_queues) if h in nodes]
    edges.sort(key=lambda e: (pos[e[1]], pos[e[0]]))
    graph_nodes = [{
        "issue": r["issue"], "titulo": r.get("title", ""), "onda": wave[r["issue"]],
        "rank": rank.get(r["issue"]), "estado": state[r["issue"]][0], "motivo": blocked.get(r["issue"], (None,))[0] or state[r["issue"]][1],
        "fase": open_phases_text(r), "feitas": r.get("phasesDone", 0), "total": r.get("phasesTotal", 0),
        "cedo": ", ".join(open_holders(r, q, merged, other_queues=other_queues)),
    } for r in listed]
    return graph_nodes, [{"de": d, "para": k, "tipo": t} for d, k, t in edges]


def minutes_since(iso):
    t = datetime.datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ")
    n = datetime.datetime.strptime(now(), "%Y-%m-%dT%H:%M:%SZ")
    return int((n - t).total_seconds() // 60)


def context_notes(meta):
    """The notices of the `contexto:` line of `show`, in this order: the switch alert (the action), the hand-given measure and the
    stale measure (decision 5 of #1874, decision 7 of #3635). Only if the `meta` has `contextTokens`."""
    notes = []
    if meta["contextTokens"] > meta.get("contextLimit", COORDINATOR_CEILING):
        notes.append("above the limit: troque de sessão agora (\"Troca de sessão\")")
    if meta.get("contextFonte") in (None, "manual"):
        notes.append(f"medido à mão: {MEASURE_HINT}")
    at = meta.get("contextAt")
    if at and minutes_since(at) > CONTEXT_STALE_MINUTES:
        notes.append(f"medida velha (há {minutes_since(at)} min): {MEASURE_HINT}")
    return "".join(f" — {n}" for n in notes)


def late_rows(q):
    """A child with no notice for more than 30 min; one waiting for the coordinator (`wait`) does not count, unless its `child` has an id other
    than `waitChild` (decision 9 of #3536)."""
    return [r for r in q if r.get("child") and r.get("childAt") and (not r.get("wait") or other_child(r))
            and minutes_since(r["childAt"]) > LATE_MINUTES]


def other_child(r):
    """A row whose `wait` is about `waitChild`, with another id in `child` still owing its notice."""
    return bool(r.get("waitChild")) and any(c != r["waitChild"] for c in r["child"].split())


def is_owner_wait(r):
    """A phase waiting for the owner in its chat: `child` and a `wait` marked with OWNER_WAIT_PREFIX (decision 7 of #1602).

    The mark is in the `wait`, not in the `status`: `esperando dono` also applies to a requested merge, a high-severity
    finding and a ruleset approval, and a fix phase's question to the coordinator can land on a stage like that.
    """
    return bool(r.get("child") and (r.get("wait") or "").startswith(OWNER_WAIT_PREFIX))


def is_quota_wait(r):
    """A child paused by the usage limit: `child` and a `wait` marked with QUOTA_WAIT_PREFIX (decision 14 of #4470).

    Not late (the `wait` takes it out of `late_rows`), not waiting for the coordinator, and the stage keeps its slot and its status.
    """
    return bool(r.get("child") and (r.get("wait") or "").startswith(QUOTA_WAIT_PREFIX))


def quota_pause_text(r, now_iso):
    """`#n <child> (until <time> GMT-3)`, or `(resume now)` once `until` is past."""
    until = (r["wait"])[len(QUOTA_WAIT_PREFIX):].strip()
    child = r.get("waitChild") or r["child"]
    when = "resume now" if until <= now_iso else f"until {quota_time(until, inside_parens=True)}"
    return f"{r['issue']} {child} ({when})"


def quota_pause_line(q, now_iso):
    """The `quota pauses:` line of `show`."""
    return "quota pauses: " + ("; ".join(quota_pause_text(r, now_iso) for r in q if is_quota_wait(r)) or "nenhuma")


def carries_session(r):
    """A row whose phase session is still running: `em andamento` or waiting for the owner in its chat."""
    return r.get("status") == "em andamento" or is_owner_wait(r)


def owner_waiting_rows(q):
    return [r for r in q if is_owner_wait(r)]


def owner_recheck_rows(q):
    """A phase waiting for the owner for more than OWNER_RECHECK_MINUTES (the `wait` takes it out of `late_rows`); `childAt` = start."""
    return [r for r in owner_waiting_rows(q) if r.get("childAt")
            and minutes_since(r["childAt"]) > OWNER_RECHECK_MINUTES]


def owner_recheck_text(r):
    mins = minutes_since(r["childAt"])
    due = ", prazo vencido" if mins >= OWNER_DEADLINE_MINUTES else ""
    return f"{r['issue']} {r['child']} ({mins} min{due})"


def waiting_rows(q):
    """A child waiting for the coordinator: `child` and `wait`, without those waiting for the owner."""
    return [r for r in q if r.get("child") and r.get("wait") and not is_owner_wait(r)
            and not is_quota_wait(r)]


def merge_ask_rows(q):
    """Rows waiting for the owner to answer a merge asked by text: `esperando dono`, no `child`, `wait` with MERGE_ASK_PREFIX."""
    return [r for r in q if r.get("status") == "esperando dono" and not r.get("child")
            and (r.get("wait") or "").startswith(MERGE_ASK_PREFIX)]


def merge_ask_text(r):
    """`#n (PR #p, <hours>)`: the PR is what follows the mark in the `wait`; the hours come from `childAt`."""
    pr = r["wait"][len(MERGE_ASK_PREFIX):].strip()
    since = r.get("childAt")
    hours = f", há {minutes_since(since) // 60} h" if since else ""
    return f"{r['issue']} ({pr}{hours})"


def ci_wait_rows(q):
    return [r for r in q if r.get("ciWait")]


def ci_wait_text(r):
    since = r.get("ciWaitAt")
    mins = f" ({minutes_since(since)} min)" if since else ""
    return f"{r['issue']} {r['ciWait']}{mins}"


def age_text(at):
    return f"há {minutes_since(at) // 60} h" if at else "há ? h"  # same wording as `merge_ask_text`


def question_lines(meta, issue=None):
    """The indented lines of `perguntas ao dono:`: the row questions (`#n <verbo> (há <h> h): <texto>`) and, outside a row, the
    supervisor requests in `perguntado ao dono` (`SUP-<k> (há <h> h): <pedido>`, age from the request's `at`)."""
    lines = [f"  {p['issue']} {p['verbo']} ({age_text(p.get('at'))}): {p['texto']}"
             for p in meta.get("perguntas") or [] if issue in (None, p["issue"])]
    if issue is None:
        lines += [f"  {r.get('id', '?')} ({age_text(r.get('at'))}): {r.get('pedido', '')}"
                  for r in meta.get("requests") or [] if r.get("estado") == "perguntado ao dono"]
    return lines


def print_questions(meta, issue=None):
    lines = question_lines(meta, issue)
    if issue is None or lines:  # `show '#n'` says nothing for a row with no question
        print("perguntas ao dono: " + (str(len(lines)) if lines else "nenhuma"))
    for line in lines:
        print(line)


def refused_dependents(q, meta, other_queues=None):
    """[(#M, [#N recusada that holds it])]: the `aguardando` rows not yet started whose open dependencies include a `recusada` row,
    in the order of the queue (decision 4 of #2204)."""
    other_done, other_merged = other_queues_done_merged(other_queues)
    merged = set(meta.get("merged", [])) | other_merged
    done = {r["issue"] for r in q if r["status"] == "concluída"} | other_done
    refused = refused_issues(q)
    out = []
    for r in sorted(q, key=lambda r: r["order"]):
        if r["status"] != "aguardando" or r.get("started"):
            continue
        held = [d for d in open_deps(r, merged, done) if d in refused]
        if held:
            out.append((r["issue"], held))
    return out


def refused_dependents_text(q, meta, other_queues=None):
    return "; ".join(f"{i} ({', '.join(held)})" for i, held in refused_dependents(q, meta, other_queues=other_queues)) or "nenhum"


def show_row(r):
    print(f"{r['issue']} {r['title']}")
    for k, v in r.items():
        if k not in ("issue", "title") and v not in ("", 0):
            print(f"  {k}: {v}")


def pair_verdict_text(entry):
    """One pair entry of `meta.conflictPairs` in words: `free <c1>, <c2>; real <c3>; checking since <time>; evidence: <text>`."""
    parts = [f"{k} {', '.join(entry[k])}" for k in ("free", "real") if entry.get(k)]
    if entry.get("checkingAt"):
        parts.append(f"checking since {entry['checkingAt']}")
    if entry.get("evidence"):
        parts.append(f"evidence: {entry['evidence']}")
    return "; ".join(parts)


def print_pair_verdicts(meta, issue):
    """The pair verdicts of a row for `show '#n'` (decision 12 of #4097), one `pair with #N: …` line per entry, in pair order."""
    for key, entry in sorted((meta.get("conflictPairs") or {}).items(), key=lambda kv: [issue_order(i) for i in kv[0].split()]):
        ends = key.split()
        if issue in ends:
            print(f"  pair with {ends[1] if ends[0] == issue else ends[0]}: {pair_verdict_text(entry)}")


def slugify(title):
    """Slug of a `##`: lowercase, without accents (NFKD, without the marks), `-` per sequence outside [a-z0-9], no `-` at the ends."""
    text = unicodedata.normalize("NFKD", title)
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def cmd_slug(a):
    print(slugify(a.title))


def invalid_lines(cites):
    """The `inválida: <citation> — <reason>` lines of the citations that are not valid (the empty list if all are valid)."""
    out = []
    for x in cites:
        why = toca_invalid(x)
        if why:
            out.append(f"inválida: {x} — {why}")
    return out


ONLY_IGNORED_REASON = "only ignored citations"


def cmd_toca(a):
    """Checks a list of citations of the `toca=` (decision 7 of #1812): `ok` (0) or `inválida: … — <reason>` (1)."""
    if only_ignored(a.cites):
        print(f"inválida: {a.cites} — {ONLY_IGNORED_REASON}")
        return 1
    bad = invalid_lines(norm_toca(a.cites))
    if bad:
        print("\n".join(bad))
        return 1
    print("ok")
    return 0


PHASE_PLAN_KEYS = ("sub", "effort", "after", "toca")


def parse_phase_plan(lines):
    """[(code, {sub, effort, after, toca})] from the lines of `phase-plan`: `<code> | sub=#<n> | effort=<effort> | after=<codes or none> | toca=<toca>`;
    a line that does not have this shape is an Erro (usage error, nothing printed)."""
    rows = []
    for n, raw in enumerate(lines, 1):
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        fields = [f.strip() for f in raw.split("|", 4)]
        if len(fields) != 5 or not fields[0]:
            raise Erro(f"line {n}: expected `<code> | sub=#<n> | effort=<effort> | after=<codes or none> | toca=<toca>`")
        values = {}
        for key, field in zip(PHASE_PLAN_KEYS, fields[1:]):
            k, sep, v = field.partition("=")
            if not sep or k.strip() != key:
                raise Erro(f"line {n}: expected `{key}=…` in field {PHASE_PLAN_KEYS.index(key) + 2}")
            values[key] = v.strip()
        rows.append((fields[0], values))
    if not rows:
        raise Erro("no phase line (expected one line per phase, in plan order)")
    return rows


def phase_after_list(text):
    """The After codes of an `after=` value (`none` or empty: none), without repeats."""
    out = []
    for c in (text.split(",") if text.strip().lower() not in ("", "none") else []):
        c = c.strip()
        if c and c not in out:
            out.append(c)
    return out


def phase_graph_problems(rows):
    """(problems, ancestors): the `invalid:` lines of the After graph (codes, efforts, earlier codes only, the join rule) and, by code, every
    phase it is after, directly or not (empty when the graph is not valid)."""
    problems, codes, afters = [], [r[0] for r in rows], {}
    for i, (code, v) in enumerate(rows):
        if not PHASE_CODE.fullmatch(code):
            problems.append(f"invalid: malformed code '{code}'")
        elif code in codes[:i]:
            problems.append(f"invalid: {code} is repeated")
        if not re.fullmatch(r"#\d+", v["sub"]):
            problems.append(f"invalid: {code} has a malformed sub-issue '{v['sub']}'")
        if v["effort"] not in EFFORTS:
            problems.append(f"invalid: {code} has an unknown effort '{v['effort']}'")
        afters[code] = phase_after_list(v["after"])
        for a in afters[code]:
            if a == code:
                problems.append(f"invalid: {code} is after itself")
            elif a not in codes:
                problems.append(f"invalid: {code} is after {a}, an unknown phase")
            elif codes.index(a) > i:
                problems.append(f"invalid: {code} is after {a}, a later phase")
    if problems:
        return problems, {}
    ancestors = phase_ancestors(afters)  # plan order: every After code was already visited
    last = codes[-1]
    problems = [f"invalid: {last} (last) is not after {c}" for c in codes[:-1] if c not in ancestors[last]]
    return problems, ancestors


def phase_toca_problems(code, toca):
    """(problems, citations) of a phase's `toca` (the `toca` check, and not only ignored citations)."""
    if only_ignored(toca):
        return [f"invalid: {code} toca: {ONLY_IGNORED_REASON}"], None
    cites = norm_toca(toca)
    if not cites:
        return [f"invalid: {code} toca: no citation"], None
    bad = [f"invalid: {code} toca: {line[len('inválida: '):]}" for line in invalid_lines(cites)]
    return bad, (None if bad else cites)


def phase_plan_problems(rows, letters=None):
    """Every `invalid:` line of a plan (decision 5 of #3536), in a stable order; `[]` when it is valid. With `letters` (the declared workstream
    letters of `--streams`) the plan is a delivery (decision 7 of #4639): its extra rules come after the graph's, and two phases of different
    workstreams with no After path may share a counted citation."""
    problems, ancestors = phase_graph_problems(rows)
    if letters is not None:
        problems += [f"invalid: {p}" for p in delivery_problems(letters, [r[0] for r in rows], ancestors)]
    cites = {}
    for code, v in rows:
        bad, found = phase_toca_problems(code, v["toca"])
        problems += bad
        cites[code] = found
    codes = [r[0] for r in rows]
    for i, a in enumerate(codes):
        for b in codes[i + 1:]:
            if not ancestors or a in ancestors[b] or b in ancestors[a] or cites[a] is None or cites[b] is None:
                continue
            if letters is not None and stream_of(a, letters) != stream_of(b, letters):
                continue  # merge-back inside the delivery (decision 8 of #4639)
            shared = first_conflict(cites[a], cites[b], between_phases=True)
            if shared:
                problems.append(f"invalid: {a} and {b} share {shared}: put one in the other's After")
    return problems


def phase_plan_fases(rows):
    """The `fases=` value of the ficha, every item with its fourth part (the After codes in plan order joined with `+`, `-` for none)."""
    codes = [r[0] for r in rows]
    items = []
    for code, v in rows:
        after = [c for c in codes if c in phase_after_list(v["after"])]
        items.append(f"{code}:{v['sub']}:{v['effort']}:{'+'.join(after) or '-'}")
    return "fases=" + ",".join(items)


def cmd_phase_plan(a):
    """Checks the phase graph of a stage before it is written (decision 5 of #3536): `ok` and its `fases=` line (0), or `invalid: …` lines (1).
    `--streams` checks a delivery (decision 7 of #4639)."""
    rows = parse_phase_plan(batch_lines(a.file))  # a malformed line is an Erro before anything is printed
    letters, streams_problems = None, []
    if a.streams is not None:  # a delivery (decision 7 of #4639)
        pairs, streams_problems = parse_streams_value(a.streams)
        letters = [letter for letter, _ in pairs]
    problems = [f"invalid: {p}" for p in streams_problems] if streams_problems else phase_plan_problems(rows, letters)
    if problems:
        print("\n".join(problems))
        return 1
    print("ok")
    print(phase_plan_fases(rows))
    return 0


def conflict_others(d):
    """[(#N, status, plan_side, label)] of the folder (and other registered queues) that a new `toca` must respect, as `slots_plan`
    reads them: the started ones (`is_started`) and the ones it makes start now in `d`. Read-only."""
    q, m = load(d, "queue"), load(d, "meta")
    other_queues = load_other_queues(d)
    starting = slots_plan(q, m[0] if m else {}, other_queues=other_queues)[1]
    out = []
    for r in q:
        if is_started(r):
            out.append((r["issue"], r["status"], plan_side(r.get("plan", "")), ""))
        elif r["issue"] in starting:
            out.append((r["issue"], "começa agora", plan_side(r.get("plan", "")), ""))
    for oq in other_queues:
        for r in oq["rows"]:
            if is_started(r):
                out.append((r["issue"], r["status"], plan_side(r.get("plan", "")), oq["label"]))
    return out


def parse_com(items):
    """`--com "#N=<toca>"` → [(#N, plan_side)]; without the `=` or with the number outside `#N` it is a usage error. A `--com` stage has an
    unknown format and an unknown schema (decision 5 of #4097): the markers of both sides are ignored on that pair."""
    out = []
    for item in items or []:
        num, sep, cites = item.partition("=")
        if not sep:
            raise Erro(f"--com '{item}' invalid (use \"#N=<toca>\")")
        out.append((norm_issue(num), (norm_toca(cites), append_cites(cites), None, True)))
    return out


def conflict_lines(mine, others):
    """One `conflito: <citation> com #N (<status>)` (plus ` (queue <label>)` for another queue) line per stage of `others` that touches
    the same place (`side_conflict`); `mine` is a `plan_side`."""
    out = []
    for item in others:
        n, status, side = item[0], item[1], item[2]
        label = item[3] if len(item) > 3 else ""
        cite = side_conflict(mine, side)
        if cite:
            suffix = f" (queue {label})" if label else ""
            out.append(f"conflito: {cite} com {n} ({status}){suffix}")
    return out


def cmd_conflito(a):
    """Checks a `toca` against the queue (decision 9 of #1864, decision 25 of #4476): `livre` (0), `conflito: …` (1) or `inválida: …` (2)."""
    extra = parse_com(a.com)
    mine = norm_toca(a.toca)
    bad = [f"inválida: {a.toca} — {ONLY_IGNORED_REASON}"] if only_ignored(a.toca) else invalid_lines(mine)
    if bad:
        print("\n".join(bad))
        return 2
    others = conflict_others(a.pasta) if a.pasta else []
    others += [(n, "fora do painel", side, "") for n, side in extra]
    found = conflict_lines((mine, append_cites(a.toca), set(), False), others)  # the checked toca raises no format family and no schema change (decision 5 of #4097)
    print("\n".join(found) if found else "livre")
    return 1 if found else 0


def cmd_show(a):
    q, m, lg = (load(a.dir, n) for n in FILES)
    if a.issue:
        row = find_row(q, norm_issue(a.issue))
        if row is None:
            raise Erro(f"{a.issue} não está na fila")
        show_row(row)
        print_pair_verdicts((m or [{}])[0], row["issue"])
        print_questions((m or [{}])[0], row["issue"])
        return
    q_info = queue_for_state_dir(a.dir)
    other_queues = load_other_queues(a.dir)
    if q_info is not None and q_info[2] >= 2:
        q_key, q_entry, _ = q_info
        print(f"queue: {q_key} ({q_entry['label']}, @{q_entry['owner_login']})")
        print(format_queue_lock_show(find_store_root(a.dir), q_key, now()))
        print(format_other_queues_show(other_queues))
    print(f"fila: {len(q)} linhas")
    for st in STATUS:
        print(f"  {st}: {sum(1 for r in q if r['status'] == st)}")
    meta = m[0] if m else {}
    print(f"atual: {meta.get('current') or '—'}")
    vagas, agora, _, reasons, drena = slots_plan(q, meta, other_queues=other_queues)
    print(f"vagas: {vagas}")
    print("começar agora: " + (" ".join(starting_text(i, reasons) for i in agora) or "nenhuma"))
    print(f"drenando para a exclusiva: {drena or 'nenhuma'}")
    print("check conflicts: " + conflict_checks_text(q, meta, other_queues=other_queues))
    print("phases to start: " + phases_to_start_text(q, meta))
    print(f"início: {meta.get('runStart') or '—'}  atualizado: {meta.get('updatedAt', '—')}")
    print(f"reserva: {meta.get('reserve') or '—'}")
    for line in format_show_reservation_lines(a.dir, q, now()):
        print(line)
    redo = redo_rows(q)
    print("fichas a refazer: " + (" ".join(r["issue"] for r in redo) or "nenhuma"))
    pend = meta.get("unpublished") or {}
    if pend.get("files"):
        print(f"não publicado desde {(pend.get('since') or '')[11:16] or '—'}: " + " ".join(pend["files"]))
    else:
        print("não publicado: nenhum")
    print(f"custo: {cost_summary(meta)}")
    print(f"testador acima do teto: {tester_over_limit_text(q, meta)}")
    print(f"escapados: {escaped_text(meta)}")
    print(f"histórico: {history_text(meta)}")
    print(f"candidatos a teste: {candidates_text(compute_uso(q, meta))}")
    print(f"canários: {canary_text(meta)}")
    print(f"pedidos do supervisor: {requests_summary(meta)}")
    print_questions(meta)
    print(f"dependem de recusada: {refused_dependents_text(q, meta, other_queues=other_queues)}")
    print_rules(meta)
    ctx = meta.get("contextTokens")
    if ctx is None:  # no record, or only the legacy percentage (before #3635): the next measure fills it in
        print("contexto: —")
    else:
        print(f"contexto: {ctx} of {meta.get('contextLimit', COORDINATOR_CEILING)} tokens "
              f"({meta.get('contextAt', '—')}, {meta.get('contextFonte') or '—'}){context_notes(meta)}")
    for line in quota_show_lines(meta, q):
        print(line)
    for r in q:
        if r["status"] == "em andamento":
            early = f" · cedo: {', '.join(r['cedo'].split())}" if r.get("cedo") else ""
            opened = f" · open: {', '.join(row_open_phases(r))}" if row_open_phases(r) else ""
            print(f"  {r['issue']} {r['stage']} · {r['step']} · filhas: {r.get('child') or '—'}{early}{opened}")
    late = late_rows(q)
    print("atrasadas: " + ("; ".join(
        f"{r['issue']} {r['child']} ({minutes_since(r['childAt'])} min)" for r in late) or "nenhuma"))
    print("esperando o dono no chat da fase: " + ("; ".join(
        f"{r['issue']} ({r['wait']})" for r in owner_waiting_rows(q)) or "nenhuma"))
    print(f"esperando o dono há mais de {OWNER_RECHECK_MINUTES // 60} h: " + ("; ".join(
        owner_recheck_text(r) for r in owner_recheck_rows(q)) or "nenhuma"))
    print("esperando o coordenador: " + ("; ".join(
        f"{r['issue']} ({r['wait']})" for r in waiting_rows(q)) or "nenhuma"))
    print(quota_pause_line(q, now()))
    print("CI esperando o coordenador: " + ("; ".join(
        ci_wait_text(r) for r in ci_wait_rows(q)) or "nenhuma"))
    print("merge pedido ao dono: " + ("; ".join(merge_ask_text(r) for r in merge_ask_rows(q)) or "nenhum"))
    print("esperando merge para testar: " + waiting_delivery_text(q, meta, other_queues=other_queues))
    print("pode sincronizar: " + can_sync_text(q, meta, other_queues=other_queues))
    print("bring main: " + bring_main_text(q, meta))
    print("últimas do log:")
    for e in lg[-5:]:
        print(f"  {e['at']}  {e['text']}")


class Parser(argparse.ArgumentParser):
    """Inside an `apply`, an invalid argument becomes an Erro (the batch cites the line) instead of exiting."""

    def error(self, message):
        if BATCH is not None:
            raise Erro(message)
        super().error(message)


def build_parser():
    p = Parser(description=__doc__)
    p.add_argument("--now", help="overrides the clock (ISO UTC, for tests)")
    sub = p.add_subparsers(dest="cmd", required=True)

    def add(name, fn, help_):
        sp = sub.add_parser(name, help=help_)
        sp.add_argument("dir", help="folder of the JSON files")
        sp.set_defaults(fn=fn)
        return sp

    sp = add("init", cmd_init, "creates the 3 empty files")
    sp.add_argument("--force", action="store_true")
    sp = add("start", cmd_start, "marks the start of the run (and the slots with --paralelo N)")
    sp.add_argument("--paralelo", type=int, help="number of slots (default 2)")
    sp.add_argument("--phase-slots", type=int, help=f"phases of one stage open at once (default {DEFAULT_PHASE_SLOTS}); a delivery row (`streams=`) opens one per workstream instead, under the queue cap of paralelo x this")
    sp.add_argument("--merge-mode", choices=["auto", "manual"], help="merge mode for this queue (auto or manual)")
    mode = sp.add_mutually_exclusive_group()
    mode.add_argument("--merge-back", action="store_true", help="merge-back mode (sticky): a shared counted file no longer holds a stage; `main` is brought into the started rows instead (`bring main:`)")
    mode.add_argument("--file-hold", action="store_true", help="turns merge-back mode off: a shared counted file holds a stage again")
    add("end", cmd_end, "marks the end of the run (meta.runEnd = now; `start` clears it)")
    sp = add("row", cmd_row, "inserts or updates a queue row")
    sp.add_argument("issue")
    sp.add_argument("pairs", nargs="*")
    sp = add("reentra", cmd_reentra, "a `recusada` row comes back as a fresh `aguardando` one: '#n' kind=<via-rapida|etapa|bug> plan=\"<ficha>\" (clears started, ended, pr, child, wait, ciWait, hold and phases; keeps order and sessions)")
    sp.add_argument("issue")
    sp.add_argument("pairs", nargs="*")
    sp = add("phase", cmd_phase, "changes the state of the phases of a row (<code>=ok|open; the `todo` comes from the ficha, on every write)")
    sp.add_argument("issue")
    sp.add_argument("pairs", nargs="+")
    sp = add("stream", cmd_stream, "takes a workstream out of a delivery: '#n' <letter> --out reason=\"...\" (and every workstream with a phase after one of its phases; their phases become `out`)")
    sp.add_argument("issue")
    sp.add_argument("letter", help="the workstream letter of `streams=`")
    sp.add_argument("--out", nargs="*", default=None, metavar="reason=...", help="takes the workstream out; reason=\"...\" is the one `log` line")
    sp = add("reorder", cmd_reorder, "renumbers the aguardando rows")
    sp.add_argument("issues", nargs="+")
    sp = add("log", cmd_log, "appends to the log")
    sp.add_argument("text")
    sp = add("current", cmd_current, "changes the panel's 'current' line")
    sp.add_argument("text")
    sp = add("reserve", cmd_reserve, "stores the id of the session's fallback check")
    sp.add_argument("trigger")
    sp = add("session", cmd_session, "records a session created for the stage (without repeating; kind= [label=] also puts it in meta.sessions)")
    sp.add_argument("issue")
    sp.add_argument("session")
    sp.add_argument("pairs", nargs="*")
    sp = add("cost", cmd_cost, "writes the cost of a session (usd= ctx= [model= effort= served= issue= kind=])")
    sp.add_argument("session")
    sp.add_argument("pairs", nargs="+")
    sp = add("sinal", cmd_sinal, "records quality signals of a session: ci= cr= crFix= ciclo= dono= sub= (fase, correção) or ok= falha= alta= media= baixa= falso=<high|medium|low> xFalso= naoExec= sub= (testador, reteste); a number replaces, +k adds")
    sp.add_argument("session")
    sp.add_argument("pairs", nargs="+")
    sp = add("escapado", cmd_escapado, "records an escaped defect: '#<bug>' etapa='#<n>' sev=<high|medium|low> (the same bug replaces); --conferido marks the check")
    sp.add_argument("bug", nargs="?")
    sp.add_argument("pairs", nargs="*")
    sp.add_argument("--conferido", action="store_true", help="the escaped defects were checked now (meta.escapadosAt)")
    sp = add("historico", cmd_historico, "marks the history as recovered: --feito desde=<ISO> ate=<ISO> [linhas=<k>] (the lines without a session)")
    sp.add_argument("pairs", nargs="*", help="only to report a missing --feito")
    sp.add_argument("--feito", nargs="*", default=None, metavar="campo=valor",
                    help="the recovery is done: desde=<ISO> ate=<ISO> [linhas=<k>] (it takes the pairs itself: the positionals of an older argparse come out empty)")
    sp = add("canario", cmd_canario, CANARIO_HELP)
    sp.description = CANARIO_HELP
    sp.add_argument("action", help="add, end, base or usar")
    sp.add_argument("args", nargs="*", help="the id and campo=valor pairs (add, end), the id, the old folder and fonte= (base) or the role, '#n' and pairs (usar)")
    sp.add_argument("--nenhuma", action="store_true", help="base: there is no baseline (the verdict stays `sem base` without asking again)")
    sp = add("merged", cmd_merged, "records a stage merged into main (without repeating)")
    sp.add_argument("issue")
    sp = add("pair", cmd_pair, PAIR_HELP)
    sp.description = PAIR_HELP
    sp.add_argument("issue", metavar="#E")
    sp.add_argument("other", metavar="#N")
    sp.add_argument("pairs", nargs="*", metavar="campo=valor", help="free=<citations> or real=<citations>, and evidence=\"...\"")
    sp.add_argument("--checking", nargs="*", default=None, metavar="evidence=...",
                    help="a classifier is reading the pair: stamps checkingAt (it takes the pairs itself: the positionals after it come out empty)")
    sp = add("context", cmd_context, "records the coordinator's context in tokens with its limit: --medir --threshold <n> (measures with scripts/ci/contextUsage.mjs and writes the source) or <tokens> --threshold <n> [--fonte get_session] (by hand, source manual)")
    sp.add_argument("tokens", nargs="?", help="the used_tokens of get_session without session_id (by hand, without --medir)")
    sp.add_argument("--medir", action="store_true", help="measures the session's own context with contextUsage.mjs")
    sp.add_argument("--threshold", help="autocompact_state.threshold of get_session without session_id, or its max_tokens when it has none; the limit is min(350000, n - 80000)")
    sp.add_argument("--max", help="the same value as --threshold (kept for old calls)")
    sp.add_argument("--fonte", help="get_session: the tokens come from the used_tokens of get_session (only with <tokens>)")
    sp = add("quota", cmd_quota, "records a usage-limit reading: '<rate_limit_info JSON>' (meta.quota, one log line when a type is new or changes status or reset, prints the wake-up to schedule and the `notify owner:` lines of a new long hold or overage), --wakeup <trig_id> --at <ISO> | --wakeup none, or --credits-ok (the owner allows the usage credits)")
    sp.add_argument("reading", nargs="?", help="the rate_limit_info object of get_session or of a rate_limit_event, as JSON")
    sp.add_argument("--wakeup", help="records the scheduled wake-up (a trigger id; needs --at) or clears it (none)")
    sp.add_argument("--at", help="ISO UTC time the recorded wake-up fires (only with --wakeup <id>)")
    sp.add_argument("--credits-ok", action="store_true", help="the owner allows the usage credits: sets meta.quota.creditsOk (no reading) and lifts the overage hold; a reading with isUsingOverage false clears it")
    sp = add("role", cmd_role, "records the current session of a role (coordenador|supervisor|spawner) [link=<url>]; n adds 1; an id already registered changes nothing")
    sp.add_argument("role")
    sp.add_argument("session")
    sp.add_argument("pairs", nargs="*")
    sp = add("sup", cmd_sup, "writes a supervisor request (SUP-n tipo= pedido= estado= [evidencia=]) to meta.requests")
    sp.add_argument("request")
    sp.add_argument("pairs", nargs="+")
    sp = add("pergunta", cmd_pergunta, "owner question of a row: '#n' <segurar|reabrir|refazer|ampliar|soltar> texto=\"…\" opens it; --fim [resposta=\"…\"] closes it (meta.perguntas)")
    sp.add_argument("issue")
    sp.add_argument("verbo")
    sp.add_argument("pairs", nargs="*", help="texto=\"…\" (to open)")
    sp.add_argument("--fim", nargs="*", default=None, metavar="resposta=\"…\"", help="closes the question; the optional pair is resposta=\"…\" (it takes the pairs itself: the positionals of an older argparse come out empty)")
    sp = add("requests", cmd_requests, "prints the supervisor requests, with the atrasado (reads only the meta; --desde <ISO> shows only those after that time and the open ones)")
    sp.add_argument("--desde", help="only the requests with at from this time on (ISO UTC) and all the open ones")
    sp = add("rule", cmd_rule, "rules in force: add \"<text>\" origem=<dono|SUP-n> [saida=] | end R<k> [motivo=]")
    sp.add_argument("action")
    sp.add_argument("args", nargs="*")
    add("upgrade", cmd_upgrade, "hot switch: the empty-queue hold becomes exclusive=sim (idempotent; records in the log)")
    sp = add("import", cmd_import, "brings from an old panel the order, the holds, the fichas and the running ones (new, empty folder)")
    sp.add_argument("old", metavar="pasta-antiga", help="folder of the old panel (read-only)")
    sp = add("roles", cmd_roles, "prints the current session of each role (reads only the meta; --sessao <id> adds the `esta sessão: …` line)")
    sp.add_argument("--sessao", help="the id of this session: adds registrada, coordenador, antiga, sucessora or nova")
    sp = add("apply", cmd_apply, "writes several subcommands at once (one per line; '-' reads from stdin)")
    sp.add_argument("file", metavar="arquivo", help="file with the commands, or - for stdin")
    sp = add("published", cmd_published, "prints the publication time (at:) and the files to send; --done, after the batch, clears what is left to publish")
    sp.add_argument("--done", action="store_true", help="the batch succeeded: clears what is left to publish")
    add("touch", cmd_touch, "the publication failed: marks the 3 files as not published again")
    sp = sub.add_parser("slug", help="prints the slug of a `##` title (section anchor)")
    sp.add_argument("title", metavar="title")
    sp.set_defaults(fn=cmd_slug)
    sp = sub.add_parser("toca", help="checks citations of the toca= (files and sections): ok, or `inválida: … — <reason>` and code 1")
    sp.add_argument("cites", metavar="citations", help="separated by commas, as in the ficha's toca=")
    sp.set_defaults(fn=cmd_toca)
    sp = sub.add_parser(
        "phase-plan", help="checks the phase graph of a stage (read-only): ok and its fases= line (0), or `invalid: …` lines (1)",
        description="One line per phase, in plan order: <code> | sub=#<n> | effort=<effort> | after=<codes, comma-separated, or none> | toca=<Toca em>",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="Two phases with no After path may share these generated files (each is resolved by its generator):\n"
               + "\n".join("  " + f for f in REGENERATED)
               + f"\n\nA delivery (--streams A:#<issue>,B:#<issue>,…): the workstreams are the letters A-H (at most {MAX_STREAMS}), every code but "
               f"{INTEGRATION_PHASE} is <letter><digits>, the phases of one workstream form a chain, {INTEGRATION_PHASE} is the last phase and the "
               f"plan has at most {MAX_DELIVERY_PHASES} phases. Two phases of different workstreams with no After path may share a counted citation.")
    sp.add_argument("--streams", metavar="A:#<issue>,…", help="checks the plan as an integrated delivery with these workstreams (letter A-H, one issue each)")
    sp.add_argument("file", metavar="file", help="file with the lines, or - for stdin")
    sp.set_defaults(fn=cmd_phase_plan)
    sp = sub.add_parser("conflito", help="checks a toca against the queue (read-only): livre (0), `conflito: … com #N (…)` (1) or `inválida: …` (2)")
    sp.add_argument("toca", metavar="toca", help="citations separated by commas, as in the ficha's toca=")
    sp.add_argument("--pasta", help="panel folder: the started and not merged ones and those of `começar agora:` count")
    sp.add_argument("--com", action="append", metavar="#N=<toca>", help="a stage outside the panel and its toca (repeatable)")
    sp.set_defaults(fn=cmd_conflito)
    sp = sub.add_parser("costs", help="total, by kind and by stage (reads only the meta; --desde <ISO> filters by created)")
    sp.add_argument("--desde", help="only the sessions with created from this date on (ISO UTC)")
    sp.add_argument("dir", help="folder of the JSON files")
    sp.set_defaults(fn=cmd_costs)
    sp = sub.add_parser("uso", help="usage and quality per role x model x effort (reads queue and meta; --desde <ISO> filters by created)")
    sp.add_argument("--desde", help="only the sessions with created from this date on (ISO UTC)")
    sp.add_argument("dir", help="folder of the JSON files")
    sp.set_defaults(fn=cmd_uso)
    sp = sub.add_parser("outliers", help="stages above 2x the median cost per planned phase (without the tester) or the median tester cost per step of their group, with the cause and the criterion (reads queue and meta; --desde <ISO> filters the base by started; --encerradas-desde <ISO> lists only the stages that ended from then on)",
                        description="Stages above 2x the group median cost per planned phase (the tester left out) or above 2x the group median tester cost per step (ok + falha of the sinais), with the cause, the tester figures and the criterion: by phase, by step or by phase and step. A tester without sinais has no per-step value.")
    sp.add_argument("--desde", help="only the stages with started from this date on (ISO UTC)")
    sp.add_argument("--encerradas-desde", help="list only the outliers whose ended is from this date on (ISO UTC); the medians still come from the whole base")
    sp.add_argument("dir", help="folder of the JSON files")
    sp.set_defaults(fn=cmd_outliers)
    sp = add("show", cmd_show, "readable summary; with '#n', the whole row (with the ficha)")
    sp.add_argument("issue", nargs="?")
    sp = sub.add_parser("init-store", help="idempotently initializes the Git queue store layout in <repo-dir>")
    sp.add_argument("dir", metavar="repo-dir", help="path to the Git queue store repository")
    sp.add_argument("--dashboard", help="path to dashboard index.html (defaults to sibling index.html if present)")
    sp.add_argument("--sync-dashboard", action="store_true", help="update dashboard/index.html when source content differs")
    sp.add_argument("--sync-workflow", action="store_true", help="update .github/workflows/reconcile.yml when template content differs")
    sp.add_argument("--force", action="store_true", help="overwrite existing config, state, handoff, dashboard, and workflow files")
    sp.set_defaults(fn=cmd_init_store)
    sp = sub.add_parser("pull", help="fetches and rebases the Git queue store repository from its remote")
    sp.add_argument("dir", metavar="repo-dir", help="path to the Git queue store repository")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.set_defaults(fn=cmd_pull)
    sp = sub.add_parser("push", help="stages, commits, and pushes queue store paths with optimistic rebase retry")
    sp.add_argument("dir", metavar="repo-dir", help="path to the Git queue store repository")
    sp.add_argument("--message", required=True, help="commit message")
    sp.add_argument("--paths", default=STORE_DEFAULT_PUSH_PATHS, help="comma-separated paths to stage and commit")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="total push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_push)
    sp = sub.add_parser("migrate-store", help="migrates legacy queue JSON files into <repo-dir>/state/")
    sp.add_argument("dir", metavar="repo-dir", help="path to the Git queue store repository")
    sp.add_argument("source", metavar="source-dir", help="folder containing source queue.json, meta.json, and log.json")
    sp.add_argument("--mode", choices=("copy", "import"), default="copy", help="migration mode: copy (default) or import")
    sp.add_argument("--force", action="store_true", help="overwrite non-empty target state")
    sp.set_defaults(fn=cmd_migrate_store)
    sp = sub.add_parser("render-md", help="renders mobile-friendly Markdown for README.md and/or the Control Tower issue")
    sp.add_argument("dir", metavar="state-dir", help="folder containing queue.json, meta.json, and log.json")
    sp.add_argument("--out", help="write rendered README Markdown atomically to this file path")
    sp.add_argument("--tower", help="write rendered Control Tower Markdown atomically to this file path")
    sp.add_argument("--config", help="path to config/queue.json (defaults to <state-dir>/../config/queue.json if present)")
    sp.add_argument("--repo", help="target GitHub repository slug owner/repo (defaults to config target_repo or fabianofranca/mapping)")
    sp.set_defaults(fn=cmd_render_md)
    sp = sub.add_parser("config-check", help="validates config/queue.json, config/tools.json, and optional config/queues.json in a Git queue store")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.set_defaults(fn=cmd_config_check)
    sp = sub.add_parser("queue-add", help="registers a new guest queue in config/queues.json and initializes its state folder")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--owner", required=True, help="GitHub login of the queue owner")
    sp.add_argument("--label", required=True, help="unique queue label (^[a-z0-9][a-z0-9 ._-]{0,29}$)")
    sp.set_defaults(fn=cmd_queue_add)
    sp = sub.add_parser("queues", help="lists registered queues in a Git queue store (read-only)")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--login", default=None, help="filter by queue owner GitHub login")
    sp.add_argument("--holder", default=None, help="filter by coordinator lock holder session id (live or expired)")
    sp.add_argument("--key", default=None, help="filter by queue key (exits 1 if not found)")
    sp.set_defaults(fn=cmd_queues)
    sp = sub.add_parser("lock", help="acquires, renews, or releases a queue's coordinator lock via optimistic Git push")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--queue", required=True, help="queue key (e.g. default or q-3f9a2c1e)")
    sp.add_argument("--session", required=True, help="coordinator session id")
    sp.add_argument("--login", default=None, help="GitHub login of the queue owner (required unless --release)")
    sp.add_argument("--previous", default=None, help="previous coordinator session id for session-switch takeover")
    sp.add_argument("--release", action="store_true", help="release the lock if held by --session")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_lock)
    sp = sub.add_parser("take", help="atomically reserves one or more stages for this queue via optimistic Git push")
    sp.add_argument("dir", metavar="state-dir", help="queue state folder inside a Git queue store")
    sp.add_argument("issues", nargs="+", metavar="issue", help="one or more stage issue numbers, e.g. '#101'")
    sp.add_argument("--session", required=True, help="coordinator session id")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_take)
    sp = sub.add_parser("renew", help="renews this queue's stage reservations in one commit and push")
    sp.add_argument("dir", metavar="state-dir", help="queue state folder inside a Git queue store")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_renew)
    sp = sub.add_parser("drop", help="releases a not-started stage reservation and removes its row with a log entry")
    sp.add_argument("dir", metavar="state-dir", help="queue state folder inside a Git queue store")
    sp.add_argument("issue", help="stage issue number, e.g. '#101'")
    sp.add_argument("--force", action="store_true", help="repository owner only: release another queue's not-started reservation")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_drop)
    sp = sub.add_parser("reservations", help="lists all stage reservations in a Git queue store (read-only)")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.set_defaults(fn=cmd_reservations)
    sp = sub.add_parser("jobs", help="derives and lists queue jobs from the Git queue store")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--write", action="store_true", help="write derived job files to <store>/jobs/ and prune stale queue jobs")
    sp.add_argument("--mapping-dir", help="path to a mapping checkout used to check docs/design-system/<name>.md on epic branches")
    sp.set_defaults(fn=cmd_jobs)
    sp = sub.add_parser("next", help="selects the next eligible job for a tool (read-only)")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--tool", required=True, help="tool id from config/tools.json")
    sp.set_defaults(fn=cmd_next)
    sp = sub.add_parser("brief", help="prints the hand-off block of a runner job (read-only)")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("job", metavar="job-id", help="job id, e.g. 301-phase-P1")
    sp.add_argument("--tool", required=True, help="tool id from config/tools.json (its `runner` object is printed)")
    sp.add_argument("--review", choices=EFFORTS, default=None, help="force the review line to /code-review <level>")
    sp.add_argument("--effort", choices=EFFORTS, default=None, help="runner canary: lowers cli_effort to this level (never raises)")
    sp.set_defaults(fn=cmd_brief)
    sp = sub.add_parser("pin", help="pins or unpins a stage to a specific tool (writes toolPin and logs)")
    sp.add_argument("dir", metavar="state-dir", help="folder containing queue.json, meta.json, and log.json")
    sp.add_argument("issue", help="stage issue number, e.g. '#101'")
    sp.add_argument("tool", nargs="?", default=None, help="tool id from config/tools.json")
    sp.add_argument("--clear", action="store_true", help="clear the stage's toolPin")
    sp.set_defaults(fn=cmd_pin)
    sp = sub.add_parser("claim", help="claims a job lease using an optimistic Git push lock")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("job", metavar="job-id", help="job id to claim")
    sp.add_argument("--tool", required=True, help="tool id from config/tools.json")
    sp.add_argument("--runner", required=True, help="runner id (^[A-Za-z0-9._-]{1,64}$)")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_claim)
    sp = sub.add_parser("heartbeat", help="renews an active job lease TTL and pushes")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("job", metavar="job-id", help="job id to renew")
    sp.add_argument("--runner", required=True, help="runner id holding the lease")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_heartbeat)
    sp = sub.add_parser("release", help="voluntarily releases a held job lease, returning the job to the pool")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("job", metavar="job-id", help="job id to release")
    sp.add_argument("--runner", required=True, help="runner id holding the lease")
    sp.add_argument("--reason", required=True, help="reason for releasing the lease (included in commit message)")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_release)
    sp = sub.add_parser("emit", help="appends a job result event to events/inbox/ and pushes")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--job", required=True, help="job id")
    sp.add_argument("--tool", required=True, help="tool id from config/tools.json")
    sp.add_argument("--runner", required=True, help="runner id holding the lease (or named in stale lease)")
    sp.add_argument("--outcome", required=True, choices=EMIT_OUTCOMES, help="job outcome")
    sp.add_argument("--pr", default=None, help="PR number (required for done on phase and via_rapida)")
    sp.add_argument("--findings", default=None, help="findings high=<k>,medium=<k>,low=<k> (tester/retest only)")
    sp.add_argument("--retest", default=None, choices=("yes", "no"), help="retest required? yes|no (fix only)")
    sp.add_argument("--note", default="", help="optional short note")
    sp.add_argument("--usage", default=None, help="headless usage in=,out=,cache=,wall=,runs=,bypass= (integers >= 0) and q5h=,qweek= (<fraction>-<fraction>)")
    sp.add_argument("--remote", default="origin", help="git remote name (default: origin)")
    sp.add_argument("--branch", default="main", help="git branch name (default: main)")
    sp.add_argument("--retries", type=int, default=3, help="push attempts on non-fast-forward rejection (default: 3)")
    sp.set_defaults(fn=cmd_emit)
    sp = sub.add_parser("reconcile", help="reconciles inbox events, expired leases, jobs/, README.md and Control Tower")
    sp.add_argument("dir", metavar="store", help="path to the Git queue store repository")
    sp.add_argument("--mapping-dir", help="path to a mapping checkout used for claude-design checks")
    sp.add_argument("--repo", help="target GitHub repository slug owner/repo")
    sp.add_argument("--tower", help="write rendered Control Tower Markdown atomically to this file path")
    sp.add_argument("--event-author", default=None, help="GitHub login of an issue_comment author (owner guard)")
    sp.add_argument("--event-issue", default=None, help="GitHub issue number of an issue_comment event (owner guard)")
    sp.set_defaults(fn=cmd_reconcile)
    return p


def main(argv=None):
    global NOW_OVERRIDE
    a = build_parser().parse_args(argv)
    try:
        if a.now:
            NOW_OVERRIDE = check_iso(a.now)
        set_quota_dir(getattr(a, "dir", None))
        if getattr(a, "nenhuma", False) and not (a.fn is cmd_canario and a.action == "base"):
            raise Erro("--nenhuma only goes with `canario base`")
        return a.fn(a) or 0
    except Erro as e:
        print(f"erro: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
