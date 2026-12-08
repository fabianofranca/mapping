# Option dots

One dot per option: `selected` is solid, `available` is light and `unavailable` is gray. It is the inner component that Variations feeds with each section's options (`{ "$field": "options" }` inside a `repeat`).

Annotation type: `option-dots` (Option dots).

| Field     | Type  | Description                                          |
| --------- | ----- | ---------------------------------------------------- |
| `options` | table | One row per dot; the column `state` decides its fill |
