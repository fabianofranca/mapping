# Reference fidelity — 2026-12-18 (épico `epic/reference-fidelity`)

## Pendências

- **C1 (#5441):** the review's Design findings and the container's Design section lose their "From the library (N)" group (`DesignLibraryEntries` is gone); nothing replaces it inside a project. The Catalog's Design section arrives with C2.
- **C2 (#5441):** the Catalog component page opened from the home screen gains a **Design** section (`LibraryDesignFindings`, one entry per cause with its rule, severity, measured and expected values, cases, modes and hint, styled with the `--color-danger-bg` and `--color-warning-bg` tokens and `--t-body-strong`), and its validation line gains a design count. Pending: a design review of the section; the project's Catalog window stays as it was.

## Sincronização

Version 177 of the **Mapping** artifact, recorded on 2026-12-18 (`1797628247-ab91`, before it `1797554404-ceff`), in one publish with the index last (`lastChange` filled in). C1: the `ReviewDesign` and `ContainerDesignSection` guides no longer describe the "From the library (N)" row (`DesignLibraryEntries` is gone) and say the library findings now live in the Catalog component page. C2: the `CatalogPage` guide gained the "Design section of the component page" paragraph (one card per cause, `--color-danger-bg` for `must` and `--color-warning-bg` for `should`, `t-body-strong` severity word, the Measured / Expected / Cases / Modes grid, the design count in the validation line), its new classes and `LibraryDesignFindings.tsx` in the code-origin section of that guide, and a contrast paragraph computed from `tokens.json` (text on `color-danger-bg` 14.48:1 light and 12.63:1 dark, on `color-warning-bg` 15.11:1 and 10.91:1; muted text 5.24:1, 5.96:1, 5.47:1 and 5.15:1, all at 4.5:1 or more). No new token, icon or class in the DS bundle.

## Ficou sem gravar

- C2, design review of the Catalog Design section: it is a review the owner does in the app, not something the DS can record. Motivo: the item states a pending review of the delivery, not a divergence between the code and the DS, so there is nothing to write until the owner decides.
- A preview card for the Catalog Design section (an addition to the `CatalogPage` preview, 84 KB, or a new one) and the `bundle.css` classes `.catalog-design-*`. Motivo: the closing session has no browser to see the card in both themes, and `docs/DESIGN-SYSTEM.md` limits a closing to what the delivery changed in the guide text; the classes join the existing "Classes missing from `bundle.css`" item.
- The `ReviewDesign` and `ContainerDesignSection` previews were not changed. Motivo: they never drew the "From the library" row, so the removal changes only the guide text.
