# Text decoration style — [Não lançado] (épico `epic/decoration-style`, PR #3313, MCP 0.80.0, schema v27 unchanged, component formatVersion 4 unchanged, specialization formatVersion 27 unchanged)

## Adicionado

- A text decoration can be dotted or dashed: `font.decorationStyle` and a run's `decorationStyle` (`solid`, `dotted`, `dashed`) (#3287).
- The app, the viewer, the Catalog and the MCP's PNG draw a dotted or dashed underline and strikethrough with the same pattern (#3287).
- The `tests/fixtures/decoration-style/` fixture (a Styled label and Styled runs) and script R66, "Text decoration style", in the full round (block 2) (#3287).

## Corrigido

- Script R66 reads the app's decoration probes at the app's own band row (#3287).
