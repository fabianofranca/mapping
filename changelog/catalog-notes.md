# Catalog free section — `notes` on a type with an optional title, visual blocks in every Catalog document, and `validate_library` warnings (MCP minor) — [Não lançado] (épico `epic/catalog-notes`, PR #4643, MCP 0.114.0, schema v30 unchanged)

## Adicionado

- A type can carry a free section of the component page: `notes` (a package `.md` file) and `catalogPage.notesTitle` (its heading) with specialization `formatVersion` 38, the `notes` id in `catalogPage.sections`, the package checks (`file not found`, `library.emptyDoc`), and `get_component` returning `notesPath` and `notes` (FN1, #4395).
- A Catalog document (the type's document, the free section and the library documents) shows a front matter row (status badge, tags, date), callouts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`, `[!DO]`, `[!DONT]`, the last two side by side when they follow each other), key numbers (a ` ```facts ` block), a read-only checklist and link cards; the component page renders the `notes` section, titled by `catalogPage.notesTitle` or, without it, with no heading, named "Usage notes" and left out of the "On this page" index (FN4, #4398).

## Alterado

- A Catalog document with `> [!NOTE]` or a ` ```facts ` block now shows it as a block instead of a quote or a code block (FN4, #4398).
- Teto do `dist/index.html` subiu 16 KiB, de 3604480 para 3620864, pela regra do orçamento; acima dos limites, `bug` para o dono revisar.
- Stage in progress (#4355): the Catalog free section (`notes` on a type with an optional title), visual blocks in every Catalog document, and `validate_library` warnings. The entries of each phase are added as the phases land.
