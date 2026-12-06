# Page find and reorder — 2026-12-06 (épico `epic/page-find-reorder`, PR #4393, MCP unchanged, schema v30 unchanged)

## Adicionado

- The Page menu filters the pages as you type (PN1).
- Manage pages reorders the pages by dragging, with Esc to cancel (PN2).
- Script R103 "Find and reorder pages" (11 steps) and the generator `scripts/testing/many-pages.mjs` (PN3).

## Alterado

- Esc cancels a drag of pairs and table rows too (PN2).
- Teto do `dist/index.html` subiu 16 KiB, de 3473408 para 3489792, pela regra do orçamento; acima dos limites, `bug` para o dono revisar (#4453)
