# Note

A sticky note on the canvas, for what does not fit in a layer annotation: a comment about a screen, a business rule, the properties of an analytics event, the parameters of a call, a message for whoever will read the mapping. It carries a kind chip, a title, tags, a formatted text, a table of rows, a second text (the details) and links, and each part shows only when it has a value. Its **Type** is the colored sticky note, a card or a compact one-line card, and a card has a **Theme**: light, dark or system, which follows the drawing mode.

## Fields

- **Title** (optional): the summary, in bold at the top of the sticky note (the event name, for example).
- **Tags** (optional): the note's tags, picked from the project's tags (the specialization's `topics` set). They are drawn as chips under the title, filled with the tag's color, and as small dots at the end of the line on the compact card.
- **Text** (optional): the comment, drawn under the title. Accepts multiple lines: Shift+Enter breaks the line (Enter confirms while the field is a single line; in the multi-line area, Enter also inserts a line). It is formatted text (see "The formatted text").
- **Rows** (optional): the table. By default each row has a **Key** and a **Value**; a note (or a style) can choose its own **columns** (text, number or yes/no) and add **section** rows that title a group. The order of the rows is the drawing order; drag a row's handle to reorder. See "The table".
- **Details** (optional): a second text, drawn under the rows (a remark about the table, a source), with the same formatting as the text. On a card with rows it is drawn as a **footnote**, with an info icon.
- **Links** (optional): one row per link, with the **Label** and the **Address** (required). See "The links".
- **Type** (optional): `sticky`, `card` or `compact card`. Empty draws `sticky`. See "Type and Theme".
- **Theme** (optional): the colors of a card or compact card: `light`, `dark` or `system`. Empty draws `system`, which follows the drawing mode of the project. A sticky has no Theme.
- **Color** (optional): any color; the palette offers the six pastel tones (`#FFF1A8` yellow, `#D6E8FF`, `#D7F5DC`, `#FFD9E8`, `#FFE0C2`, `#E9EAEC`). Empty draws `#FFF1A8`. Only a sticky reads it; its text, keys, chip, links and footer take a readable ink from the color, so a dark color gives light text.
- **Accent** (optional): the color of the chip's dot or icon and of the left stripe of the cards. Empty gives a neutral gray (`#98A2B3`).
- **Icon** (optional): an icon of the library's set, drawn in the chip before the style's name. Empty draws a dot.
- **Author** (optional): `show` or `hide`. The sticky and the card end with a footer line, the creator's face and name, then the creation date; empty draws it. `hide` draws none. See "The author footer".
- **Width** and **Height** (optional): the size of the marking, in the units of the component. Dragging its handles or typing them in Details writes them; empty draws the default size. The box is always this size: the content is cut as before, whatever the rows, tags or details hold.

The parts are drawn in this order: chip, title, tags, text, rows, details, links. A part with no value is not drawn and takes no room, so a note with only rows is just the table.

**The empty note.** A new note with nothing in it (no title, text, rows, details, links or tags) shows a faint hint (45% of the ink) in the title and the text: "Title" and "Write your comment here.". The hints are drawn on the editor canvas only: an image export, `render_marking` and the Palette preview show the real content. Typing anything makes them go. The look fields (Type, Theme, Color, Accent, Icon and Author) sit together in the **Look** group of Details, and only the ones that apply to the Type show.

## Type and Theme

| Type           | What it draws                                                                                                                                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sticky`       | The sticky note: one of the six fills with its ink, radius 2 and a shadow. No stripe.                                                                                                                                       |
| `card`         | A card with a thin border, radius 8 and the accent stripe on the left.                                                                                                                                                      |
| `compact card` | The card with only the chip and the title on one line, ending in an ellipsis; nothing else is drawn. It is always 40 high: the Height field is ignored (and the vertical handles are off) while the Type is `compact card`. |

The **Theme** colors the two cards. `light` is a white card (`#FFFFFF`, border `#D0D5DD`; ink `#1D2939`, keys `#475467`, links `#0B5BD3`) and `dark` a dark one (`#20262E`, border `#3C4550`; ink `#F2F4F7`, keys `#C9D1DA`, links `#8AB4FF`), whatever the drawing mode. `system`, the default, takes the light colors in the light drawing mode and the dark ones in the dark mode, from the library's tokens.

## The author footer

A note someone created ends with one line at the bottom of the card: the creator's face and name, then the date (`2026-03-05`). When someone else changed the note last, the line adds "edited by" and their name, or "edited" and the date when there is no name. The creator's own edits add nothing, and neither do moving or resizing the note. A note shorter than 96 high leaves the line out, so the title and the text keep their room. The line uses the card's secondary text color in a small size and ends in an ellipsis when it does not fit. It takes its room from the content above, which is cut as before, so the note's size is still its Width and Height. The compact card draws none, and a note without authorship (one made before the project recorded it) draws as it always did. Set **Author** to `hide` to leave the line out.

The ink of every type and theme passes 4.5:1 on its fill, links, code and chip included (a test proves it).

## The kind chip

A small pill above the title (beside it, in the compact card) that shows only when the annotation has a **style** (type styles): the icon (or a dot) in the **Accent** color, then the style's name. In the compact card the chip takes at most half of the room left by the dots (all of it when there is no title), with its name cut by an ellipsis, and it is left out when there is room for less than 30 units. The library ships no styles: the kind of a note is the name of its style. See "Styles".

## The formatted text

The **Text** and the **Details** accept restricted markdown, drawn where the text stands:

- `**bold**` is bold and `*italic*` is italic;
- `` `code` `` is a mono-spaced chip;
- a line starting with `- ` is a bullet, and `1. ` a numbered line;
- `[label](address)` is drawn as the label, underlined, in the link color. It is **not clickable** here: the links that open are the Links rows;
- headings, images, quotes and tables are drawn as plain text, **without their markers** (a line `# of users` shows as `of users`); a line that starts with `1. ` or `2024. ` is a numbered list line.

A text with none of those marks draws exactly as before. A line that starts with `- ` is now a bullet, which is the feature; a line that starts with `#`, `>` or a number and a dot loses its marker, so keep such a line out of the start of a line (or put a word first).

## The links

The **Links** rows are drawn under the text, one line each: an icon (`mapping` for an address that starts with `mapping://`, `link` for any other), then the label, or the address when the label is empty, in the link color, on one line ending in an ellipsis. On a **selected** note, clicking a line opens it: an `http://` or `https://` address in a new tab, a `mapping://` reference by going to the item. A stray space at either end of the address is ignored. A row is drawn as a link exactly when a click opens it: an address that is not a link (a bare `https://`, one with a space in the middle, plain text) draws as plain text in the key color, opens nothing and gives no warning.

## The table

When a note has rows, the table is its main part.

- **The columns.** By default **Key** and **Value**. A note, or the style it uses, can choose its own columns (a name and a type: text, number or yes/no), in any number, and can detach from the style's columns to have its own. The **first column** is the row's name: drawn in the key style (mono-spaced on the cards). The other text and number columns follow the value coloring below. A **yes/no** column draws **●** for yes and **○** for no.
- **The column header** shows whenever the columns are not just Key and Value (another name, another number of columns); with the default Key and Value there is none.
- **The sections.** A section row is a title that groups the rows under it (`Request`, `Response`): drawn in bold upper case over the full width, without cells. A row migrated from an older note whose key started with `## ` is a section too.
- **The highlighting.** A value is colored by what it looks like, from the card's palette: a `"quoted"` text, a number (`3`, `-1.5`), `true` or `false`, and a `{variable}` (or `{{variable}}`). Any other text stays in the ink of the card, as prose. On a sticky of a color outside the six pastel tones the values keep the readable ink of the note.
- **The footer** (card): "4 rows", the number of data rows, without the sections ("1 row" for one).
- **The footnote.** The **Details** under the table, smaller, with the info icon.

On a **card** the table has alternating row fills and aligned columns, and the title is mono-spaced. On the **sticky** note it is lighter: each row is the name, a dotted leader and the values (to the right); there is no count and no footnote icon. The **compact card** draws no table.

The labels the drawing writes ("rows") are in English, the library's language; the column names are the ones the note holds.

## Tags

The chips sit under the title, in the order of the note's tags, filled with the tag's color with a readable text over it, and wrap onto more lines when they do not fit. The compact card has no room for chips: it draws an 8 px dot per tag, in the tag's color, at the end of its line, vertically centered with the title (and still draws no footer). The dots always show: the kind chip and the title share the room that is left.

## Styles

A note can have a **style** (a named set of the look fields: Type, Theme, Color, Accent and Icon, plus starting content). The look is linked to the style, so changing the style changes every note that uses it, and the style's name is the chip. To make the kinds of your project, create the styles once and apply them:

- **Event**: type `card`, theme `light`, accent `#7C3AED`, icon `bolt`, and rows `name`, `properties`.
- **Decision**: type `card`, theme `dark`, accent `#F59E0B`, icon `flag`.
- **Question**: type `card`, theme `light`, accent `#0EA5E9`, icon `question`.
- **Reference**: type `compact card`, theme `system`, accent `#10B981`, icon `bookmark`.

The icon set has `bolt`, `flag`, `star`, `question`, `alert`, `check`, `bookmark`, `lightbulb`, `chart`, `code` and `info` for the Icon field, and `link` and `mapping`, which the Links rows draw themselves (they can be picked for the chip as well).

## How the note behaves

- It is a **floating** marking: it lives only on the canvas, is drawn above everything (including photos) and never belongs to a screen or to another marking.
- It carries nothing and nothing carries it: moving a screen does not move the notes that are over it. To move everything together, select with Shift+click or use "Select with contents" on a marking of the canvas around them.
- The relation of the note to a screen or an element is an **arrow**, not a field: pull an arrow from the note (or from the element) to the marking of the button, the field or the screen. An arrow that leaves or reaches a note is drawn **dashed, with a dot** at the end, so it reads as "this explains that". The data stays in the note; whoever reads the mapping reaches it through the arrows that leave the element. A table of data goes beside the screen it describes and is linked to it by an arrow.
- The height does not grow on its own with the rows: if the note exceeds the box, the drawing is clipped and the marking gets the pending item that the component does not fit. Enlarge the marking (drag its handles, or type **Width** and **Height**).
- Updating from an older version keeps what the note says: `textAfter` becomes **Details**, the six color names become their hex colors, **Type** and **Required** become columns of the rows, and a `## ` row becomes a section row. See "Migration".

## Mentions

The **Title**, the **Text** and the **Details** accept mentions: typing `@` opens the project's people, and the drawing shows `@Name`. The mention follows the person's current name.

## Migration

- **Version 13 to 14.** The **Card** field becomes **Type** and **Theme**: `sticky` is a sticky (theme `system`), `light` a card with the `light` theme, `dark` a card with the `dark` theme and `compact` a compact card with the `light` theme. Notes and styles are converted and keep their look.
- **Version 12 to 13.** `textAfter` is renamed **Details**; the color names (`yellow`, `blue`, `green`, `pink`, `orange`, `gray`) become the hex colors of the palette; the old **Type** and **Required** cells become two columns of the rows (Required as yes/no) on the notes that had them; a row whose key starts with `## ` becomes a section row. Nothing is lost, and the notes keep their size.
- **Table (version 5 and earlier).** There was a separate **Table** type. Updating the library turns every table into a yellow note with the same title and rows.

## For the agent

Read the note with `get_marking`: the values of the `note` annotation hold `title`, `tags` (tag ids from the specialization's `topics` set; the resolved names come with the drawing), `text` (markdown), `rows` (one entry per row, keyed by the column ids, `key` and `value` by default; a section row carries only its title as `_section`), `details`, `links` (rows with `label` and `address`), `noteType` (the Type), `theme`, `color` (a hex color), `accent` and `icon`, and `floating` is `true`. The columns of the table are the note's own, else its style's, else Key and Value. The kind of the note is the name of its **style** (`get_annotation` gives it); a style also sets the look fields, so read them through the resolved values, not only the stored ones. To know which element it talks about, look at the marking's arrows, in `arrows`. To create a table, do `create_marking` on the canvas (with `near` to sit beside the container), an annotation of the `note` type with the `rows` (a section row for each group; the values `"text"`, `3`, `true` and `{name}` are colored by their kind) (and a `style`, when the project has the kind you want), and link it to the target with `create_arrow`. Write the text with plain markdown (bold, code and `- ` lines) and put what should open in `links`, not in the text. A compact card is always 40 high. A note is a human comment or auxiliary data: use it as context, not as an interface specification.
