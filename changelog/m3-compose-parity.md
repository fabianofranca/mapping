# Material 3 like Compose — [Não lançado] (épico `epic/m3-compose-parity`, PR #5676, MCP 0.138.0, schema v34 unchanged)

## Adicionado

- Component format 6 (`component (provisional)`): `{ "$field": "$slot.<name>" }` reads what the nearest ancestor marking's slot `provide` offers by name (a number, a text or a color); with none, the `default` applies. The drawing, Arrange, `fit_marking` and the creation measure read it, and only the children that read a changed name redraw. `$provided` stays a color read (A2 of #5493).
