# Fix rounds: script check before a second product fix — [Não lançado] (épico `epic/fix-script-check`, PR #4944, MCP 0.120.0 unchanged, schema v30 unchanged)

## Adicionado

## Alterado

- Fix rounds (`docs/FLOW.md`, "Fix phase", "For the tester" and "Retest together", and step 4 of "3. Per stage" of the `implementar-fila` skill): a repeat finding (one an earlier fix of the same stage already carried) and a finding the fix does not reproduce go through a script check before any product file changes, with the cause `produto`, `roteiro` or `esperado` and a `Script check:` line in the fix PR; a finding closed as false (`Achados falsos`) leaves the retest, a `roteiro` one of high or medium severity entering through the step it changed. The five-round cap and the other rules of the fix rounds are unchanged.
