# History view keeps page, zoom/pan, selection, review side and filter across commits — [Não lançado] (épico `epic/history-keep-view`, PR #3915, MCP unchanged, schema v29 unchanged)

## Alterado

- **The History view keeps the page, zoom and pan, selection, review side and filter when you move between commits (stage #3902):** a tap on another commit reopens on the same page, at the same zoom and position, with the same item selected, on the same side of a comparison and with the same filter. A commit that lacks the page, perspective or item opens on the first page (or Full, or no selection) and says so; the next commit that has them goes back to them. **Back to the project** leaves the project as it was.
