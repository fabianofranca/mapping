# No drawImage on a closed image when the History view closes — [Não lançado] (épico `epic/history-close-bitmaps`, PR #5693, MCP 0.137.0, schema v34)

## Corrigido

- Closing the History view (Back to the project, #4486) or hitting a read error (#5290 1.5) no longer calls `drawImage` on an image that is already closed.
- The MCP is unchanged (no version change) and the schema is unchanged.
