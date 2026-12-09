# Mention people: `@` in note and conversation text, a `person` field type and "Mentions to you" on opening the project — [Não lançado] (épico `epic/mentions`, PR #4641, MCP 0.115.0, schema v30 unchanged)

## Adicionado

- Specialization `formatVersion` 39 (provisional number; the closing renumbers it): a top-level field of `type: "person"` holds a person's email address (a list of distinct emails with `multiple: true`), and a top-level `string` field may declare `mentions: true` so its text can carry mentions written `@[email]`. A new optional `person` field is additive; turning a field into `person`, or changing `multiple`, is a breaking `field-type` change. `validate_specialization`, `validate_library` and the examples check the value as an email, and the new warning `mentions-completion` appears when a `mentions` field also has a `completion` rule that matches `@`. The panel, the free copy, `get_code_hints`, the migrations, the MCP batch and a format plugin's input read the value as stored (a list shows as `a@x.org, b@x.org`).
- The mention grammar `@[email]` in `src/model/mentions.ts` (pure): extraction, formatting and the display name of a mention.
- People in the drawing: on the canvas, in the Proposed view and in the previews, a `mentions` field draws each mention as `@Name` and a `person` field draws its names (the email for someone who is not in the project's people), and the layout of a `hug` component follows that text. The embeddable viewer and the MCP still draw the email.

## Alterado

- Stage in progress (#4149): Mention people: `@` in note and conversation text, a `person` field type and "Mentions to you" on opening the project. The entries of each phase are added as the phases land.
- The notes library is version 9 (specialization `formatVersion` 39, provisional): the note's title, text and text after turn `mentions` on, so `@` opens the project's people in every project after the automatic update on opening. The example project, the guide and the test scripts name version 9; the migrations keep their steps and now end at version 9.
