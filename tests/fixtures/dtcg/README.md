# DTCG fixtures

A made-up design system ("Lumen") written for the `plan_tokens_import` tests. Nothing here comes from a real
design system or a design tool. The tests import `base.tokens.json` alone, and `base` plus `light` and `dark`
on the axis `theme` (`tests/model/dtcg/importTokens.test.ts`, `tests/mcp/tokenTools.test.ts`).

## `base.tokens.json`

The base document: the values that do not change with the theme.

- **Colors** written as 2025.10 objects (`srgb` with `components` and `alpha`, with and without `hex`) and as
  draft strings (`#rrggbb`).
- **`$root`**: `color.brand` holds its own token next to its members, so the token is named by the group's path.
- **Aliases** in both forms: `"{color.brand.accent}"` and `{ "$ref": "#/color/brand/accent" }`.
- **Dimensions** in `px` and in `rem` (multiplied by 16 and noted in the report), and one in `em` (dropped).
- **`$extends`**: `radius` extends `space` and overrides one of its tokens.
- **Names that collide** (`onBrand` and `on-brand` both normalize to the same name, so the second gets `-2`) and
  keys that repeat across groups (`small`, `medium`, `large`), which take the joined path.
- **`typography`** (a composite `font`), **`fontFamily`** (a name and a list), **`fontWeight`** (a number and a
  name of the DTCG table).
- **A single `shadow`**, kept, and **a list of shadows** and **an `inset` shadow**, dropped.
- **Dropped on purpose**: a color in the `display-p3` space with no `hex`, a `duration`, a `cubicBezier` and a
  token with no `$type` whose value does not show its type.
- **Ignored and counted**: `$extensions`, `$deprecated` and the `$description` of groups.

## `light.tokens.json` and `dark.tokens.json`

The two entries of the axis `theme`, imported together with the base:

- `surface` and `text` differ between the entries, so each becomes a `$axis` value;
- `outline` has the same value in both, so it stays a plain value;
- `hint` is in the base and in `light` only: `light` overrides the base (`overridden` in the report) and `dark`
  takes the base value;
- `scrim` is only in `dark`, and the base does not have it: it is dropped as `missing in entry light`;
- `brand.primary` is an alias to `{color.brand}`, the `$root` token of the base, in both entries (the alias is
  resolved against the names of the whole import).
