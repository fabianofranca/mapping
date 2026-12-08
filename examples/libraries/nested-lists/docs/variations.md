# Variations

A product variations section: one row per section (`Color:`, `Size:`), with a chip per option and, at the end of the row, the Option dots component fed by the same options. The payload it maps is the SDUI `variations` list, a list of sections each with a list of options.

Annotation type: `variations` (Variations).

| Field        | Type  | Description                                                      |
| ------------ | ----- | ---------------------------------------------------------------- |
| `state`      | enum  | `enabled` or `disabled` (draws the whole block at 40% opacity)   |
| `variations` | table | One row per section: `section`, `label` and the nested `options` |

The `options` column of `variations` is itself a `table` (level 2): its rows have `value` and `state` (`available`, `selected` or `unavailable`). A row of any level is cited and commented like a top-level row, and the Table window opens a section's **Options** as a child pane.
