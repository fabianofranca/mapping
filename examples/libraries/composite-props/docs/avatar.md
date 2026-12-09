# Avatar

A round avatar that shows an initial, a package image or an icon. The `variant` object decides which: its `kind` is `initial`, `photo` or `icon`, and each kind shows only its own inner fields. The component reads the object with dotted paths (`variant.kind`, `variant.label`, `variant.url`, `variant.icon`) and chooses the background with a `$switch` on `variant.kind`.

Annotation type: `avatar` (Avatar).

| Field      | Type   | Description                                                                       |
| ---------- | ------ | --------------------------------------------------------------------------------- |
| `variant`  | object | The polymorphic part: `kind`, `category`, `label`, `url` and `icon`               |
| `form`     | object | The form field the avatar edits: `formId` and `fieldName` (`fieldName` has a tag) |
| `linkedTo` | ref    | Another avatar's `form.fieldName`, picked from the fields tagged `form-field`     |

Inside `variant`: `category` and `label` show when `kind` is `initial` (`label` is required while shown), `url` shows when `kind` is `photo` (required while shown) and `icon` shows when `kind` is `icon`. Changing `kind` hides the other inner fields and keeps their values.
