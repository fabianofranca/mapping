# Clipboard replace and image export fixes — [Não lançado] (épico `epic/clipboard-export-polish`, PR #3983, MCP unchanged, schema v29 unchanged)

## Corrigido

- **#2795:** **Replace with clipboard image** now waits while an import is running: the click does nothing and leaves the import's notice alone.
- **#2795:** when the browser refuses to read the clipboard because the page has no focus, the message asks to click the page and try again; a refused permission still asks to allow clipboard access.
- **#2795:** exporting an image without "Save as" now says "Download started. Check your downloads folder."; "Image saved" stays for "Save as".
- **#2795:** a failed image export leaves exactly one entry in Diagnostics.
