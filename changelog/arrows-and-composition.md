# Arrows and composition — [Não lançado] (épico `epic/arrows-and-composition`, PR #5420, MCP 0.132.0, schema v32)

## Adicionado

- _(each phase adds its item)_

## Alterado

- An arrow with no route of the person's (`points` empty) now goes around the other screens of its page, in all three styles (`elbow`, `curve`, `straight`), in the app and in `render_page`; the route is derived and never stored, and an arrow that crosses no screen, one with both ends in one screen and one the person routed draw as before (#5409).
