# A simpler bottom panel and one word for comments — [Não lançado] (épico `epic/simpler-bottom-panel`)

## Pendências

- Icons: `chat` is the only comment icon (Comment button, left and right strips, status bar); the glyphs `conversation` and `chatAdd` leave (`src/ui/icons.tsx`, `src/app/EditorTools.tsx`, `src/ui/toolWindowMeta.ts`).
- Comments window header: only Mentions, the ⋯ menu and Close; the "New comment" button leaves (`src/ui/comments/CommentsWindow.tsx`).
- Bottom windows: the Notices and Diagnostics windows leave, with their tabs, side icons and shortcuts (Ctrl+Shift+8 and 6); the strip's alert dot and the `diagnostics` glyph leave (`src/ui/ToolStrip.tsx`, `src/ui/icons.tsx`).
- Status bar: "Notices: N" is a plain item (no button, no focus stop) with a new tooltip (`src/ui/StatusBar.tsx`).
- Bottom windows: `BottomTabs` leaves and the bottom header gets the title, the same header of the side windows; `Tabs` loses the `badge`, `badgeTone`, `alert` and `compact` props, and `IconButton` and `ActionMenu` lose `alert`. The `docs/DESIGN-SYSTEM.md` rows that cite `BottomTabs` and bottom tabs follow (`src/ui/ToolWindow.tsx`).
- Strip icons: `IconButton` gets `badgeTone` (blue by default, gray with `muted`); the Incomplete icon carries the gray count of pending items (`src/ui/controls/IconButton.tsx`, `src/ui/ToolStrip.tsx`).
