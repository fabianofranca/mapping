# Catalog free section — `notes` on a type with an optional title, visual blocks in every Catalog document, and `validate_library` warnings (MCP minor) — [Não lançado] (épico `epic/catalog-notes`, PR #4643, MCP 0.114.0, schema v30, unchanged)

## Adicionado

- A type can carry a free section of the component page: `notes` (a package `.md` file) and `catalogPage.notesTitle` (its heading) with specialization `formatVersion` 38, the `notes` id in `catalogPage.sections`, the package checks (`file not found`, `library.emptyDoc`), and `get_component` returning `notesPath` and `notes` (FN1, #4395).

## Alterado

- Stage in progress (#4355): the Catalog free section (`notes` on a type with an optional title), visual blocks in every Catalog document, and `validate_library` warnings. The entries of each phase are added as the phases land.
