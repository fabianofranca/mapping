# Cloud tester portability: Chrome detection and the pt-BR locale in the cloud helpers — [Não lançado] (épico `epic/tester-portability`, PR #3826, MCP unchanged, schema v29 unchanged)

## Alterado

- The cloud tester's helpers find Chrome at `/opt/pw-browsers/chromium` or `/usr/bin/google-chrome` (or `CLOUD_UP_CHROME`), start it with `LANGUAGE=pt_BR:pt` themselves, and the GTK autocomplete list is found with Google Chrome too.
