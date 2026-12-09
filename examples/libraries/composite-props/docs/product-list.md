# Product list

A list of products with a row of filter chips. `items` is a table whose `price` column is an object (`amount` and `currency`), and `filters` is an object that holds a table (`chips`). The component draws a `repeat` on `items`, reading `price.amount` and `price.currency` inside each row, and a `repeat` on `filters.chips`.

Annotation type: `product-list` (Product list).

| Field     | Type   | Description                                                               |
| --------- | ------ | ------------------------------------------------------------------------- |
| `title`   | string | The list title                                                            |
| `items`   | table  | One row per product: `name` and the `price` object (`amount`, `currency`) |
| `filters` | object | `mode` and the `chips` table (`label` and `state`)                        |

In the Table window the `price` cell shows a one-line summary and, with the row selected, a side pane edits the object. `filters` › `chips` opens as a level of the table.
