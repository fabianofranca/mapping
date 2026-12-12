# Note

A sticky note on the canvas, for what does not fit in a layer annotation: a comment about a screen, a business rule, the properties of an analytics event, the parameters of a call, a message for whoever will read the mapping. It carries a kind chip, a title, a formatted text, a table of rows, a second text and links, and each part shows only when it has a value. It comes in four looks: the colored sticky note, a light card, a dark card and a compact one-line card.

## Fields

- **Title** (optional): the summary, in bold at the top of the sticky note (the event name, for example).
- **Text** (optional): the comment, drawn under the title. Accepts multiple lines: Shift+Enter breaks the line (Enter confirms while the field is a single line; in the multi-line area, Enter also inserts a line). It is formatted text (see "The formatted text").
- **Rows** (optional): one row per record, with the **Key** (required), the **Value** and the optional **Type** and **Required** columns (see "The table"). The order of the rows is the drawing order; drag a row's handle to reorder. Use it for what is a list of data and does not fit in a text. A row whose key starts with `## ` is a **section title**.
- **Text after** (optional): a second text, drawn under the rows (a remark about the table, a source), with the same formatting as the text. On a light or dark card with rows it is drawn as a **footnote**, with an info icon.
- **Links** (optional): one row per link, with the **Label** and the **Address** (required). See "The links".
- **Card** (optional): the look, `sticky`, `light`, `dark` or `compact`. Empty draws `sticky`. See "The looks".
- **Color** (optional): `yellow`, `blue`, `green`, `pink`, `orange` or `gray`. The fill and the text go together. Empty draws `yellow`. Only the sticky look reads it.
- **Accent** (optional): the color of the chip's dot or icon and of the left stripe of the light, dark and compact cards. Empty gives a neutral gray (`#98A2B3`).
- **Icon** (optional): an icon of the library's set, drawn in the chip before the style's name. Empty draws a dot.
- **Author** (optional): `show` or `hide`. The sticky, light and dark looks end with a footer line, the creator's face and name, then the creation date; empty draws it. `hide` draws none. See "The author footer".
- **Width** and **Height** (optional): the size of the marking, in the units of the component. Dragging its handles or typing them in Details writes them; empty draws the default size.

The parts are drawn in this order: chip, title, text, rows, text after, links. A part with no value is not drawn and takes no room, so a note with only rows is just the table. The five look fields (Card, Color, Accent, Icon and Author) sit together in the **Look** group of Details.

## The looks

| Card      | What it draws                                                                                                                                                                                                                |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sticky`  | Today's note: one of the six fills with its ink, radius 2 and a shadow. No stripe.                                                                                                                                           |
| `light`   | A white card (`#FFFFFF`) with a thin border (`#D0D5DD`), radius 8 and the accent stripe on the left; ink `#1D2939`, keys `#475467`, links `#0B5BD3`.                                                                         |
| `dark`    | A dark card (`#20262E`) with a thin border (`#3C4550`), radius 8 and the accent stripe; ink `#F2F4F7`, keys `#C9D1DA`, links `#8AB4FF`.                                                                                      |
| `compact` | The light card with only the chip and the title on one line, ending in an ellipsis; nothing else is drawn. It is always 40 high: the Height field is ignored (and the vertical handles are off) while the card is `compact`. |

## The author footer

A note someone created ends with one line at the bottom of the card: the creator's face and name, then the date (`2026-03-05`). When someone else changed the note last, the line adds "edited by" and their name, or "edited" and the date when there is no name. The creator's own edits add nothing, and neither do moving or resizing the note. A note shorter than 96 high leaves the line out, so the title and the text keep their room. The line uses the look's secondary text color in a small size and ends in an ellipsis when it does not fit. It takes its room from the content above, which is cut as before, so the note's size is still its Width and Height. The compact look draws none, and a note without authorship (one made before the project recorded it) draws as it always did. Set **Author** to `hide` to leave the line out.

The ink of every look passes 4.5:1 on its fill, links, code and chip included (a test proves it).

## The kind chip

A small pill above the title (beside it, in the compact card) that shows only when the annotation has a **style** (type styles): the icon (or a dot) in the **Accent** color, then the style's name. The library ships no styles: the kind of a note is the name of its style. See "Styles".

## The formatted text

The **Text** and the **Text after** accept restricted markdown, drawn where the text stands:

- `**bold**` is bold and `*italic*` is italic;
- `` `code` `` is a mono-spaced chip;
- a line starting with `- ` is a bullet, and `1. ` a numbered line;
- `[label](address)` is drawn as the label, underlined, in the link color. It is **not clickable** here: the links that open are the Links rows;
- headings, images, quotes and tables are drawn as plain text, **without their markers** (a line `# of users` shows as `of users`); a line that starts with `1. ` or `2024. ` is a numbered list line.

A text with none of those marks draws exactly as before. A line that starts with `- ` is now a bullet, which is the feature; a line that starts with `#`, `>` or a number and a dot loses its marker, so keep such a line out of the start of a line (or put a word first).

## The links

The **Links** rows are drawn under the text, one line each: an icon (`mapping` for an address that starts with `mapping://`, `link` for any other), then the label, or the address when the label is empty, in the link color, on one line ending in an ellipsis. On a **selected** note, clicking a line opens it: an `http://` or `https://` address in a new tab, a `mapping://` reference by going to the item. A stray space at either end of the address is ignored. A row is drawn as a link exactly when a click opens it: an address that is not a link (a bare `https://`, one with a space in the middle, plain text) draws as plain text in the key color, opens nothing and gives no warning.

## The table

When a note has rows, the table is its main part. On the **light** and **dark** cards it draws:

- **The header.** The chip and the title in the mono-spaced family, and the **Text** under it as the line of context.
- **The column header**: **Key** and **Value**, and **Type** and **Required** when some row fills one of them. The two optional columns come together: when only one is filled, the other keeps its space with an empty header and empty cells.
- **The rows**: the keys in the mono-spaced family, the values in a column of their own, alternating row fills and aligned columns.
- **The sections.** A row whose key starts with `## ` is a title: the key without the prefix, in bold, over the full width; its value, Type and Required are ignored. Use it to group the rows (`## Request`, `## Response`).
- **The highlighting.** The value is colored by what it looks like, from the card's palette: a `"quoted"` text, a number (`3`, `-1.5`), `true` or `false`, and a `{variable}` (or `{{variable}}`). Any other text stays in the ink of the card, as prose.
- **The footer.** "4 rows": the number of data rows, without the sections ("1 row" for one).
- **The footnote.** The **Text after** under the table, smaller, with the info icon.

On the **sticky** note the table is lighter: each row is the key, a dotted leader and the value (to the right), the sections in bold and the same highlighting in the sticky inks; there is no column header, no Type and Required, no count and no footnote icon. The **compact** card draws no table.

The labels the drawing writes ("Key", "Value", "Type", "Required", "rows") are in English, the library's language.

## Styles

A note can have a **style** (a named set of the look fields: Card, Color, Accent and Icon, plus starting content). The look is linked to the style, so changing the style changes every note that uses it, and the style's name is the chip. To make the kinds of your project, create the styles once and apply them:

- **Event**: card `light`, accent `#7C3AED`, icon `bolt`, and rows `name`, `properties`.
- **Decision**: card `dark`, accent `#F59E0B`, icon `flag`.
- **Question**: card `light`, accent `#0EA5E9`, icon `question`.
- **Reference**: card `compact`, accent `#10B981`, icon `bookmark`.

The icon set has `bolt`, `flag`, `star`, `question`, `alert`, `check`, `bookmark`, `lightbulb`, `chart`, `code` and `info` for the Icon field, and `link` and `mapping`, which the Links rows draw themselves (they can be picked for the chip as well).

## How the note behaves

- It is a **floating** marking: it lives only on the canvas, is drawn above everything (including photos) and never belongs to a screen or to another marking.
- It carries nothing and nothing carries it: moving a screen does not move the notes that are over it. To move everything together, select with Shift+click or use "Select with contents" on a marking of the canvas around them.
- The relation of the note to a screen or an element is an **arrow**, not a field: pull an arrow from the note (or from the element) to the marking of the button, the field or the screen. An arrow that leaves or reaches a note is drawn **dashed, with a dot** at the end, so it reads as "this explains that". The data stays in the note; whoever reads the mapping reaches it through the arrows that leave the element. A table of data goes beside the screen it describes and is linked to it by an arrow.
- The height does not grow on its own with the rows: if the note exceeds the box, the drawing is clipped and the marking gets the pending item that the component does not fit. Enlarge the marking (drag its handles, or type **Width** and **Height**).
- Updating from version 8 is additive: the notes keep every value and the sticky look (the sticky table now draws dotted leaders between key and value, and a value that looks like a number, a quoted text, `true`/`false` or a `{variable}` is colored).

## Mentions

The **Title**, the **Text** and the **Text after** accept mentions: typing `@` opens the project's people, and the drawing shows `@Name`. The mention follows the person's current name.

## Migration from the Table

Version 5 and earlier had a separate **Table** type. Updating the library turns every table into a yellow note with the same title and rows.

## For the agent

Read the note with `get_marking`: the values of the `note` annotation hold `title`, `text` (markdown), `rows` (rows with `key`, `value`, and the optional `type` and `required`, `yes` or `no`; a `key` that starts with `## ` is a section title, not a data row), `textAfter`, `links` (rows with `label` and `address`), `card`, `color`, `accent` and `icon`, and `floating` is `true`. The kind of the note is the name of its **style** (`get_annotation` gives it); a style also sets the look fields, so read them through the resolved values, not only the stored ones. To know which element it talks about, look at the marking's arrows, in `arrows`. To create a table, do `create_marking` on the canvas (with `near` to sit beside the container), an annotation of the `note` type with the `rows` (a `## ` row for each group; `type` and `required` for a table of parameters; the values `"text"`, `3`, `true` and `{name}` are colored by their kind) (and a `style`, when the project has the kind you want), and link it to the target with `create_arrow`. Write the text with plain markdown (bold, code and `- ` lines) and put what should open in `links`, not in the text. A compact note is always 40 high. A note is a human comment or auxiliary data: use it as context, not as an interface specification.
