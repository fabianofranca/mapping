# Queue tests hold under the full suite — 2026-12-02 (épico `epic/queue-test-timeouts`, PR #3544, MCP unchanged, schema v29 unchanged)

## Corrigido

- The `painel.py` subprocess tests `queueSlots`, `queueExclusive`, `queueCostOutliers`, `queueCanary` and `queuePartialCost` set a 30 s `testTimeout` and `hookTimeout` for the whole file, so they no longer time out at the 5 s default when `npm test` runs under load (#3535).
