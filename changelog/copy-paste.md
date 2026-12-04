# Copy, paste and duplicate — [Não lançado] (épico `epic/copy-paste`, PR #3884, MCP 0.93.1, schema v29 unchanged)

## Adicionado

- The model's paste on a marking now enters it when it can hold the copy (the screens that wire it come with the next phases): into the slot of a component that accepts it (after the slot's last child) or inside a marking that contains others, at a free spot; any other marking still gets the copy beside it.
- Records opened with the epic; each phase adds its own item.
- MCP server 0.93.1: no change in behavior; the model's copy and paste rules (`copySnapshot`, `pasteItems` and `pastePlacement`, `duplicateMarking` placed beside the original) enter the bundle.
