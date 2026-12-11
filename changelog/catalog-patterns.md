# Screen patterns in the Catalog, usage search and Material 3 patterns — [Não lançado] (épico `epic/catalog-patterns`, PR #5037, MCP 0.123.1, schema v30 unchanged)

## Alterado

- Stage in progress (#3658, with #3633 and #3659): screen patterns in the Catalog and "New screen" from a pattern (A), when to use a component and the search by purpose (B), Material 3 (Compose) carries screen patterns (C). The entries of each phase are added as the phases land.
- The component page of the Catalog shows a "When to use" block under the header: when to use the type, when not, its other names, its related types as links and its profile (role, kind and emphasis, each marked declared or inferred), whatever `catalogPage` says (stage #3658, B1).
- The Catalog's search ranks the components by purpose: typing in the search box lists a "Results" section in rank order, each result with its name, its layer and the reason it matched (for example "When to use: main action"), over the library's own text in whatever language it is written; when nothing ranks, the list stays the filter by name, id and description (stage #3658, B2).
- The new script R120, "Catalog: when to use a component and the search by purpose" (10 steps, in block 1 of the full round), covers the usage block with and without `usage`, a related link, a library with `catalogPage.header: []`, the ranked search with its reasons, the fallback to the filter and a Portuguese question over a Portuguese library; R10.2, R10.14 and R10.15 now describe the search by purpose (stage #3658, B3).
