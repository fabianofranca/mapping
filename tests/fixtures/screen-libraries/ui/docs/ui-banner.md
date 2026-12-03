# Banner

A message that informs the person about the state of the screen, with a tone.

## When to use it

Tell the person something about the whole screen: a failure to load, a saved change, a warning. Say what happened and what to do next.

## When not to use it

Do not use a banner for a message about one field (use the helper or error text of the field) or for a decoration.

## Fields

- `message`: What happened and what to do about it.
- `tone`: The tone: it picks the icon and, for an error, the color of the banner. Options: `info`, `success`, `warning`, `error`.

## Examples

- Info
- Error

## Related types

- [text-field](mapping://text-field)
- [empty-state](mapping://empty-state)
- [button](mapping://button)
