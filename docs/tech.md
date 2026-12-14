# Tech and research

All numbers are PLACEHOLDERS (`data/techs.json`, `data/balance.json` under `research`).
Code: `sim/src/systems/research.ts`. Save schema v12.

## Research budget and priorities

- `research` is a fourth budget category next to military, welfare and infrastructure
  (start share 5 to 15%). Money spent on it becomes research points
  (`pointsPerMoney`, times the nation's `researchSpeed` techs).
- `Nation.research.priorities` splits the points over four branches (agriculture, industry,
  extraction, science); `setResearchPriorities` changes them (normalised, costs 1 political
  capital). `progress` holds the points collected per branch.
- The AI has a monthly `research` decision (shifts 10% of priority between branches with logged
  reasons such as "food shortage") and a research need in the budget decision ("behind related
  nations in technology", "shortages that technology could ease").

## Techs

19 techs in `data/techs.json`; within a branch each needs the one before it (file order).
Effects are small multipliers: `foodYield`, `timberYield` (agriculture), `civilianOutput`
(industry), `extractionEfficiency` (cuts the capacity needed for finite resources only, so it
never causes overharvesting of farmland), `researchSpeed` (science). The two speculative
near-future techs (vertical farming, fusion power) have historical years of 2040 and 2045 and
cost 30 to 40.

## Cost and gating (soft)

Cost of a tech for a nation = `cost * (output / referenceOutput)` (bigger economies need more
points, so speed does not depend on size) `* (1 + 0.2 * years the tech is ahead of its
historical year)` (never a hard block) `* (1 - 0.1 per related nation that already has it,
at most 0.3)` (catch-up).

## Start state

Era setup gives each nation the techs whose historical year is at or before the start year,
shifted by the nation's start tech level (`techYearsPerLevel` years per 1.0 above or below the
era baseline). `Nation.techLevel` is the share of all techs unlocked and is updated on every
unlock. The old flat 2% a year yield growth is gone.

## Military branch (schema v21)

A fifth branch, `military`, with 8 techs (`data/techs.json`): infantry doctrine and small arms,
mechanised logistics, motorised divisions, combined arms, mobile reserves, precision weapons,
digital command, networked warfare. New effect kinds: `supply` (raises the supply value in
combat) and `mobilisation` (faster rebuilding of divisions at war), next to `attack` and
`defence`. The `motorised` unit (data/units.json, `requiresTech`) can only be built after the
motorised divisions tech; until then its build share goes to the other types (`buildMix`).
Default priorities are 22% on each old branch and 12% military. The AI shifts research toward
military when it is at war.

## Not included

Nuclear techs, generals, era-dependent resource value and ideologies. (Tech theft is in the
intelligence layer.)

## Known balance issues (for the balancing pass)

World prices of food and timber hit the cap in some 50-year runs, and the finite reserves run
out around year 50 because extraction keeps full coverage (deposit discovery is still missing).
