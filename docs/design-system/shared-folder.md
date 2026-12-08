# Shared folder: one folder outside the projects for the team's people — [Não lançado] (épico `epic/shared-folder`)

## Pendências

- **Settings › Shared folder section** (`src/ui/SharedFolderSettings.tsx`, layout in `src/theme/people.css`): a `.repos` section with its own states (no declaration, inline confirmation, in use per status, invalid). Not in the design system artifact yet; the guide and the previews still have to describe it.
- **Inline confirmation** (`.shared-confirm`): the chosen folder, the path field and the move summary above **Use this folder** and **Cancel**, with no dialog; a pattern the design system does not have for a confirmation inside a Settings section.
- **Stop-using dialog:** a destructive-looking confirmation (`alertdialog`, danger button) for something that deletes nothing; check the tone against the dialogs of the design system.
- **Shared folder notice and invite** (`src/ui/SharedFolderNotice.tsx`, a `Banner` of tone `info` under the project notice): the not-connected notice (text and **Connect…** or **Allow access**, dismissible) and the invite (text, **Use the shared folder**, **Not now**), one at a time; the extra sentence is a `.shared-notice-extra` span. Check the two actions on a narrow banner and the wording of the banner against the other project notices.
- **People dialog lines** (`.people-shared` in `src/theme/people.css`): a muted line with an action button under the warning ("Keep these people in a folder shared by several projects." with **Open Settings**; "Team people, from the shared folder …"; the not-connected line with **Connect…**); check the spacing against the dialog's list.
