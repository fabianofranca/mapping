# Arrow layout per perspective — 2026-12-01 (épico `epic/arrow-layout-perspectives`, PR #3444, MCP 0.86.0, schema v28)

## Adicionado

- Each perspective can keep its own arrow layout (schema v28): the anchor sides, the route and the style of an arrow, stored in `perspectives[].arrows` and drawn only in that perspective. The first edit copies what the perspective shows; Full and the other perspectives are untouched. Older files migrate with only the number bumped, and the "Only me" perspectives already stored in the browser still load.
- The file checks (`perspective-arrow-missing`, `perspective-arrow-duplicate`) and the repair drop an entry of an arrow that no longer exists and keep the first of a repeated one.
- An entry follows the arrow's life: deleting the arrow (or its marking, container or page) removes it from every perspective, and an end that changes space clears its route and keeps the sides and style.
- With a perspective open, changing an arrow's style, its route (a waypoint drag included) or the side of a tip writes that perspective's own layout and leaves Full and the other perspectives alone; each gesture is one undo entry, the arrow's lock freezes it everywhere and the review stays read-only. Changing the marking at a tip is still a project change (and also sets that tip's side in a perspective that has its own layout).
- **Use Full's layout** (store action `useFullArrowLayout`): removes the open perspective's own layout of the arrow, in one undo entry. Duplicating a perspective or starting a new one from it copies its own arrow layouts.
- MCP 0.86.0: `get_marking` of an arrow gives, per perspective where it appears, the `style` shown there and `ownLayout`. Proposals never carry the per-perspective layout, and `add_perspective` started from a perspective copies no entries.
- With a perspective open, every arrow handle works on the canvas (tips, waypoints, the middle of a segment) and a double-click on a waypoint removes it, all editing only that perspective. Details' Arrow section gains a **Layout** line ("Follows Full" or "Own to this perspective") with **Use Full's layout** when the perspective has its own layout, and the arrow's context menu gains the same item. The interactive guide mentions it.
- Test script R72 (Arrow layout per perspective, 12 steps: the v27 migration and backup, the first edit, route, Full independence, Duplicate, lock, **Use Full's layout**, an arrow's life, "Only me", the MCP read and a proposal, visual pass) in the full-round block 8; the scripts that state the current schema number now say 28.

## Alterado

- The `dist/index.html` ceiling went up 16 KiB, from 2965504 to 2981888, by the budget rule; above the limits, `bug` #3462 for the owner to review.

## Corrigido

- The "Send to perspective…" menu in Details is no longer cut by the panel's bottom edge: it opens upward when it does not fit below and there is room above, and scrolls into view otherwise. Every popover menu built on the same component (`MenuPopover`) gets the same behavior.
