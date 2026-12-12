# Table fields: custom columns, section rows and tags — [Não lançado] (épico `epic/notes-columns-tags`)

## Pendências

- **Placeholder text in Details fields** (B3, #5107): an empty `string` field of a type that declares `placeholder` shows the hint in the control's gray `::placeholder` (the existing `.input::placeholder` role, no new token). To confirm in the next DS pass: the contrast of that gray over the field background in both themes.
- **Color dot control** (B4, #5108): `ColorDots` (`src/ui/ColorField.tsx`, CSS in `forms.css`): 24px round dots in a 6-column grid, the chosen one with a 2px ring in `--color-text`; the last dot is the **+** (dashed border while the value is in the palette or empty; painted with the value and ringed when outside the palette); focus ring `--color-focus`; disabled at `--opacity-disabled`; invalid marks the **+** border with `--color-danger`. To confirm in the next DS pass: the ring contrast in dark theme and a catalog entry for the component.
