# Notes library: the note's author and date footer — [Não lançado] (épico `epic/marking-authorship`)

## Pendências

- **The authorship line in Details** (AU4, `src/ui/AuthorshipLine.tsx`, a new pattern in Details): one or two rows under the identity block, each a muted `--t-text-small` label ("Created by" / "Edited by"), the author's `Avatar` in size `sm`, the name in `--color-text`, a separator and the date (`formatWhen`, full date as the tooltip). Without a person the row is only "Created \<when\>" / "Edited \<when\>". Each row is a `group` named "Created by Ana Costa, \<full date\>". Not yet in the design-system project.
