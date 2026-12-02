# Library adoption — [Não lançado] (épico `epic/library-adoption`, stage #1905, PR #3558 (LA1; the closing swaps it for the epic PR), MCP 0.89.1 (provisional), schema v26 unchanged; MCP patch, component formatVersion 4 unchanged)

## Alterado

- `material3-compose` library (`formatVersion` 26, `version` 21): the type scale and the elevation are named values with fields. Each of the 15 scales (`display-large` to `label-small`) is one composite token with `size`, `lineHeight`, `weight` and `letterSpacing` (`body-large`: 16, 24, 400, 0.5), and each of the ten shadows is `elevation-<n>-point` or `elevation-<n>-ambient` (n 1 to 5) with `color`, `y`, `blur` and `spread`. The components read them whole: the 87 `font` objects are `{ "$token": "<scale>" }`, the conditional ones and the two heights read `<scale>.<field>`, and the 50 shadow items are `{ "$token": "elevation-<n>-point" }` or `-ambient`. Every example of the 50 types draws exactly as before, in light and dark (a parity test against the recording of the package before the change).
- Every token of the library is a wrapper with a `$group` (`color`, `typography`, `shape`, `elevation`, `state`, `font`), and the 48 color roles and the 15 scales carry the `$description` from the KDoc of `ColorScheme.kt` and `Typography.kt` at the pinned commit. The package docs and `libraries/README.md` name the new tokens.
- `docs/SPEC-FORMAT.md` and the `spec-author` skill cite the Material 3 `formatVersion` 26; the test scripts R3, R17, R25 and R29 and the `mat-v` chain of section 8 follow the new versions. The example project, the proposal-components zip, the Material 3 zip and the interactive guide were regenerated.

## Removido

- The 101 loose token names leave the library: the 60 `<scale>-size`, `-line-height`, `-weight` and `-tracking`, the 30 `elevation-<n>-point|ambient-y|blur|spread` and the 11 unused legacy ones (`elevation-<n>-y`, `elevation-<n>-blur` and `elevation-shadow`). The library ends with 94 tokens. `tokens` is outside the version contract and no project stores those names, so there are no migrations.
