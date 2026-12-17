# Arrows and composition — [Não lançado] (épico `epic/arrows-and-composition`, PR #5420, MCP 0.132.0, schema v32)

## Adicionado

- _(each phase adds its item)_

## Alterado

- An arrow with no route of the person's (`points` empty) now goes around the other screens of its page, in all three styles (`elbow`, `curve`, `straight`), in the app and in `render_page`; the route is derived and never stored, and an arrow that crosses no screen, one with both ends in one screen and one the person routed draw as before (#5409).

- The agent guide's "Building a screen" and the `screen-builder` skill have seven steps: building the states of a screen is no longer a step, nor "Every state of the data covered" a checklist line. The how-to of a state stays as a resource, for when the person asks for it ("Linking variants" in the guide, "States, when the person asks." in the skill), and the Team example shows its main state and, because the person asked, its empty state (#5415).
- "When the library lacks something" (guide and skill): the agent builds with what the applied libraries offer, what their components accept included, tells the person when the screen is limited to it and marks a gap with a plain marking with a free annotation and a conversation; a missing piece is library work, done when the person asks. The guide's "The project's own pieces" section and the matching best practice are gone: the example library moved to "Writing a library", and the design guide's "Data visualization" paragraph lost its sentence on pieces of the project's own (#5415).
