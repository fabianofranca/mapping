# Variants follow-ups: load, review text, CSS roles — 2026-12-04 (épico `epic/variants-followups`, PR #3947, MCP 0.97.1, schema v29 unchanged)

## Adicionado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- A project whose variant group was edited by hand (empty, or longer than 64 characters) opens again in the app and the MCP and keeps its links.
- In the review, the "Variant of" line of a container follows the rejected changes of the proposal: a rejected unlink keeps the member in the list and a rejected linked creation takes the container out of it (#3112).
- A proposal edited by hand with an empty variant group on a created container is read as "no group" everywhere: it is no longer refused below `formatVersion` 14 and the review no longer shows a "Variant of" line for it.
