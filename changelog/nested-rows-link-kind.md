# Nested rows and the link value kind — [Não lançado] (épico `epic/nested-rows-link-kind`, PR #5016, MCP 0.122.0, schema v30 unchanged)

## Adicionado

- `{ "$valueKind": [<text>, "link"] }`: true when the trimmed text is a link that opens (not exclusive: a link is still `text`).

## Alterado

- `action.open` trims its address: `https://example.com` opens `https://example.com`, and a blank address is no link and no warning.
