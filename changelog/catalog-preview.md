# Library catalog preview — [Não lançado] (épico `epic/catalog-preview`, PR #3337, MCP 0.80.1, schema v27 unchanged)

## Alterado

- The library catalog screen no longer scrolls the page: only the list and the component page scroll, in the home screen's catalog and in the editor's Catalog window (#3302).
- The badge in the Catalog list, the Palette and the type picker shows only the type's own notices; a field's or column's notice shows only on its row of the Catalog page (#3302).
- The Properties table gives the description 45 % of the width; the short columns take their content width (#3302).
- The signature importer judges a `params` target like `validate_library`: a state holder's parameter reached by a path through a declared `calls` owner (`state.initialValue`) is linked, not `removed` (#3303).
- The importer writes `removed` only for a target the previous sheet had; it no longer writes "required in the code" for a field with a default, a nullable or a text parameter, or "is not a field yet" for a parameter that `params` already links (#3303).
- Material 3 (Compose) re-imported with the fixed importer: the false "required in the code" and "not a field yet" notices are gone (the 7 `removed` stay for the next phase) (#3303).
- Material 3 (Compose) version 20: the six state holder parameters are linked through `calls.state` (`swipe-to-dismiss` `direction`; `time-picker` `hour`, `minute` and `is24Hour`; `navigation-rail` `initialValue` in the `wide` and `modal-wide` cases), so the 7 `removed` notices are gone and `get_code_hints` writes the `rememberSwipeToDismissBoxState`, `rememberTimePickerState` or `rememberWideNavigationRailState` call under `state` (#3304).
- Material 3 (Compose): the 12 parameters that never become fields (`windowInsets`, `contentWindowInsets`, `flingBehavior`, `overscrollEffect`, `keyboardOptions`, `keyboardActions`, `onKeyboardAction`, `inputTransformation`, `dateFormatter`, `pageNestedScrollConnection`, `properties`, `expandedProperties`) are in `ignore`: 45 `pending` notices are gone (99 → 54) and `get_code_hints` lists them no longer under `unmapped`. The Segmented button `enabled` stays unlinked; its `code.notes` say it goes on each `SegmentedButton` (#3304).
