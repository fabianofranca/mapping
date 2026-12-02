# `provide` on a frame and inherited fields — [Não lançado] (épico `epic/provide-inherit`, stage #3286, PR #3550 (PI1; the closing swaps it for the epic PR), MCP 0.89.0 (provisional), schema v29 unchanged; MCP minor, schema unchanged, component formatVersion 4 unchanged, specialization formatVersion unchanged)

## Adicionado

- Component format 4: a `frame` (the template root, a child frame or a `repeat`'s `template` frame) accepts `provide`, with the slot's shape (name → text or number expression). The values are resolved in the frame's own scope (the outer fields, tokens and mode and, inside a `repeat`'s `template`, the row's columns and `$index`) and reach the inner drawing of every `component` node of the frame's subtree, nested ones included, through their `$provided` and the inner `sizing`. The nearest provider wins, name by name: the node's own `provide`, then the nearest frame, then the outer frames, then the scope the outer instance received. A frame's `provide` does not reach the `$provided` of the nodes of its own template, the child markings of a slot or a slot's `fallback`. In `formatVersion` 1 to 3 it is `only allowed with formatVersion 4`; on any other node it stays `unknown key: provide`. An app or MCP from before this change refuses it with `unknown key: provide`.

## Corrigido

- The inner component of a `component` node now sees the colors that the ancestor markings offer. Before, a `label` inside a `wrap` drew its `$provided` default instead of the color that the parent panel's slot offered, in the app, the lab's screen, the viewer and the MCP's PNG. The outer marking also redraws when the ancestor's offered value changes, and a marking whose drawing reads nothing keeps its drawing.
