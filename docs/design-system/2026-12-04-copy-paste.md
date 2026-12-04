# Copy, paste and duplicate — 2026-12-04 (épico `epic/copy-paste`)

## Pendências

- `Menu`: the item menus gain **Copy**, **Paste** and **Duplicate** (with the `kbd` shortcut hint, like Wrap) before **Copy reference**, and the empty-place menu gains **Paste** (disabled with its reason as the `title`); the component's page lists the three items and their View, read-only and review states.
- `Atalhos.md`: the row "Copy the reference of the selected item or the focused property" becomes "Copy the selection and its reference" (Ctrl+C: it also copies the element, to paste in the app), with the new rows "Paste the copied items" (Ctrl+V) and "Duplicate the selection" (Ctrl+D); the `HelpDialog` preview list follows the same three rows.

## Sincronização

Gravado no artefato **Mapping** em 2026-12-04: versões 138 (conteúdo) e 139 (índice). Guias atualizados (pt-BR, só texto, sem token, controle, estilo ou ícone novo): `Menu` (entradas Copiar, Colar e Duplicar dos menus do item, com o chip de atalho e `aria-keyshortcuts`, antes de Copiar referência; Colar no menu do lugar vazio, desabilitado com o motivo no `title`; estados de Ver, somente leitura e revisão; contraste do chip e do texto nos dois temas) e `Atalhos.md` (linha "Copiar a seleção e a sua referência", novas linhas "Colar os itens copiados" Ctrl+V e "Duplicar a seleção" Ctrl+D). A lista de atalhos da prévia de `HelpDialog` segue as mesmas três linhas. Índice `project/design-system.json` enviado por último, com `lastChange`.

## Ficou sem gravar

- **`Menu` preview**: not redrawn. Motivo: the pending item named only the component's page (guide); new cards with the three entries and the View, read-only and review states could not be checked in a browser in both themes from this session.
- **Rest of the `HelpDialog` preview list**: only the Copy, Paste and Duplicate rows changed. Motivo: the rest of the static list was already behind the code (for example "Arrumar o container selecionado", "Alternar Atual / Proposto no canvas") and is not part of this epic.
