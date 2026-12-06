# Catalog speed — [Não lançado] (épico `epic/catalog-speed`, PR #4421, MCP 0.106.2 (patch, provisional), schema v29 unchanged)

## Alterado

- MCP 0.106.2 (patch): the library validator now runs its drawing proofs as resumable steps and the catalog build can skip them (`buildCatalog(files, { proofs: false })`); the results of `validate_library` and of the catalog sheet do not change; the model exports a new API (`libraryProofSteps`, `drawingIssueSteps` and the `proofs` option of `buildCatalog`).
- The Catalog (window and home screen) shows the list at once and checks the drawings in the background ("Checking the drawings…"), and a reload rebuilds only the library whose files changed.
- The Catalog's Gallery draws one image at a time (one per frame, cached images at once), so a component page opens without waiting for every drawing.

## Adicionado

- `npm run perf:catalog`: measures the Catalog on an 80-component library (open the library from the home screen, open the Catalog window, tap a component, switch library, an external change) in a real Chromium, with `--runs`, `--write`, `--cpu` and `--profile`; outside CI.
- Test script R101, "Large library in the Catalog": the tester opens the library and the project written by `npm run perf:catalog -- --write` and checks the validation line, the list, the page and the Gallery on it, with times read in the page.
