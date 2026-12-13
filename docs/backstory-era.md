# Backstory and era setup (worldgen steps 9 and 10, simplified)

All numbers are PLACEHOLDERS (`data/balance.json` under `backstory`, `data/eras.json`).
Code: `sim/src/state/backstory.ts`, `eraFor` and the world creation in `sim/src/state/create.ts`.
Save schema v11.

## Backstory

- Runs in `createWorld` after the nations are laid out and before anything is derived from
  ownership (start values, resources, relations). Default 30 years in 5-year steps;
  `backstoryYears: 0` (CLI `--backstory-years 0`) turns it off.
- Each step, every nation in index order may take one border province (land border or strait)
  from a neighbour with at most 1/1.3 of its population. The chance is `takeChance` scaled by the
  power edge; the candidate is scored by culture match (taking land of the taker's own culture is
  favoured), power edge, province population and noise.
- Never taken: a capital. Never allowed: leaving a nation under the minimum size or split
  (same rules as `validateNations`). A nation's capital and culture never change.
- Own random stream (`backstory`, seed), so the rest of world creation is unaffected.
- Results: `GameState.history` (a `provinceTaken` event with year, loser, taker, province),
  `Relation.grudge {a, b}` (a toward b and b toward a), and a changed map of ownership, which
  creates borders that do not match cultures (feeding unrest and claims from `culture-effects.md`).
- Grudges raise the start tension and the tension the pair drifts toward, lower the tension limit
  for trade deals (and the AI logs an "old grudges" reason), and fade 5% a year.
- Not included: wars as fights, alliances and blocs (they come with diplomacy and the war layer).

## Era setup

- The start year (`--start-year`, or the year of `--start`) selects an era from
  `data/eras.json`: early (to 1939), postwar (1940-59), late (1960-89), modern (1990 on); a year
  outside the table uses the nearest era. "Era" means technology level and setting, not real history.
- An era sets government weights (democracy / authoritarian / monarchy), title preset weights
  among those that fit the government, and a tech baseline.
- `Nation.techLevel` = baseline + a small bonus for larger nations + noise (0..1). No gameplay
  effect yet: the tech and research milestone uses it.
- Not included: ideologies and era-dependent resource value (tech milestone).
