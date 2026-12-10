# Relation arrows, inline text formats and the mention chip: integrated delivery of #4300, #4558 and #4537 — [Não lançado] (épico `epic/arrows-inline-chips`)

## Pendências

- Canvas arrow markers (A2): every marker (`arrow`, `open-arrow`, `hollow-triangle`, `diamond`, `hollow-diamond`, `dot`) takes the head's on-screen size (`--size-arrow-head`); the start marker points out along the first segment, the end one along the last; hollow markers are outlined only, with the path trimmed behind them.
- Arrow colors (A2): the look color paints the body, the markers and, around them, the usual halo; a dashed body keeps 6 on and 4 off. An arrow with no look color is drawn as before.
- Label chip border (A2): the chip keeps the canvas label tokens and gains a border in the arrow's color, as wide as `--size-arrow-stroke`; without a color it keeps today's border.
- The selected arrow's highlight draws its own markers in `--cv-arrow-select`.
