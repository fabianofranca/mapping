# Screen patterns in the Catalog, usage search and Material 3 patterns — [Não lançado] (épico `epic/catalog-patterns`, PR #5037, MCP 0.123.1, schema v30 unchanged)

## Adicionado

- The Catalog reads a library's screen patterns (`Catalog.patterns`: each pattern's entry, file, document text and first problem) and `createPatternScreen` builds a screen from a pattern in the model (A1).
- `material3-compose` library: three screen patterns (`patterns`), a reading of Material 3's canonical-layout diagrams with the library's own types, example content and no state: `list-detail` and `supporting-pane` (Window class `expanded`) and `feed` (`compact`, `medium` and `expanded`), each a `patterns/<id>.json` with a `patterns/<id>.md` document. `list_patterns` lists them and `get_pattern` returns the tree `create_tree` takes; a test creates each one with no error, pending item or design finding.

## Alterado

- `material3-compose` library: `version` 22 and `formatVersion` 40 (was 26; additive, no migration). The distributed zips (`material3-compose.zip`, `full-example.zip`), the example project's applied copy and the guide are regenerated, and the `spec-author` skill cites the three patterns as the example to copy.

- Stage in progress (#3658, with #3633 and #3659): screen patterns in the Catalog and "New screen" from a pattern (A), when to use a component and the search by purpose (B), Material 3 (Compose) carries screen patterns (C). The entries of each phase are added as the phases land.
- The component page of the Catalog shows a "When to use" block under the header: when to use the type, when not, its other names, its related types as links and its profile (role, kind and emphasis, each marked declared or inferred), whatever `catalogPage` says (stage #3658, B1).
- The Catalog's search ranks the components by purpose: typing in the search box lists a "Results" section in rank order, each result with its name, its layer and the reason it matched (for example "When to use: main action"), over the library's own text in whatever language it is written; when nothing ranks, the list stays the filter by name, id and description (stage #3658, B2).
- The Catalog draws a screen pattern: `patternPreview` creates its tree (and each state's) in a container of the first ready-made size the pattern applies in and composes the drawings into one scene per tree, and `usePatternImages` rasterizes only the open pattern's trees, one per frame, cached by library, pattern, tree, mode and epochs (stage #3658, A2).
- The new script R120, "Catalog: when to use a component and the search by purpose" (10 steps, in block 1 of the full round), covers the usage block with and without `usage`, a related link, a library with `catalogPage.header: []`, the ranked search with its reasons, the fallback to the filter and a Portuguese question over a Portuguese library; R10.2, R10.14 and R10.15 now describe the search by purpose (stage #3658, B3).
- The manual scripts (`docs/TESTING.md`) expect the Material 3 (Compose) library at `version` 22 and `formatVersion` 40 in R3 (the `mat-v23` to `mat-v26` chain and the "v22" rows), R17, R25.22 to R25.24 and R25.50, R29.10, R56, R74 and R90.7 to R90.9; the gate counts of the older `formatVersion` messages stay as they are (stage #3658, C2).
