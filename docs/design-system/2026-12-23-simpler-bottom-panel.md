# A simpler bottom panel and one word for comments — 2026-12-23 (épico `epic/simpler-bottom-panel`)

## Pendências

- Icons: `chat` is the only comment icon (Comment button, left and right strips, status bar); the glyphs `conversation` and `chatAdd` leave (`src/ui/icons.tsx`, `src/app/EditorTools.tsx`, `src/ui/toolWindowMeta.ts`).
- Comments window header: only Mentions, the ⋯ menu and Close; the "New comment" button leaves (`src/ui/comments/CommentsWindow.tsx`).
- Bottom windows: the Notices and Diagnostics windows leave, with their tabs, side icons and shortcuts (Ctrl+Shift+8 and 6); the strip's alert dot and the `diagnostics` glyph leave (`src/ui/ToolStrip.tsx`, `src/ui/icons.tsx`).
- Status bar: "Notices: N" is a plain item (no button, no focus stop) with a new tooltip (`src/ui/StatusBar.tsx`).
- Bottom windows: `BottomTabs` leaves and the bottom header gets the title, the same header of the side windows; `Tabs` loses the `badge`, `badgeTone`, `alert` and `compact` props, and `IconButton` and `ActionMenu` lose `alert`. The `ToolWindow`, `ToolStripButton`, `Tabs`, `IconButton` and `Menu` guides and previews and `Layouts.md` follow (`src/ui/ToolWindow.tsx`, `src/ui/controls/Tabs.tsx`, `src/ui/ActionMenu.tsx`).
- Strip icons: `IconButton` gets `badgeTone` (blue by default, gray with `muted`); the Incomplete icon carries the gray count of pending items (`src/ui/controls/IconButton.tsx`, `src/ui/ToolStrip.tsx`).
- List window: it leaves with its side icon, its shortcut (Ctrl+Shift+4) and the `list` glyph; the `DataGrid` guide and preview lose the List use and its filters; the `Tags` and `DataGrid` references to `ListView.tsx` become `src/ui/listCells.tsx`, used by Incomplete only; `Atalhos.md` follows (`src/ui/listCells.tsx`, `src/ui/IncompleteView.tsx`, `src/store/toolWindows.ts`, `src/ui/icons.tsx`).
- Notices window: the `NoticesView` guide describes a window that no longer exists (deleting DS files needs the owner's request); `Atalhos.md` loses Ctrl+Shift+6 and 8 (`src/store/toolWindows.ts`).
- Wording: the app says "comment" where it said "conversation" in the labels of the comment windows; update the labels quoted in the guides and previews (`src/i18n/en-US.ts`, `src/i18n/pt-BR.ts`).
- `Composer`: "Comment as …" / "Reply as …" shows once, beside the signer's circle, and labels the field (`src/ui/comments/Composer.tsx`, `src/ui/comments/CitationEditor.tsx`).
- `AuthorshipLine`: "Created by" and "Edited by" on one line, with a compact form (face and date) when the names do not fit (`src/ui/AuthorshipLine.tsx`, `src/ui/useAuthorshipFit.ts`, `src/theme/details.css`).
- `FaceTip` (new, no DS guide): the name on hover over a person's circle; in the compact form a button that pins it by tap or Enter (`src/ui/people/FaceTip.tsx`).
- Settings › About: the new line "Errors in this session: N", the new intro, and **Copy** takes the problem report with the errors and the technical problems, with codes and no names (`src/ui/SettingsDialog.tsx`, `src/ui/problemReport.ts`).
- Details at narrow widths: `PersonField` names wrap and are never cut, and below 1200px its value takes the whole row under the label; `MentionChip` inside it follows; `ColorDots` uses up to six columns by the space; the `TagSetField` input follows the field width (`src/theme/details.css`, `src/theme/forms.css`).

## Sincronização

Gravado no artefato **Mapping** on 2026-12-23: version 185 (the files in version 184, the index in 185).

- `chat` as the only comment icon, in the previews and the `ToolWindow`, `ToolStripButton`, `IconButton` and Icons guides.
- Comments window: header with Mentions, the ⋯ menu and Close (`CommentsWindow`, `ToolWindow`).
- Bottom windows with the title header and without the List, Notices, Diagnostics and tabs: `ToolWindow`, `ToolStripButton`, `Tabs`, `IconButton`, `Menu`, `StatusBar`, `DataGrid`, `Tags`, `Layouts.md`, `Atalhos.md`, `README.md`, `Contraste.md` and the guides that cited them.
- The gray count on Incomplete (`badgeTone`); contrast 5.59:1 light and 7.16:1 dark.
- `NoticesView`: the guide now opens by saying the window was removed.
- Comment wording in the quoted labels and previews; the composer label shown once, labeling the field.
- `AuthorshipLine` on one line with the compact form, and the `FaceTip` behavior inside its guide.
- Settings › About, `PersonField`, `MentionChip` and `ColorField` (color dots).

## Ficou sem gravar

- Removal of the `NoticesView` component and of `conversation.svg`, `chat-add.svg`, `list.svg` and `diagnostics.svg`. Motivo: deleting DS files needs the owner's request; the guides say not to use them.
- A `FaceTip` component with its own guide. Motivo: creating a component is the owner's decision; the behavior is described in `AuthorshipLine`.
- The `TagSetField` input following the field width. Motivo: the DS has no `TagSetField` guide or preview.
