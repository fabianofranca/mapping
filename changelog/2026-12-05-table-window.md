# Table tool window — 2026-12-05 (épico `epic/table-window`, PR #4210, MCP unchanged, schema v29 unchanged)

## Adicionado

- Table fields are edited in a docked bottom Table window that follows the selected item, with two-level navigation, a Maximize/Restore action, resizable columns, and a summary of the table in the Details (#4118).
- Test script R93 ("The Table window") and the steps of R1, R14, R18, R24, R25, R51, R64 and R76 that edited a table in Details now go through the Table window (#4118).

## Alterado

- The `dist/index.html` ceiling rose 32 KiB over that of `main`, from 3260416 to 3293184, by the budget rule; above the limits, `bug` #4223 and #4294 for the owner to review.
- The grids of `table` fields have resizable columns that start from their content (drag the header border, double-click to fit, left and right arrows with focus), and an `enum` cell is a select (#4118).
- The Details show a `table` field as a summary (the row count, up to 8 row names and **Edit table**) and no longer edit its cells: a row name, a pending-item link on a cell, a citation of a row and a conversation anchored at a row open the Table window at that row (#4118).

## Corrigido

- In the Table window, the column header of a table stays in view while its pane scrolls down (the grid is no longer its own scroll container), and keeps scrolling sideways with the columns (#4118).
- A `table` field hidden by a condition stays visible while one of its rows has a pending item, and an extension that answers an empty text or list no longer keeps a hidden field (#3086).
