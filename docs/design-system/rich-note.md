# The rich note — notes library version 9 with a kind chip, formatted text, links, card looks, the note's table and a dashed arrow — [Não lançado] (épico `epic/rich-note`)

## Pendências

- Arrow look (`arrows` on a type, stage #4150 RN3), for the owner to review: a dashed arrow draws its body with 6 screen px on and 4 off, and the dot end is a filled circle of the head's on-screen size, with the halo. Both use the existing arrow tokens (stroke, halo, `--size-arrow-head`); no new token.
- Link cursor and toast (`action: { open }` on a node, stage #4150 RN4), for the owner to review: over a link box of the selected marking the canvas cursor is the system `pointer` (the one the conversation pins already use); a `mapping://` link to another project, or to an item that does not exist, shows the existing toast with the text "This link points to an item that is not in this project." No new token or control.
