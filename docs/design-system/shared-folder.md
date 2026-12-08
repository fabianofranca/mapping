# Shared folder: one folder outside the projects for the team's people — [Não lançado] (épico `epic/shared-folder`)

## Pendências

- **Settings › Shared folder section** (`src/ui/SharedFolderSettings.tsx`, layout in `src/theme/people.css`): a `.repos` section with its own states (no declaration, inline confirmation, in use per status, invalid). Not in the design system artifact yet; the guide and the previews still have to describe it.
- **Inline confirmation** (`.shared-confirm`): the chosen folder, the path field and the move summary above **Use this folder** and **Cancel**, with no dialog; a pattern the design system does not have for a confirmation inside a Settings section.
- **Stop-using dialog:** a destructive-looking confirmation (`alertdialog`, danger button) for something that deletes nothing; check the tone against the dialogs of the design system.
