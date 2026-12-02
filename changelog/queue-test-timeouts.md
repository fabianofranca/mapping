# Queue tests hold under the full suite — [Não lançado] (épico `epic/queue-test-timeouts`, MCP unchanged, schema v29 unchanged)

## Corrigido

- The `painel.py` subprocess tests `queueSlots`, `queueExclusive`, `queueCostOutliers`, `queueCanary` and `queuePartialCost` set a 30 s `testTimeout` and `hookTimeout` for the whole file, so they no longer time out at the 5 s default when `npm test` runs under load (#3535).
