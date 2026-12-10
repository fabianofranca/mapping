# Mentions seen state and batch names — [Não lançado] (épico `epic/mentions-seen-names`, PR #4907, MCP 0.120.1, schema v30 unchanged)

## Adicionado

## Corrigido

- "Mentions to you": what you saw is kept when the project closes and opens again, and an item is new again only when it changes after it was seen. A `mentions` text carries a signature, so a changed text is new again while an unchanged text, an assignment that stays and an item that leaves and comes back are not; an item the list stops showing keeps its entry, and the 1000-item limit drops the least recently found first (#4752).
- For those who write through the MCP: a batch (`plan_changes`, `propose_changes`) and the intent tree (`get_tree`) now measure a note's `mentions` text with the people's names (a `@Ana` counts as the name, not as the stored mention), so a component that `hug`s its note gets the same size, minimum, placement and slot in the batch as in the app, and no false `size-differs` appears.
- Accepting, previewing, revising or restoring a proposal, and a root that arrives in Main from a perspective, now measure a component with the names the drawing shows (`@Ana`, not the stored mention), in the app and in the MCP (`propose_changes`, `revise_proposal`, `render_*` over a proposal), so a component whose size follows a `mentions` text lands at the same minimum the canvas draws.
- A mention chip that ends up glued to the text before it (Backspace on the space before the chip) is now saved with a space, as `see @[ana@x.org]`, so it stays a mention: it reads back as a chip and puts a message item in the person's inbox (#4752).
