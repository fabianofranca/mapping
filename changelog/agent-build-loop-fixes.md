# Agent build loop fixes — [Não lançado] (épico `epic/agent-build-loop-fixes`, PR #5404, MCP 0.132.0, schema v32)

## Corrigido

- _(each phase adds its item)_
- The design audit no longer reports `contrast-parts-low` on a labeled button, link, tab, menu item or option whose container is a child node (a tonal fill or an outlined border under 3:1): the exemption now follows the control's resolved role, not whether the root paints the boundary. A text field's, checkbox's or switch's box is still judged (#5400, B1).
