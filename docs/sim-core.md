# Simulation core (Milestone 1)

Everything here is **placeholder** content built to exercise the architecture. Numbers live in
`data/balance.json`, `data/factions.json` and `data/governments.json`; none are tuned.

## Principles (from CLAUDE.md)

- `sim/` is pure: state in, actions in, new state out. No DOM, Node APIs, clocks or `Math.random`.
  Enforced by `sim/tsconfig.json` (no DOM lib, no `@types/node`) and the ESLint rules in
  `eslint.config.js`, which also ban `Math.sin/exp/pow/...` and `**`, because results of those can
  differ between JS engines and would break cross-machine determinism.
- Deterministic and seeded. One seed plus identical inputs reproduces a game exactly.
- All state is plain JSON. Arrays are kept in a fixed order. There are no Maps or classes in state.

## Layout

| Path           | What                                                                  |
| -------------- | --------------------------------------------------------------------- |
| `src/core/`    | RNG (xoshiro128\*\*), hashing, calendar, canonical JSON, math helpers |
| `src/state/`   | `GameState` types and the placeholder `createWorld`                   |
| `src/actions/` | Action types and validation/application (setBudget, setTaxRate)       |
| `src/systems/` | economy, politics (factions, stability, war support), interactions    |
| `src/ai/`      | utility AI (`decide`) and the `DecisionRecord` log format             |
| `src/content/` | typed access to the JSON in `data/`                                   |
| `src/tick.ts`  | `tick(state, {actions, decisions}) -> {state, events}`                |
| `src/sim.ts`   | `stepWithAi`: AI decides for each due nation, then `tick`             |
| `src/save.ts`  | `saveState` / `loadState` / `stateHash`                               |

## Tick

Order inside `tick`: clone state (except the static map), apply actions (validated; invalid ones become `actionRejected`
events), nation-pair interactions (tension random walk, trade), then per nation resources (`docs/resources.md`), economy, political
capital and politics, record AI decisions, advance tick and date.

Tick length is `config.tickLength` (`day` or `week`). Rates in the data files are per year and are
scaled by `yearsPerTick`, so both lengths behave similarly. The brief still lists tick length as open.

## Randomness

- World RNG (`state.rng`) is used only by `updateInteractions`, in a fixed order.
- AI uses a stateless stream derived from `(seed, tick, nationId)`, so a loaded save continues
  identically and AI noise never disturbs the world stream.

## AI and decision logging

Each nation decides roughly monthly (staggered by nation index). It picks one budget option
(hold or shift 5% between two categories) and one tax option (hold, raise or lower 2 points).
Every option is a list of named `Reason`s with signed contributions; the winner's top three reasons,
its score and the top five options are stored as a `DecisionRecord` in `nation.recentDecisions`
(bounded) and returned for the CLI's `decisions.jsonl`.

## Known limits

- Relations exist only for nations that touch (land border or sea link). They still carry placeholder tension and trade; real diplomacy comes later.
- Economy is a long-run drifting placeholder: civilian industry slowly shrinks, and AI rarely spends
  political capital once it reaches an equilibrium. Needs tuning once there are real systems.
- Resource economy is in place (see `docs/resources.md`), but without trade a nation depends on its own deposits.
- No war, diplomacy, ministers, events or intelligence yet.
