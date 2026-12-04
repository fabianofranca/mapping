# Batch library assets: fonts and package images in the preview — [Não lançado] (épico `epic/batch-library-assets`, PR #3972, MCP 0.98.3, schema v29, unchanged)

## Adicionado

- Records opened with the epic; each phase adds its own item.

## Corrigido

- A batch that applies, updates or removes a library with `fonts` fits, arranges and checks the drawing with that library's fonts (`plan_changes`, `propose_changes`, `revise_proposal`), so a proposal's rectangles match the drawing after applying.
- `render_container` and `render_marking` over a batch or a proposal draw the package images of the library it brings, instead of the placeholder.

## Alterado

## Corrigido

- A change to one library's tokens or fonts lays out again the markings of other libraries that read them (a token named through `$tokenNamed`, or a font family).
