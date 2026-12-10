# Design in the app — [Não lançado] (épico `epic/design-in-app`, PR #4915, MCP 0.121.0, schema v30 unchanged)

## Adicionado

- Design rule and topic texts in pt-BR (`src/i18n/design.ts`), `catalogDesign(catalog)` (the library's values, own rules and the generic rules by topic with the library's changes) and `topics` on `CatalogDocument` (phase B1, #4834).
- The audit's findings and skips carry their text as model messages (`messageText`, `hintText`, catalog `src/model/messages/design.ts`, pt-BR in `modelMessagesTemplatesPtBR.ts`); `message` and `hint` and every MCP answer stay byte-identical (phase A1, #4837).

## Alterado

- Teto do `dist/index.html` subiu 16 KiB, de 3768320 para 3784704, pela regra do orçamento; acima dos limites, `bug` #4934 para o dono revisar
