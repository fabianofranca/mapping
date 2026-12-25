# Tab

One tab of a tab row: the icon above the text.

Annotation type: `tab` (Components layer). Child of `tabs`.

## Fields

| Key                      | Label                  | Type   | Required | Options                    | Default | Description                                                                                                                                                           |
| ------------------------ | ---------------------- | ------ | -------- | -------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                   | text                   | string | yes      | free text                  |         | Text of the tab.                                                                                                                                                      |
| `icon`                   | icon                   | icon   | no       | name of an icon of the set |         | Icon of the tab. Empty = text only.                                                                                                                                   |
| `iconContentDescription` | iconContentDescription | string | no       | free text                  |         | Accessible description of the icon, for an item with no text (icon only); with `label` filled, the text already names the item. Empty with no label = a pending item. |
| `selected`               | selected               | enum   | no       | `true`, `false`            | `false` | true marks the current tab of the row (with `selectedTabIndex` empty on the row).                                                                                     |

## Compose

- Symbol: `androidx.compose.material3.Tab`
- File (`path`): `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Tab.kt`

How the annotation becomes the call (the values below are examples; the parameter names and the expressions are those of `params` and `values` in `code`):

```kotlin
Tab(
    selected = true,
    onClick = { /* screen logic */ },
    text = { Text("Home") },
    icon = { Icon(Icons.Filled.Home, contentDescription = null) },
)
```

Notes from `code` (what the tool hands to the agent):

> Stable, no opt-in. Written inside the `tabs` lambda of the row: `Tab(selected = <selected>, onClick = { /* screen logic */ }, text = { Text(<text>) }, icon = { Icon(Icons.Filled.<icon>, contentDescription = <iconContentDescription>) })`. Since material3 1.4.0 icons require `androidx.compose.material:material-icons-core` (or `-extended`) or a Material Symbol downloaded with `painterResource`; the ones that mirror (ArrowBack, KeyboardArrowRight, List) live in `Icons.AutoMirrored.Filled`. `iconContentDescription` names an icon-only tab (no `text`), and is `null` when the tab has a `text` that already names it. The icon fields hold the set's snake_case name: write it in PascalCase after `Icons.Filled.` (`shopping_cart` becomes `ShoppingCart`; `Icons.AutoMirrored.Filled.` for the names that mirror, see `docs/conventions.md`, "Icons").

## Examples

- **Selected**: text=Home, icon=home, selected=true
- **Unselected**: text=Search, icon=search, selected=false

## Fidelity

Reference: Compose `material3` 1.4.0, commit `5113b82a4ed6416d6344efa50e41db8cb65928ff` (decisions 1 to 3 of the faithful Material 3 stage). 1 dp = 1 component unit; the container density converts it to image pixels (`docs/COMPONENT-FORMAT.md`, "Units and density"). The values come from the specialization tokens (`tokens`, in the `light` and `dark` modes), which mirror the androidx token files; no color, font or opacity is literal in the component.

**Files used**

- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/Tab.kt` (lines 90 to 262: `Tab`, `LeadingIconTab` and the base `Tab`; 301 to 438: `TabBaselineLayout`, the height 48 or 72, the placement of text and icon and the constants)
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/TabRow.kt` (lines 150 to 216: the indicators of the primary and secondary rows)
- `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/tokens/PrimaryNavigationTabTokens.kt` and `tokens/SecondaryNavigationTabTokens.kt` (indicator, colors and label font)

**How the drawing follows Compose**

- The tab fills its share of a fixed row (`TabRow.kt` line 447); in a scrollable row it has the width of its content, at least the row's `minTabWidth` (`maxOf(minTabWidth, tab)`, line 605).
- 48 high with text only or icon only, 72 with the icon above the text; a label that wraps makes the tab taller, as `TabBaselineLayout` does. 16 on each side; label in `title-small`, icon 24. Stacked text is placed by baseline (20 from the icon, 9 from the bottom with two lines).
- The selected tab draws the indicator its row asks for: primary (3 high, rounded top, `primary`, the width of the content and at least 24) or secondary (2 high, `primary`, the width of the tab).
- Label and icon take the row content color through the provided value; without a row, `primary`.
- The state layer covers the whole tab on the selected one, from the row's `interaction`.

**What still differs from Compose**

- In a scrollable row the label only wraps with a line break in the text.
- No `badge` and no free content.

## Accessibility

The tab has role `tab` and is named by its `text` and, when it is icon only, its `iconContentDescription`. Compose gives each tab `Role.Tab`.
