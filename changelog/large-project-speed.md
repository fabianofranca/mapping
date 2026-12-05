# App stalls on large projects: Marking tree renders every row, save serializes whole project — [Não lançado] (épico `epic/large-project-speed`, PR #4102, MCP 0.101.3 (provisional), schema v29 unchanged)

Stage #4083.

## Alterado

- The save of a large project is faster: `serialize` reuses the text of the markings, containers, arrows and annotations that did not change (and `serializeSpec` the text of an unchanged library), so a save after a small edit costs a fraction of a full serialization. The bytes of `mapping.json` on disk do not change. Budget in `npm run test:perf`: the re-serialization after one rename stays under 25% of a cold one.
- MCP 0.101.3 (patch): `src/model/serialization.ts` enters the bundle, with no change in behavior.
