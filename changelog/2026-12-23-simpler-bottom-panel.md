# A simpler bottom panel and one word for comments — [Não lançado] (épico `epic/simpler-bottom-panel`, PR #5836, MCP 0.139.3, schema v35)

## Alterado

- The MCP server instructions, tool descriptions, errors and hints, `docs/AGENT-GUIDE.md` and `docs/MCP.md` say "comment" instead of "conversation"; tool names, parameters and error codes do not change.
- The format docs, the example workspace (rules, skills and watcher messages) and the example README say "comment"; the `watch-conversations` skill answers to "watch the comments" and "watch the conversations".
- A comment has the same icon everywhere: the Comment button, both side strips and the status bar.
- The Comments window header no longer has a "New comment" button: create a comment with **Comment** at the top or with **New** in the Comments section of Details.
- The bottom windows have no tabs: each shows its title in the header, and you switch between them with the side icons or the shortcuts. The **Incomplete** icon shows the count of pending items in gray.
- **Settings › About › Copy** also carries the errors of the session and the technical problems (libraries, fonts, drawing, background and remote images), with codes and no names of projects, images or paths; About shows "Errors in this session: N".
- "Notices: N" in the status bar is a plain count: it opens nothing. The accessibility notice is read in Details, on the selected item.
- "Comment as" and "Reply as" show once, beside the photo or initials, which also show in projects with no registered people.
- "Created by" and "Edited by" share one line in Details; when the names do not fit, only the photo or initials and the date stay, and hovering or tapping the circle shows the name.

## Removido

- The **List** window (icon, tab, shortcut Ctrl+Shift+4 and screen). Whoever had it open finds the bottom panel closed.
- The **Notices** and **Diagnostics** windows (Ctrl+Shift+8 and 6) and the red dot for new errors.
- The text tabs of the bottom panel.
- **New conversation** in the Comments window.

## Corrigido

- An export that fails (for example, a container whose image file is missing) leaves no empty file with the chosen name.
- A mention in a Note's Text draws as a chip again, not as "@Name".
- **Mentions to you** and the **Last message** column of Comments show the person's current name, not the old name or the email.
- At 900×720, the person chips of Details keep the whole names and the Details of a note no longer scrolls sideways.
- **Just read for now** leaves no identity even when someone was signed (Esc still keeps who signs).
