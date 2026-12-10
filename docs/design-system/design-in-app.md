# Design in the app — [Não lançado] (épico `epic/design-in-app`)

## Pendências

- **The Catalog's "Design rules" page** (phase B2, #4835): a new list entry in the Catalog, before "File formats" (a loose list button, the same exception as the other entries: `docs/DESIGN-SYSTEM.md`, "Loose buttons"), and a read-only page (`src/ui/catalog/DesignRulesPage.tsx`) with four sections: the library's values with their `source` word, its own rules, the generic rules by topic with the library's change and reason, and a closing line about `get_design_guidance`. It reuses the Catalog page layout (`catalog-page`, `catalog-section`) and adds only `.catalog-design-*` classes with existing tokens; the `source` words and the labels are in `src/i18n/catalog.ts`. To describe in `docs/DESIGN-SYSTEM.md` when the epic closes.
