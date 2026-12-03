# Text field

A field where the person types, with a label, a value and optional help or error text.

## When to use it

Ask for one line of text: a name, an email, a title. Always give it a label; use the helper for a format hint and the error for a mistake.

## When not to use it

Do not use the placeholder instead of a label, and do not use it for a search (use a search field).

## Fields

- `label`: What the field asks for, above the box.
- `value`: The text that was typed; empty shows the placeholder.
- `placeholder`: The hint shown while the field is empty.
- `helper`: A line of help below the box.
- `error`: What is wrong with the value; it replaces the helper and turns the box red.

## Examples

- Empty
- Filled
- With an error

## Related types

- [search-field](mapping://search-field)
- [checkbox](mapping://checkbox)
- [button](mapping://button)
