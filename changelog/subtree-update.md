# Update an existing subtree — [Não lançado] (épico `epic/subtree-update`, PR #4965, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- `import_format` takes `marking`: a format of scope `marking` reads a file into one marking, `parse` gets that marking's subtree and updates what it matches in place (the proposal shows updates), creates what is new and never deletes; the step description and the `imports` entry name the target (stage #3609, workstream B1). The fixture `tests/fixtures/marking-import` is the input of B2 to B4.
- The validator re-reads a `marking` format's example into its own marking after the round trip passes (`validate_library` and the app's package validation): a `parse` that does not match `input.target` gives a warning at `fileFormats[i].examples[j]` and the library stays valid; `reportWithFormatChecks` now puts warning issues in `warnings` without turning `ok` false (stage #3609, workstream B2).
- **Import from a format** imports into the selected marking: for a `marking` format the dialog shows a "Marking" selector (the selected marking by default, or "None"), the preview runs `parse` with that marking as its target and Import applies the updates in place in one undo entry; a marking that left the project before the preview is refused with its own message (stage #3609, workstream B3).
