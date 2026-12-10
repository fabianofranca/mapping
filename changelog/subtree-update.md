# Update an existing subtree — [Não lançado] (épico `epic/subtree-update`, PR #4965, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- `import_format` takes `marking`: a format of scope `marking` reads a file into one marking, `parse` gets that marking's subtree and updates what it matches in place (the proposal shows updates), creates what is new and never deletes; the step description and the `imports` entry name the target (stage #3609, workstream B1). The fixture `tests/fixtures/marking-import` is the input of B2 to B4.
