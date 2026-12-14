# Quota view and git fixes — [Não lançado] (épico `epic/quota-view-git-fixes`, PR #5271, MCP unchanged, schema v32 unchanged)

## Alterado

- Provisional entry: each phase adds its item here.

## Corrigido

- Queue panel (`painel.py`, #4514, A1): every quota time (`quota:`, `quota wake-up:`, `quota hold:`, `vagas:`, `quota pauses:`, `notify owner:`) is in GMT-3, with its date when it is not today; a `seven_day` (or other non-`five_hour`) `allowed_warning` no longer holds new stages unless `quota_stage_hold: true` is set in `config/queue.json`; the store README shows a "Waiting for the 5-hour window" line.
