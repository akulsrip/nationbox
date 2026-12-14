# Economy depth, part A: goods, advanced inputs and construction

All numbers are placeholders in `data/balance.json` under `resources.advanced`, `resources.construction` and `market.incomeAdvance`. Save schema v27. Code: `sim/src/systems/resources.ts`, `sim/src/systems/construction.ts`, AI in `sim/src/ai/decide.ts` (`buildOptions`).

## Why

Trade was stuck at 2 to 4% of output because only food, timber, ore and fuel were traded and nations were similar. Trade dependence is now a goal of the economy: nations differ in what they can make and what they need, so they must buy and sell.

## Three new traded goods

`TRADED` is now food, timber, ore, fuel, **goods**, **uranium** and **rare metals** (`Nation.stockpile` also holds goods). Each has a world price (goods 3, uranium 6, rare metals 6 at base).

- **Manufactured goods.** Civilian industry makes `goodsPerCivilian` goods a year per unit (times civilian-output techs, the input factor and the factory multiplier). People want `goodsDemandPerMillion` x population x (1 + 4% per tech known), so demand grows with the era. A goods shortage lowers the stability target (-0.08 per unit of shortage). Industry per head differs between nations, so some are net exporters and some importers.
- **Rare metals.** Industry uses 0.0007 per unit of industry per tech known. A shortage cuts military growth (up to 30%) and research speed (up to 15%).
- **Uranium.** Civilian industry uses 0.0006 per unit per industry-branch tech (power). A shortage cuts civilian output (up to 8%).
- World supply of uranium and rare metals is calibrated to 3x the starting demand (the demand grows with techs and the deposits are finite, so they get scarce). Deposits that were "left as generated" before are now scaled like the others.

## Construction per province

Each province holds levels (0 to 3) of three buildings in `ProvinceState.build`:

- **Farm:** +15% food and timber yield per level in that province.
- **Mine:** +30% finite output (ore, fuel, uranium, rare metals) per level (it also depletes the deposit faster).
- **Factory:** +20% of the nation's goods per level, weighted by the province's share of population (a level in a populous province counts more).

Buildings raise yields without needing more extraction capacity. `build { province, kind }` pays the next level at once: cost = base x (level + 1) x yearly revenue (farm 0.06, mine 0.08, factory 0.10 years of revenue). Upkeep is 8% of the cost of every level held, per year, taken from the treasury. Not allowed in occupied or rebel-held provinces. The AI has a monthly `build` decision: it needs a treasury reserve of 0.6 years of revenue, spends at most 15% of its treasury on one level, and ranks candidates by yearly return per cost (at world prices) plus the shortage the building would ease; a level must beat its upkeep unless it eases a real shortage.

## Market change

A buyer may spend up to half of one tick's income before it arrives (`market.incomeAdvance`), otherwise poor nations with an empty treasury could never buy what they lack. Buyers keep 0.2 years of revenue in the treasury (`market.cashFloorYears`) instead of spending it on imports. **Budget discipline** (added after the first balance run showed empty treasuries): (1) a nation's cash spending on imports is capped at 40% of its revenue plus what it earns selling that tick (`market.importBudgetShare`; credit has its own ceiling and is not capped), because importers were buying until broke while one exporter hoarded the money; (2) net import spending is subtracted before the discretionary budget is computed, so it is no longer spent twice; (3) the AI builds only with a reserve of 0.6 years of revenue and no debt.

## UI

Construction panel (per-province levels, cost on each button, goods made versus wanted). Trade and Agreements panels list the new goods automatically.

## Result (8 seeds, 50 years)

Trade share about 3 to 12% of output (was 2 to 4%); the band is now 4 to 15%. Zero-treasury runs 17 to 67% of nations at the end (similar to before this PR). Final 8-seed run: trade 3.4 to 11.7%, techs 10.8 to 15.0, stability mean 0.40 to 0.47, lowest-ever stability 0.18 to 0.30.

## Not built

Population groups, per-province construction of rail or power, construction time, demolition, goods-based war production, and era-dependent resource value.

## Part B: ownership and AI offers (schema v28)

**Ownership** (`systems/ownership.ts`, `balance.ownership`, all placeholders). Three sectors (agriculture 20%, extraction 15%, industry 65% of output) are private, mixed or state-owned. `setOwnership` moves one sector one step (cooldown 3 years, 5 political capital). State ownership sends 20% of the state-owned output to the treasury as profit but loses up to 12% of output efficiency; in war, state industry speeds military build-up and private industry slows it (`warControl`). Nationalising pays a compensation price (0.4 years of revenue times the sector weight times the step), angers business and pleases workers a little; privatising brings 80% of that price as cash, angers workers and pleases business. Start: democracies private, monarchies mixed extraction, authoritarian states state extraction and mixed industry. The AI decides inside its monthly build decision (logged reasons): authoritarian and wartime governments lean state, democracies private; it needs 15 spare political capital and three times the price in treasury before nationalising. Ownership panel in the web UI.

**AI offers to the player.** When an AI nation proposes a pact, supply contract or ultimatum to a player-controlled nation, it pays the political capital and the offer waits in `diplomacy.pactOffers` (expires after the usual offer time). The player answers with `answerOffer` in the Agreements panel (button badge shows the count). Accepting a pact or contract enacts it if still valid; accepting an ultimatum carries out the demand. Declining an ultimatum raises tension and costs opinion, and an aggressive proposer that out-guns the target declares war. Sanctions are still not offered to the player.

Balance: 8 seeds, 50 years, 0 rejected actions, same misses as before (zero-treasury, some price caps, reserves/techs/trade in one seed).
