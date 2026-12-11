import type { PersonColor } from './people';

/**
 * The color each avatar color draws with inside a component drawing (stage #4537, decision 6): the `light` values of
 * the `color-avatar-<name>` tokens (`src/theme/tokens.ts`), tied to them by `tests/theme/avatarDrawingColors.test.ts`.
 * A component drawing does not follow the app theme, and `src/model/` does not read the theme.
 */
export const PERSON_DRAWING_COLORS: Readonly<Record<PersonColor, string>> = {
  blue: '#2563b0',
  teal: '#0f766e',
  green: '#1e7a46',
  amber: '#8a5a00',
  orange: '#b2480f',
  red: '#c62828',
  pink: '#b8296b',
  purple: '#7c3aed',
};
