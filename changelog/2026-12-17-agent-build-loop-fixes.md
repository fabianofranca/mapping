# Agent build loop fixes — 2026-12-17 (épico `epic/agent-build-loop-fixes`, PR #5404, MCP 0.132.0, schema v32)

## Corrigido

- `plan_changes`, `propose_changes`, `revise_proposal` and `audit_container` draw the other drawing modes of the design audit for the changed container alone, not for the whole project once per container: a 120-screen plan drops from about 63 s to about 8 s (same machine), with the same `design` answer (A1, #5393).
- The readiness `iconFields` line and `library.iconOptionMissing` count a value that an `icon` node's `$switch` maps into the icon set as inside it (a `$field` read of the field still compares the value itself), so a library that maps Compose-style suggestions reports only the values that draw no icon. `invalid-value` on an `icon` field (`create_tree`, `create_annotation`, `update_annotation`) says the value "is not an icon name", gives `expected` and, when the set has the normalized name, `suggestion` (`Email` → `email`); the type name in the tree message reads "an icon" (#5402).
- The design audit no longer reports `contrast-parts-low` on a labeled button, link, tab, menu item or option whose container is a child node (a tonal fill or an outlined border under 3:1): the exemption now follows the control's resolved role, not whether the root paints the boundary. A text field's, checkbox's or switch's box is still judged (#5400, B1).

## Alterado

- CI: the `static` job's `timeout-minutes` goes from 4 to 6 (`.github/workflows/ci.yml`, `tests/tooling/ciConfig.test.ts`): with a cold lint cache `lint:ci` took 155 s and `typecheck` 90 s, so the job was cancelled three times on the epic's PR.
- `revise_proposal` answers compact by default without its three per-change lists (`added`, `changed`, `dropped`): `counts` stays and `omitted` lists each list with its bytes; `detail: "full"` is unchanged. The server instructions send the agent to the guide's "Typical flow" through `read_doc` instead of the whole 627 KB resource, and the workspace's `AGENTS.md` and `screen-builder` skill say to read the guide by section (#5401).
- Script R133 of `docs/TESTING.md` gets six steps (R133.41 to R133.46: the 120-screen plan and its refused proposal, the labeled controls, the compact `revise_proposal`, the instructions and `invalid-value` on an icon field) and the new readiness counts at R133.22; the MCP is raised to 0.132.0 (`docs/MCP.md`, "Change in 0.132.0"). `tools/list` stays at 199,982 bytes and the input schemas at 88,603 (INT, #5403).
