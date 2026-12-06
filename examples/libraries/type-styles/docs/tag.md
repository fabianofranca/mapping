# Tag

A pill with an icon and a label, in two variants (a filled pill and an outlined one). It shows how a project keeps named styles of one type: the look of the tag (variant, color and icon) is linked in a style, and the label is typed in each tag.

Annotation type: `tag` (Tag).

| Field     | Type   | Description                                                                  |
| --------- | ------ | ---------------------------------------------------------------------------- |
| `label`   | string | The tag's text                                                               |
| `variant` | enum   | `solid` (filled with the color) or `outline` (only the border and content)   |
| `color`   | color  | The tag's color, `#RRGGBB`                                                   |
| `icon`    | icon   | An icon of the library's set (`dot`, `check` or `bell`) or of a project pack |
| `notes`   | string | A note about the tag; `appearance: true` makes it linked in a style          |

The component also reads `$style.name`: when the annotation has a style, the tag writes its name after the label.

## Styles

A style is a named set of values of this type, kept in the project. `variant`, `color` and `icon` are linked (editing the style changes every tag that uses it); `label` is copied (a tag keeps the text it was created with). The library offers two example styles; they are suggestions for the person, never added to a project by themselves.

- **Success:** a finished or healthy state. Solid green with a check.
- **Warning:** something that needs attention. Outlined amber with a bell.
