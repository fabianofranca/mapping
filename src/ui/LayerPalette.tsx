import { LAYER_PALETTE } from '../model';
import { ColorDots } from './ColorField';

interface LayerPaletteProps {
  /** The color now in use (`#RRGGBB`). */
  readonly color: string;
  /** Accessible name of the group. */
  readonly label: string;
  /** A color was chosen (a dot or the "+"). */
  readonly onPick: (color: string) => void;
  /** Called after a dot is chosen (the "+" keeps the popover open). */
  readonly onDone?: () => void;
}

/** The default palette plus a free color: the content of a layer's color popover and of the "New layer…" form. */
export function LayerPalette({ color, label, onPick, onDone }: LayerPaletteProps) {
  return (
    <ColorDots
      label={label}
      colors={LAYER_PALETTE}
      value={color}
      onPick={(picked) => {
        onPick(picked);
        onDone?.();
      }}
      onPickCustom={onPick}
    />
  );
}
