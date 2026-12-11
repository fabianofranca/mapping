# Screen patterns in the Catalog, usage search and Material 3 patterns — [Não lançado] (épico `epic/catalog-patterns`, PR #5037, MCP 0.123.1, schema v30 unchanged)

## Adicionado

- The Catalog reads a library's screen patterns (`Catalog.patterns`: each pattern's entry, file, document text and first problem) and `createPatternScreen` builds a screen from a pattern in the model (A1).

## Alterado

- Stage in progress (#3658, with #3633 and #3659): screen patterns in the Catalog and "New screen" from a pattern (A), when to use a component and the search by purpose (B), Material 3 (Compose) carries screen patterns (C). The entries of each phase are added as the phases land.
- The component page of the Catalog shows a "When to use" block under the header: when to use the type, when not, its other names, its related types as links and its profile (role, kind and emphasis, each marked declared or inferred), whatever `catalogPage` says (stage #3658, B1).
