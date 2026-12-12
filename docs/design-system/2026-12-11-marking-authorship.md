# Notes library: the note's author and date footer — 2026-12-11 (épico `epic/marking-authorship`)

## Pendências

- **The authorship line in Details** (AU4, `src/ui/AuthorshipLine.tsx`, a new pattern in Details): one or two rows under the identity block, each a muted `--t-text-small` label ("Created by" / "Edited by"), the author's `Avatar` in size `sm`, the name in `--color-text`, a separator and the date (`formatWhen`, full date as the tooltip). Without a person the row is only "Created \<when\>" / "Edited \<when\>". Each row is a `group` named "Created by Ana Costa, \<full date\>". To record in the Design System.

## Sincronização

Gravado no artefato **Mapping** em 2026-12-11: version 172 (`lastChange` by Claude via "Claude Code, closing of epic/marking-authorship"). The item of `## Pendências` was applied, in the artifact's language (pt-BR); nothing was deleted and no token or icon was added.

- The authorship line in Details: new component folder `components/AuthorshipLine/` (README only: when to use, what the consumer provides, the `.authorship` measures and tokens, contrast pairs reused from `NoteAuthor` and `PersonTag`, what not to do, the code) and a paragraph in `components/MarkingPanel/README.md` pointing to it (the `ArrowPanel` uses the same line).

## Ficou sem gravar

- A preview (`preview.html`) of the authorship line, and the note's author footer (AU6, the notes library's `note` look) in the design-system project. Motivo: the session had no way to render and check a preview in the artifact's viewer, and the footer is drawn on the canvas by the notes library's component, not by a UI component of the app; the README gives the measures and the existing token pairs, so nothing hangs on the preview.
