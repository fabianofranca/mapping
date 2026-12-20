# Review names unnamed instances — [Não lançado] (épico `epic/review-instance-names`, PR #5573, MCP unchanged (0.135.0), schema v33)

## Corrigido

- **Review names unnamed instances (P1):** in the review, a component instance with no name that the proposal creates, rejects or removes reads `Button · Entrar` (or `Button`), as the rest of the app, instead of "Unnamed marking".
- **Review names unnamed instances (CL1):** the annotation row of a rejected creation keeps `Button · Entrar` instead of falling back to `Button`, and the note field of a rejected change in the field panel shows the suggested sentence as its placeholder.
