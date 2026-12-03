# Progress

An indicator that something is loading: a bar or a spinner.

## When to use it

Show that a request is in progress: a bar at the top of a block, or a spinner in the middle of an empty area.

## When not to use it

Do not use it when the content has a known shape that a skeleton can draw, and do not show it forever without an error state.

## Fields

- `kind`: A bar across the width, or a round spinner. Options: `bar`, `spinner`.

## Examples

- Bar
- Spinner

## Related types

- [skeleton](mapping://skeleton)
- [empty-state](mapping://empty-state)
- [banner](mapping://banner)
