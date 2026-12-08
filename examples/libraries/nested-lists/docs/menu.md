# Menu

A settings menu with three levels: sections, items and sub-items. Each level is a `repeat` inside the one above, and `$field` reads the innermost row first.

Annotation type: `menu` (Menu).

| Field       | Type   | Description                                         |
| ----------- | ------ | --------------------------------------------------- |
| `title`     | string | The menu title                                      |
| `highlight` | ref    | A sub-item, picked from the rows tagged `menu-leaf` |
| `sections`  | table  | Level 1: `name` and the nested `items`              |

Level 2 (`items`) has `label` and the nested `subitems`. Level 3 (`subitems`) has `label` and `badge`, and carries `tags` `menu-leaf` with `rowLabel` `label`: each sub-item is a target for `highlight`, labeled `<item> › <sub-item>` in the picker.
