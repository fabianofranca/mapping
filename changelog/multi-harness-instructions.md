# Multi-harness repository instructions and portable skills — [Não lançado] (MCP patch at the closing, schema unchanged)

## Alterado

- Root repository instructions now live in `AGENTS.md`, with `CLAUDE.md` as a relative symlink to it. `painel.py` aliases `CLAUDE.md` citations to `AGENTS.md` (with or without `#section`) and classifies `AGENTS.md` as a process file; the workflow docs, `via-rapida` scope and `README.md` reference `AGENTS.md`.
- Moved the five skills (`detalhar-backlog`, `implementar-fila`, `spec-author`, `supervisionar-fila`, `via-rapida`) to `.agents/skills/<name>/` with relative symlinks at `.claude/skills/<name>`. Updated `painel.py` (`.claude/skills/` alias, `SECTION_GLOB`, `PROCESS_PREFIXES`, `APPEND_ONLY`), `riskTriggers.mjs`, `contextGuard.mjs`, `workspaceAssets.mjs` (`spec-author` bytes unchanged; provisional MCP `0.87.1`), docs and allowlist paths; added `docs/HARNESSES.md` and `tests/tooling/agentHarness.test.ts`.
- Defined the portable actions vocabulary (with fallbacks) in `docs/HARNESSES.md` › "Portable actions", rewrote `detalhar-backlog/SKILL.md` to use portable actions, `### Harness mapping`, `compatibility` frontmatter and `gh api` REST, and extended `tests/tooling/agentHarness.test.ts` to enforce tool-free skill bodies and vocabulary compliance.
- Rewrote `via-rapida/SKILL.md` and `supervisionar-fila/SKILL.md` with portable actions, `### Harness mapping`, `compatibility` frontmatter (including the session/wake-up capability note) and `gh api` REST, extending `tests/tooling/agentHarness.test.ts` to enforce both skills.
