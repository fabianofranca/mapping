# Screen patterns in the Catalog, usage search and Material 3 patterns — [Não lançado] (épico `epic/catalog-patterns`)

## Pendências

- **B1 — the "When to use" block of the component page.** A bordered group (`.usage-block`, `--color-border`, `--radius-md`) under the page header and before the first section, with bold labels and, on each part, the library's text as written: "When to use", "When not to use", "Also called", "Related" (links) and "Profile" (role, kind and emphasis as code, each with "declared" or "inferred" in muted text). It is not a section and no `catalogPage` setting hides it. To record in the Design System.
- **B2 — the "Results" section of the Catalog list.** With text and a ranking, one "Results" section replaces the layer groups (same `.catalog-layer-name` heading and `.catalog-entry` buttons): each item shows the type's name, its layer's name in muted small text (`.catalog-entry-layer`) and, on its own line, the reason (`.catalog-entry-why`, muted small text): "<place>: <words>" with the place translated. When nothing ranks, the list is grouped by layer as before. To record in the Design System.
