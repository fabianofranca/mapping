# Screen-building playbook and screen-quality benchmark — [Não lançado] (épico `epic/screen-playbook`, PR #3693, MCP 0.89.0, schema v29)

Stage #3584. The title carries the MCP version of `mcp/version.ts` today; SB4 swaps it for the provisional minor, and the closing picks the next free number.

## Adicionado

- Shared test libraries for the screen roadmap (`tests/fixtures/screen-libraries/`, tests and fixtures only, nothing ships): the rich neutral library `ui` (27 types in `layout`, `content` and `controls`, tokens in a light and a dark theme, window classes, accessibility, documents and its own icon set), the fixture screen Team with its empty, loading and error states as linked variants, the overflow and touch target finding batches, the helper `tests/support/screenLibraries.ts` and the contract tests that every later stage of the roadmap reuses.
- The bare shared test library `blocks` (`tests/fixtures/screen-libraries/blocks/`, tests and fixtures only, nothing ships): fourteen types in one layer `parts`, with another vocabulary and nothing but the types, literal colors and no metadata (a deny list in the tests walks every level of its file), its Team screen with the three states as linked variants and an overflow batch with exactly one `component-overflow`; the README now holds the reuse contract for both libraries.
