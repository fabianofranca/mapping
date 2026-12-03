# Merge follow-ups: merge model gaps, library contents read from git, reviewable changes, ours/theirs review — [Não lançado] (épico `epic/merge-follow-ups`)

## Pendências

- **`ReviewViewToggle`** (Revisao): on a merge proposal the three segments read **Both / Ours / Theirs** (pt-BR `Ambos` / `Nosso` / `Deles`); an ordinary proposal keeps Both / Before / After. Stage #3231, MR4.
- **`WhatChanges`** (Revisao): a merge proposal's row shows three values, **Base** (muted), **Ours** and **Theirs** (pt-BR `Base` / `Nosso` / `Deles`), in one row of three columns (`.what-changes-three`, tokens only); a missing value reads "(doesn't exist)". Other proposals keep the old value struck and the new one. Stage #3231, MR4.
- **`ChangePopover`, `DecisionControl`** (Revisao): a conflict reads **Take theirs / Keep ours** (pt-BR `Usar o deles` / `Manter o nosso`) in place of Overwrite / Keep current, and the value rows read Ours / Base / Theirs. Stage #3231, MR4.
- **`ProposalRow`** (Revisao): a merge proposal's row carries a **Merge** tag (pt-BR `Mesclagem`), the `.tag` style of `src/theme/details.css`; an ordinary proposal's row does not. Stage #3231, MR5.
- **`ReviewLevelPanel`** (Revisao): the proposal level of a merge proposal shows the read-only **Kept as ours (N)** list (pt-BR `Mantidos como o nosso (N)`), one row of kind, name and field per `merge.kept` item (`.review-kept`, tokens only), in place of the description. Stage #3231, MR5.

## Sincronização

## Ficou sem gravar
