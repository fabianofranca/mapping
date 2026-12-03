# Conventions

How screens built with the UI library are put together.

## Structure

- Start every screen with a `screen`. It covers the container; its three slots are `top` (an app bar), `content` and `bottom` (a navigation bar).
- Build the content from layout types: `column` stacks, `row` places side by side, `section` adds a heading, `card` sets content apart and `list` holds rows.
- Place children with `inside` and, when a type has several slots, `slot`. Do not trace rectangles.

## Spacing

- Use the space tokens only: 4 inside a control, 8 between related items, 12 inside a row, 16 for the screen margin and between groups, 24 between sections and 32 around an empty state.
- The `gap` field of a column or a row offers the same scale: `none`, `small` (8), `medium` (16) and `large` (24).
- Items that belong together are closer than items that do not.

## Text

- Five roles, never a custom size: `display` (28), `title` (20), `body` (16), `label` (14) and `caption` (12).
- At most three roles on one screen.

## Color and themes

- Colors come from the tokens and follow the `theme` axis (`light` and `dark`). Text on a token background has a contrast of at least 4.5:1 in both themes.
- Use `primary` for the one thing the screen is about, `error` only for errors.

## Controls

- One primary button per view; the other actions are secondary or ghost.
- Controls are at least 44 high, except `link` (20) and `chip` (36). Keep room around a link: two links with no gap are flagged by the touch target audit.
- Every control has a label, and every icon-only button has an accessible name in its `label` field.

## Window sizes

- Containers have the ready-made sizes `Phone` (360 × 800), `Tablet` (768 × 1024) and `Desktop` (1280 × 800).
- The `window` class of a container comes from its width: compact below 600, medium below 840, expanded above. A navigation bar belongs to compact; a floating action to compact and medium.

## States

- A screen that shows data has three more states: empty, loading and error. Each one is a container named "<Screen> — <state>" linked to the main one as a variant.
