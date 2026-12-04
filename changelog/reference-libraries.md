# Official libraries in the workspace: MCP reference examples and setup.sh installs — [Não lançado] (épico `epic/reference-libraries`, PR #3990, MCP 0.100.0, schema v29, unchanged)

## Adicionado

- **RL1 (#3811):** the server carries the official reference libraries (the 15 references: `notes`, `kotlin`, `material3-compose` and the examples of `examples/`) as one embedded, gzip-compressed archive that is decompressed only on first use, and two read-only tools to read them with no project, install or repository: `list_reference_libraries({ id? })` (the references, each with `id`, `kind`, `shows`, `formatVersion`, `fileCount`; with `id`, that reference's files) and `get_reference_file({ id, path, offset?, limit? })` (a file's text in pages of lines; fonts and images answer with their size and media type, no bytes). The archive is deterministic (sorted, fixed gzip header) and every source file is a release input, so the lock on the epic's PR sees a change. `docs/MCP.md`, `docs/AGENT-GUIDE.md` ("Reference libraries") and `docs/ARCHITECTURE.md` describe them. The server grows by about 0.67 MiB (`dist-mcp/mapping-mcp.js`: 9,042,509 to 9,745,037 bytes).
- **RL2 (#3812):** `reference: "<id>"` on `list_components`, `get_component` and `get_library_document`: a third way to open a package, exclusive with `project` + `specId` and with `path` (`invalid-arguments` names the three; an unknown id is `not-found` with `details.available`). It answers as the same package by `path`, with no `localFile`; `sdui` (no components) answers `count: 0` with the usual hint.

## Alterado

- **MCP 0.100.0:** two new tools and the embedded reference libraries, so the version goes from 0.98.0 to 0.100.0 (the epic's version; the schema stays v29).
- **RL2 (#3812):** the `spec-author` skill and `docs/AGENT-GUIDE.md` cite the references (`sdui`, `data-model`, `material3-compose`, `sdui-backend`, `analytics`, `library-gaps`, `drawing-fidelity`, `measured`, `notes`) and how to read them, instead of repository paths; `docs/MCP.md` and `examples/README.md` describe the selector.
