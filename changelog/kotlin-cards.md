# Kotlin cards — [Não lançado] (épico `epic/kotlin-cards`, PR #4354, MCP 0.105.1 (patch, provisional), schema v29 unchanged)

## Adicionado

- Stage #4299 in progress: details are filled in as the phases land.

## Alterado

- Kotlin library version 5: the eleven class cards are modern cards (accent bar, kind chip, labeled sections, KDoc footer) with `light` and `dark` drawing modes through 12 design tokens, a fixed 240 width and a height that follows the content. The update from version 4 is additive.

## Corrigido

- A Kotlin card no longer stretches to the image edge after a value edit.
- A property without a Type no longer draws a trailing colon (`val active`).
- The Kotlin suggestions example (`examples/suggestions-kotlin.zip`) no longer copies the preview's KDoc ("Account user.") and annotations into **Address**; both classes carry the explicit package `com.app.domain`.
