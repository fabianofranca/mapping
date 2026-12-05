# App stalls on large projects: Marking tree renders every row, save serializes whole project — [Não lançado] (épico `epic/large-project-speed`, PR #4102, MCP 0.101.3 (provisional), schema v29 unchanged)

Stage #4083.

## Alterado

- **Tree on large pages:** the Marking tree draws only the rows near the viewport (a window of rows between two spacers) instead of every row, so opening or editing a page with thousands of markings no longer renders them all; keyboard focus, Locate and scrolling to the selection keep working on rows outside the window.
- **Canvas bar's panel:** the filter popover no longer reads computed styles while it is closed, so each render of the bar stops forcing a layout.
