# Merge follow-ups: merge model gaps, library contents read from git, reviewable changes, ours/theirs review — 2026-12-03 (épico `epic/merge-follow-ups`)

## Pendências

- **`ReviewViewToggle`** (Revisao): on a merge proposal the three segments read **Both / Ours / Theirs** (pt-BR `Ambos` / `Nosso` / `Deles`); an ordinary proposal keeps Both / Before / After. Stage #3231, MR4.
- **`WhatChanges`** (Revisao): a merge proposal's row shows three values, **Base** (muted), **Ours** and **Theirs** (pt-BR `Base` / `Nosso` / `Deles`), in one row of three columns (`.what-changes-three`, tokens only); a missing value reads "(doesn't exist)". Other proposals keep the old value struck and the new one. Stage #3231, MR4.
- **`ChangePopover`, `DecisionControl`** (Revisao): a conflict reads **Take theirs / Keep ours** (pt-BR `Usar o deles` / `Manter o nosso`) in place of Overwrite / Keep current, and the value rows read Ours / Base / Theirs. Stage #3231, MR4.
- **`ProposalRow`** (Revisao): a merge proposal's row carries a **Merge** tag (pt-BR `Mesclagem`), the `.tag` style of `src/theme/details.css`; an ordinary proposal's row does not. Stage #3231, MR5.
- **`ReviewLevelPanel`** (Revisao): the proposal level of a merge proposal shows the read-only **Kept as ours (N)** list (pt-BR `Mantidos como o nosso (N)`), one row of kind, name and field per `merge.kept` item (`.review-kept`, tokens only), in place of the description. Stage #3231, MR5.

## Sincronização

Gravado no artefato **Mapping** on 2026-12-03: version 137. Guides updated (pt-BR, text only, tokens that already exist): `ReviewViewToggle` (Ambos | Nosso | Deles), `WhatChanges` (Base / Nosso / Deles row, `.what-changes-three`, contrast of the muted text in both themes), `ChangePopover` and `DecisionControl` (Usar o deles / Manter o nosso, Nosso / Base / Deles value rows), `ProposalRow` (Mesclagem tag, contrast of text and border in both themes) and the new section "Revisão de uma mesclagem (etapa #3231)" in `Revisao.md`, which also records the `ReviewLevelPanel` "Mantidos como o nosso (N)" list (`.review-kept`). Index `project/design-system.json` sent last, in the same call, read right before, with `lastChange`. No DS file deleted.

## Ficou sem gravar

- **Previews of the merge states** (`ChangePopover`, `DecisionControl`, `ProposalRow`): not drawn. Motivo: the three previews are 42 to 76 KB of rendered app output with repeated ids and hand-placed states, and could not be checked in a browser in both themes from this session, so the merge states are described in the guides only.
- **`ReviewLevelPanel` guide**: no component page created. Motivo: the DS has no `ReviewLevelPanel` component (the level panel is a composition, like `SelectionPanel`); the "Kept as ours (N)" list is documented in the new `Revisao.md` section instead.
