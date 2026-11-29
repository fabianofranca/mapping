# Materialized size — [Não lançado] (épico `epic/materialized-size`)

## Pendências

- **Details: Fit to materialization button** (phase MZ3). It replaces the **Arrange** button in the marking's Details row (the same `IconButton` with text, icon `fit-layout`, which replaces the `arrange` icon): it shows only on a marking that has the pending item **Size differs from its materialization**, is disabled in read-only and, in a perspective, with the hint "Main only". The canvas context menu has the same item, under the same condition. The icon `fit` stays the zoom-to-fit one. No new token or control.
- **Incomplete: Fit all to materialization** (phase MZ3). A `Button` in the filters row of the Incomplete window, after the **Visible layers only** choice, shown while some marking has the pending item; disabled while locked and, in a perspective, with the hint "Main only". Its result is a short notice ("Fitted N marking(s) to the materialization", or the first layout warning).
- **`Alt+Shift+A` and the Arrange row of the shortcuts list leave** (phase MZ3), with the `arrange.*` texts. The pending item reads "Size differs from its materialization".

The later phase adds the edge handles (MZ4).
