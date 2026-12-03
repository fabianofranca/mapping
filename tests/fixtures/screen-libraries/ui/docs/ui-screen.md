# Screen

The root of a screen. It covers the whole container and lays out three slots from top to bottom: an app bar, the content and a navigation bar.

## When to use it

The root of every screen. Create it first, cover the container with it and put the rest inside its slots: the app bar in `top`, the body in `content` and the navigation bar in `bottom`.

## When not to use it

Do not nest a screen inside another one, and do not use it for a part of a screen: use a column, a section or a card.

## Fields

None.

## Slots

- `top`: The app bar of the screen, at most one.
- `content`: The body of the screen: everything except another screen, an app bar and a navigation bar.
- `bottom`: The navigation bar of the screen, at most one.

## Examples

- Empty screen

## Related types

- [column](mapping://column)
- [app-bar](mapping://app-bar)
- [nav-bar](mapping://nav-bar)
