# Copy, paste and duplicate — 2026-12-04 (épico `epic/copy-paste`)

## Pendências

- `Menu`: the item menus gain **Copy**, **Paste** and **Duplicate** (with the `kbd` shortcut hint, like Wrap) before **Copy reference**, and the empty-place menu gains **Paste** (disabled with its reason as the `title`); the component's page lists the three items and their View, read-only and review states.
- `Atalhos.md`: the row "Copy the reference of the selected item or the focused property" becomes "Copy the selection and its reference" (Ctrl+C: it also copies the element, to paste in the app), with the new rows "Paste the copied items" (Ctrl+V) and "Duplicate the selection" (Ctrl+D); the `HelpDialog` preview list follows the same three rows.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-04: versions 138 (content) and 139 (index). Guides updated (pt-BR, text only, no new token, control, style or icon): `Menu` (the Copy, Paste and Duplicate entries of the item menus, with the shortcut chip and `aria-keyshortcuts`, before Copy reference; Paste in the empty-place menu, disabled with its reason as the `title`; the View, read-only and review states; contrast of the chip and the text in both themes) and `Atalhos.md` (the row "Copy the selection and its reference", the new rows "Paste the copied items" Ctrl+V and "Duplicate the selection" Ctrl+D). The shortcut list of the `HelpDialog` preview follows the same three rows. The index `project/design-system.json` was sent last, with `lastChange`.

## Ficou sem gravar

- **`Menu` preview**: not redrawn. Motivo: the pending item named only the component's page (guide); new cards with the three entries and the View, read-only and review states could not be checked in a browser in both themes from this session.
- **Rest of the `HelpDialog` preview list**: only the Copy, Paste and Duplicate rows changed. Motivo: the rest of the static list was already behind the code (for example "Arrumar o container selecionado", "Alternar Atual / Proposto no canvas") and is not part of this epic.
