# App stalls on large projects: Marking tree renders every row, save serializes whole project — 2026-12-05 (épico `epic/large-project-speed`)

## Pendências

None.

## Sincronização

Sem impacto no DS: the stage changed performance only (a windowed Marking tree between two spacers, a cached save, a filter popover that stops reading computed styles while closed) and test scripts; no component anatomy, token, icon, size or color changed, and no phase recorded a pending item. Nothing was written to the artifact.

## Ficou sem gravar

Nothing.
